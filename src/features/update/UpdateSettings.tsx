import { useRef, useState } from "react";
import { ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackBar } from "../../components/ui";
import { t } from "../../i18n/core";
import { styles } from "../../theme";
import { ScreenModal } from "../common/ScreenModal";
import { Chevron, SettingRow } from "../settings/SettingRows";
import { SettingIcon } from "../settings/SettingIcon";
import { UpdatePanel, type UpdatePanelHandle } from "./UpdatePanel";

export function UpdateSettings() {
  const [open, setOpen] = useState(false);
  const panel = useRef<UpdatePanelHandle>(null);
  const back = () => {
    if (!panel.current?.back()) setOpen(false);
  };
  return (
    <>
      <SettingRow
        title={t("检查更新")}
        icon={<SettingIcon name="about" />}
        trailing={<Chevron />}
        onPress={() => setOpen(true)}
      />
      <ScreenModal visible={open} onRequestClose={back} animationType="slide">
        <SafeAreaView
          style={styles.screen}
          edges={["top", "bottom", "left", "right"]}
        >
          <BackBar title={t("检查更新")} onBack={back} />
          <ScrollView contentContainerStyle={styles.content}>
            {open ? <UpdatePanel ref={panel} /> : null}
          </ScrollView>
        </SafeAreaView>
      </ScreenModal>
    </>
  );
}
