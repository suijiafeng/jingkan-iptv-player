import { File, FileMode } from "expo-file-system";
import { t } from "../i18n/core";
import {
  BACKUP_STREAM_MAGIC,
  BackupError,
  MAX_BACKUP_BYTES,
  MAX_BACKUP_LINE_LENGTH,
  parseBackup,
  parseBackupStreamHeader,
  type BackupInput,
} from "./backup";

const READ_CHUNK_BYTES = 256 * 1024;

async function* backupLines(file: File): AsyncGenerator<string> {
  const handle = file.open(FileMode.ReadOnly);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let pending = "";
  try {
    for (;;) {
      const bytes = await handle.readBytes(READ_CHUNK_BYTES);
      if (!bytes.length) break;
      pending += decoder.decode(bytes, { stream: true });
      let start = 0;
      let end = pending.indexOf("\n");
      while (end !== -1) {
        if (end - start > MAX_BACKUP_LINE_LENGTH) throw new BackupError();
        yield pending.slice(start, end);
        start = end + 1;
        end = pending.indexOf("\n", start);
      }
      pending = pending.slice(start);
      if (pending.length > MAX_BACKUP_LINE_LENGTH) throw new BackupError();
    }
    pending += decoder.decode();
    if (pending) yield pending;
  } finally {
    handle.close();
  }
}

export async function inspectBackupFile(file: File): Promise<{
  input: BackupInput;
  sources: number;
  favorites: number;
}> {
  if (!file.exists) throw new BackupError(t("backup.fileError"));
  const magic = new TextEncoder().encode(BACKUP_STREAM_MAGIC + "\n");
  const handle = file.open(FileMode.ReadOnly);
  let prefix: Uint8Array;
  try {
    prefix = await handle.readBytes(magic.length);
  } finally {
    handle.close();
  }
  if (
    prefix.length === magic.length &&
    magic.every((byte, index) => prefix[index] === byte)
  ) {
    const lines = backupLines(file);
    try {
      await lines.next();
      const header = await lines.next();
      const { counts } = parseBackupStreamHeader(
        header.done ? undefined : header.value,
      );
      return {
        input: backupLines(file),
        sources: counts.sources,
        favorites: counts.favorites,
      };
    } finally {
      await lines.return(undefined);
    }
  }
  if (file.size > MAX_BACKUP_BYTES)
    throw new BackupError(t("backup.fileError"));
  const text = new TextDecoder("utf-8", { fatal: true }).decode(
    await file.bytes(),
  );
  const backup = parseBackup(text);
  return {
    input: text,
    sources: backup.sources.length,
    favorites: backup.favorites.length,
  };
}

export async function writeBackupFile(
  file: File,
  write: (emit: (chunk: string) => Promise<void>) => Promise<void>,
) {
  const handle = file.open(FileMode.WriteOnly);
  const encoder = new TextEncoder();
  try {
    await write((chunk) => handle.writeBytes(encoder.encode(chunk)));
  } finally {
    handle.close();
  }
}
