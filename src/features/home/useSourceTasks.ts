import { t } from "../../i18n/core";
import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import type { Repository } from "../../data/repository";
import { lookupIptvOrgLanguages } from "../source/iptvOrgLanguages";

/** 导入后可选择补全语言。 */
export function useSourceTasks({
  repo,
  setError,
  mounted,
  permissionEpoch,
  guardRemote,
  checkNetwork,
  changed,
}: {
  repo: Repository | null;
  setError: (message: string) => void;
  mounted: MutableRefObject<boolean>;
  permissionEpoch: MutableRefObject<number>;
  guardRemote: (signal?: AbortSignal) => Promise<boolean>;
  checkNetwork: (signal?: AbortSignal) => Promise<boolean>;
  changed: () => void;
}) {
  const languageController = useRef<{
    sourceId: string;
    abort: AbortController;
  } | null>(null);
  const stopLanguageLookup = useCallback(() => {
    languageController.current?.abort.abort();
    languageController.current = null;
  }, []);
  useEffect(() => stopLanguageLookup, [stopLanguageLookup]);

  /**
   * 从 iptv-org 数据库为此来源中符合 iptv-org 格式、但未标注语言的频道补全语言。
   * 与其它远程请求使用相同的许可检查；成功后体现在语言筛选中，
   * 只有失败才显示提示。
   */
  const runLanguageLookup = async (sourceId: string) => {
    if (!repo || languageController.current) return;
    const abort = new AbortController();
    languageController.current = { sourceId, abort };
    const epoch = permissionEpoch.current;
    const current = () =>
      mounted.current &&
      languageController.current?.abort === abort &&
      !abort.signal.aborted &&
      epoch === permissionEpoch.current;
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
      if (languageController.current?.abort === abort) {
        languageController.current = null;
      }
    }
  };

  const stopForSource = (sourceId: string) => {
    if (languageController.current?.sourceId === sourceId) stopLanguageLookup();
  };

  return { runLanguageLookup, stopLanguageLookup, stopForSource };
}
