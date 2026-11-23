import { normalizeLanguages } from "../../domain/channelFacets";

export type ProbeStep =
  | { kind: "playlist"; uri: string }
  | {
      kind: "segment";
      uri: string;
      initUri?: string;
      keyUri?: string;
      encrypted?: boolean;
      unsupported?: boolean;
    };

export interface ProbePlan {
  steps: ProbeStep[];
  exhaustive: boolean;
  valid: boolean;
}

function playlistLines(text: string, complete: boolean): string[] {
  const body = complete ? text : text.slice(0, text.lastIndexOf("\n") + 1);
  return body
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim());
}

function attribute(line: string, name: string): string | undefined {
  return new RegExp(`(?:^|[:,])${name}=(?:"([^"\\r\\n]*)"|([^,\\r\\n]*))`)
    .exec(line)
    ?.slice(1)
    .find((value) => value !== undefined);
}

/** 有界收集变体或分片，保留每个分片自己的初始化/密钥依赖。 */
export function probePlan(
  text: string,
  complete: boolean,
  limit = 3,
): ProbePlan {
  const lines = playlistLines(text, complete);
  if (lines.find(Boolean) !== "#EXTM3U")
    return { steps: [], exhaustive: false, valid: false };
  const master = lines.some((line) => line.startsWith("#EXT-X-STREAM-INF:"));
  const steps: ProbeStep[] = [];
  let exhaustive = complete;
  let expectingVariant = false;
  let expectingSegment = false;
  let initUri: string | undefined;
  let keyUri: string | undefined;
  let encrypted = false;
  let unsupported = false;
  let mapUnsupported = false;
  let byteRange = false;
  for (const line of lines) {
    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      if (expectingVariant) exhaustive = false;
      expectingVariant = true;
    } else if (!master && line.startsWith("#EXT-X-MAP:")) {
      initUri = attribute(line, "URI");
      mapUnsupported = !initUri || attribute(line, "BYTERANGE") !== undefined;
    } else if (!master && line.startsWith("#EXT-X-KEY:")) {
      const method = attribute(line, "METHOD");
      keyUri = method === "AES-128" ? attribute(line, "URI") : undefined;
      encrypted = method === "AES-128";
      unsupported =
        method !== "NONE" &&
        (method !== "AES-128" ||
          !keyUri ||
          ![undefined, "identity"].includes(attribute(line, "KEYFORMAT")));
    } else if (!master && line.startsWith("#EXTINF:")) {
      if (expectingSegment) exhaustive = false;
      expectingSegment = true;
    } else if (!master && line.startsWith("#EXT-X-BYTERANGE:")) {
      byteRange = true;
    } else if (line && !line.startsWith("#")) {
      if (master && expectingVariant) {
        steps.push({ kind: "playlist", uri: line });
        expectingVariant = false;
      } else if (!master && expectingSegment) {
        steps.push({
          kind: "segment",
          uri: line,
          ...(initUri ? { initUri } : {}),
          ...(keyUri ? { keyUri } : {}),
          ...(encrypted ? { encrypted: true } : {}),
          ...(unsupported || mapUnsupported || byteRange
            ? { unsupported: true }
            : {}),
        });
        expectingSegment = false;
        byteRange = false;
      } else exhaustive = false;
    }
  }
  if (expectingVariant || expectingSegment) exhaustive = false;
  return {
    steps: steps.slice(0, limit),
    exhaustive: exhaustive && steps.length <= limit,
    valid: true,
  };
}

/** 响应声明为 HLS，或其正文开头像 HLS 列表时返回 true。 */
export function looksLikePlaylist(mime: string, head: string): boolean {
  if (mime.toLowerCase().includes("mpegurl")) return true;
  return /^#EXTM3U/i.test(head.replace(/^﻿/, "").trimStart());
}

/** 可用性检测下一步要访问的地址：主清单的第一个变体，或媒体清单的第一个媒体分片。如果正文达到读取上限而被截断，丢弃末尾不完整的一行；没有可用地址时返回 null，例如直播窗口为空或文本无法解析。 */
export function nextProbeStep(
  text: string,
  complete: boolean,
): ProbeStep | null {
  return probePlan(text, complete, 1).steps[0] ?? null;
}

/**
 * 从主列表的 #EXT-X-MEDIA:TYPE=AUDIO 条目读取声明的音轨语言，
 * 并转为基础代码，例如 "zh-CN" → "zh"。只采用媒体流明确声明的信息，
 * 不读取名称或 URL。文本不是主列表时返回 null，因此媒体列表或分片
 * 不提供任何语言信息。
 */
export function audioLanguages(
  text: string,
  complete: boolean,
): string[] | null {
  const body = complete ? text : text.slice(0, text.lastIndexOf("\n") + 1);
  const lines = body.split(/\r?\n/).map((line) => line.trim());
  if (!lines.some((line) => line.startsWith("#EXT-X-STREAM-INF"))) return null;
  const found = new Set<string>();
  for (const line of lines) {
    if (!line.startsWith("#EXT-X-MEDIA:")) continue;
    if (!/(?:^|[:,])TYPE=AUDIO(?:,|$)/.test(line)) continue;
    const declared = /(?:^|[:,])LANGUAGE="([^"]*)"/.exec(line)?.[1];
    for (const code of normalizeLanguages(declared))
      found.add(code.split("-")[0]);
  }
  return [...found];
}
