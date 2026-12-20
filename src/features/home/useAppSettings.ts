import {
  t,
  LANGUAGE_SETTING,
  parseLanguagePreference,
  setLanguagePreference,
} from "../../i18n/core";
import { showToast } from "../../components/Toast";
import { useEffect, useRef, useState } from "react";
import * as Network from "expo-network";
import { openRepository, Repository } from "../../data/repository";
import { ImportIOError } from "../../data/importIO";
import { askConsent } from "../common/ConsentDialog";
import { networkConsentRequest } from "../common/NetworkConsentDialog";
import { ARTWORK_CONSENT, LOCAL_NETWORK_CONSENT } from "../common/consents";
import { isOffline, mightUseMobileData } from "../player/playbackController";
import type { ListTab } from "../channel/ChannelListParts";
import { useThemePreference } from "../settings/ThemeRuntime";
import {
  DEFAULT_THEME_PREFERENCE,
  readThemePreference,
} from "../settings/themePreference";

import {
  ALLOW_PRIVATE_NETWORKS_SETTING,
  isPrivateNetworkAllowed,
  setAllowPrivateNetworks,
} from "../../domain/url";

/** 布尔设置立即显示新值，保存失败时回退。 */
export type SavedToggleKey =
  | "miniPlayer"
  | "backgroundPlayback"
  | "allowPrivateNetworks";

function toggleState(
  backgroundPlayback = true,
  miniPlayer = true,
  allowPrivateNetworks = false,
) {
  return {
    backgroundPlayback: { saved: backgroundPlayback, revision: 0 },
    miniPlayer: { saved: miniPlayer, revision: 0 },
    allowPrivateNetworks: { saved: allowPrivateNetworks, revision: 0 },
  };
}

/**
 * 打开本地数据库，并持有设置与网络许可；
 * 首页的其它部分在联网之前都会检查这些状态。
 */
