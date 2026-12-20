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
import { zhHans, type MessageKey } from "../../i18n/zhHans";
import { t } from "../../i18n/core";

import { TvButton, TvTextScaleContext } from "../tv/TvUi";
import { AppUpdateController } from "./appUpdateController";
import { appUpdateNative } from "./appUpdateNative";
import { formatDownloadProgress, formatUpdateSize } from "./formatUpdateSize";
import { fetchUpdateManifest } from "./updateIO";

const MESSAGES: Record<string, MessageKey> = {
  not_configured: "update.error.notConfigured",
  not_published: "update.error.unpublished",
  manifest: "update.error.manifest",
  server: "update.error.server",
  network: "update.error.network",
  timeout: "update.error.timeout",
  native: "update.error.unsupportedBuild",
  package: "update.error.packageMismatch",
  android_version: "update.error.androidVersion",
  abi: "update.error.architecture",
  download: "update.error.download",
  delta: "update.error.delta",
  download_timeout: "update.error.downloadTimeout",
  cancel: "update.error.cancel",
  permission_status: "update.error.permissionStatus",
  E_UPDATE_PERMISSION: "update.error.permissionRequired",
  E_UPDATE_HASH: "update.error.checksum",
  E_UPDATE_SIZE: "update.error.incomplete",
  E_UPDATE_PACKAGE: "update.error.wrongPackage",
  E_UPDATE_VERSION: "update.error.wrongVersion",
  E_UPDATE_SIGNATURE: "update.error.wrongSignature",
  E_UPDATE_SETTINGS: "update.error.openSettings",
  E_UPDATE_INSTALL: "update.error.openInstaller",
  E_UPDATE_UNAVAILABLE: "update.error.serviceUnavailable",
  E_UPDATE_ANDROID_VERSION: "update.error.androidVersion",
  E_UPDATE_ABI: "update.error.architecture",
  E_UPDATE_URL: "update.error.manifest",
  E_UPDATE_CANCELLED: "update.error.incomplete",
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
  checking: "update.cancelCheck",
  downloading: "update.cancelDownload",
  verifying: "update.cancel",
} as const;

export type UpdatePanelBackMode =
  | "navigate"
  | "blocked"
  | (typeof cancelLabels)[keyof typeof cancelLabels];

interface UpdatePanelProps {
  tv?: boolean;
  compactTv?: boolean;
  tvPreview?: boolean;
  tvFocused?: boolean;
  onVersionPress?: () => void;
  onBackModeChange?: (mode: UpdatePanelBackMode) => void;
}

