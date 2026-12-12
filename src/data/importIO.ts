import { t } from "../i18n/core";
import { fetch as expoFetch } from "expo/fetch";
import { File } from "expo-file-system";
import { normalizeRemoteUrl } from "../domain/url";
import { linkedDeadline } from "../lib/abort";
import { M3U_LIMITS, MAX_MIB } from "../domain/m3u";
import { decodePlaylistBytes, TextEncodingError } from "../domain/textEncoding";
export const MAX_IMPORT_BYTES = M3U_LIMITS.maxBytes;
export class ImportIOError extends Error {}
export async function readBoundedStream(
  stream: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  maxBytes = MAX_IMPORT_BYTES,
): Promise<string> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", cancel);
  try {
    while (true) {
      if (signal.aborted) throw new ImportIOError(t("playlist.read.cancelled"));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const result = await Promise.race([
        reader.read(),
        new Promise<never>((_unused, reject) => {
          timer = setTimeout(
            () => reject(new ImportIOError(t("playlist.read.timeout"))),
            15000,
          );
        }),
      ]).finally(() => clearTimeout(timer));
      if (signal.aborted) throw new ImportIOError(t("playlist.read.cancelled"));
      if (result.done) break;
      size += result.value.byteLength;
      if (size > maxBytes)
        throw new ImportIOError(
          t("playlist.read.playlistTooLarge", { maxMiB: MAX_MIB }),
        );
      chunks.push(result.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      return decodePlaylistBytes(bytes).text;
    } catch (error) {
      throw new ImportIOError(
        error instanceof TextEncodingError
          ? error.message
          : t("playlist.read.encoding"),
      );
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
export async function downloadPlaylist(
  input: string,
  signal: AbortSignal,
  allowed: boolean,
): Promise<{ text: string; url: string }> {
  if (!allowed) throw new ImportIOError(t("playlist.read.networkPermission"));
  const url = normalizeRemoteUrl(input);
  const deadline = linkedDeadline(signal, 60000);
  const connect = setTimeout(deadline.abort, 10000);
  try {
    const response = await expoFetch(url, {
      signal: deadline.signal,
      headers: { Accept: "application/x-mpegURL, audio/x-mpegurl, text/plain" },
    });
    clearTimeout(connect);
    if (!response.ok)
      throw new ImportIOError(
        response.status === 401 || response.status === 403
          ? t("playlist.read.forbidden")
          : response.status === 404 || response.status === 410
            ? t("playlist.read.notFound")
            : t("playlist.read.server", {
                statusCode: response.status,
              }),
      );
    if (Number(response.headers.get("content-length")) > MAX_IMPORT_BYTES)
      throw new ImportIOError(
        t("playlist.read.sizeLimit", { maxMiB: MAX_MIB }),
      );
    if (!response.body)
      throw new ImportIOError(t("playlist.read.emptyResponse"));
    const finalUrl = normalizeRemoteUrl(response.url || url);
    return {
      text: await readBoundedStream(response.body, deadline.signal),
      url: finalUrl,
    };
  } catch (error) {
    if (error instanceof ImportIOError) throw error;
    throw new ImportIOError(
      signal.aborted
        ? t("playlist.read.cancelled")
        : deadline.signal.aborted
          ? t("playlist.read.connectionTimeout")
          : t("playlist.read.incomplete"),
    );
  } finally {
    clearTimeout(connect);
    deadline.close();
  }
}
export async function readPickedFile(
  uri: string,
  signal: AbortSignal,
): Promise<string> {
  const file = new File(uri);
  try {
    if (!file.exists) throw new ImportIOError(t("playlist.read.inaccessible"));
    if (file.size > MAX_IMPORT_BYTES)
      throw new ImportIOError(
        t("playlist.read.fileTooLarge", { maxMiB: MAX_MIB }),
      );
    return await readBoundedStream(file.readableStream(), signal);
  } finally {
    try {
      if (file.exists) file.delete();
    } catch {
      /* 缓存清理可能失败；绝不能删除文件提供方的原始文件。 */
    }
  }
}
