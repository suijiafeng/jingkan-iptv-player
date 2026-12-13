import {
  readSourceSelection,
  writeSourceSelection,
  draftWithPreview,
  playlistChanges,
  type PlaylistChanges,
  type Selection,
} from "./sourceSelectionDraft";
import type { MessageKey } from "../../i18n/zhHans";
import { normalizeRemoteUrl, UrlValidationError } from "../../domain/url";
import { subscriptionUrlKey } from "../../domain/sourceSubscriptions";
import { t } from "../../i18n/core";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { AppState } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as Network from "expo-network";
import { RepositoryError, type Repository } from "../../data/repository";
import {
  downloadPlaylist,
  ImportIOError,
  readPickedFile,
} from "../../data/importIO";
import { M3UParseError, parseM3U } from "../../domain/m3u";
import type { Channel, Source } from "../../domain/types";
import { untilAborted } from "../../lib/abort";
import { confirm } from "../common/confirm";
import { isOffline, mightUseMobileData } from "../player/playbackController";
import {
  filterSourceChannelChoices,
  sameSourceChannelSelection,
  setSourceChannelVisibility,
  type SourceDraftChannel,
} from "./sourceChannelSelection";
import {
  CHECK_CONCURRENCY,
  UNMETERED_CHECK_CONCURRENCY,
  checkSourceDraft,
  sourceDraftStatuses,
  SourceDraftCheckCache,
  type SourceDraftStoredCheck,
  type SourceDraftStatus,
  type SourceDraftUrlResult,
} from "./sourceDraftCheck";

type Phase = "reading" | "refreshing" | "checking";
type Progress = { done: number; total: number };

type Task = {
  controller: AbortController;
  phase: Phase;
  network: boolean;
  epoch: number | undefined;
  progress?: Progress;
  flush?: () => void;
};

type Observations = Map<string, SourceDraftUrlResult>;

const EMPTY_CHANNELS: SourceDraftChannel[] = [];
const EMPTY_HIDDEN: ReadonlySet<string> = new Set();

export interface SourceEditDeps {
  playing?: Channel | null;
  onRenamed?: (source: Source, name: string) => void;
  mounted: MutableRefObject<boolean>;
  remoteRef: MutableRefObject<boolean>;
  permissionEpoch?: MutableRefObject<number>;
  guardRemote: (signal?: AbortSignal) => Promise<boolean>;
  checkNetwork: (signal?: AbortSignal) => Promise<boolean>;
  reconcilePlayingSources: () => Promise<void>;
  reportPlaybackError: () => void;
  confirmDiscard?: () => Promise<boolean>;
  confirmSaveWhileChecking?: (
    title: MessageKey,
    message: MessageKey,
    action: MessageKey,
    cancel: MessageKey,
  ) => Promise<boolean>;
}

