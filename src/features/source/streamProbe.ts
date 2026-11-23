import { normalizeRemoteUrl } from "../../domain/url";
import { abortableDelay, linkedDeadline, untilAborted } from "../../lib/abort";
import {
  audioLanguages,
  looksLikePlaylist,
  probePlan,
  type ProbeStep,
} from "./playlistProbe";

export const CHECK_TIMEOUT_MS = 8000;
export const CHECK_RETRY_DELAY_MS = 1000;
export const CHECK_ATTEMPT_BUDGET_MS = 15000;
export const CHECK_MAX_REQUESTS = 8;
export const PLAYLIST_MAX_BYTES = 64 * 1024;
const PROBE_BYTES = 1024;
const MAX_PLAYLIST_DEPTH = 2;
type Attempt = "ok" | "failed" | "error";

export interface StreamCheck {
  ok: boolean;
  languages?: string[];
  failureKind?: "definite" | "unknown";
}
/** 可注入标准流式响应，离线测试不加载 Expo 或触达网络。 */
export type ProbeFetch = (
  url: string,
  options: { signal: AbortSignal; headers?: Record<string, string> },
) => Promise<{
  status: number;
  ok: boolean;
  url: string;
  headers: { get(name: string): string | null };
  body: ReadableStream<Uint8Array> | null;
}>;
interface Fetched {
  status: number;
  ok: boolean;
  url: string;
  mime: string;
  text: string;
  bytes: Uint8Array;
  complete: boolean;
}
interface Context {
  signal: AbortSignal;
  fetch: ProbeFetch;
  requests: number;
  responses: Map<string, Promise<Fetched>>;
}
const defaultFetch: ProbeFetch = async (url, options) =>
  (await import("expo/fetch")).fetch(url, options);
const temporaryStatus = (status: number) =>
  status === 408 || status === 429 || (status >= 500 && status <= 599);
const outcome = (response: Fetched): Attempt | null =>
  response.ok ? null : temporaryStatus(response.status) ? "error" : "failed";

function textFailure(text: string): boolean {
  const start = text.replace(/^\uFEFF/, "").trimStart();
  return /^(?:<!doctype\s+html\b|<(?:html|head|body|script|title)\b|\{\s*"[^"\r\n]{1,80}"\s*:|\[\s*(?:\{|\")|(?:error|not found|access denied|forbidden)\b)/i.test(
    start,
  );
}
/** 非空容器字节，或可信 MIME 与二进制正文共同构成媒体证据。 */
function mediaEvidence(response: Fetched): Attempt {
  const bytes = response.bytes;
  if (!bytes.length || textFailure(response.text)) return "failed";
  const ascii = (offset: number, value: string) =>
    bytes.length >= offset + value.length &&
    [...value].every(
      (character, index) => bytes[offset + index] === character.charCodeAt(0),
    );
  if (
    (bytes.length >= 12 &&
      ["ftyp", "styp", "moof", "moov", "mdat"].some((box) => ascii(4, box))) ||
    (bytes.length >= 9 && ascii(0, "FLV")) ||
    (bytes.length >= 27 && ascii(0, "OggS")) ||
    (bytes.length >= 8 && ascii(0, "fLaC")) ||
    (bytes.length >= 12 && ascii(0, "RIFF") && ascii(8, "WAVE")) ||
    (bytes.length >= 8 &&
      bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3) ||
    (bytes.length >= 7 && bytes[0] === 0x0b && bytes[1] === 0x77) ||
    (bytes.length >= 12 &&
      bytes[0] === 0 &&
      bytes[1] === 0 &&
      bytes[2] === 1 &&
      bytes[3] === 0xba)
  )
    return "ok";
  for (const stride of [188, 192, 204]) {
    for (const offset of [0, 4]) {
      if (
        bytes.length > offset + stride &&
        bytes[offset] === 0x47 &&
        bytes[offset + stride] === 0x47
      )
        return "ok";
    }
  }
  if (bytes.length >= 7 && bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0)
    return "ok";
  if (
    bytes.length >= 4 &&
    bytes[0] === 0xff &&
    (bytes[1] & 0xe0) === 0xe0 &&
    (bytes[1] & 0x18) !== 0x08 &&
    (bytes[1] & 0x06) !== 0 &&
    (bytes[2] & 0xf0) !== 0xf0 &&
    (bytes[2] & 0x0c) !== 0x0c
  )
    return "ok";
  // 清单不是媒体本身；暂不解析 DASH/Smooth Streaming，交给播放器确认。
  if (/<(?:[\w-]+:)?(?:MPD|SmoothStreamingMedia)[\s>]/i.test(response.text))
    return "error";
  let textual = false;
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    textual = !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(decoded);
  } catch {
    /* 无法作为 UTF-8 文本解码的容器或密文。 */
  }
  if (textual || /^\s*<\?xml\b/i.test(response.text)) return "failed";
  if (
    /^(?:video|audio)\/(?!.*(?:mpegurl|dash\+xml))/i.test(response.mime) &&
    bytes.length >= 16
  )
    return "ok";
  return "error";
}

