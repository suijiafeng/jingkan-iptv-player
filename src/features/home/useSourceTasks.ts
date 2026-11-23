import { t } from "../../i18n/core";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { AppState } from "react-native";
import * as Network from "expo-network";
import type { Repository } from "../../data/repository";
import type { Source } from "../../domain/types";
import { downloadPlaylist, ImportIOError } from "../../data/importIO";
import { RepositoryError } from "../../data/sql";
import { M3UParseError } from "../../domain/m3u";
import { untilAborted } from "../../lib/abort";
import {
  AvailabilitySaveError,
  checkAvailability,
} from "../source/availabilityCoordinator";
import { lookupIptvOrgLanguages } from "../source/iptvOrgLanguages";
import {
  CHECK_CONCURRENCY,
  UNMETERED_CHECK_CONCURRENCY,
  type CheckProgress,
  type CheckSummary,
} from "../source/availability";
import { isOffline, mightUseMobileData } from "../player/playbackController";
import {
  prepareSourceCheck,
  SourceCheckPreparationError,
} from "../source/prepareSourceCheck";

/** 单来源的联网任务：从来源管理启动的可用性检测，以及导入预览要求补全语言后执行的 iptv-org 查询。两者均遵守与导入相同的联网限制，并在撤销许可时停止。 */
export function useSourceTasks({
  repo,
  setError,
  mounted,
  remoteRef,
  permissionEpoch,
  guardRemote,
  checkNetwork,
  changed,
  reconcilePlayingSources,
}: {
  repo: Repository | null;
  setError: (message: string) => void;
  mounted: MutableRefObject<boolean>;
  remoteRef: MutableRefObject<boolean>;
  permissionEpoch: MutableRefObject<number>;
  guardRemote: (signal?: AbortSignal) => Promise<boolean>;
  checkNetwork: (signal?: AbortSignal) => Promise<boolean>;
  changed: () => void;
  reconcilePlayingSources: () => Promise<void>;
}) {
  const [check, setCheck] = useState<CheckProgress | null>(null),
    [checkSummaries, setCheckSummaries] = useState<
      Record<string, CheckSummary>
    >({}),
    // 导入后查询 iptv-org 语言信息，只下载一次。
    [languageLookup, setLanguageLookup] = useState<string | null>(null);
  const checkController = useRef<AbortController | null>(null),
    languageController = useRef<AbortController | null>(null),
    checkGeneration = useRef(0),
    checkingSource = useRef<string | null>(null),
    reconcileCurrent = useRef(reconcilePlayingSources);

  useEffect(() => {
    reconcileCurrent.current = reconcilePlayingSources;
  }, [reconcilePlayingSources]);

  useEffect(
    () => () => {
      checkController.current?.abort();
      languageController.current?.abort();
    },
    [],
  );

  const stopCheck = useCallback(() => {
    const controller = checkController.current;
    if (!controller || controller.signal.aborted) return;
    controller.abort();
    // Keep the single-task lock until SQLite and any completed-result saves settle.
    setCheck((current) => (current ? { ...current, phase: "stopping" } : null));
  }, []);
  const stopLanguageLookup = useCallback(() => {
    languageController.current?.abort();
    languageController.current = null;
    setLanguageLookup(null);
  }, []);

  /**
   * 从 iptv-org 数据库为此来源中符合 iptv-org 格式、但未标注语言的频道补全语言。
   * 与其它远程请求使用相同的许可检查；成功后体现在语言筛选中，
   * 只有失败才显示提示。
   */
  const runLanguageLookup = async (sourceId: string) => {
    if (!repo || languageController.current) return;
    const abort = new AbortController();
    languageController.current = abort;
    const epoch = permissionEpoch.current;
    const current = () =>
      mounted.current &&
      languageController.current === abort &&
      !abort.signal.aborted &&
      epoch === permissionEpoch.current;
    setLanguageLookup(sourceId);
    try {
      if (!(await guardRemote(abort.signal)) || !current()) return;
      if (!(await checkNetwork(abort.signal)) || !current()) return;
      const targets = await repo.listLanguageLookupTargets(sourceId);
      if (!current() || !targets.length) return;
      const found = await lookupIptvOrgLanguages(
        new Set(targets.map((channel) => channel.tvgId)),
        abort.signal,
      );
      if (!current()) return;
      await repo.saveLookedUpLanguages(
        targets.flatMap((channel) => {
          const languages = found.get(channel.tvgId);
          return languages
            ? [{ channelId: channel.id, tvgId: channel.tvgId, languages }]
            : [];
        }),
      );
      changed();
    } catch (failure) {
      if (current())
        setError(
          failure instanceof Error && failure.message
            ? t("频道已导入，语言未补全：{value0}", { value0: failure.message })
            : t("频道已导入，语言暂未补全"),
        );
    } finally {
      if (languageController.current === abort) {
        languageController.current = null;
        setLanguageLookup(null);
      }
    }
  };

  /** 链接源先更新节目单，再对该来源全部有效地址重新检测。 */
  const runCheck = async (source: Source, _force = false) => {
    if (!repo || checkController.current || AppState.currentState !== "active")
      return;
    const abort = new AbortController();
    checkController.current = abort;
    checkingSource.current = source.id;
    const task = ++checkGeneration.current;
    const epoch = permissionEpoch.current;
    const current = () => mounted.current && task === checkGeneration.current;
    const allowed = () =>
      current() &&
      checkController.current === abort &&
      !abort.signal.aborted &&
      remoteRef.current &&
      epoch === permissionEpoch.current &&
      AppState.currentState === "active";
    const stillPermitted = () =>
      current() && epoch === permissionEpoch.current && remoteRef.current;
    let refreshed = false;
    setError("");
    setCheckSummaries((all) => {
      const next = { ...all };
      delete next[source.id];
      return next;
    });
    setCheck({
      sourceId: source.id,
      phase: source.kind === "url" ? "refreshing" : "checking",
      done: 0,
      total: null,
    });
    try {
      if (
        !(await untilAborted(guardRemote(abort.signal), abort.signal)) ||
        !allowed()
      )
        return;
      if (
        source.kind === "url" &&
        (!(await untilAborted(checkNetwork(abort.signal), abort.signal)) ||
          !allowed())
      )
        return;
      const prepared = await prepareSourceCheck(repo, source.id, {
        signal: abort.signal,
        isAllowed: allowed,
        download: (url, signal) =>
          downloadPlaylist(url, signal, remoteRef.current),
        onPhase: (phase) => {
          if (allowed())
            setCheck({ sourceId: source.id, phase, done: 0, total: null });
        },
        onRefreshed: async () => {
          refreshed = true;
          if (mounted.current) changed();
          if (
            !mounted.current ||
            !remoteRef.current ||
            epoch !== permissionEpoch.current
          )
            return;
          try {
            await reconcileCurrent.current();
          } catch {
            if (allowed()) setError(t("节目单已更新，请重新打开当前频道"));
          }
        },
      });
      if (!prepared || !allowed()) return;
      let concurrency = CHECK_CONCURRENCY;
      const { results, skipped } = await checkAvailability(
        repo,
        prepared.targets,
        {
          signal: abort.signal,
          // Manual detection means a new observation; background checks keep their cache.
          force: true,
          concurrency: () => concurrency,
          isPermitted: stillPermitted,
          beforeRequests: async () => {
            if (!(await checkNetwork(abort.signal)) || !allowed()) return false;
            // 与移动数据提醒采用相同规则：只有已知 Wi-Fi 或以太网
            // 被视为不计费连接，并使用更大的检测并发数。
            const network = await Network.getNetworkStateAsync().catch(
              () => null,
            );
            if (network && !isOffline(network) && !mightUseMobileData(network))
              concurrency = UNMETERED_CHECK_CONCURRENCY;
            return allowed();
          },
          onProgress: (done, total) => {
            if (allowed())
              setCheck({ sourceId: source.id, phase: "checking", done, total });
          },
        },
      );
      // 手动停止可以保存已完成的结果，但较新的检测任务或许可撤销
      // 会使当前任务过期，之后不得发布结果。
      if (skipped || !stillPermitted()) return;
      const reachable = results.filter((result) => result.ok).length;
      setCheckSummaries((all) => ({
        ...all,
        [source.id]: {
          ok: reachable,
          unreachable: results.length - reachable,
          stopped: abort.signal.aborted,
        },
      }));
      changed();
    } catch (failure) {
      if (
        current() &&
        (failure instanceof AvailabilitySaveError || !abort.signal.aborted) &&
        epoch === permissionEpoch.current
      ) {
        const cause =
          failure instanceof SourceCheckPreparationError
            ? failure.cause
            : failure;
        const changedSource =
          cause instanceof RepositoryError &&
          (cause.code === "source_missing" || cause.code === "stale_refresh");
        if (
          failure instanceof SourceCheckPreparationError &&
          !failure.refreshed &&
          failure.revision !== undefined &&
          !changedSource
        ) {
          try {
            await repo.setSourceError(
              source.id,
              "refresh_failed",
              failure.revision,
            );
            if (mounted.current) changed();
          } catch {
            // The original failure remains actionable even if its status cannot be saved.
          }
        }
        if (!current() || epoch !== permissionEpoch.current) return;
        const detail =
          cause instanceof ImportIOError || cause instanceof M3UParseError
            ? cause.message
            : "";
        setError(
          changedSource
            ? t("来源已更改，检测已停止，请重试")
            : refreshed ||
                (failure instanceof SourceCheckPreparationError &&
                  failure.refreshed)
              ? t("节目单已更新，检测未完成，请重试")
              : source.kind === "url"
                ? detail
                  ? t("节目单未能更新，原频道不变：{value0}", {
                      value0: detail,
                    })
                  : t("节目单未能更新，原频道不变")
                : cause instanceof AvailabilitySaveError
                  ? cause.message
                  : detail || t("测试未完成，可重新测试"),
        );
      }
    } finally {
      if (checkController.current === abort) {
        checkController.current = null;
        checkingSource.current = null;
        if (mounted.current) setCheck(null);
      }
    }
  };

  /** 停止即将删除的来源所关联的所有运行任务。 */
  const stopForSource = (sourceId: string) => {
    if (checkingSource.current === sourceId) stopCheck();
    if (languageLookup === sourceId) stopLanguageLookup();
  };

  return {
    check,
    checkSummaries,
    clearCheckSummaries: () => setCheckSummaries({}),
    languageLookup,
    runCheck,
    runLanguageLookup,
    stopCheck,
    stopLanguageLookup,
    stopForSource,
  };
}
