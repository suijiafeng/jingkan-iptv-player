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
import {
  filterSourceChannelChoices,
  refreshDraftVisibility,
  sameSourceChannelSelection,
  setSourceChannelVisibility,
  sourceDraftChannels,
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
  mounted: MutableRefObject<boolean>;
  remoteRef: MutableRefObject<boolean>;
  permissionEpoch?: MutableRefObject<number>;
  guardRemote: (signal?: AbortSignal) => Promise<boolean>;
  checkNetwork: (signal?: AbortSignal) => Promise<boolean>;
  reconcilePlayingSources: () => Promise<void>;
  reportPlaybackError: () => void;
  confirmDiscard?: () => Promise<boolean>;
  confirmSaveWhileChecking?: (
    title: string,
    message: string,
    action: string,
    cancel: string,
  ) => Promise<boolean>;
}

/** 节目单、频道选择和检测结果均随编辑页保存。 */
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
  const dirty =
    name.trim() !== source.name ||
    needsLinkUpdate ||
    !!selection?.preview ||
    hasResults ||
    (!!selection &&
      !sameSourceChannelSelection(selection.hidden, selection.originalHidden));
  const busy = committing || phase !== null;

  const changeVisible = (keys: string[], visible: boolean) => {
    if (busy || taskRef.current || saving.current || confirming.current) return;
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
    if (task.phase === "checking") {
      setNotice(task.progress
        ? t("检测已停止，已完成 {value0}/{value1} 条线路", {
            value0: task.progress.done,
            value1: task.progress.total,
          })
        : t("检测已停止"));
    }
    setPhase(null);
    setProgress(null);
  };

  const confirmLeave = async () => {
    if (saving.current || confirming.current) return false;
    if (!taskRef.current && !dirty && !observations.current.size) return alive.current;
    confirming.current = true;
    try {
      const allowed = await (deps.confirmDiscard?.() ??
        confirm(
          t("放弃这次修改？"),
          t("放弃本页未保存的修改。"),
          t("放弃修改"),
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
      !selection ||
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

  const draftWithPreview = (draft: Selection, preview: Preview): Selection => {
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

  const chooseFile = async () => {
    if (!selection) return;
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
      const draft = draftWithPreview(selection, {
        playlist,
        content,
        location: asset.name,
      });
      const stored = await readStored(draft.channels);
      if (!currentTask(task)) return;
      keepObservationsFor(draft.channels);
      setChannelStatus(showDraftStatuses(draft.channels, stored));
      setSelection(draft);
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

  const detect = async (update: boolean, onStarted?: () => void) => {
    if (!selection || (update ? !canRefresh : !canDetect)) return;
    const location = url.trim();
    if (update && !location) {
      setError(t("请填写链接"));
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
        const downloaded = await downloadPlaylist(location, signal, true);
        const playlist = await parseM3U(downloaded.text, {
          baseUrl: downloaded.url,
          signal,
        });
        if (!permitted()) return;
        draft = draftWithPreview(selection, { playlist, location });
      }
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
      await checkSourceDraft(rows, {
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
      if (permitted()) setNotice(t("频道检测已完成"));
    } catch (failure) {
      if (currentTask(task))
        setError(
          failure instanceof ImportIOError ||
            failure instanceof M3UParseError ||
            failure instanceof RepositoryError
            ? failure.message
            : t(
                task.phase === "refreshing"
                  ? "直播源未能更新，请重试"
                  : "频道检测未完成，请重试",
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
      const { preview } = draft;
      let checkResults = [...observations.current.values()];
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
                (failure.code === "duplicate_source_url" ||
                  failure.code === "empty_import")
              ? failure.message
              : t("节目单保存失败。修改仍在本页，可再次点「保存」。"),
        );
    } finally {
      saving.current = false;
      if (alive.current) setCommitting(false);
    }
  };

  const canSave =
    !!selection &&
    !channelsLoading &&
    !channelsError &&
    !!name.trim() &&
    !needsLinkUpdate &&
    !committing &&
    (phase === null || phase === "checking");
  const canRefresh =
    source.kind === "url" &&
    !!selection &&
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
        const ask = deps.confirmSaveWhileChecking ?? confirm;
        const accepted = await ask(
          t("停止检测并保存节目单？"),
          t("将保存当前节目单、频道选择和已完成的检测结果。"),
          t("停止并保存"),
          t("继续检测"),
        );
        if (!accepted || !alive.current) return;
        stopTask();
      } catch {
        if (alive.current) setError(t("节目单保存失败。修改仍在本页，可再次点「保存」。"));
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

  let statusMessage = needsLinkUpdate
    ? t("在频道管理底部点「更新并检测」读取新链接")
    : notice;
  if (phase === "refreshing") statusMessage = t("正在更新直播源…");
  else if (committing) statusMessage = t("正在保存…");
  else if (phase === "reading") statusMessage = t("正在读取节目单…");
  else if (phase === "checking")
    statusMessage = progress
      ? t("正在检测 {value0}/{value1}", {
          value0: progress.done,
          value1: progress.total,
        })
      : t("正在准备检测…");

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
      setError("");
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
    refreshAndDetect: () => void detect(true),
    confirmLeave,
    cancel: () =>
      void confirmLeave().then((allowed) => {
        if (allowed) close();
      }),
    phase,
    detect: (onStarted?: () => void) => void detect(false, onStarted),
    stopTask,
    channelStatus,
    dirty,
  };
}

export type SourceEdit = ReturnType<typeof useSourceEdit>;