export function useAppSettings({
  setError,
  setTab,
}: {
  setError: (message: string) => void;
  setTab: (tab: ListTab) => void;
}) {
  const { applyPreference } = useThemePreference();
  const [repo, setRepo] = useState<Repository | null>(null),
    [startupAttempt, setStartupAttempt] = useState(0),
    [startupFailed, setStartupFailed] = useState(false),
    [remoteAllowed, setRemoteAllowed] = useState(false),
    [revokePending, setRevokePending] = useState(false),
    // 保留已保存的后台播放偏好。
    [backgroundPlayback, setBackgroundPlayback] = useState(true),
    // 离开播放器时，将其停靠为小浮窗。
    [miniPlayer, setMiniPlayer] = useState(true),
    [allowPrivateNetworks, setAllowPrivateNetworksState] = useState(false),
    [artworkAllowed, setArtworkAllowed] = useState(false),
    [artworkSaving, setArtworkSaving] = useState(false),
    [artworkRevokePending, setArtworkRevokePending] = useState(false),
    [guideVisible, setGuideVisible] = useState(false);
  const toggles = useRef(toggleState());
  const mounted = useRef(true),
    preserveTabOnReload = useRef(false),
    remoteRef = useRef(false),
    // 撤销许可时递增；基于旧许可世代启动的异步任务会停止。
    permissionEpoch = useRef(0),
    artworkMutation = useRef(false);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    openRepository()
      .then(async (opened) => {
        const language = await opened.getSetting(LANGUAGE_SETTING, "system");
        const theme = await readThemePreference(opened);
        const allowed = await opened.getSetting("remoteAllowed", false);
        const background = await opened.getSetting("backgroundPlayback", true);
        const docking = await opened.getSetting("miniPlayer", true);
        const allowPrivate = await opened.getSetting(
          ALLOW_PRIVATE_NETWORKS_SETTING,
          false,
        );
        const artwork = await opened.getSetting("artworkAllowed", false);
        const favoriteCount = await opened.countChannels({
          mode: "favorites",
          includeDisabled: true,
        });
        const guideSeen = await opened.getSetting("guideSeen", false);
        if (active) {
          setLanguagePreference(parseLanguagePreference(language));
          applyPreference(theme);
          remoteRef.current = allowed;
          setRemoteAllowed(allowed);
          toggles.current = toggleState(background, docking, allowPrivate);
          setBackgroundPlayback(background);
          setMiniPlayer(docking);
          setAllowPrivateNetworks(allowPrivate);
          setAllowPrivateNetworksState(allowPrivate);
          setArtworkAllowed(artwork);
          // 只在真正首次运行时显示；已添加来源的用户跳过
          // 此操作；这项检查不会阻塞主页面的打开。
          if (!guideSeen)
            void opened
              .listSources()
              .then((saved) => {
                if (active && !saved.length) setGuideVisible(true);
              })
              .catch(() => undefined);
          if (!preserveTabOnReload.current)
            setTab(favoriteCount ? "favorites" : "all");
          preserveTabOnReload.current = false;
          setRepo(opened);
        }
      })
      .catch(() => {
        if (!active) return;
        if (preserveTabOnReload.current) setError(t("library.openFailed"));
        else setStartupFailed(true);
      });
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [startupAttempt, setError, setTab, applyPreference]);

  const guardRemote = async (signal?: AbortSignal) => {
    if (signal?.aborted) return false;
    if (remoteRef.current) return true;
    if (revokePending) {
      setError(t("consent.network.finishRevocation"));
      return false;
    }
    const epoch = permissionEpoch.current;
    // 在节目来源联网许可中一并说明移动数据消耗。
    const network = await Network.getNetworkStateAsync().catch(() => null);
    if (signal?.aborted || epoch !== permissionEpoch.current || !mounted.current)
      return false;
    const cellular =
      !!network && !isOffline(network) && mightUseMobileData(network);
    const accepted =
      (await askConsent(networkConsentRequest(cellular), signal)) === "allow";
    if (
      !accepted ||
      !repo ||
      signal?.aborted ||
      epoch !== permissionEpoch.current ||
      !mounted.current
    )
      return false;
    try {
      await repo.setSetting("remoteAllowed", true);
    } catch {
      setError(t("consent.network.saveFailed"));
      return false;
    }
    if (epoch !== permissionEpoch.current || !mounted.current) return false;
    remoteRef.current = true;
    setRemoteAllowed(true);
    return true;
  };

  const checkNetwork = async (signal?: AbortSignal) => {
    const network = await Network.getNetworkStateAsync();
    if (signal?.aborted) return false;
    if (isOffline(network))
      throw new ImportIOError(t("consent.network.offline"));
    return true;
  };

  const changeArtwork = async (enabled: boolean) => {
    if (!repo || artworkMutation.current) return;
    artworkMutation.current = true;
    setArtworkSaving(true);
    const epoch = permissionEpoch.current;
    try {
      if (enabled) {
        if (!remoteRef.current || revokePending || artworkRevokePending) return;
        const accepted = (await askConsent(ARTWORK_CONSENT)) === "allow";
        if (
          !accepted ||
          epoch !== permissionEpoch.current ||
          !remoteRef.current ||
          !mounted.current
        )
          return;
      } else {
        // 立即停止可见请求，即使撤销许可暂时未能写入数据库。
        setArtworkAllowed(false);
        setArtworkRevokePending(true);
      }
      await repo.setSetting("artworkAllowed", enabled);
      if (mounted.current && epoch === permissionEpoch.current) {
        setArtworkAllowed(enabled);
        setArtworkRevokePending(false);
      }
    } catch {
      if (mounted.current)
        setError(
          enabled
            ? t("settings.error.enableLogos")
            : t("settings.error.disableLogos"),
        );
    } finally {
      artworkMutation.current = false;
      if (mounted.current) setArtworkSaving(false);
    }
  };

  const toggleSetters: Record<SavedToggleKey, (value: boolean) => void> = {
    backgroundPlayback: setBackgroundPlayback,
    miniPlayer: setMiniPlayer,
    allowPrivateNetworks: (value) => {
      setAllowPrivateNetworks(value);
      setAllowPrivateNetworksState(value);
    },
  };
  const saveToggle = async (key: SavedToggleKey, value: boolean) => {
    if (!repo) return false;
    const setValue = toggleSetters[key];
    const state = toggles.current[key];
    const revision = ++state.revision;
    const current = () =>
      mounted.current &&
      toggles.current[key] === state &&
      state.revision === revision;
    // 收紧访问立即生效，放行内网必须等到设置写入成功。
    const enablingLocal = key === ALLOW_PRIVATE_NETWORKS_SETTING && value;
    if (!enablingLocal) setValue(value);
    // 仓库按提交顺序写入。中间成功的值也要保留，供最后一次失败时恢复。
    try {
      await repo.setSetting(key, value);
      state.saved = value;
      if (!current()) return false;
      if (enablingLocal) setValue(value);
      if (key === "miniPlayer" && !value) showToast(t("settings.miniNext"));
      return true;
    } catch {
      if (current()) {
        setValue(state.saved);
        setError(t("settings.error.save"));
      }
      return false;
    }
  };

  const guardPrivateNetwork = async (signal: AbortSignal) => {
    if (signal.aborted || !repo || !mounted.current) return false;
    if (isPrivateNetworkAllowed()) return true;
    const epoch = permissionEpoch.current;
    const answer = await askConsent(LOCAL_NETWORK_CONSENT, signal);
    if (
      answer !== "allow" ||
      signal.aborted ||
      !mounted.current ||
      epoch !== permissionEpoch.current
    )
      return false;
    const saved = await saveToggle(ALLOW_PRIVATE_NETWORKS_SETTING, true);
    return saved && !signal.aborted && epoch === permissionEpoch.current;
  };

  /** 先在内存中撤销联网许可，阻止任何新联网操作。 */
  const withdrawRemote = () => {
    const previousAllowed = remoteRef.current;
    const wasPending = revokePending;
    const epoch = ++permissionEpoch.current;
    remoteRef.current = false;
    setRemoteAllowed(false);
    setRevokePending(true);
    // 清除或恢复资料失败时，回到操作前的许可。旧网络任务仍然失效。
    return () => {
      if (!mounted.current || permissionEpoch.current !== epoch) return;
      remoteRef.current = previousAllowed;
      setRemoteAllowed(previousAllowed);
      setRevokePending(wasPending);
    };
  };

  /**
   * 永久关闭引导；保存失败只会使下次启动再次显示，
   * 因此不单独报告这个错误。
   */
  const finishGuide = () => {
    setGuideVisible(false);
    void repo?.setSetting("guideSeen", true).catch(() => undefined);
  };

  /** 执行“清空全部”后，将所有设置恢复为首次运行的默认值。 */
  const resetToDefaults = () => {
    setLanguagePreference("system");
    applyPreference(DEFAULT_THEME_PREFERENCE);
    setRevokePending(false);
    toggles.current = toggleState();
    setBackgroundPlayback(true);
    setMiniPlayer(true);
    setAllowPrivateNetworks(false);
    setAllowPrivateNetworksState(false);
    setArtworkAllowed(false);
    setArtworkRevokePending(false);
  };

  return {
    repo,
    startupFailed,
    retryStartup: () => {
      setStartupFailed(false);
      setStartupAttempt((attempt) => attempt + 1);
    },
    reloadSettings: () => {
      preserveTabOnReload.current = true;
      setStartupAttempt((attempt) => attempt + 1);
    },
    mounted,
    remoteRef,
    permissionEpoch,
    remoteAllowed,
    revokePending,
    setRevokePending,
    backgroundPlayback,
    miniPlayer,
    allowPrivateNetworks,
    artworkAllowed,
    artworkSaving,
    artworkRevokePending,
    /** 只有台标专属许可和当前联网许可同时有效时，才加载台标。 */
    artworkEnabled: artworkAllowed && remoteAllowed && !revokePending,
    guardRemote,
    guardPrivateNetwork,
    checkNetwork,
    changeArtwork,
    saveToggle,
    withdrawRemote,
    resetToDefaults,
    guideVisible,
    finishGuide,
  };
}

export type AppSettings = ReturnType<typeof useAppSettings>;
