import { t } from "../../i18n/core";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenModal } from "../common/ScreenModal";
import { Button } from "../../components/ui";
import type { SourceKind } from "../../domain/types";
import {
  controls,
  createThemedStyles,
  radii,
  useTheme,
  sizes,
} from "../../theme";

const brandIcon = require("../../../assets/icon.png");

/** 引导的结束方式：开始添加第一份节目单，或者稍后再添加。 */
export type GuideExit = SourceKind | null;

/** 首次使用引导：一页说明应用用途，然后提供两种添加节目单方式。联网、移动数据及本地存储在实际发生时，通过许可对话框或“关于”解释，不在这里提前铺陈。 */
export function FirstRunGuide({
  visible,
  onFinish,
}: {
  visible: boolean;
  onFinish: (exit: GuideExit) => void;
}) {
  const { styles } = useTheme();
  const guideStyles = useGuideStyles();
  return (
    <ScreenModal
      sheet={false}
      visible={visible}
      animationType="fade"
      onRequestClose={() => onFinish(null)}
    >
      <SafeAreaView
        style={styles.screen}
        edges={["top", "bottom", "left", "right"]}
      >
        <View style={guideStyles.topBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("consent.background.later")}
            onPress={() => onFinish(null)}
            style={({ pressed }) => [
              guideStyles.later,
              pressed && guideStyles.laterPressed,
            ]}
          >
            <Text style={guideStyles.laterText}>
              {t("consent.background.later")}
            </Text>
          </Pressable>
        </View>
        <ScrollView
          style={guideStyles.scroller}
          contentContainerStyle={guideStyles.content}
        >
          <View style={guideStyles.page}>
            <Image
              accessible={false}
              source={brandIcon}
              style={guideStyles.mark}
            />
            <Text accessibilityRole="header" style={guideStyles.title}>
              {t("app.name")}
            </Text>
            <Text style={guideStyles.body}>{t("onboarding.headline")}</Text>
            <View style={guideStyles.actions}>
              <Button
                label={t("onboarding.addLink")}
                onPress={() => onFinish("url")}
              />
              <Button
                label={t("library.importFile")}
                secondary
                onPress={() => onFinish("file")}
              />
            </View>
            <Text style={guideStyles.note}>{t("onboarding.description")}</Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </ScreenModal>
  );
}

const useGuideStyles = createThemedStyles(({ styles, colors }) => ({
  topBar: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    minHeight: sizes.touch,
    paddingHorizontal: 20,
  },
  later: {
    minHeight: sizes.touch,
    paddingHorizontal: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  laterPressed: { opacity: controls.pressedOpacity },
  laterText: { ...styles.muted },
  scroller: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center" },
  page: {
    alignSelf: "center",
    alignItems: "center",
    width: "100%",
    maxWidth: 440,
    paddingHorizontal: 24,
    paddingVertical: 32,
    gap: 8,
  },
  mark: {
    width: 64,
    height: 64,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 8,
  },
  title: {
    ...styles.title,
    fontSize: 28,
    lineHeight: 36,
    textAlign: "center",
  },
  body: { ...styles.body, color: colors.muted, textAlign: "center" },
  actions: { width: "100%", marginTop: 20, gap: 10, marginBottom: 8 },
  note: { ...styles.muted, textAlign: "center" },
}));
