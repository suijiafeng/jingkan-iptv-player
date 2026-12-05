import { useTheme } from "../../theme";
import { createTvStyles, useTvTheme } from "../tv/tvTheme";
import {
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";
import Constants from "expo-constants";
import { Button } from "../../components/ui";
import { t } from "../../i18n/core";

import { TvButton, TvTextScaleContext } from "../tv/TvUi";
import { AppUpdateController } from "./appUpdateController";
import { appUpdateNative } from "./appUpdateNative";
import { fetchUpdateManifest } from "./updateIO";

const MESSAGES: Record<string, string> = {
  not_configured: "更新服务尚未配置。",
  not_published: "暂未发布可用更新，请稍后重试。",
  manifest: "更新信息不完整，暂时无法升级。",
  server: "更新服务暂时无法访问，请稍后重试。",
  network: "无法检查更新，请检查网络后重试。",
  timeout: "检查更新超时，请检查网络后重试。",
  native: "当前安装包不支持应用内升级，请使用正式安装包。",
  package: "此更新不适用于当前安装的应用。",
  android_version: "新版本需要更高版本的 Android。",
  abi: "新版本暂不支持这台设备的处理器。",
  download: "下载失败，请检查网络和存储空间后重试。",
  download_timeout: "下载长时间没有完成，请检查网络后重试。",
  cancel: "下载未能完全取消，请重试。",
  permission_status: "无法读取安装权限，请返回后重试。",
  E_UPDATE_PERMISSION: "请先允许来自静看的应用安装。",
  E_UPDATE_HASH: "安装包校验失败，请重新下载。",
  E_UPDATE_SIZE: "安装包未完整下载，请重新下载。",
  E_UPDATE_PACKAGE: "安装包不属于当前应用，已停止更新。",
  E_UPDATE_VERSION: "安装包版本不符合更新要求，已停止更新。",
  E_UPDATE_SIGNATURE: "安装包签名与当前应用不一致，已停止更新。",
  E_UPDATE_SETTINGS: "无法打开安装权限设置，请在系统设置中手动允许。",
  E_UPDATE_INSTALL: "无法打开系统安装页面，请重试。",
  E_UPDATE_UNAVAILABLE: "系统下载或安装服务不可用，请检查系统设置。",
  E_UPDATE_ANDROID_VERSION: "新版本需要更高版本的 Android。",
  E_UPDATE_ABI: "新版本暂不支持这台设备的处理器。",
  E_UPDATE_URL: "更新信息不完整，暂时无法升级。",
  E_UPDATE_CANCELLED: "安装包未完整下载，请重新下载。",
};

const DEFAULT_BOILERPLATE_NOTES =
  "此版本已通过发布校验。下载完成后，请按系统提示确认安装。";

function meaningfulNotes(notes: string | undefined): string | null {
  const trimmed = notes?.trim();
  if (!trimmed || trimmed === DEFAULT_BOILERPLATE_NOTES) return null;
  return trimmed;
}

export interface UpdatePanelHandle {
  back(): boolean;
}

const cancelLabels = {
  checking: "取消检查",
  downloading: "取消下载",
  verifying: "取消更新",
} as const;

export type UpdatePanelBackMode =
  | "navigate"
  | "blocked"
  | (typeof cancelLabels)[keyof typeof cancelLabels];

interface UpdatePanelProps {
  tv?: boolean;
  compactTv?: boolean;
  onVersionPress?: () => void;
  onBackModeChange?: (mode: UpdatePanelBackMode) => void;
}

export const UpdatePanel = forwardRef<UpdatePanelHandle, UpdatePanelProps>(
  function UpdatePanel(
    { tv = false, compactTv = false, onVersionPress, onBackModeChange },
    ref,
  ) {
    const { styles: appStyles, colors } = useTheme();
    const { tvColors } = useTvTheme();
    const styles = useStyles();
    const scale = useContext(TvTextScaleContext);
    const [controller] = useState(
      () =>
        new AppUpdateController({
          target: tv ? "tv" : "phone",
          native: appUpdateNative,
          fetchManifest: (signal) =>
            fetchUpdateManifest(
              typeof Constants.expoConfig?.extra?.jingkanUpdateEndpoint ===
                "string"
                ? Constants.expoConfig.extra.jingkanUpdateEndpoint
                : "",
              signal,
            ),
        }),
    );
    const state = useSyncExternalStore(
      controller.subscribe,
      controller.getSnapshot,
      controller.getSnapshot,
    );
    const android = Platform.OS === "android";
    useEffect(() => {
      controller.activate();
      if (android) void controller.check();
      const listener = AppState.addEventListener("change", (next) => {
        if (next === "active") void controller.refreshPermission();
      });
      return () => {
        listener.remove();
        controller.dispose();
      };
    }, [android, controller]);
    const phase = state.phase;
    const cancelLabel =
      phase === "checking" || phase === "downloading" || phase === "verifying"
        ? cancelLabels[phase]
        : undefined;
    const backMode: UpdatePanelBackMode =
      cancelLabel ?? (phase === "installing" ? "blocked" : "navigate");
    useEffect(() => {
      onBackModeChange?.(backMode);
      return () => onBackModeChange?.("navigate");
    }, [backMode, onBackModeChange]);
    useImperativeHandle(ref, () => ({
      back: () => {
        if (cancelLabel) {
          controller.cancel();
          return true;
        }
        return backMode === "blocked";
      },
    }));
    const text = (message: string) => (tv ? message : t(message));
    const body = tv
      ? { color: tvColors.text, fontSize: 14 * scale, lineHeight: 21 * scale }
      : appStyles.body;
    const muted = tv
      ? {
          color: tvColors.secondary,
          fontSize: 12 * scale,
          lineHeight: 18 * scale,
        }
      : appStyles.muted;
    const release = state.release;
    let title = "检查更新";
    let action = cancelLabel
      ? controller.cancel
      : () => {
          void controller.check();
        };
    let label: string = cancelLabel ?? "重新检查";
    if (state.phase === "checking") {
      title = "正在检查更新…";
    } else if (state.phase === "current") title = "已是最新版本";
    else if (state.phase === "available") {
      title = "发现新版本";
      label = "下载更新";
      action = () => {
        void controller.download();
      };
    } else if (state.phase === "downloading") {
      title = "正在下载更新…";
    } else if (state.phase === "verifying") {
      title = "正在校验安装包…";
    } else if (state.phase === "ready") {
      title = "更新已准备好";
      label = "安装更新";
      action = () => {
        void controller.install();
      };
    } else if (state.phase === "permission") {
      title = "需要允许安装更新";
      label = "允许安装更新";
      action = () => {
        void controller.openSettings();
      };
    } else if (state.phase === "installing") title = "正在打开系统安装页面…";
    else if (state.phase === "installer") {
      title = "已打开系统安装页面";
      label = "重新打开安装页面";
      action = () => {
        void controller.install();
      };
    } else if (state.phase === "error") {
      title = "更新未完成";
      if (state.retry === "download") {
        label = "重新下载";
        action = () => {
          void controller.download();
        };
      } else if (state.retry === "install") {
        label = "重试安装";
        action = () => {
          void controller.install();
        };
      }
    }
    const progress = Math.min(
      100,
      Math.max(
        0,
        Math.floor(
          (state.downloadedBytes / Math.max(1, state.totalBytes)) * 100,
        ),
      ),
    );
    const installed =
      state.installed?.versionName ?? Constants.expoConfig?.version ?? "—";
    const versionStyle = !tv || compactTv ? body : muted;
    const versionLabel = `${text("当前版本")} ${installed}`;
    const version = onVersionPress ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={versionLabel}
        onPress={onVersionPress}
        style={({ focused }) => [
          styles.versionButton,
          tv && styles.tvVersionButton,
          tv && focused && styles.versionFocused,
        ]}
      >
        {({ focused }) => (
          <Text
            style={[versionStyle, tv && focused && styles.versionFocusedText]}
          >
            {versionLabel}
          </Text>
        )}
      </Pressable>
    ) : (
      <Text style={versionStyle}>{versionLabel}</Text>
    );
    const releaseSizeLabel = release
      ? `${(release.sizeBytes / 1048576).toFixed(1)} MB`
      : null;
    const releaseNotes = meaningfulNotes(release?.releaseNotes);
    const publishedNotes = meaningfulNotes(state.publishedNotes?.releaseNotes);
    if (tv && compactTv) {
      return (
        <View style={styles.compactContent}>
          <View style={styles.compactHeader}>
            {version}
            {!state.error && state.phase !== "idle" ? (
              <View
                style={styles.compactStatus}
                accessibilityLiveRegion="polite"
              >
                {(cancelLabel || state.phase === "installing") && (
                  <ActivityIndicator size="small" color={tvColors.accent} />
                )}
                <Text
                  style={[muted, state.phase === "current" && styles.current]}
                >
                  {title}
                  {release ? ` · ${release.version}` : ""}
                </Text>
              </View>
            ) : null}
          </View>
          {state.error ? (
            <Text accessibilityRole="alert" style={[muted, styles.error]}>
              {MESSAGES[state.error] ?? "更新失败，请稍后重试。"}
            </Text>
          ) : null}
          {state.phase === "downloading" ? (
            <>
              <View
                accessibilityRole="progressbar"
                accessibilityValue={{ min: 0, max: 100, now: progress }}
                style={styles.track}
              >
                <View style={[styles.fill, { width: `${progress}%` }]} />
              </View>
              <Text style={muted}>
                {progress}% · {(state.downloadedBytes / 1048576).toFixed(1)} /{" "}
                {(state.totalBytes / 1048576).toFixed(1)} MB
              </Text>
            </>
          ) : null}
          {state.phase === "installing" ? (
            <View
              style={styles.compactAction}
              focusable
              hasTVPreferredFocus
              accessibilityLabel={title}
            />
          ) : (
            <TvButton
              title={state.phase === "idle" ? "检查更新" : label}
              detail={
                releaseSizeLabel &&
                (state.phase === "available" || state.retry === "download")
                  ? releaseSizeLabel
                  : undefined
              }
              style={styles.compactAction}
              compactAction
              titleLines={2}
              preferred
              onPress={action}
            />
          )}
          {releaseNotes ? (
            <View style={styles.compactNotes}>
              <Text style={muted}>{releaseNotes}</Text>
            </View>
          ) : null}
        </View>
      );
    }
    return (
      <View style={styles.content}>
        {version}
        {!android ? (
          <Text style={muted}>{text("当前平台暂不支持应用内更新。")}</Text>
        ) : (
          <>
            {(tv || state.phase !== "idle") && (
              <View style={styles.status} accessibilityLiveRegion="polite">
                {(cancelLabel || state.phase === "installing") && (
                  <ActivityIndicator
                    color={tv ? tvColors.accent : colors.accent}
                  />
                )}
                <Text style={body}>
                  {text(title)}
                  {release ? ` · ${release.version}` : ""}
                  {releaseSizeLabel && state.phase !== "downloading"
                    ? ` · ${releaseSizeLabel}`
                    : ""}
                </Text>
              </View>
            )}
            {state.error ? (
              <Text
                accessibilityRole="alert"
                style={[body, { color: colors.bad }]}
              >
                {text(MESSAGES[state.error] ?? "更新失败，请稍后重试。")}
              </Text>
            ) : null}
            {state.phase === "downloading" ? (
              <>
                <View
                  accessibilityRole="progressbar"
                  accessibilityValue={{ min: 0, max: 100, now: progress }}
                  style={styles.track}
                >
                  <View style={[styles.fill, { width: `${progress}%` }]} />
                </View>
                <Text style={muted}>
                  {progress}% · {(state.downloadedBytes / 1048576).toFixed(1)} /{" "}
                  {(state.totalBytes / 1048576).toFixed(1)} MB
                </Text>
              </>
            ) : null}
            {state.phase !== "installing" ? (
              tv ? (
                <TvButton
                  key={state.phase}
                  title={text(label)}
                  compactAction
                  preferred
                  onPress={action}
                />
              ) : (
                <Button
                  label={text(state.phase === "idle" ? "检查更新" : label)}
                  onPress={action}
                />
              )
            ) : tv ? (
              <View
                focusable
                hasTVPreferredFocus
                accessibilityLabel={text(title)}
              />
            ) : null}
            {tv && releaseNotes ? (
              <View style={styles.notes}>
                <Text style={body}>{text("更新说明")}</Text>
                <Text style={muted}>{releaseNotes}</Text>
              </View>
            ) : null}
          </>
        )}
        {!tv && publishedNotes ? (
          <View style={styles.notes}>
            <Text accessibilityRole="header" style={appStyles.heading}>
              {text("更新说明")}
              {state.publishedNotes?.version
                ? ` · ${state.publishedNotes.version}`
                : ""}
            </Text>
            <Text style={muted}>{publishedNotes}</Text>
          </View>
        ) : null}
      </View>
    );
  },
);

const useStyles = createTvStyles(({ tvColors, colors }) => ({
  versionButton: { alignSelf: "flex-start" },
  tvVersionButton: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  versionFocused: { backgroundColor: tvColors.focus },
  versionFocusedText: { color: tvColors.ink },
  content: { gap: 12 },
  notes: { gap: 8 },
  compactContent: {
    gap: 10,
    padding: 14,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: tvColors.subtleBorder,
    backgroundColor: tvColors.panel,
  },
  compactHeader: { gap: 5 },
  compactStatus: {
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    flexWrap: "wrap",
  },
  compactAction: {
    minHeight: 42,
    borderColor: tvColors.border,
    backgroundColor: tvColors.selected,
  },
  compactNotes: { gap: 3, paddingTop: 3 },
  current: { color: tvColors.accent },
  error: { color: tvColors.warning },
  status: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    flexWrap: "wrap",
  },
  track: {
    height: 5,
    borderRadius: 3,
    overflow: "hidden",
    backgroundColor: colors.line,
  },
  fill: { height: 5, backgroundColor: colors.accent },
}));
