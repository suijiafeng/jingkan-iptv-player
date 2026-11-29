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
import type { ImportPreview, Source } from "../../domain/types";
import { untilAborted } from "../../lib/abort";
import { confirm } from "../common/confirm";
import { isOffline, mightUseMobileData } from "../player/playbackController";
import { CHECK_CONCURRENCY, UNMETERED_CHECK_CONCURRENCY } from "./availability";
import {
  filterSourceChannelChoices,
  refreshDraftVisibility,
  sameSourceChannelSelection,
  setSourceChannelVisibility,
  sourceDraftChannels,
  type SourceDraftChannel,
} from "./sourceChannelSelection";
import {
  checkSourceDraft,
  sourceDraftStatuses,
  SourceDraftCheckCache,
  type SourceDraftStoredCheck,
  type SourceDraftStatus,
  type SourceDraftUrlResult,
} from "./sourceDraftCheck";

type Phase = "reading" | "checking" | null;
type StatusFilter = "all" | SourceDraftStatus;
type Preview = { playlist: ImportPreview; location: string; content?: string };
type Progress = { done: number; total: number };

type Selection = {
  channels: SourceDraftChannel[];
  originalChannels: SourceDraftChannel[];
  originalChecks: SourceDraftStoredCheck[];
  knownM3uGroupKeys: ReadonlySet<string>;
  originalHidden: ReadonlySet<string>;
  hidden: ReadonlySet<string>;
  preview?: Preview;
};

type Task = {
  controller: AbortController;
  network: boolean;
  epoch: number | undefined;
  flush?: () => void;
  checking?: boolean;
};

type Observations = Map<string, SourceDraftUrlResult>;

const EMPTY_CHANNELS: SourceDraftChannel[] = [];
const EMPTY_HIDDEN: ReadonlySet<string> = new Set();

export interface SourceEditDeps {
  mounted: MutableRefObject<boolean>;
  remoteRef: MutableRefObject<boolean>;
  permissionEpoch?: MutableRefObject<number>;
  guardRemote: (signal?: AbortSignal) => Promise<boolean>;
  checkNetwork: (signal?: AbortSignal) => Promise<boolean>;
  reconcilePlayingSources: () => Promise<void>;
  reportPlaybackError: () => void;
  confirmDiscard?: () => Promise<boolean>;
}

