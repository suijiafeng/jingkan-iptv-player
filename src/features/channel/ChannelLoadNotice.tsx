import { createThemedStyles, useTheme } from "../../theme";
import { t } from "../../i18n/core";
import React from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { Button } from "../../components/ui";

/** 频道页和播放器共享此提示，避免部分列表读取失败时悄无声息。 */
export function ChannelLoadNotice({
  loading = false,
  error,
  onRetry,
}: {
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
}) {
  const { colors, styles } = useTheme();
  const noticeStyles = useNoticeStyles();
  if (!loading && !error) return null;
  return (
    <View style={noticeStyles.container}>
      <View style={noticeStyles.message}>
        {!error && <ActivityIndicator size="small" color={colors.accent} />}
        <Text
          accessibilityRole={error ? "alert" : "text"}
          accessibilityLiveRegion="polite"
          style={[
            styles.muted,
            noticeStyles.copy,
            !!error && noticeStyles.error,
          ]}
        >
          {error || t("library.loadingMore")}
        </Text>
      </View>
      {!!error && onRetry && (
        <Button secondary label={t("library.retry")} onPress={onRetry} />
      )}
    </View>
  );
}

const useNoticeStyles = createThemedStyles(({ colors }) => ({
  container: { gap: 8, paddingVertical: 8 },
  message: { flexDirection: "row", alignItems: "center", gap: 8 },
  copy: { flex: 1 },
  error: { color: colors.bad },
}));