async function readProbeHead(
  body: ReadableStream<Uint8Array>,
  limit: number,
  signal: AbortSignal,
) {
  const reader = body.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", cancel);
  const bytes = new Uint8Array(limit);
  let size = 0;
  let ended = false;
  try {
    if (signal.aborted) cancel();
    while (!signal.aborted && size < limit) {
      const next = await reader.read();
      if (next.done) {
        ended = true;
        break;
      }
      const part = next.value.subarray(0, limit - size);
      bytes.set(part, size);
      size += part.length;
    }
    return { bytes: bytes.slice(0, size), ended };
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
}

async function request(
  url: string,
  context: Context,
  range: boolean,
  limit: number,
): Promise<Fetched> {
  if (context.signal.aborted) throw new Error("Probe cancelled");
  const key = `${range ? "range" : "full"}:${limit}:${url}`;
  const cached = context.responses.get(key);
  if (cached) return cached;
  if (context.requests >= CHECK_MAX_REQUESTS)
    throw new Error("Probe request budget exhausted");
  context.requests++;
  const pending = (async () => {
    const deadline = linkedDeadline(context.signal, CHECK_TIMEOUT_MS);
    try {
      const response = await untilAborted(
        context
          .fetch(url, {
            signal: deadline.signal,
            ...(range
              ? { headers: { Range: `bytes=0-${PROBE_BYTES - 1}` } }
              : {}),
          })
          .then((value) => {
            if (deadline.signal.aborted)
              void value.body?.cancel().catch(() => {});
            return value;
          }),
        deadline.signal,
      );
      if (!response || deadline.signal.aborted)
        throw new Error("Probe cancelled or timed out");
      const fetched: Fetched = {
        status: response.status,
        ok: response.ok,
        url: response.url || url,
        mime: response.headers.get("content-type") ?? "",
        text: "",
        bytes: new Uint8Array(),
        complete: false,
      };
      if (!response.ok || !response.body) {
        void response.body?.cancel().catch(() => {});
        return fetched;
      }
      const head = await untilAborted(
        readProbeHead(response.body, limit, deadline.signal),
        deadline.signal,
      );
      if (!head || deadline.signal.aborted)
        throw new Error("Probe body cancelled or timed out");
      fetched.bytes = head.bytes;
      fetched.text = new TextDecoder("utf-8").decode(head.bytes);
      const contentRange = /^bytes\s+\d+-(\d+)\/(\d+)$/i.exec(
        response.headers.get("content-range") ?? "",
      );
      fetched.complete =
        head.ended &&
        (response.status !== 206 ||
          (contentRange
            ? Number(contentRange[1]) + 1 >= Number(contentRange[2])
            : head.bytes.length < PROBE_BYTES));
      return fetched;
    } finally {
      deadline.close();
    }
  })();
  context.responses.set(key, pending);
  return pending;
}
async function requestHead(url: string, context: Context): Promise<Fetched> {
  const head = await request(url, context, true, PROBE_BYTES);
  return head.status === 416 ? request(url, context, false, PROBE_BYTES) : head;
}
async function segment(
  step: Extract<ProbeStep, { kind: "segment" }>,
  base: string,
  context: Context,
): Promise<Attempt> {
  if (step.unsupported) return "error";
  if (step.keyUri) {
    const key = await requestHead(
      normalizeRemoteUrl(step.keyUri, base),
      context,
    );
    const failed = outcome(key);
    if (failed) return failed;
    if (key.bytes.length !== 16 || !key.complete || textFailure(key.text))
      return "error";
  }
  if (step.initUri) {
    const init = await requestHead(
      normalizeRemoteUrl(step.initUri, base),
      context,
    );
    const failed = outcome(init);
    if (failed) return failed;
    const evidence = mediaEvidence(init);
    if (evidence !== "ok") return evidence;
  }
  const head = await requestHead(normalizeRemoteUrl(step.uri, base), context);
  return outcome(head) ?? (step.encrypted ? "error" : mediaEvidence(head));
}
async function followAddress(
  url: string,
  context: Context,
  depth: number,
  ancestors: ReadonlySet<string>,
  found: { languages?: string[] },
): Promise<Attempt> {
  if (
    context.signal.aborted ||
    depth > MAX_PLAYLIST_DEPTH ||
    ancestors.has(url)
  )
    return "error";
  try {
    const head = await requestHead(url, context);
    const failed = outcome(head);
    if (failed) return failed;
    if (!looksLikePlaylist(head.mime, head.text)) return mediaEvidence(head);
    const playlist = head.complete
      ? head
      : await request(head.url, context, false, PLAYLIST_MAX_BYTES);
    const playlistFailure = outcome(playlist);
    if (playlistFailure) return playlistFailure;
    const plan = probePlan(playlist.text, playlist.complete);
    if (!plan.valid) return "failed";
    if (depth === 0)
      found.languages =
        audioLanguages(playlist.text, playlist.complete) ?? undefined;
    if (!plan.steps.length) return "error";
    const visited = new Set([...ancestors, url, playlist.url]);
    let uncertain = !plan.exhaustive;
    for (const step of plan.steps) {
      if (context.signal.aborted) return "error";
      let result: Attempt = "error";
      try {
        result =
          step.kind === "playlist"
            ? await followAddress(
                normalizeRemoteUrl(step.uri, playlist.url),
                context,
                depth + 1,
                visited,
                found,
              )
            : await segment(step, playlist.url, context);
      } catch {
        /* 一条线路未确认时，仍尝试清单内的后备。 */
      }
      if (result === "ok") return "ok";
      if (result === "error") uncertain = true;
    }
    return uncertain ? "error" : "failed";
  } catch {
    return "error";
  }
}
async function attemptStream(
  url: string,
  signal: AbortSignal,
  fetch: ProbeFetch,
  found: { languages?: string[] },
): Promise<Attempt> {
  const deadline = linkedDeadline(signal, CHECK_ATTEMPT_BUDGET_MS);
  try {
    const result = await followAddress(
      normalizeRemoteUrl(url),
      { signal: deadline.signal, fetch, requests: 0, responses: new Map() },
      0,
      new Set(),
      found,
    );
    return deadline.signal.aborted ? "error" : result;
  } catch {
    return "error";
  } finally {
    deadline.close();
  }
}
/** 有界验证媒体证据，不代表已完成解码或 DRM 授权。 */
export async function checkStream(
  url: string,
  signal: AbortSignal,
): Promise<boolean> {
  return (await probeStream(url, signal)).ok;
}
export async function probeStream(
  url: string,
  signal: AbortSignal,
  options: { retryTemporary?: boolean; fetch?: ProbeFetch } = {},
): Promise<StreamCheck> {
  if (signal.aborted) return { ok: false, failureKind: "unknown" };
  const fetch = options.fetch ?? defaultFetch;
  let found: { languages?: string[] } = {};
  let attempt = await attemptStream(url, signal, fetch, found);
  if (
    attempt === "error" &&
    options.retryTemporary !== false &&
    !signal.aborted
  ) {
    await abortableDelay(CHECK_RETRY_DELAY_MS, signal);
    if (signal.aborted) return { ok: false, failureKind: "unknown" };
    found = {};
    attempt = await attemptStream(url, signal, fetch, found);
  }
  if (signal.aborted) return { ok: false, failureKind: "unknown" };
  return attempt === "ok"
    ? { ok: true, ...found }
    : { ok: false, failureKind: attempt === "failed" ? "definite" : "unknown" };
}