/** 节目单、频道选择和检测结果均随编辑页保存。 */
export function useSourceEdit({
  repo,
  source,
  close,
  changed,
  deps,
  onSaved,
  detailsOnly = false,
  enabled = source.enabled,
}: {
  repo: Repository;
  source: Source;
  close: () => void;
  changed: () => void;
  deps: SourceEditDeps;
  /** 提供回调时，替换订阅地址只读取节目单，成功后直接提交。 */
  onSaved?: (source: Source, changes?: PlaylistChanges) => void;
  detailsOnly?: boolean;
  enabled?: boolean;
}) {
  const [name, setName] = useState(source.name);
  const [url, setUrl] = useState(source.kind === "url" ? source.location : "");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [channelsLoading, setChannelsLoading] = useState(!detailsOnly);
  const [channelsError, setChannelsError] = useState("");
  const [channelsRetryable, setChannelsRetryable] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [phase, setPhase] = useState<Phase | null>(null);
  const [committing, setCommitting] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [channelStatus, setChannelStatus] = useState<
    ReadonlyMap<string, SourceDraftStatus>
  >(new Map());
  const alive = useRef(true);
  const loadGeneration = useRef({ value: 0 });
  const taskRef = useRef<Task | null>(null);
  const saving = useRef(false);
  const confirming = useRef(false);
  const cache = useRef(new SourceDraftCheckCache());
  const observations = useRef<Observations>(new Map());
  const [hasResults, setHasResults] = useState(false);
  const latestDeps = useRef(deps);

  useEffect(() => {
    latestDeps.current = deps;
    const task = taskRef.current;
    if (task?.network && task.epoch !== deps.permissionEpoch?.current)
      task.controller.abort();
  });

  useEffect(() => {
    alive.current = true;
    const generation = loadGeneration.current;
    const subscription = AppState.addEventListener("change", (state) => {
      const task = taskRef.current;
      if (state !== "active" && task?.network) task.controller.abort();
    });
    return () => {
      alive.current = false;
      generation.value++;
      taskRef.current?.controller.abort();
      taskRef.current = null;
      subscription.remove();
    };
  }, [repo, source.id]);

  const loadChannels = useCallback(async () => {
    const generation = ++loadGeneration.current.value;
    const current = () =>
      alive.current && generation === loadGeneration.current.value;
    setChannelsLoading(true);
    setChannelsError("");
    setChannelsRetryable(true);
    try {
      const draft = await readSourceSelection(repo, {
        id: source.id,
        revision: source.revision,
      });
      if (!current()) return;
      setChannelStatus(
        sourceDraftStatuses(draft.channels, draft.originalChecks),
      );
      setSelection(draft);
    } catch (failure) {
      if (!current()) return;
      const stale =
        failure instanceof RepositoryError && failure.code === "stale_refresh";
      setChannelsRetryable(!stale);
      setChannelsError(
        stale ? t("playlist.edit.stale") : t("playlist.selection.loadFailed"),
      );
    } finally {
      if (current()) setChannelsLoading(false);
    }
  }, [repo, source.id, source.revision]);

  useEffect(() => {
    if (detailsOnly) return;
    const timer = setTimeout(() => void loadChannels(), 0);
    return () => clearTimeout(timer);
  }, [loadChannels, detailsOnly]);

  const channels = selection?.channels ?? EMPTY_CHANNELS;
  const hiddenGroupKeys = selection?.hidden ?? EMPTY_HIDDEN;
  const filteredChannels = useMemo(
    () => filterSourceChannelChoices(channels, query),
    [channels, query],
  );
  const selectedCount = useMemo(
    () => channels.filter((row) => !hiddenGroupKeys.has(row.groupKey)).length,
    [channels, hiddenGroupKeys],
  );

  const needsLinkUpdate =
    source.kind === "url" &&
    url.trim() !== (selection?.preview?.location ?? source.location);
  const enabledChanged = detailsOnly && enabled !== source.enabled;
  const dirty =
    enabledChanged ||
    name.trim() !== source.name ||
    needsLinkUpdate ||
    !!selection?.preview ||
    hasResults ||
    (!!selection &&
      !sameSourceChannelSelection(selection.hidden, selection.originalHidden));
  const busy = committing || phase !== null;

  const changeVisible = useCallback(
    (keys: string[], visible: boolean) => {
      if (busy || taskRef.current || saving.current || confirming.current)
        return;
      setSelection(
        (previous) =>
          previous && {
            ...previous,
            hidden: setSourceChannelVisibility(previous.hidden, keys, visible),
          },
      );
    },
    [busy],
  );
  const toggleChannel = useCallback(
    (groupKey: string) => {
      if (busy || taskRef.current || saving.current || confirming.current)
        return;
      setSelection(
        (previous) =>
          previous && {
            ...previous,
            hidden: setSourceChannelVisibility(
              previous.hidden,
              [groupKey],
              previous.hidden.has(groupKey),
            ),
          },
      );
    },
    [busy],
  );

  const stopTask = () => {
    const task = taskRef.current;
    if (!task || saving.current) return;
    task.flush?.();
    task.controller.abort();
    taskRef.current = null;
    if (onSaved && (task.phase === "refreshing" || task.phase === "reading"))
      setNotice(
        t(detailsOnly ? "playlist.edit.readStopped" : "source.refreshStopped"),
      );
    if (task.phase === "checking") {
      setNotice(
        task.progress
          ? t("playlist.check.stoppedProgress", {
              completed: task.progress.done,
              count: task.progress.total,
            })
          : t("playlist.check.stopped"),
      );
    }
    setPhase(null);
    setProgress(null);
  };

  const confirmLeave = async () => {
    if (saving.current || confirming.current) return false;
    if (!taskRef.current && !dirty && !observations.current.size)
      return alive.current;
    confirming.current = true;
    try {
      const allowed = await (deps.confirmDiscard?.() ??
        confirm(
          t("playlist.edit.discardTitle"),
          t("playlist.edit.discardChanges"),
          t("playlist.edit.discard"),
        ));
      if (!alive.current || !allowed) return false;
      stopTask();
      return true;
    } finally {
      confirming.current = false;
    }
  };

  const beginTask = (nextPhase: Phase) => {
    if (
      taskRef.current ||
      saving.current ||
      confirming.current ||
      (!selection && !detailsOnly) ||
      channelsLoading ||
      channelsError
    )
      return;
    const network = nextPhase !== "reading";
    if (network && AppState.currentState !== "active") return;
    const task: Task = {
      controller: new AbortController(),
      phase: nextPhase,
      network,
      epoch: deps.permissionEpoch?.current,
    };
    taskRef.current = task;
    setError("");
    setNotice("");
    setPhase(nextPhase);
    return task;
  };

  const currentTask = (task: Task) =>
    alive.current &&
    taskRef.current === task &&
    !task.controller.signal.aborted &&
    (!task.network ||
      task.epoch === latestDeps.current.permissionEpoch?.current);

  const finishTask = (task: Task) => {
    if (taskRef.current !== task) return;
    task.flush?.();
    taskRef.current = null;
    if (alive.current) {
      setPhase(null);
      setProgress(null);
    }
  };

  const readStored = (rows: SourceDraftChannel[]) =>
    repo.getCheckResults(
      rows.flatMap((row) => row.variants.map((variant) => variant.streamUrl)),
    );

  const showDraftStatuses = (
    rows: SourceDraftChannel[],
    stored: SourceDraftStoredCheck[],
  ) =>
    sourceDraftStatuses(
      rows,
      stored,
      Date.now(),
      observations.current.values(),
    );

  const keepObservationsFor = (rows: readonly SourceDraftChannel[]) => {
    const urls = new Set(
      rows.flatMap((row) => row.variants.map((route) => route.streamUrl)),
    );
    for (const key of observations.current.keys()) {
      if (!urls.has(key)) observations.current.delete(key);
    }
    setHasResults(observations.current.size > 0);
  };

  const chooseFile = async () => {
    const task = beginTask("reading");
    if (!task) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          "audio/x-mpegurl",
          "application/vnd.apple.mpegurl",
          "text/plain",
          "application/octet-stream",
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !currentTask(task)) return;
      const asset = result.assets[0];
      const signal = task.controller.signal;
      const content = await readPickedFile(asset.uri, signal);
      const playlist = await parseM3U(content, { signal });
      if (!currentTask(task)) return;
      const base = selection ?? (await readSourceSelection(repo, source));
      if (!currentTask(task)) return;
      const draft = draftWithPreview(source, base, {
        playlist,
        content,
        location: asset.name,
      });
      if (detailsOnly) {
        setSelection(draft);
        return;
      }
      const stored = await readStored(draft.channels);
      if (!currentTask(task)) return;
      keepObservationsFor(draft.channels);
      setChannelStatus(showDraftStatuses(draft.channels, stored));
      setSelection(draft);
    } catch (failure) {
      if (currentTask(task))
        setError(
          failure instanceof RepositoryError && failure.code === "stale_refresh"
            ? t("playlist.edit.stale")
            : failure instanceof ImportIOError ||
                failure instanceof M3UParseError
              ? failure.message
              : t("playlist.check.readFailed"),
        );
    } finally {
      finishTask(task);
    }
  };

  const runSourceTask = async (
    operation: "refresh" | "check" | "refreshAndCheck",
    onStarted?: () => void,
  ) => {
    const update = operation !== "check";
    if (update ? !canRefresh : !canDetect) return;
    const location = url.trim();
    if (update && !location) {
      setError(t("playlist.edit.missingUrl"));
      return;
    }
    const task = beginTask(update ? "refreshing" : "checking");
    if (!task) return;
    const signal = task.controller.signal;
    const permitted = () => currentTask(task) && deps.remoteRef.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let statuses: Map<string, SourceDraftStatus> | undefined;
    const flush = () => {
      clearTimeout(timer);
      timer = undefined;
      if (!alive.current || taskRef.current !== task) return;
      setHasResults(observations.current.size > 0);
      if (statuses) setChannelStatus(new Map(statuses));
      setProgress(task.progress ?? null);
    };
    task.flush = flush;
    const schedule = () => {
      timer ??= setTimeout(flush, 100);
    };
    try {
      if (onSaved && update) normalizeRemoteUrl(location);
      if (
        update &&
        subscriptionUrlKey(location) !== subscriptionUrlKey(source.location)
      ) {
        const existing = await repo.findSourceByUrl(location);
        if (!currentTask(task)) return;
        if (existing && existing.id !== source.id)
          throw new RepositoryError("duplicate_source_url");
      }
      if (
        !(await untilAborted(deps.guardRemote(signal), signal)) ||
        !permitted()
      )
        return;
      if (
        !(await untilAborted(deps.checkNetwork(signal), signal)) ||
        !permitted()
      )
        return;

      let draft = selection;
      if (update) {
        const downloaded = await untilAborted(
          downloadPlaylist(location, signal, true),
          signal,
        );
        if (!downloaded || !permitted()) return;
        const playlist = await parseM3U(downloaded.text, {
          baseUrl: downloaded.url,
          signal,
        });
        if (!permitted()) return;
        const base = selection ?? (await readSourceSelection(repo, source));
        if (!permitted()) return;
        draft = draftWithPreview(source, base, { playlist, location });
        if (operation === "refresh") {
          // 更新与更换链接只读取节目单，保留频道选择并一次提交。
          await commitDraft(draft);
          return;
        }
      }
      if (!draft) return;
      const rows = draft.channels;
      const stored = await readStored(rows);
      if (!permitted()) return;
      const network = await untilAborted(
        Network.getNetworkStateAsync().catch(() => null),
        signal,
      );
      if (!permitted()) return;
      if (update) {
        keepObservationsFor(rows);
        setSelection(draft);
      }
      statuses = showDraftStatuses(rows, stored);
      setChannelStatus(new Map(statuses));
      task.phase = "checking";
      setPhase("checking");
      onStarted?.();
      const result = await checkSourceDraft(rows, {
        signal,
        cache: cache.current,
        stored,
        concurrency:
          network && !isOffline(network) && !mightUseMobileData(network)
            ? UNMETERED_CHECK_CONCURRENCY
            : CHECK_CONCURRENCY,
        onObservation: (result, probed) => {
          if (permitted() && probed)
            observations.current.set(result.streamUrl, result);
        },
        onResult: (key, status) => {
          if (!permitted()) return;
          statuses!.set(key, status);
          schedule();
        },
        onProgress: (done, total) => {
          if (!permitted()) return;
          task.progress = { done, total };
          schedule();
        },
      });
      if (!permitted() || result.stopped) return;
      if (onSaved && !dirty && observations.current.size) {
        await commitDraft(draft);
        return;
      }
      setNotice(t("playlist.check.completed"));
    } catch (failure) {
      if (currentTask(task))
        setError(
          failure instanceof UrlValidationError ||
            failure instanceof ImportIOError ||
            failure instanceof M3UParseError ||
            failure instanceof RepositoryError
            ? failure.message
            : t(
                task.phase === "refreshing"
                  ? "playlist.check.updateFailed"
                  : "playlist.check.checkFailed",
              ),
        );
    } finally {
      finishTask(task);
    }
  };

  const commitDraft = async (draft: Selection) => {
    saving.current = true;
    setCommitting(true);
    setError("");
    try {
      const changes =
        onSaved && !detailsOnly && draft.preview
          ? playlistChanges(draft.originalChannels, draft.channels)
          : undefined;
      const saved = await writeSourceSelection(
        repo,
        source,
        name,
        draft,
        observations.current.values(),
        enabledChanged ? enabled : undefined,
      );
      try {
        await latestDeps.current.reconcilePlayingSources();
      } catch {
        if (deps.mounted.current) latestDeps.current.reportPlaybackError();
      }
      if (deps.mounted.current) changed();
      if (alive.current) {
        if (onSaved) onSaved(saved, changes);
        else close();
      }
    } catch (failure) {
      if (alive.current)
        setError(
          failure instanceof RepositoryError && failure.code === "stale_refresh"
            ? t("playlist.edit.stale")
            : failure instanceof RepositoryError &&
                (failure.code === "duplicate_source_url" ||
                  failure.code === "empty_import")
              ? failure.message
              : t("playlist.selection.saveFailed"),
        );
    } finally {
      saving.current = false;
      if (alive.current) setCommitting(false);
    }
  };

  const canSave =
    (detailsOnly || !!selection) &&
    !channelsLoading &&
    !channelsError &&
    !!name.trim() &&
    !needsLinkUpdate &&
    !committing &&
    (phase === null || phase === "checking");
  const canRefresh =
    source.kind === "url" &&
    (detailsOnly || !!selection) &&
    !channelsLoading &&
    !channelsError &&
    !!name.trim() &&
    !busy;
  const canDetect =
    !!selection &&
    !channelsLoading &&
    !channelsError &&
    !needsLinkUpdate &&
    !busy;

  const save = async () => {
    // 只改来源属性时不加载全量频道、重写隐藏选择或重建播放队列。
    if (detailsOnly && !needsLinkUpdate && !selection?.preview) {
      if (
        !dirty ||
        !canSave ||
        saving.current ||
        confirming.current ||
        taskRef.current
      )
        return;
      saving.current = true;
      setCommitting(true);
      setError("");
      try {
        if (enabledChanged)
          await repo.saveSourceSettings(
            source.id,
            name.trim(),
            source.revision,
            enabled,
          );
        else await repo.renameSource(source.id, name.trim(), source.revision);
        if (deps.mounted.current) {
          if (!enabledChanged && deps.onRenamed)
            deps.onRenamed(source, name.trim());
          else changed();
        }
        if (alive.current) {
          if (onSaved)
            onSaved({
              ...source,
              enabled,
              name: name.trim(),
              revision: source.revision + 1,
            });
          else close();
        }
      } catch (failure) {
        if (alive.current)
          setError(
            t(
              failure instanceof RepositoryError &&
                failure.code === "stale_refresh"
                ? "playlist.edit.stale"
                : enabledChanged
                  ? "playlist.selection.saveFailed"
                  : "playlist.edit.nameSaveFailed",
            ),
          );
      } finally {
        saving.current = false;
        if (alive.current) setCommitting(false);
      }
      return;
    }
    if (onSaved && needsLinkUpdate) {
      await runSourceTask("refresh");
      return;
    }
    const task = taskRef.current;
    if (
      !canSave ||
      !selection ||
      (task && task.phase !== "checking") ||
      saving.current ||
      confirming.current
    )
      return;
    if (task) {
      confirming.current = true;
      try {
        const ask =
          deps.confirmSaveWhileChecking ??
          ((title, message, action, cancel) =>
            confirm(t(title), t(message), t(action), t(cancel)));
        const accepted = await ask(
          "playlist.check.stopAndSaveTitle",
          "playlist.check.saveProgress",
          "playlist.check.stopAndSave",
          "playlist.check.resume",
        );
        if (!accepted || !alive.current) return;
        stopTask();
      } catch {
        if (alive.current) setError(t("playlist.selection.saveFailed"));
        return;
      } finally {
        confirming.current = false;
      }
    }
    if (!dirty && !observations.current.size) {
      close();
      return;
    }
    await commitDraft(selection);
  };

  let statusMessage =
    needsLinkUpdate && !onSaved ? t("playlist.check.readNewLinkHint") : notice;
  if (committing) statusMessage = t("playlist.edit.saving");
  else if (phase === "refreshing")
    statusMessage = t(
      onSaved ? "playlist.check.reading" : "playlist.check.updating",
    );
  else if (phase === "reading") statusMessage = t("playlist.check.reading");
  else if (phase === "checking")
    statusMessage = progress
      ? t("playlist.check.progress", {
          completed: progress.done,
          total: progress.total,
        })
      : t("playlist.check.preparing");

  return {
    name,
    setName: (value: string) => {
      if (taskRef.current || saving.current) return;
      setName(value);
      setError("");
    },
    url,
    setUrl: (value: string) => {
      if (taskRef.current || saving.current || confirming.current) return;
      setUrl(value);
      if (onSaved && value.trim() !== url.trim()) setNotice("");
      setError("");
      if (onSaved) return;
      if (
        !selection?.preview ||
        value.trim() !== source.location ||
        selection.preview.location === source.location
      )
        return;
      const { originalChannels, originalChecks, originalHidden } = selection;
      const hidden = new Set(originalHidden);
      for (const { groupKey } of originalChannels) {
        if (selection.hidden.has(groupKey)) hidden.add(groupKey);
        else hidden.delete(groupKey);
      }
      keepObservationsFor(originalChannels);
      setChannelStatus(showDraftStatuses(originalChannels, originalChecks));
      setSelection({
        ...selection,
        channels: originalChannels,
        hidden,
        preview: undefined,
      });
    },
    fileName: selection?.preview?.location ?? source.location,
    channels,
    filteredChannels,
    hiddenGroupKeys,
    channelsLoading,
    channelsError,
    channelsRetryable,
    reloadChannels: () => void loadChannels(),
    query,
    setQuery,
    selectedCount,
    toggleChannel,
    restoreHidden: (hidden: ReadonlySet<string>) => {
      if (!busy)
        setSelection((previous) => previous && { ...previous, hidden });
    },
    setChannelKeysVisible: changeVisible,
    setFilteredVisible: (visible: boolean) =>
      changeVisible(
        filteredChannels.map((row) => row.groupKey),
        visible,
      ),
    canSave,
    canRefresh,
    canDetect,
    needsLinkUpdate,
    hasPendingPlaylist: Boolean(selection?.preview),
    hasPendingCheckResults: hasResults,
    chooseFile: () => void chooseFile(),
    busy,
    committing,
    error,
    statusMessage,
    dismissError: () => setError(""),
    save: () => void save(),
    refresh: () => {
      if (onSaved && !dirty) void runSourceTask("refresh");
    },
    refreshAndDetect: () => {
      if (!onSaved) void runSourceTask("refreshAndCheck");
    },
    confirmLeave,
    cancel: () =>
      void confirmLeave().then((allowed) => {
        if (allowed) close();
      }),
    phase,
    detect: (onStarted?: () => void) => void runSourceTask("check", onStarted),
    stopTask,
    channelStatus,
    dirty,
  };
}

export type SourceEdit = ReturnType<typeof useSourceEdit>;
