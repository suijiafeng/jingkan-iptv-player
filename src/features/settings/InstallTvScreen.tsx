import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  ScrollView,
  Text,
  Pressable,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  BackBar,
  Button,
  Card,
  ErrorNotice,
  Notice,
} from "../../components/ui";
import { t } from "../../i18n/core";
import { useTheme } from "../../theme";
import { ScreenModal } from "../common/ScreenModal";
import { confirm } from "../common/confirm";
import {
  formatDownloadProgress,
  formatUpdateSize,
} from "../update/formatUpdateSize";
import {
  TvInstallController,
  validTvAddress,
} from "../update/tvInstallController";
import { tvInstallNative, tvDiscovery } from "../update/tvInstallNative";
import { effectiveTvPort, TvTarget } from "../update/tvTarget";
import { TvAddressField } from "./TvAddressField";
import { TvPackageSheet } from "./TvPackageSheet";

const statusLabels = {
  loading: "tvInstall.loading",
  downloading: "tvInstall.downloading",
  verifying: "update.verifying",
  reading: "tvInstall.reading",
  saving: "tvInstall.saving",
  connecting: "tvInstall.connecting",
  installing: "tvInstall.installing",
} as const;

export function InstallTvScreen({ onClose }: { onClose: () => void }) {
  const { styles, colors } = useTheme();
  const [controller] = useState(() => new TvInstallController(tvInstallNative));
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const { phase, release, saved, downloadedBytes, error } = state;
  const [target] = useState(() => new TvTarget(tvDiscovery));
  const destination = useSyncExternalStore(
    target.subscribe,
    target.getSnapshot,
    target.getSnapshot,
  );
  const { host, port } = destination;
  const [choosing, setChoosing] = useState(false);
  const [submitted, setSubmitted] = useState("");
  const [inputError, setInputError] = useState("");
  const confirming = useRef(false);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (next) => {
      if (next !== "active") target.dismiss();
    });
    void controller.load();
    return () => {
      listener.remove();
      target.dismiss();
      confirming.current = false;
      controller.dispose();
    };
  }, [controller, target]);

  const back = () => {
    if (controller.locked) return;
    if (controller.cancellable) {
      controller.cancel();
      return;
    }
    if (destination.expanded || destination.status === "searching") {
      target.dismiss();
      return;
    }
    onClose();
  };
  const effectivePort = effectiveTvPort(port);
  const address = `${host.trim()}:${effectivePort}`;
  const install = async () => {
    const current = controller.getSnapshot();
    if (
      confirming.current ||
      !saved ||
      !current.useSaved ||
      current.saved !== saved ||
      (current.phase !== "ready" && current.phase !== "error")
    )
      return;
    Keyboard.dismiss();
    target.dismiss();
    if (!validTvAddress(host.trim(), effectivePort)) {
      setInputError(t("tvInstall.error.address"));
      return;
    }
    confirming.current = true;
    try {
      const approved = await confirm(
        t("tvInstall.confirmTitle", { version: saved.version }),
        [
          t("tvInstall.confirmBodyLocal", { address }),
          t("tvInstall.network"),
          t("tvInstall.setup"),
        ].join("\n\n"),
        t("tvInstall.confirm"),
      );
      if (
        !approved ||
        !confirming.current ||
        controller.getSnapshot().saved !== saved ||
        target.getSnapshot().host !== host ||
        effectiveTvPort(target.getSnapshot().port) !== effectivePort
      )
        return;
      target.restoreDefaultPort();
      setInputError("");
      setSubmitted(address);
      void controller.start(host.trim(), effectivePort);
    } catch {
      setInputError(t("tvInstall.error.install"));
    } finally {
      confirming.current = false;
    }
  };

  const locked = controller.locked;
  const cancellable = controller.cancellable;
  const progress =
    phase === "downloading" && release
      ? Math.min(100, Math.floor((downloadedBytes / release.sizeBytes) * 100))
      : undefined;
  let content;
  if (phase === "success") {
    content = (
      <>
        <Notice title={t("tvInstall.success")} body={t("tvInstall.finish")} />
        <Button label={t("common.done")} onPress={onClose} />
      </>
    );
  } else if (phase !== "ready" && phase !== "error") {
    content = (
      <>
        <Card>
          {!!submitted &&
            (phase === "connecting" || phase === "installing") && (
              <Text style={styles.muted}>{submitted}</Text>
            )}
          <View style={styles.row}>
            <ActivityIndicator color={colors.accent} />
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.body, { flex: 1 }]}
            >
              {t(statusLabels[phase])}
            </Text>
          </View>
          {progress !== undefined && release && (
            <Text
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: 100, now: progress }}
              style={styles.muted}
            >
              {formatDownloadProgress(
                progress,
                downloadedBytes,
                release.sizeBytes,
              )}
            </Text>
          )}
        </Card>
        {cancellable && (
          <Button
            secondary
            label={t(
              phase === "downloading"
                ? "update.cancelDownload"
                : "common.cancel",
            )}
            onPress={back}
          />
        )}
      </>
    );
  } else {
    const packageError =
      error === "local" ||
      error === "importTimeout" ||
      error === "verify" ||
      error === "download";
    const failure =
      error && error !== "manifest" && (packageError || submitted === address)
        ? t(`tvInstall.error.${error}`)
        : undefined;
    const clearInputError = () => {
      setSubmitted("");
      setInputError("");
    };
    const openPicker = () => {
      Keyboard.dismiss();
      target.dismiss();
      setInputError("");
      setChoosing(true);
    };
    content = (
      <>
        <TvAddressField
          target={target}
          state={destination}
          onEdit={clearInputError}
        />
        {saved && (
          <Pressable
            accessibilityRole="button"
            accessibilityHint={t("tvInstall.change")}
            onPress={openPicker}
            style={styles.row}
          >
            <Text style={[styles.muted, { flex: 1 }]}>
              {t("tvInstall.saved", {
                version: saved.version,
                size: formatUpdateSize(saved.sizeBytes).replace(/ /g, "\u00a0"),
              })}
            </Text>
            <Text
              style={[styles.muted, { color: colors.accent, maxWidth: "42%" }]}
            >
              {t("tvInstall.change")}
            </Text>
          </Pressable>
        )}
        <ErrorNotice message={inputError || failure} />
        <Button
          style={{ minHeight: 48 }}
          label={t(saved ? "tvInstall.title" : "tvInstall.choose")}
          onPress={saved ? () => void install() : openPicker}
        />
        {choosing && (
          <TvPackageSheet
            controller={controller}
            state={state}
            close={() => setChoosing(false)}
          />
        )}
      </>
    );
  }

  return (
    <ScreenModal
      visible
      sheet={false}
      animationType="slide"
      onRequestClose={back}
    >
      <SafeAreaView style={styles.screen}>
        {locked ? (
          <View style={styles.navigationBar}>
            <Text accessibilityRole="header" style={styles.navigationLabel}>
              {t("tvInstall.title")}
            </Text>
          </View>
        ) : (
          <BackBar title={t("tvInstall.title")} onBack={back} />
        )}
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
        >
          {content}
        </ScrollView>
      </SafeAreaView>
    </ScreenModal>
  );
}
