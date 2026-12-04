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
        <BackBar title={t("诊断日志")} onBack={back} />
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.caption}>
            {t("诊断日志保存在本机。遇到闪退，重新打开应用后即可导出。")}
          </Text>
          {error && <ErrorNotice message={t("诊断日志操作失败，请重试。")} />}
          <SettingSection label={t("诊断日志")}>
            <SettingRow
              title={t("导出诊断报告")}
              dimmed={busy}
              onPress={() => {
                void run(() => exportDiagnostics(false));
              }}
            />
            <SettingRow
              title={t("清除日志")}
              dimmed={busy}
              onPress={() => {
                void run(async () => {
                  if (await confirm(t("清除诊断日志？"), "", t("清除日志")))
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
