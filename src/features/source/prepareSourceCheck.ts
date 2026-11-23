import type { Repository } from "../../data/channelRepository";
import { RepositoryError } from "../../data/sql";
import { parseM3U } from "../../domain/m3u";
import type { Channel, Source } from "../../domain/types";

type CheckRepository = Pick<
  Repository,
  | "getSource"
  | "beginRefresh"
  | "cancelRefresh"
  | "refreshSource"
  | "listChannels"
>;

export class SourceCheckPreparationError extends Error {
  constructor(
    public readonly cause: unknown,
    public readonly refreshed: boolean,
    public readonly revision?: number,
  ) {
    super("Source check preparation failed");
  }
}

/** Refresh URL sources before reading targets. Local imports are snapshots, not live files. */
export async function prepareSourceCheck(
  repository: CheckRepository,
  sourceId: string,
  options: {
    signal: AbortSignal;
    isAllowed: () => boolean;
    download: (
      url: string,
      signal: AbortSignal,
    ) => Promise<{ text: string; url: string }>;
    onPhase: (phase: "refreshing" | "saving" | "checking") => void;
    /** Called after a successful commit, even if cancellation arrived during SQLite work. */
    onRefreshed: (source: Source) => void | Promise<void>;
  },
): Promise<{ source: Source; targets: Channel[]; refreshed: boolean } | null> {
  let refreshed = false;
  let revision: number | undefined;
  let refreshPending = false;
  let commitStarted = false;
  const allowed = () => !options.signal.aborted && options.isAllowed();
  const cancel = () => {
    if (refreshPending && !commitStarted) {
      repository.cancelRefresh(sourceId);
      refreshPending = false;
    }
  };
  options.signal.addEventListener("abort", cancel);
  try {
    if (!allowed()) return null;
    let source = await repository.getSource(sourceId);
    if (!allowed()) return null;
    if (!source || !source.enabled) throw new RepositoryError("source_missing");
    if (source.kind === "url") {
      options.onPhase("refreshing");
      const token = await repository.beginRefresh(sourceId);
      revision = token.revision;
      refreshPending = true;
      if (!allowed()) {
        cancel();
        return null;
      }
      // Do not download a stale URL from the card while committing against a newer revision.
      const latest = await repository.getSource(sourceId);
      if (!allowed()) return null;
      if (!latest || !latest.enabled)
        throw new RepositoryError("source_missing");
      if (latest.revision !== token.revision || latest.kind !== "url")
        throw new RepositoryError("stale_refresh");
      const downloaded = await options.download(
        latest.location,
        options.signal,
      );
      if (!allowed()) return null;
      const preview = await parseM3U(downloaded.text, {
        baseUrl: downloaded.url,
        signal: options.signal,
      });
      if (!allowed()) return null;
      options.onPhase("saving");
      commitStarted = true;
      // Once SQLite starts, await its transaction. Cancellation prevents probes but
      // must not claim that a committed playlist was rolled back.
      source = await repository.refreshSource(
        sourceId,
        token.revision,
        preview,
        {
          generation: token.generation,
        },
      );
      refreshPending = false;
      refreshed = true;
      await options.onRefreshed(source);
      if (!allowed()) return null;
    }
    options.onPhase("checking");
    const targets = await repository.listChannels({
      sourceId,
      includeVariants: true,
      includeHidden: true,
    });
    return allowed() ? { source, targets, refreshed } : null;
  } catch (cause) {
    if (!allowed()) return null;
    throw new SourceCheckPreparationError(cause, refreshed, revision);
  } finally {
    options.signal.removeEventListener("abort", cancel);
    // No later callback can submit this token after the function settles. Invalidate
    // only a cancelled read, not a completed/stale transaction or a newer refresh.
    if (options.signal.aborted) cancel();
  }
}
