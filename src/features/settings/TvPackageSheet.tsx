import { type ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Button } from "../../components/ui";
import { t } from "../../i18n/core";
import { controls, createThemedStyles, useTheme } from "../../theme";
import { BottomSheet } from "../common/BottomSheet";
import { formatUpdateSize } from "../update/formatUpdateSize";
import type { TvInstallController } from "../update/tvInstallController";
import { Chevron } from "./SettingRows";

function PackageChoice({
  title,
  detail,
  icon,
  disabled,
  onPress,
}: {
  title: string;
  detail: string;
  icon: ReactNode;
  disabled?: boolean;
  onPress: () => void;
}) {
  const ui = usePackageStyles();
  const { styles } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      style={({ pressed }) => [ui.choice, pressed && ui.pressed]}
      onPress={onPress}
    >
      <View accessible={false} style={ui.icon}>
        {icon}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.body, { fontWeight: "500" }]}>{title}</Text>
        <Text style={styles.muted}>{detail}</Text>
      </View>
      {!disabled && <Chevron />}
    </Pressable>
  );
}

export function TvPackageSheet({
  controller,
  state,
  close,
}: {
  controller: TvInstallController;
  state: ReturnType<TvInstallController["getSnapshot"]>;
  close: () => void;
}) {
  const { styles } = useTheme();
  const ui = usePackageStyles();
  const { checking, saved, savedReadFailed, release } = state;
  const cached = !!saved && saved.sha256 === release?.sha256;
  return (
    <BottomSheet visible close={close}>
      <ScrollView contentContainerStyle={ui.sheet}>
        <Text accessibilityRole="header" style={styles.heading}>
          {t("tvInstall.source")}
        </Text>
        <PackageChoice
          title={t(
            !checking && !release ? "update.recheck" : "tvInstall.preload",
          )}
          detail={
            checking
              ? t("tvInstall.loading")
              : release
                ? t(cached ? "tvInstall.saved" : "tvInstall.release", {
                    version: release.version,
                    size: formatUpdateSize(release.sizeBytes),
                  })
                : t("tvInstall.offline")
          }
          icon={
            <>
              <View style={ui.shaft} />
              <View style={ui.tip} />
              <View style={ui.tray} />
            </>
          }
          disabled={checking}
          onPress={() => {
            if (!release) {
              void controller.recheckManifest();
              return;
            }
            close();
            if (!cached) void controller.preload();
          }}
        />
        <View style={ui.divider} />
        <PackageChoice
          title={t("tvInstall.pickApk")}
          detail={t("tvInstall.localFile")}
          icon={
            <>
              <View style={ui.folderTab} />
              <View style={ui.folder} />
            </>
          }
          onPress={() => {
            close();
            void controller.manageSaved("pick");
          }}
        />
        {(saved || savedReadFailed) && (
          <Button
            label={t("tvInstall.clearSaved")}
            danger
            onPress={() => {
              close();
              void controller.manageSaved("clear");
            }}
          />
        )}
        <Button
          style={{ marginTop: 12, minHeight: 48 }}
          secondary
          label={t("common.cancel")}
          onPress={close}
        />
      </ScrollView>
    </BottomSheet>
  );
}

const usePackageStyles = createThemedStyles(({ styles, colors }) => ({
  sheet: { padding: 20, paddingTop: 22, gap: 4 },
  choice: { ...styles.row, paddingVertical: 12, minHeight: 68 },
  divider: { height: 1, backgroundColor: colors.line },
  icon: { width: 28, height: 24, alignItems: "center" },
  pressed: { opacity: controls.pressedOpacity },
  shaft: { width: 2, height: 14, marginTop: 2, backgroundColor: colors.accent },
  tip: {
    position: "absolute",
    top: 6,
    width: 10,
    height: 10,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderColor: colors.accent,
    transform: [{ rotate: "45deg" }],
  },
  tray: {
    width: 20,
    height: 7,
    borderWidth: 2,
    borderTopWidth: 0,
    borderColor: colors.accent,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  folderTab: {
    position: "absolute",
    top: 2,
    left: 3,
    width: 11,
    height: 7,
    borderWidth: 2,
    borderColor: colors.accent,
    borderRadius: 3,
  },
  folder: {
    width: 22,
    height: 15,
    marginTop: 6,
    backgroundColor: colors.surface,
    borderRadius: 3,
    borderColor: colors.accent,
    borderWidth: 2,
  },
}));
