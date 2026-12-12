import { formatNumber, t } from "../../i18n/core";

function mebibytes(bytes: number): string {
  return formatNumber(bytes / (1024 * 1024), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

export function formatUpdateSize(bytes: number): string {
  return t("update.packageSize", { size: mebibytes(bytes) });
}

export function formatDownloadProgress(
  percent: number,
  downloaded: number,
  total: number,
): string {
  const percentage = formatNumber(percent / 100, { style: "percent" });
  return `${percentage} · ${mebibytes(downloaded)} / ${formatUpdateSize(total)}`;
}
