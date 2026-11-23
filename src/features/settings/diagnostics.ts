import { NativeModules, Platform } from "react-native";
import { StorageAccessFramework, deleteAsync } from "expo-file-system/legacy";

type DiagnosticsModule = {
  record(event: string, attempt: string, detail: string): void;
  clear(): Promise<boolean>;
  readReport(): Promise<string>;
  exportReport(tv: boolean): Promise<"saved" | "shared" | "chooseDirectory">;
};

const diagnostics =
  Platform.OS === "android"
    ? (NativeModules.JingkanDiagnostics as DiagnosticsModule | undefined)
    : undefined;

export const hasDiagnostics = diagnostics !== undefined && diagnostics !== null;

/** Supply structured codes and local row IDs only. Never pass a URL or error message. */
export function logDiagnostic(event: string, attempt = "", detail = "") {
  try {
    diagnostics?.record(event, attempt, detail);
  } catch {
    // Logging failures must not affect playback.
  }
}

export async function clearDiagnostics() {
  if (!diagnostics) throw new Error("Diagnostics unavailable");
  await diagnostics.clear();
}

export async function exportDiagnostics(
  tv: boolean,
): Promise<"saved" | "shared" | "cancelled"> {
  if (!diagnostics) throw new Error("Diagnostics unavailable");
  const result = await diagnostics.exportReport(tv);
  if (result !== "chooseDirectory") return result;
  const permission =
    await StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!permission.granted) return "cancelled";
  const report = await diagnostics.readReport();
  const uri = await StorageAccessFramework.createFileAsync(
    permission.directoryUri,
    `jingkan-diagnostics-${Date.now()}.txt`,
    "text/plain",
  );
  try {
    await StorageAccessFramework.writeAsStringAsync(uri, report);
  } catch (error) {
    await deleteAsync(uri, { idempotent: true }).catch(() => {});
    throw error;
  }
  return "saved";
}
