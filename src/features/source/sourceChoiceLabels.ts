import type { Source } from "../../domain/types";

/** Keep each configuration selectable when different sources share a display name. */
export function sourceChoiceLabels(
  sources: readonly Source[],
): Map<string, string> {
  const byName = new Map<string, Source[]>();
  for (const source of sources) {
    const group = byName.get(source.name) ?? [];
    group.push(source);
    byName.set(source.name, group);
  }
  const labels = new Map<string, string>();
  for (const [name, group] of byName) {
    group.sort(
      (left, right) =>
        left.createdAt - right.createdAt || left.id.localeCompare(right.id),
    );
    group.forEach((source, index) =>
      labels.set(
        source.id,
        group.length === 1 ? name : `${name} · ${index + 1}`,
      ),
    );
  }
  return labels;
}
