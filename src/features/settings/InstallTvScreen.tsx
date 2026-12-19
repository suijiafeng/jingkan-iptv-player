import {
  type ComponentRef,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ActivityIndicator,
  AppState,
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
import {
  tvInstallNative,
  tvDiscovery,
  type NearbyTv,
} from "../update/tvInstallNative";

const statusLabels = {
  loading: "tvInstall.loading",
  downloading: "tvInstall.downloading",
  verifying: "update.verifying",
  saving: "tvInstall.saving",
  connecting: "tvInstall.connecting",
  installing: "tvInstall.installing",
} as const;

function NearbyTvs({
  host,
  onSelect,
}: {
  host: string;
  onSelect: (ip: string) => void;
}) {
  const { styles, colors } = useTheme();
  const [devices, setDevices] = useState<NearbyTv[]>([]);
  const [state, setState] = useState<"searching" | "ready" | "failed">(
    "searching",
  );
  const [request, setRequest] = useState(0);
  useEffect(() => {
    let generation = 0;
    function stop() {
      generation++;
      tvDiscovery.stop();
    }
    function search() {
      const id = ++generation;
      setState("searching");
      setDevices([]);
      void tvDiscovery.discover().then(
        (items) => {
          if (id !== generation) return;
          setDevices(items.filter((item) => validTvAddress(item.ip, "5555")));
          setState("ready");
        },
        () => {
          if (id === generation) setState("failed");
        },
      );
    }
    if (AppState.currentState === "active") search();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") search();
      else stop();
    });
    return () => {
      subscription.remove();
      stop();
    };
  }, [request]);

  return (
    <Card>
      <View style={styles.row}>
        <Text style={[styles.body, { flex: 1 }]}>{t("tvInstall.nearby")}</Text>
        {state === "searching" ? (
          <ActivityIndicator color={colors.accent} />
        ) : (
          <Button
            label={t("tvInstall.searchAgain")}
            compact
            secondary
            onPress={() => setRequest((previous) => previous + 1)}
          />
        )}
      </View>
      <Text accessibilityLiveRegion="polite" style={styles.muted}>
        {t(
          state === "searching"
            ? "tvInstall.searching"
            : state === "failed"
              ? "tvInstall.searchFailed"
              : devices.length
                ? "tvInstall.searchHint"
                : "tvInstall.searchEmpty",
        )}
      </Text>
      {devices.map((device) => (
        <Button
          key={device.ip}
          label={device.name + " · " + device.ip}
          compact
          secondary
          selected={host === device.ip}
          onPress={() => onSelect(device.ip)}
        />
      ))}
    </Card>
  );
}

export function InstallTvScreen({ onClose }: { onClose: () => void }) {
  const { styles, colors } = useTheme();
  const [controller] = useState(() => new TvInstallController(tvInstallNative));
  const {
    phase,
    release,
    saved,
    savedReadFailed,
    useSaved,
    checking,
    downloadedBytes,
    error,
  } = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const selected = useSaved ? saved : release;
  const [host, setHost] = useState("");
  const [manual, setManual] = useState(false);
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
    if (controller.locked) return;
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
      !selected ||
      (current.useSaved ? current.saved : current.release) !== selected ||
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
        t("tvInstall.confirmTitle", { version: selected.version }),
        t(useSaved ? "tvInstall.confirmBodyLocal" : "tvInstall.confirmBody", {
          address,
        }),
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

  const locked = controller.locked;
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
          {!!submitted && phase !== "saving" && (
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
      error === "local" || error === "verify" || error === "download";
    const failure =
      error && error !== "manifest" && (packageError || submitted === address)
        ? t(`tvInstall.error.${error}`)
        : undefined;
    const prepare = () => {
      setSubmitted("");
      setInputError("");
      Keyboard.dismiss();
    };
    const canDownload = release && saved?.sha256 !== release.sha256;
    content = (
      <>
        <Card>
          {saved && (
            <Text style={[styles.body, { color: colors.accent }]}>
              {t("tvInstall.saved", {
                version: saved.version,
                size: formatUpdateSize(saved.sizeBytes),
              })}
            </Text>
          )}
          {checking ? (
            <Text style={styles.muted}>{t("tvInstall.loading")}</Text>
          ) : (
            !release && (
              <>
                <Text style={styles.muted}>{t("tvInstall.offline")}</Text>
                <Button
                  label={t("update.recheck")}
                  secondary
                  onPress={() => void controller.load()}
                />
              </>
            )
          )}
          {saved && release && canDownload && (
            <Button
              secondary
              label={
                useSaved
                  ? t("tvInstall.online", { version: release.version })
                  : t("tvInstall.useSaved")
              }
              onPress={() => {
                prepare();
                controller.selectSaved(!useSaved);
              }}
            />
          )}
          <View style={styles.row}>
            {canDownload && !useSaved && (
              <Button
                compact
                secondary
                style={{ flex: 1 }}
                label={t("tvInstall.preload")}
                onPress={() => {
                  prepare();
                  void controller.preload();
                }}
              />
            )}
            <Button
              compact
              secondary
              style={{ flex: 1 }}
              label={t("tvInstall.pickApk")}
              onPress={() => {
                prepare();
                void controller.manageSaved("pick");
              }}
            />
          </View>
          {(saved || savedReadFailed) && (
            <Button
              secondary
              compact
              label={t("tvInstall.clearSaved")}
              onPress={() => {
                prepare();
                void controller.manageSaved("clear");
              }}
            />
          )}
          <Text style={styles.caption}>{t("tvInstall.localHint")}</Text>
          {packageError && <ErrorNotice message={failure} />}
        </Card>
        <Text style={styles.body}>{t("tvInstall.network")}</Text>
        <Text style={styles.muted}>{t("tvInstall.setup")}</Text>
        <NearbyTvs
          host={host.trim()}
          onSelect={(ip) => {
            Keyboard.dismiss();
            setInputError("");
            setHost(ip);
            setManual(false);
            setPort("5555");
          }}
        />
        {!manual ? (
          <>
            {!!host && (
              <Text style={styles.body}>
                {t("tvInstall.address")} · {address}
              </Text>
            )}
            <Button
              label={t("tvInstall.manual")}
              secondary
              compact
              onPress={() => setManual(true)}
            />
          </>
        ) : (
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
        )}
        <ErrorNotice
          message={inputError || (packageError ? undefined : failure)}
        />
        <Button
          label={t("tvInstall.title")}
          disabled={!selected || !host.trim() || !port.trim()}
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
          {selected && (
            <Text style={styles.heading}>
              {t("tvInstall.release", {
                version: selected.version,
                size: formatUpdateSize(selected.sizeBytes),
              })}
            </Text>
          )}
          {content}
        </ScrollView>
      </SafeAreaView>
    </ScreenModal>
  );
}
