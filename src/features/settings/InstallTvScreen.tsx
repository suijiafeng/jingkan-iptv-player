import {
  type ComponentRef,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  Text,
  TextInput,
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
import { tvInstallNative } from "../update/tvInstallNative";

const statusLabels = {
  loading: "tvInstall.loading",
  downloading: "tvInstall.downloading",
  verifying: "update.verifying",
  connecting: "tvInstall.connecting",
  installing: "tvInstall.installing",
} as const;

export function InstallTvScreen({ onClose }: { onClose: () => void }) {
  const { styles, colors } = useTheme();
  const [controller] = useState(() => new TvInstallController(tvInstallNative));
  const { phase, release, downloadedBytes, error } = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const [host, setHost] = useState("");
  const [port, setPort] = useState("5555");
  const [submitted, setSubmitted] = useState("");
  const [inputError, setInputError] = useState("");
  const portField = useRef<ComponentRef<typeof TextInput>>(null);
  const confirming = useRef(false);
  useEffect(() => {
    void controller.load();
    return () => {
      confirming.current = false;
      controller.dispose();
    };
  }, [controller]);

  const back = () => {
    const current = controller.getSnapshot().phase;
    if (current === "connecting" || current === "installing") return;
    if (current === "downloading" || current === "verifying") {
      controller.cancel();
      return;
    }
    onClose();
  };
  const address = `${host.trim()}:${port.trim()}`;
  const install = async () => {
    const current = controller.getSnapshot();
    if (
      confirming.current ||
      !release ||
      current.release !== release ||
      (current.phase !== "ready" && current.phase !== "error")
    )
      return;
    Keyboard.dismiss();
    if (!validTvAddress(host.trim(), port.trim())) {
      setInputError(t("tvInstall.error.address"));
      return;
    }
    confirming.current = true;
    try {
      const approved = await confirm(
        t("tvInstall.confirmTitle", { version: release.version }),
        t("tvInstall.confirmBody", { address }),
        t("tvInstall.confirm"),
      );
      if (!approved || !confirming.current) return;
      setInputError("");
      setSubmitted(address);
      void controller.start(host.trim(), port.trim());
    } catch {
      setInputError(t("tvInstall.error.install"));
    } finally {
      confirming.current = false;
    }
  };

  const locked = phase === "connecting" || phase === "installing";
  const cancellable = phase === "downloading" || phase === "verifying";
  const progress =
    phase === "downloading" && release
      ? Math.min(100, Math.floor((downloadedBytes / release.sizeBytes) * 100))
      : undefined;
  let content;
  if (phase === "success" || error === "newer") {
    content = (
      <>
        <Notice
          title={t(
            phase === "success" ? "tvInstall.success" : "tvInstall.error.newer",
          )}
          body={t("tvInstall.finish")}
        />
        <Button label={t("common.done")} onPress={onClose} />
      </>
    );
  } else if (phase !== "ready" && phase !== "error") {
    content = (
      <>
        <Card>
          {!!submitted && <Text style={styles.muted}>{submitted}</Text>}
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
  } else if (!release) {
    content = (
      <>
        <ErrorNotice message={t("tvInstall.error.manifest")} />
        <Button
          label={t("update.recheck")}
          onPress={() => void controller.load()}
        />
      </>
    );
  } else {
    const failure =
      error && submitted === address
        ? t(`tvInstall.error.${error}`)
        : undefined;
    content = (
      <>
        <Text style={styles.body}>{t("tvInstall.network")}</Text>
        <Text style={styles.muted}>{t("tvInstall.setup")}</Text>
        <Card>
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{t("tvInstall.address")}</Text>
            <TextInput
              accessibilityLabel={t("tvInstall.address")}
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="192.168.1.100"
              placeholderTextColor={colors.muted}
              value={host}
              onChangeText={(value) => {
                setHost(value);
                setInputError("");
              }}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => portField.current?.focus()}
            />
          </View>
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{t("tvInstall.port")}</Text>
            <TextInput
              ref={portField}
              accessibilityLabel={t("tvInstall.port")}
              style={styles.input}
              keyboardType="number-pad"
              selectTextOnFocus
              returnKeyType="done"
              value={port}
              onChangeText={(value) => {
                setPort(value);
                setInputError("");
              }}
            />
            <Text style={styles.caption}>{t("tvInstall.portHint")}</Text>
          </View>
        </Card>
        <ErrorNotice message={inputError || failure} />
        <Button
          label={t("tvInstall.title")}
          disabled={!host.trim() || !port.trim()}
          onPress={() => void install()}
        />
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
          {release && (
            <Text style={styles.heading}>
              {t("tvInstall.release", {
                version: release.version,
                size: formatUpdateSize(release.sizeBytes),
              })}
            </Text>
          )}
          {content}
        </ScrollView>
      </SafeAreaView>
    </ScreenModal>
  );
}
