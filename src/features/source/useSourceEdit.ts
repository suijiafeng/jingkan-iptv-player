import {
  readSourceSelection,
  writeSourceSelection,
  draftWithPreview,
  playlistChanges,
  type PlaylistChanges,
  type Selection,
} from "./sourceSelectionDraft";
import { normalizeRemoteUrl, UrlValidationError } from "../../domain/url";
import {
  withPrivateNetworkAccess,
  type PrivateNetworkGuard,
} from "./sourceNetworkAccess";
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
import { RepositoryError, type Repository } from "../../data/repository";
import {
  downloadPlaylist,
  ImportIOError,
  readPickedFile,
} from "../../data/importIO";
import {
  M3UParseError,
  parseM3U,
  requireRefreshPreview,
} from "../../domain/m3u";
import type { Channel, Source } from "../../domain/types";
import { untilAborted } from "../../lib/abort";
import { confirmDiscard } from "./confirmDiscard";
import {
  filterSourceChannelChoices,
  sameSourceChannelSelection,
  setSourceChannelVisibility,
  type SourceDraftChannel,
} from "./sourceChannelSelection";
import {
  sourceDraftStatuses,
  type SourceDraftStoredCheck,
  type SourceDraftStatus,
} from "./sourceDraftCheck";

type Phase = "reading" | "refreshing" | "confirming";

type Task = {
  controller: AbortController;
  phase: Phase;
  network: boolean;
  epoch: number | undefined;
};

const EMPTY_CHANNELS: SourceDraftChannel[] = [];
const EMPTY_HIDDEN: ReadonlySet<string> = new Set();

export interface SourceEditDeps {
  playing?: Channel | null;
  onRenamed?: (source: Source, name: string) => void;
  mounted: MutableRefObject<boolean>;
  remoteRef: MutableRefObject<boolean>;
  permissionEpoch?: MutableRefObject<number>;
  guardRemote: (signal?: AbortSignal) => Promise<boolean>;
  guardPrivateNetwork: PrivateNetworkGuard;
  checkNetwork: (signal?: AbortSignal) => Promise<boolean>;
  reconcilePlayingSources: () => Promise<void>;
  reportPlaybackError: () => void;
  confirmDiscard?: () => Promise<boolean>;
  confirmRefresh?: (draft: Selection, signal: AbortSignal) => Promise<boolean>;
}

