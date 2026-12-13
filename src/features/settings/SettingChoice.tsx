import React, { useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { BottomSheet } from "../common/BottomSheet";
import { Button } from "../../components/ui";
import { t } from "../../i18n/core";
import { createThemedStyles, controls, sizes, type } from "../../theme";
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
            {choices.map(({ value, label, accessibilityLanguage }) => (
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
                  preference === value && styles.selected,
                  pressed && { opacity: controls.pressedOpacity },
                ]}
              >
                <Text
                  style={[styles.label, preference === value && styles.active]}
                >
                  {label}
                </Text>
                {preference === value && <Text style={styles.active}>✓</Text>}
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
  options: { gap: 4 },
  option: {
    minHeight: sizes.touch,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: controls.radius,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  selected: { backgroundColor: colors.accentSoft },
  label: { ...type.body, color: colors.text, flexShrink: 1 },
  active: { color: colors.accent },
  error: { ...type.muted, color: colors.bad, padding: 12 },
}));
