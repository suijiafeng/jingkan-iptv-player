import { RepositoryError, type Repository } from "../../data/repository";
import type { ImportPreview, Source } from "../../domain/types";
import {
  sourceDraftChannels,
  refreshDraftVisibility,
  type SourceDraftChannel,
} from "./sourceChannelSelection";
import type {
  SourceDraftStoredCheck,
  SourceDraftUrlResult,
} from "./sourceDraftCheck";
type Preview = { playlist: ImportPreview; location: string; content?: string };
export type Selection = {
  channels: SourceDraftChannel[];
  originalChannels: SourceDraftChannel[];
  originalChecks: SourceDraftStoredCheck[];
  knownM3uGroupKeys: ReadonlySet<string>;
  originalHidden: ReadonlySet<string>;
  hidden: ReadonlySet<string>;
  preview?: Preview;
};

export async function readSourceSelection(
  repo: Repository,
  source: Pick<Source, "id" | "revision">,
): Promise<Selection> {
  const snapshot = await repo.getSourceDraftSnapshot(source.id);

  if (snapshot.source.revision !== source.revision)
    throw new RepositoryError("stale_refresh");
  const channels = sourceDraftChannels(source.id, snapshot.channels);
  const stored = snapshot.channels.flatMap((row) =>
    row.checkedAt !== null
      ? [
          {
            streamUrl: row.streamUrl,
            checkStatus: row.checkStatus,
            checkedAt: row.checkedAt,
            failureKind: row.checkFailureKind,
          },
        ]
      : [],
  );
  const hidden = new Set(snapshot.hiddenGroupKeys);

  return {
    channels,
    originalChannels: channels,
    originalChecks: stored,
    knownM3uGroupKeys: new Set(
      snapshot.knownM3uGroupKeys ?? [
        ...channels.map((row) => row.groupKey),
        ...snapshot.hiddenGroupKeys,
      ],
    ),
    originalHidden: hidden,
    hidden,
  };
}
export const draftWithPreview = (
  source: Source,
  draft: Selection,
  preview: Preview,
): Selection => {
  const rows = sourceDraftChannels(
    source.id,
    preview.playlist.channels,
    draft.knownM3uGroupKeys,
  );
  return {
    ...draft,
    channels: rows,
    hidden: refreshDraftVisibility(draft.channels, rows, draft.hidden),
    preview,
  };
};
export async function writeSourceSelection(
  repo: Repository,
  source: Source,
  name: string,
  draft: Selection,
  observations: Iterable<SourceDraftUrlResult>,
  enabled?: boolean,
) {
  const { preview } = draft;
  let checkResults = [...observations];
  if (preview && checkResults.length) {
    const draftUrls = new Set(
      draft.channels.flatMap((row) =>
        row.variants.map((route) => route.streamUrl),
      ),
    );
    checkResults = checkResults.filter((result) =>
      draftUrls.has(result.streamUrl),
    );
  }
  const options = {
    name: name.trim(),
    hiddenGroupKeys: [...draft.hidden],
    originalGroupKeys: [
      ...new Set([
        ...draft.originalChannels.map((row) => row.groupKey),
        ...draft.channels.map((row) => row.groupKey),
      ]),
    ],
    checkResults,
  };
  let saved: Source;
  if (preview) {
    saved = await repo.refreshSource(
      source.id,
      source.revision,
      preview.playlist,
      {
        ...options,
        enabled,
        location: preview.location,
        content: preview.content,
      },
    );
  } else {
    saved = await repo.saveSourceEdit(source.id, {
      ...options,
      expectedRevision: source.revision,
    });
  }

  return saved;
}
export function playlistChanges(
  previous: readonly SourceDraftChannel[],
  next: readonly SourceDraftChannel[],
) {
  const oldKeys = new Set(previous.map((row) => row.groupKey));
  const newKeys = new Set(next.map((row) => row.groupKey));
  const added = new Set([...newKeys].filter((key) => !oldKeys.has(key)));
  return {
    added,
    removed: oldKeys.size + added.size - newKeys.size,
    before: oldKeys.size,
    after: newKeys.size,
  };
}
export type PlaylistChanges = ReturnType<typeof playlistChanges>;
