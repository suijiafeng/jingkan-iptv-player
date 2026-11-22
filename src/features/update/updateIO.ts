import { fetch as expoFetch } from "expo/fetch";
import { linkedDeadline, untilAborted } from "../../lib/abort";
import { AppUpdateError, updateHttpsUrl } from "./updateManifest";

const MAX_BYTES = 128 * 1024;

export async function fetchUpdateManifest(
  endpoint: string,
  signal: AbortSignal,
): Promise<unknown> {
  if (!endpoint.trim()) throw new AppUpdateError("not_configured");
  const url = updateHttpsUrl(endpoint);
  const deadline = linkedDeadline(signal, 20_000);
  try {
    const response = await expoFetch(url, {
      signal: deadline.signal,
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
    });
    if (response.status === 404) throw new AppUpdateError("not_published");
    if (!response.ok) throw new AppUpdateError("server");
    updateHttpsUrl(response.url || url);
    if (
      Number(response.headers.get("content-length")) > MAX_BYTES ||
      !response.body
    )
      throw new AppUpdateError("manifest");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const next = await untilAborted(reader.read(), deadline.signal);
        if (!next) throw new AppUpdateError("timeout");
        if (next.done) break;
        size += next.value.byteLength;
        if (size > MAX_BYTES) throw new AppUpdateError("manifest");
        chunks.push(next.value);
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    try {
      return JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      );
    } catch {
      throw new AppUpdateError("manifest");
    }
  } catch (error) {
    if (signal.aborted) throw new AppUpdateError("cancelled");
    if (deadline.signal.aborted) throw new AppUpdateError("timeout");
    if (error instanceof AppUpdateError) throw error;
    throw new AppUpdateError("network");
  } finally {
    deadline.close();
  }
}