export const UpdatePanel = forwardRef<UpdatePanelHandle, UpdatePanelProps>(
  function UpdatePanel(
    {
      tv = false,
      compactTv = false,
      tvPreview = false,
      tvFocused = true,
      onVersionPress,
      onBackModeChange,
    },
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
      // Browsing TV settings groups should not start an update check.
      if (tvPreview) return;
      controller.activate();
      if (android) void controller.check();
      const listener = AppState.addEventListener("change", (next) => {
        if (next === "active") void controller.refreshPermission();
      });
      return () => {
        listener.remove();
        controller.dispose();
      };
    }, [android, controller, tvPreview]);
    const phase = state.phase;
    const cancelLabel =
      phase === "checking" || phase === "downloading" || phase === "verifying"
        ? cancelLabels[phase]
        : undefined;
    const backMode: UpdatePanelBackMode =
      cancelLabel ??
      (phase === "installing" && !state.installDelayed ? "blocked" : "navigate");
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
    const text = (key: MessageKey) => (tv ? zhHans[key] : t(key));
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
    let title: MessageKey = "update.check";
    let action = cancelLabel
      ? controller.cancel
      : () => {
          void controller.check();
        };
    let label: MessageKey = cancelLabel ?? "update.recheck";
    if (state.phase === "checking") {
      title = "update.checking";
    } else if (state.phase === "current") title = "update.current";
    else if (state.phase === "available") {
      title = "update.available";
      label = state.fullDownload ? "update.downloadFull" : "update.download";
      action = () => {
        void controller.download();
      };
    } else if (state.phase === "downloading") {
      title = "update.downloading";
    } else if (state.phase === "verifying") {
      title = "update.verifying";
    } else if (state.phase === "ready") {
      title = "update.ready";
      label = "update.install";
      action = () => {
        void controller.install();
      };
    } else if (state.phase === "permission") {
      title = "update.permissionRequired";
      label = "update.allowInstall";
      action = () => {
        void controller.openSettings();
      };
    } else if (state.phase === "installing") title = "update.openingInstaller";
    else if (state.phase === "installer") {
      title = "update.installerOpened";
      label = "update.reopenInstaller";
      action = () => {
        void controller.install();
      };
    } else if (state.phase === "error") {
      title = "update.incomplete";
      if (state.retry === "download") {
        label = state.fullDownload ? "update.downloadFull" : "update.redownload";
        action = () => {
          void controller.download();
        };
      } else if (state.retry === "install") {
        label = "update.retryInstall";
        action = () => {
          void controller.install();
        };
      }
    }
    const statusTitle = state.installDelayed
      ? "系统安装页面响应较慢，可按返回离开"
      : text(title);
    const preferAction = tvFocused && !tvPreview;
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
    const versionLabel = `${text("update.currentVersion")} ${installed}`;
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
      ? formatUpdateSize(state.totalBytes || release.sizeBytes)
      : null;
    const tvPermission = tv && phase === "permission";
    const actionTitle = tvPermission
      ? "打开安装设置"
      : text(phase === "idle" ? "update.check" : label);
    const permissionHint = tvPermission ? (
      <Text style={muted}>
        请在电视设置中允许安装未知来源应用。小米电视可查看「账号与安全」。已允许或找不到开关时，可尝试系统安装。
      </Text>
    ) : null;
    const systemInstallAction = tvPermission ? (
      <TvButton
        title="尝试系统安装"
        compactAction
        onPress={() => void controller.install("system")}
      />
    ) : null;
    const downloadProgress = state.phase === "downloading"
      ? formatDownloadProgress(progress, state.downloadedBytes, state.totalBytes)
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
                <Text style={muted}>
                  {statusTitle}
                  {release ? ` · ${release.version}` : ""}
                </Text>
              </View>
            ) : null}
          </View>
          {state.error ? (
            <Text accessibilityRole="alert" style={[muted, styles.error]}>
              {text(MESSAGES[state.error] ?? "update.error.generic")}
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
                {downloadProgress}
              </Text>
            </>
          ) : null}
          {permissionHint}
          {state.phase === "installing" ? (
            <View
              style={styles.compactAction}
              focusable
              hasTVPreferredFocus={preferAction}
              accessibilityLabel={statusTitle}
            />
          ) : (
            <TvButton
              title={actionTitle}
              detail={
                releaseSizeLabel &&
                (state.phase === "available" || state.retry === "download")
                  ? releaseSizeLabel
                  : undefined
              }
              style={styles.compactAction}
              compactAction
              titleLines={2}
              preferred={preferAction}
              onPress={action}
            />
          )}
          {systemInstallAction}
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
          <Text style={muted}>{text("update.unsupportedPlatform")}</Text>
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
                  {statusTitle}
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
                {text(MESSAGES[state.error] ?? "update.error.generic")}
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
                  {downloadProgress}
                </Text>
              </>
            ) : null}
            {permissionHint}
            {state.phase !== "installing" ? (
              tv ? (
                <TvButton
                  key={state.phase}
                  title={actionTitle}
                  compactAction
                  preferred={preferAction}
                  onPress={action}
                />
              ) : (
                <Button label={actionTitle} onPress={action} />
              )
            ) : tv ? (
              <View
                focusable
                hasTVPreferredFocus={preferAction}
                accessibilityLabel={statusTitle}
              />
            ) : null}
            {systemInstallAction}
            {tv && releaseNotes ? (
              <View style={styles.notes}>
                <Text style={body}>{text("update.releaseNotes")}</Text>
                <Text style={muted}>{releaseNotes}</Text>
              </View>
            ) : null}
          </>
        )}
        {!tv && publishedNotes ? (
          <View style={styles.notes}>
            <Text accessibilityRole="header" style={appStyles.heading}>
              {text("update.releaseNotes")}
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

export const TV_VERSION_FOCUS_INSET = 6;

const useStyles = createTvStyles(({ tvColors, colors }) => ({
  versionButton: { alignSelf: "flex-start" },
  tvVersionButton: {
    borderRadius: 6,
    marginStart: -TV_VERSION_FOCUS_INSET,
    paddingHorizontal: TV_VERSION_FOCUS_INSET,
    paddingVertical: 2,
  },
  versionFocused: { backgroundColor: tvColors.focus },
  versionFocusedText: { color: tvColors.ink },
  content: { gap: 12 },
  notes: { gap: 8 },
  compactContent: { gap: 12, paddingVertical: 16 },
  compactHeader: { gap: 4 },
  compactStatus: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    flexWrap: "wrap",
  },
  compactAction: {
    minHeight: 44,
    borderColor: tvColors.border,
    backgroundColor: tvColors.selected,
  },
  compactNotes: { gap: 4, paddingTop: 4 },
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
