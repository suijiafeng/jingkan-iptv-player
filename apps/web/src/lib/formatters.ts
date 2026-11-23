/**
 * Formats media playback duration or position in seconds into `MM:SS` or `H:MM:SS`.
 */
export function formatMediaClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00';
  }

  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}

/**
 * Formats a byte length into a human-readable KiB or MiB string.
 */
export function formatByteSize(byteLength: number): string {
  if (byteLength >= 1024 * 1024) {
    return `${(byteLength / (1024 * 1024)).toFixed(2)} MiB`;
  }
  return `${(byteLength / 1024).toFixed(1)} KiB`;
}

/**
 * Triggers a client-side JSON file download without leaving dangling DOM nodes or object URLs.
 */
export function downloadJsonFile(fileName: string, data: unknown): void {
  const serializedJson = JSON.stringify(data, null, 2);
  const blob = new Blob([serializedJson], { type: 'application/json' });
  const objectUrl = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(objectUrl);
}
