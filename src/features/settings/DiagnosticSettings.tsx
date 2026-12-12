import { useTheme } from "../../theme";
import { useRef, useState } from "react";
import { ScrollView, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackBar, ErrorNotice } from "../../components/ui";
import { t } from "../../i18n/core";

import { confirm } from "../common/confirm";
import { ScreenModal } from "../common/ScreenModal";
import { clearDiagnostics, exportDiagnostics } from "./diagnostics";
import { SettingRow, SettingSection } from "./SettingRows";

export function DiagnosticSettings({ onClose }: { onClose: () => void }) {
  const { styles } = useTheme();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(false);
    try {
      await action();
    } catch {
      setError(true);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const back = () => {
    if (!running.current) onClose();
  };

  return (
    <ScreenModal visible animationType="slide" onRequestClose={back}>
      <SafeAreaView style={styles.screen}>
        <BackBar title={t("settings.diagnostics.title")} onBack={back} />
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.caption}>
            {t("settings.diagnostics.description")}
          </Text>
          {error && <ErrorNotice message={t("settings.diagnostics.failed")} />}
          <SettingSection label={t("settings.diagnostics.title")}>
            <SettingRow
              title={t("settings.diagnostics.export")}
              dimmed={busy}
              onPress={() => {
                void run(() => exportDiagnostics(false));
              }}
            />
            <SettingRow
              title={t("settings.diagnostics.clear")}
              dimmed={busy}
              onPress={() => {
                void run(async () => {
                  if (
                    await confirm(
                      t("settings.diagnostics.clearTitle"),
                      "",
                      t("settings.diagnostics.clear"),
                    )
                  )
                    await clearDiagnostics();
                });
              }}
            />
          </SettingSection>
        </ScrollView>
      </SafeAreaView>
    </ScreenModal>
  );
}