/** 下载、检测与选择都留在草稿中，直到用户提交。 */
export function useSourceEdit({
  repo,
  source,
  close,
  changed,
  deps,
}: {
  repo: Repository;
  source: Source;
  close: () => void;
  changed: () => void;
  deps: SourceEditDeps;
}) {
  const [name, setName] = useState(source.name);
  const [url, setUrl] = useState(source.kind === "url" ? source.location : "");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [channelsLoading, setChannelsLoading] = useState(true);
  const [channelsError, setChannelsError] = useState("");
  const [channelsRetryable, setChannelsRetryable] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [phase, setPhase] = useState<Phase>(null);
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
      const snapshot = await repo.getSourceDraftSnapshot(source.id);
      if (!current()) return;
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
      setChannelStatus(sourceDraftStatuses(channels, stored));
      setSelection({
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
      });
    } catch (failure) {
      if (!current()) return;
      const stale =
        failure instanceof RepositoryError && failure.code === "stale_refresh";
      setChannelsRetryable(!stale);
      setChannelsError(
        stale
          ? t("来源已更新，请重新打开编辑页后再保存")
          : t("频道未能读取，请重试"),
      );
    } finally {
      if (current()) setChannelsLoading(false);
    }
  }, [repo, source.id, source.revision]);

  useEffect(() => {
    const timer = setTimeout(() => void loadChannels(), 0);
    return () => clearTimeout(timer);
  }, [loadChannels]);

  const channels = selection?.channels ?? EMPTY_CHANNELS;
  const hiddenGroupKeys = selection?.hidden ?? EMPTY_HIDDEN;
  const filteredChannels = useMemo(
    () =>
      filterSourceChannelChoices(channels, query).filter(
        (row) =>
          statusFilter === "all" ||
          (channelStatus.get(row.groupKey) ?? "unknown") === statusFilter,
      ),
    [channels, query, statusFilter, channelStatus],
  );
  const { selectedCount, statusCounts } = useMemo(() => {
    const counts = { available: 0, unavailable: 0, unknown: 0 };
    let selected = 0;
    for (const row of channels) {
      counts[channelStatus.get(row.groupKey) ?? "unknown"]++;
      if (!hiddenGroupKeys.has(row.groupKey)) selected++;
    }
    return { selectedCount: selected, statusCounts: counts };
  }, [channels, hiddenGroupKeys, channelStatus]);

  const needsLinkPreview =
    source.kind === "url" &&
    url.trim() !== (selection?.preview?.location ?? source.location);
  const dirty =
    name.trim() !== source.name ||
    needsLinkPreview ||
    !!selection?.preview ||
    hasResults ||
    (!!selection &&
      !sameSourceChannelSelection(selection.hidden, selection.originalHidden));
  const busy = committing || phase === "reading";

  const changeVisible = (keys: string[], visible: boolean) => {
    if (
      busy ||
      (taskRef.current && !taskRef.current.checking) ||
      saving.current ||
      confirming.current
    )
      return;
    setSelection(
      (previous) =>
        previous && {
          ...previous,
          hidden: setSourceChannelVisibility(previous.hidden, keys, visible),
        },
    );
  };
  const toggleChannel = useCallback(
    (groupKey: string) => {
      if (
        busy ||
        (taskRef.current && !taskRef.current.checking) ||
        saving.current ||
        confirming.current
      )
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

  const stopDetection = () => {
    const task = taskRef.current;
    if (!task) return;
    task.flush?.();
    task.controller.abort();
    taskRef.current = null;
    setPhase(null);
    setProgress(null);
  };

  const confirmLeave = async () => {
    if (saving.current || confirming.current) return false;
    stopDetection();
    if (!dirty && !observations.current.size) return alive.current;
    confirming.current = true;
    try {
      const allowed = await (deps.confirmDiscard?.() ??
        confirm(
          t("放弃这次修改？"),
          t("放弃本页未保存的修改。"),
          t("放弃修改"),
        ));
      return alive.current && allowed;
    } finally {
      confirming.current = false;
    }
  };

  const beginTask = (network: boolean) => {
    if (
      taskRef.current ||
      saving.current ||
      confirming.current ||
      !selection ||
      channelsLoading ||
      channelsError
    )
      return;
    if (network && AppState.currentState !== "active") return;
    const task: Task = {
      controller: new AbortController(),
      network,
      epoch: deps.permissionEpoch?.current,
    };
    taskRef.current = task;
    setError("");
    setPhase("reading");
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

  const stagePreview = async (task: Task, preview: Preview) => {
    const rows = sourceDraftChannels(
      source.id,
      preview.playlist.channels,
      selection?.knownM3uGroupKeys,
    );
    const stored = await readStored(rows);
    if (!currentTask(task)) return;
    keepObservationsFor(rows);
    setChannelStatus(showDraftStatuses(rows, stored));
    setSelection(
      (previous) =>
        previous && {
          ...previous,
          channels: rows,
          hidden: refreshDraftVisibility(
            previous.channels,
            rows,
            previous.hidden,
          ),
          preview,
        },
    );
    return { rows, stored };
  };

  const chooseFile = async () => {
    const task = beginTask(false);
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
      await stagePreview(task, { playlist, content, location: asset.name });
    } catch (failure) {
      if (currentTask(task))
        setError(
          failure instanceof ImportIOError || failure instanceof M3UParseError
            ? failure.message
            : t("节目单未能读取，请重试"),
        );
    } finally {
      finishTask(task);
    }
  };

  const detect = async () => {
    if (source.kind === "url" && !url.trim()) {
      setError(t("请填写链接"));
      return;
    }
    const task = beginTask(true);
    if (!task) return;
    const signal = task.controller.signal;
    const permitted = () => currentTask(task) && deps.remoteRef.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let statuses: Map<string, SourceDraftStatus> | undefined;
    let latestProgress: Progress | null = null;
    const autoHideKeys = new Set<string>();
    const flush = () => {
      clearTimeout(timer);
      timer = undefined;
      if (!alive.current || taskRef.current !== task) return;
      setHasResults(observations.current.size > 0);
      if (statuses) setChannelStatus(new Map(statuses));
      if (autoHideKeys.size > 0) {
        const keys = [...autoHideKeys];
        autoHideKeys.clear();
        setSelection(
          (previous) =>
            previous && {
              ...previous,
              hidden: setSourceChannelVisibility(previous.hidden, keys, false),
            },
        );
      }
      setProgress(latestProgress);
    };
    task.flush = flush;
    const schedule = () => {
      timer ??= setTimeout(flush, 100);
    };
    try {
      if (
        source.kind === "url" &&
        subscriptionUrlKey(url.trim()) !== subscriptionUrlKey(source.location)
      ) {
        const existing = await repo.findSourceByUrl(url.trim());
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

      let rows = channels;
      let stored: Awaited<ReturnType<typeof readStored>>;
      if (source.kind === "url") {
        const location = url.trim();
        const downloaded = await downloadPlaylist(location, signal, true);
        const playlist = await parseM3U(downloaded.text, {
          baseUrl: downloaded.url,
          signal,
        });
        if (!permitted()) return;
        const staged = await stagePreview(task, { playlist, location });
        if (!staged) return;
        ({ rows, stored } = staged);
      } else {
        stored = await readStored(rows);
      }
      if (!permitted()) return;
      statuses = showDraftStatuses(rows, stored);
      task.checking = true;
      setPhase("checking");
      setStatusFilter("all");
      const network = await untilAborted(
        Network.getNetworkStateAsync().catch(() => null),
        signal,
      );
      if (!permitted()) return;
      await checkSourceDraft(rows, {
        signal,
        cache: cache.current,
        stored,
        concurrency:
          network && !isOffline(network) && !mightUseMobileData(network)
            ? UNMETERED_CHECK_CONCURRENCY
            : CHECK_CONCURRENCY,
        onObservation: (result, probed) => {
          if (!permitted()) return;
          if (probed) observations.current.set(result.streamUrl, result);
        },
        onResult: (key, status) => {
          if (!permitted()) return;
          statuses!.set(key, status);
          if (status === "unavailable") autoHideKeys.add(key);
          schedule();
        },
        onProgress: (done, total) => {
          if (!permitted()) return;
          latestProgress = { done, total };
          schedule();
        },
      });
    } catch (failure) {
      if (currentTask(task))
        setError(
          failure instanceof ImportIOError ||
            failure instanceof M3UParseError ||
            failure instanceof RepositoryError
            ? failure.message
            : t("频道检测未完成，请重试"),
        );
    } finally {
      clearTimeout(timer);
      finishTask(task);
    }
  };

  const save = async () => {
    if (
      !selection ||
      busy ||
      (taskRef.current && !taskRef.current.checking) ||
      saving.current ||
      confirming.current ||
      channelsLoading ||
      channelsError ||
      needsLinkPreview ||
      !name.trim()
    )
      return;
    if (!dirty && !observations.current.size) {
      close();
      return;
    }
    stopDetection();
    saving.current = true;
    setCommitting(true);
    setError("");
    try {
      const preview = selection.preview;
      const originalGroupKeys = [
        ...new Set([
          ...selection.originalChannels.map((row) => row.groupKey),
          ...selection.channels.map((row) => row.groupKey),
        ]),
      ];
      const options = {
        name: name.trim(),
        hiddenGroupKeys: [...selection.hidden],
        originalGroupKeys,
        checkResults: [...observations.current.values()],
      };
      if (preview) {
        await repo.refreshSource(source.id, source.revision, preview.playlist, {
          ...options,
          location: preview.location,
          content: preview.content,
        });
      } else {
        await repo.saveSourceEdit(source.id, {
          ...options,
          expectedRevision: source.revision,
        });
      }
      try {
        await latestDeps.current.reconcilePlayingSources();
      } catch {
        if (deps.mounted.current) latestDeps.current.reportPlaybackError();
      }
      if (deps.mounted.current) changed();
      if (alive.current) close();
    } catch (failure) {
      if (alive.current)
        setError(
          failure instanceof RepositoryError && failure.code === "stale_refresh"
            ? t("来源已更新，请重新打开编辑页后再保存")
            : failure instanceof RepositoryError &&
                failure.code === "duplicate_source_url"
              ? failure.message
              : t("保存未完成，请重试"),
        );
    } finally {
      saving.current = false;
      if (alive.current) setCommitting(false);
    }
  };

  return {
    name,
    setName: (value: string) => {
      setName(value);
      setError("");
    },
    url,
    setUrl: (value: string) => {
      if (saving.current) return;
      if (value !== url) stopDetection();
      setUrl(value);
      setError("");
      if (
        !selection?.preview ||
        value.trim() !== source.location ||
        selection.preview.location === source.location
      )
        return;
      // 改回原地址时恢复已保存清单，保留仍属于该清单的选择。
      const { originalChannels, originalChecks, originalHidden } = selection;
      const originalKeys = new Set(originalChannels.map((row) => row.groupKey));
      const hidden = new Set(originalHidden);
      for (const key of originalKeys) {
        if (selection.hidden.has(key)) hidden.add(key);
        else hidden.delete(key);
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
    setChannelKeysVisible: changeVisible,
    setFilteredVisible: (visible: boolean) =>
      changeVisible(
        filteredChannels.map((row) => row.groupKey),
        visible,
      ),
    canSave:
      !!selection &&
      !channelsLoading &&
      !channelsError &&
      !!name.trim() &&
      !needsLinkPreview &&
      !busy,
    chooseFile: () => void chooseFile(),
    busy,
    committing,
    error,
    dismissError: () => setError(""),
    save: () => void save(),
    confirmLeave,
    cancel: () =>
      void confirmLeave().then((allowed) => {
        if (allowed) close();
      }),
    phase,
    progress,
    detect: () => void detect(),
    stopDetection,
    statusFilter,
    setStatusFilter,
    channelStatus,
    statusCounts,
    previewReady: !!selection?.preview,
    needsLinkPreview,
    dirty,
  };
}

export type SourceEdit = ReturnType<typeof useSourceEdit>;
