import React, { useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { BottomSheet } from "../common/BottomSheet";
import { Button, SelectionCheck } from "../../components/ui";
import { t } from "../../i18n/core";
import { createThemedStyles, controls, type } from "../../theme";
import { Chevron, SettingRow } from "./SettingRows";

export interface SettingOption<Value extends string> {
  value: Value;
  label: string;
  accessibilityLanguage?: string;
}

export function SettingChoice<Value extends string>({
  choices,
  preference,
  title,
  icon,
  onSave,
  saveError,
}: {
  choices: readonly SettingOption<Value>[];
  preference: Value;
  title: string;
  icon: React.ReactNode;
  onSave?: (value: Value) => Promise<void>;
  saveError: string;
}) {
  const styles = useStyles();
  const [saving, setSaving] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState(false);
  const running = useRef(false);
  const open = () => {
    setError(false);
    setVisible(true);
  };
  const dismiss = () => {
    if (!running.current) setVisible(false);
  };
  const select = async (value: Value) => {
    if (!onSave || running.current) return;
    if (value === preference) {
      dismiss();
      return;
    }
    running.current = true;
    setSaving(true);
    setError(false);
    try {
      // 持久化成功后才切换，失败时界面与存储仍使用原来的设置。
      await onSave(value);
      setVisible(false);
    } catch {
      setError(true);
    } finally {
      running.current = false;
      setSaving(false);
    }
  };
  const currentLabel = choices.find(
    (choice) => choice.value === preference,
  )?.label;
  return (
    <>
      <SettingRow
        title={title}
        icon={icon}
        value={currentLabel}
        trailing={<Chevron />}
        accessibilityLabel={currentLabel ? `${title} · ${currentLabel}` : title}
        onPress={onSave && !saving ? open : undefined}
      />
      <BottomSheet visible={visible} close={dismiss}>
        <Text accessibilityRole="header" style={styles.heading}>
          {title}
        </Text>
        <ScrollView contentContainerStyle={styles.menuContent}>
          <View accessibilityRole="radiogroup" style={styles.options}>
            {choices.map(({ value, label, accessibilityLanguage }, index) => (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityLanguage={accessibilityLanguage}
                accessibilityState={{
                  checked: preference === value,
                  disabled: !onSave || saving,
                }}
                disabled={!onSave || saving}
                onPress={() => void select(value)}
                style={({ pressed }) => [
                  styles.option,
                  pressed && { opacity: controls.pressedOpacity },
                ]}
              >
                {index > 0 && <View style={styles.divider} />}
                <Text style={styles.label}>{label}</Text>
                <SelectionCheck selected={preference === value} />
              </Pressable>
            ))}
            {error && (
              <Text accessibilityRole="alert" style={styles.error}>
                {saveError}
              </Text>
            )}
          </View>
        </ScrollView>
        <Button
          secondary
          disabled={saving}
          style={styles.cancel}
          label={t("common.cancel")}
          onPress={dismiss}
        />
      </BottomSheet>
    </>
  );
}
const useStyles = createThemedStyles(({ colors }) => ({
  heading: { ...type.rowTitle, color: colors.text, padding: 20 },
  cancel: { margin: 16 },
  menuContent: { paddingHorizontal: 16 },
  options: { paddingVertical: 6 },
  option: {
    minHeight: 53,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  divider: {
    position: "absolute",
    top: 0,
    left: 14,
    right: 14,
    height: 1,
    backgroundColor: colors.line,
  },
  label: { ...type.body, color: colors.text, flexShrink: 1 },
  error: { ...type.muted, color: colors.bad, padding: 12 },
}));
