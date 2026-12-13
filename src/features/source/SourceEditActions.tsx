import type { ReactNode } from "react";
import { View } from "react-native";
import { Button } from "../../components/ui";
import { t } from "../../i18n/core";
import { mobileColors } from "../../mobileTheme";
import { createThemedStyles } from "../../theme";

export function SourceEditActions({
  children,
  onCancel,
  onSubmit,
  label,
  disabled,
  cancelDisabled = false,
}: {
  children?: ReactNode;
  onCancel: () => void;
  onSubmit: () => void;
  label: string;
  disabled: boolean;
  cancelDisabled?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={styles.footer}>
      {children}
      <View style={styles.actions}>
        <Button
          secondary
          style={styles.button}
          label={t("common.cancel")}
          disabled={cancelDisabled}
          onPress={onCancel}
        />
        <Button
          style={styles.button}
          label={label}
          disabled={disabled}
          onPress={onSubmit}
        />
      </View>
    </View>
  );
}

const useStyles = createThemedStyles(({ colors, mode }) => ({
  footer: {
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: mobileColors[mode].divider,
    backgroundColor: colors.bg,
  },
  actions: { flexDirection: "row", gap: 8 },
  button: { flex: 1 },
}));
