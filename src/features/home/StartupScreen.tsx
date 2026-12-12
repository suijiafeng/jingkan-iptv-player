import { useTheme } from "../../theme";
import { t } from "../../i18n/core";
import React from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Heading, Notice } from "../../components/ui";

/** 本地数据库打开期间显示；打开失败时提供重试。 */
export function StartupScreen({
  failed,
  onRetry,
}: {
  failed: boolean;
  onRetry: () => void;
}) {
  const { styles, colors } = useTheme();
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.content}>
        <Heading title={t("app.name")} subtitle={t("onboarding.tagline")} />
        {failed ? (
          <>
            <Notice title={t("library.openFailed")} error />
            <Button label={t("library.reopen")} onPress={onRetry} />
          </>
        ) : (
          <ActivityIndicator color={colors.accent} />
        )}
      </View>
    </SafeAreaView>
  );
}
