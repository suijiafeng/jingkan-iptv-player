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
  StyleSheet,
  Text,
  View,
} from "react-native";
import Constants from "expo-constants";
import { Button } from "../../components/ui";
import { t } from "../../i18n/core";
import { colors, styles as appStyles } from "../../theme";
import { TvButton, TvTextScaleContext, tvColors } from "../tv/TvUi";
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

export interface UpdatePanelHandle {
  back(): boolean;
}

interface UpdatePanelProps {
  tv?: boolean;
  compactTv?: boolean;
  onVersionPress?: () => void;
}

export const UpdatePanel = forwardRef<UpdatePanelHandle, UpdatePanelProps>(
  function UpdatePanel({ tv = false, compactTv = false, onVersionPress }, ref) {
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
    const cancellable = ["checking", "downloading", "verifying"].includes(
      state.phase,
    );
    useImperativeHandle(ref, () => ({
      back: () => {
        if (cancellable) {
          controller.cancel();
          return true;
        }
        return state.phase === "installing";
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
    let action = () => {
      void controller.check();
    };
    let label = "重新检查";
    if (state.phase === "checking") {
      title = "正在检查更新…";
      label = "取消检查";
      action = controller.cancel;
    } else if (state.phase === "current") title = "已是最新版本";
    else if (state.phase === "available") {
      title = "发现新版本";
      label = "下载更新";
      action = () => {
        void controller.download();
      };
    } else if (state.phase === "downloading") {
      title = "正在下载更新…";
      label = "取消下载";
      action = controller.cancel;
    } else if (state.phase === "verifying") {
      title = "正在校验安装包…";
      label = "取消更新";
      action = controller.cancel;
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
                {(cancellable || state.phase === "installing") && (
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
          {state.phase === "permission" ? (
            <Text style={muted}>
              请在系统设置中允许来自静看的安装，返回后点击“安装更新”。
            </Text>
          ) : state.phase === "installer" ? (
            <Text style={muted}>请在系统页面确认安装；取消后可重新打开。</Text>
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
                release &&
                (state.phase === "available" || state.retry === "download")
                  ? `${(release.sizeBytes / 1048576).toFixed(1)} MB`
                  : undefined
              }
              style={styles.compactAction}
              preferred
              onPress={action}
            />
          )}
          {release?.releaseNotes ? (
            <View style={styles.compactNotes}>
              <Text style={muted}>更新说明</Text>
              <Text style={muted}>{release.releaseNotes}</Text>
            </View>
          ) : null}
        </View>
      );
    }
    return (
      <View style={styles.content}>
        {version}
        {!android ? (
          <Text style={body}>
            {text(
              "iOS 更新渠道尚未开通。未来将通过 App Store 或 TestFlight 更新，当前不能安装模拟器包或 IPA。",
            )}
          </Text>
        ) : (
          <>
            {(tv || state.phase !== "idle") && (
              <View style={styles.status} accessibilityLiveRegion="polite">
                {(cancellable || state.phase === "installing") && (
                  <ActivityIndicator
                    color={tv ? tvColors.accent : colors.accent}
                  />
                )}
                <Text style={body}>
                  {text(title)}
                  {release ? ` · ${release.version}` : ""}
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
                <Text style={muted}>
                  {text("离开此页将取消正在进行的下载。")}
                </Text>
              </>
            ) : null}
            {state.phase === "permission" ? (
              <Text style={body}>
                {text(
                  "请在系统设置中允许来自静看的安装，返回后点击“安装更新”。",
                )}
              </Text>
            ) : null}
            {state.phase === "installer" ? (
              <Text style={body}>
                {text(
                  "请在系统页面确认安装；如果已取消，可以重新打开安装页面。",
                )}
              </Text>
            ) : null}
            {state.phase !== "installing" ? (
              tv ? (
                <TvButton
                  key={state.phase}
                  title={text(label)}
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
            {release ? (
              <>
                <Text style={muted}>
                  {text("安装包大小")}{" "}
                  {(release.sizeBytes / 1048576).toFixed(1)} MB
                </Text>
                {tv && (
                  <>
                    <Text style={body}>{text("更新说明")}</Text>
                    <Text style={muted}>
                      {release.releaseNotes || text("此版本未提供更新说明。")}
                    </Text>
                  </>
                )}
                <Text style={muted}>
                  {text(
                    "更新会保留节目源、收藏和设置；安装需要你在系统页面确认。",
                  )}
                </Text>
              </>
            ) : state.phase === "checking" || state.phase === "idle" ? (
              <Text style={muted}>
                {text(
                  "检查更新会访问公开发布服务器，不会上传你的节目源或观看记录。",
                )}
              </Text>
            ) : null}
          </>
        )}
        {!tv && (
          <View style={styles.notes}>
            <Text accessibilityRole="header" style={appStyles.heading}>
              {text("版本更新说明")}
            </Text>
            {state.publishedNotes?.releaseNotes ? (
              <>
                <Text style={body}>{state.publishedNotes.version}</Text>
                <Text style={muted}>{state.publishedNotes.releaseNotes}</Text>
              </>
            ) : (
              <Text style={muted}>{text("暂无版本更新说明")}</Text>
            )}
          </View>
        )}
      </View>
    );
  },
);

const styles = StyleSheet.create({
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
  compactContent: { gap: 7 },
  compactHeader: { gap: 5 },
  compactStatus: {
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    flexWrap: "wrap",
  },
  compactAction: {
    alignSelf: "stretch",
    minHeight: 34,
    backgroundColor: "rgba(137,235,224,0.08)",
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
});
