import { useTheme } from "../../theme";
import { t } from "../../i18n/core";
import React from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Heading, Notice } from "../../components/ui";

/** 本地数据库打开期间显示；打开失败时提供重试。 */
export function StartupScreen({
  error,
  onRetry,
}: {
  error: string;
  onRetry: () => void;
}) {
  const { styles, colors } = useTheme();
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.content}>
        <Heading title={t("静看 TV")} subtitle={t("只留下你想看的频道")} />
        {error ? (
          <>
            <Notice title={error} error />
            <Button label={t("重新打开本地资料")} onPress={onRetry} />
          </>
        ) : (
          <ActivityIndicator color={colors.accent} />
        )}
      </View>
    </SafeAreaView>
  );
}