/** 节目单与频道选择均随编辑页保存。 */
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
  changed: (saved: Source) => void;
  deps: SourceEditDeps;
  /** 保存后通知调用方；频道管理刷新还会带上本次节目单变化。 */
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
  const [saveError, setError] = useState<string | { url: string }>("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [phase, setPhase] = useState<Phase | null>(null);
  const [committing, setCommitting] = useState(false);
  const [channelStatus, setChannelStatus] = useState<
    ReadonlyMap<string, SourceDraftStatus>
  >(new Map());
  const alive = useRef(true);
  const loadGeneration = useRef({ value: 0 });
  const taskRef = useRef<Task | null>(null);
  const saving = useRef(false);
  const confirming = useRef(false);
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
      if (
        failure instanceof RepositoryError &&
        (failure.code === "stale_refresh" || failure.code === "source_missing")
      ) {
        setChannelsRetryable(false);
        setChannelsError(
          failure.code === "source_missing"
            ? failure.message
            : t("playlist.edit.stale"),
        );
      } else setChannelsError(t("playlist.selection.loadFailed"));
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
    (!!selection &&
      !sameSourceChannelSelection(selection.hidden, selection.originalHidden));
  const busy = committing || phase !== null;

  const changeVisible = useCallback(
    (keys: string[], visible: boolean) => {
      if (busy || taskRef.current || saving.current || confirming.current)
        return;
      setError("");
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
      setError("");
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
    task.controller.abort();
    taskRef.current = null;
    if (onSaved && (task.phase === "refreshing" || task.phase === "reading"))
      setNotice(
        t(detailsOnly ? "playlist.edit.readStopped" : "source.refreshStopped"),
      );
    setPhase(null);
  };

  const confirmLeave = async () => {
    if (saving.current || confirming.current) return false;
    if (!taskRef.current && !dirty) return alive.current;
    confirming.current = true;
    try {
      const allowed = await (deps.confirmDiscard?.() ?? confirmDiscard("edit"));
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
    taskRef.current = null;
    if (alive.current) {
      setPhase(null);
    }
  };

  const readStored = (rows: SourceDraftChannel[]) =>
    repo.getCheckResults(
      rows.flatMap((row) => row.variants.map((variant) => variant.streamUrl)),
    );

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
      const playlist = await withPrivateNetworkAccess(
        () => parseM3U(content, { signal }).then(requireRefreshPreview),
        signal,
        deps.guardPrivateNetwork,
      );
      if (!playlist || !currentTask(task)) return;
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
      setChannelStatus(
        sourceDraftStatuses(draft.channels, stored as SourceDraftStoredCheck[]),
      );
      setSelection(draft);
    } catch (failure) {
      if (currentTask(task))
        setError(
          failure instanceof RepositoryError && failure.code === "stale_refresh"
            ? t("playlist.edit.stale")
            : failure instanceof ImportIOError ||
                failure instanceof UrlValidationError ||
                failure instanceof M3UParseError
              ? failure.message
              : t("playlist.check.readFailed"),
        );
    } finally {
      finishTask(task);
    }
  };

  const refreshPlaylist = async () => {
    if (!canRefresh) return;
    const location = url.trim();
    if (!location) {
      setError({ url: t("playlist.edit.missingUrl") });
      return;
    }
    const task = beginTask("refreshing");
    if (!task) return;
    const signal = task.controller.signal;
    const permitted = () => currentTask(task) && deps.remoteRef.current;
    try {
      const validatedUrl = await withPrivateNetworkAccess(
        () => normalizeRemoteUrl(location),
        signal,
        deps.guardPrivateNetwork,
      );
      if (!validatedUrl || !currentTask(task)) return;
      if (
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

      const downloaded = await untilAborted(
        downloadPlaylist(validatedUrl, signal, true),
        signal,
      );
      if (!downloaded || !permitted()) return;
      const playlist = await withPrivateNetworkAccess(
        () =>
          parseM3U(downloaded.text, { baseUrl: downloaded.url, signal }).then(
            requireRefreshPreview,
          ),
        signal,
        deps.guardPrivateNetwork,
      );
      if (!playlist || !permitted()) return;
      const base = selection ?? (await readSourceSelection(repo, source));
      if (!permitted()) return;
      const draft = draftWithPreview(source, base, { playlist, location });
      if (deps.confirmRefresh) {
        task.phase = "confirming";
        setPhase("confirming");
        const accepted = await deps.confirmRefresh(draft, signal);
        if (!accepted || !permitted()) return;
      }
      await commitDraft(draft);
    } catch (failure) {
      if (currentTask(task))
        setError(
          failure instanceof UrlValidationError ||
            failure instanceof ImportIOError ||
            failure instanceof M3UParseError ||
            (failure instanceof RepositoryError &&
              failure.code === "duplicate_source_url")
            ? { url: failure.message }
            : failure instanceof RepositoryError
              ? failure.message
              : t("playlist.check.updateFailed"),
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
        [],
        enabledChanged ? enabled : undefined,
      );
      try {
        await latestDeps.current.reconcilePlayingSources();
      } catch {
        if (deps.mounted.current) latestDeps.current.reportPlaybackError();
      }
      if (deps.mounted.current) changed(saved);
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
              ? { url: failure.message }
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
    phase === null;
  const canRefresh =
    source.kind === "url" &&
    (detailsOnly || !!selection) &&
    !channelsLoading &&
    !channelsError &&
    !!name.trim() &&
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
        const saved = {
          ...source,
          enabled,
          name: name.trim(),
          revision: source.revision + 1,
        };
        if (deps.mounted.current) {
          if (!enabledChanged && deps.onRenamed)
            deps.onRenamed(source, name.trim());
          else changed(saved);
        }
        if (alive.current) {
          if (onSaved) onSaved(saved);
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
    if (needsLinkUpdate) {
      await refreshPlaylist();
      return;
    }
    if (
      !canSave ||
      !selection ||
      taskRef.current ||
      saving.current ||
      confirming.current
    )
      return;
    if (!dirty) {
      close();
      return;
    }
    await commitDraft(selection);
  };

  let statusMessage = notice;
  if (committing) statusMessage = t("playlist.edit.saving");
  else if (phase === "refreshing" || phase === "reading")
    statusMessage = t("playlist.check.reading");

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
      if (value.trim() !== url.trim()) setNotice("");
      setError("");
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
    needsLinkUpdate,
    chooseFile: () => void chooseFile(),
    busy,
    committing,
    error: typeof saveError === "string" ? saveError : saveError.url,
    urlError: typeof saveError !== "string",
    statusMessage,
    dismissError: () => setError(""),
    save: () => void save(),
    refresh: () => {
      if (!dirty) void refreshPlaylist();
    },
    confirmLeave,
    cancel: () =>
      void confirmLeave().then((allowed) => {
        if (allowed) close();
      }),
    phase,
    stopTask,
    channelStatus,
    dirty,
  };
}

export type SourceEdit = ReturnType<typeof useSourceEdit>;
