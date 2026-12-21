import { NativeEventEmitter, NativeModules } from "react-native";

export interface TvTransferSession {
  url: string;
  host: string;
  port: number;
  token: string;
}

export type TvTransferPayload =
  | { kind: "url"; name: string; url: string }
  | { kind: "file"; name: string; fileName: string; content: string };

export type TvTransferResult =
  "added" | "duplicate" | "cancelled" | "invalid" | "failed";

interface NativeTvTransferModule {
  start: () => Promise<TvTransferSession>;
  stop: (token: string) => Promise<void>;
  finish: (token: string, result: TvTransferResult) => Promise<void>;
  addListener: (eventName: string) => void;
  removeListeners: (count: number) => void;
}

function getModule(): NativeTvTransferModule | null {
  const mod = NativeModules.TvTransfer as NativeTvTransferModule | undefined;
  return mod &&
    typeof mod.start === "function" &&
    typeof mod.stop === "function" &&
    typeof mod.finish === "function"
    ? mod
    : null;
}

export function isTvTransferSupported(): boolean {
  return getModule() !== null;
}

export async function startTvTransferServer(): Promise<TvTransferSession> {
  const mod = getModule();
  if (!mod)
    throw new Error("当前安装包未包含扫码传源模块，请更新电视版或手动输入。");
  return mod.start();
}

export async function stopTvTransferServer(token: string): Promise<void> {
  const mod = getModule();
  if (!mod) return;
  await mod.stop(token);
}

export async function finishTvTransfer(
  token: string,
  result: TvTransferResult,
) {
  const mod = getModule();
  if (!mod) return;
  await mod.finish(token, result);
}

export function subscribeTvTransfer(
  token: string,
  onReceive: (payload: TvTransferPayload) => void,
): () => void {
  const mod = getModule();
  if (!mod) return () => undefined;
  const emitter = new NativeEventEmitter(mod);
  const sub = emitter.addListener("TvTransferReceived", (event) => {
    const raw = event as Record<string, unknown>;
    if (raw?.token !== token) return;
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (raw.kind === "url" && typeof raw.url === "string" && raw.url.trim()) {
      onReceive({ kind: "url", name, url: raw.url.trim() });
    } else if (
      raw.kind === "file" &&
      typeof raw.content === "string" &&
      raw.content.length > 0
    ) {
      onReceive({
        kind: "file",
        name,
        fileName:
          typeof raw.fileName === "string" && raw.fileName.trim()
            ? raw.fileName.trim()
            : "playlist.m3u",
        content: raw.content,
      });
    }
  });
  return () => sub.remove();
}
