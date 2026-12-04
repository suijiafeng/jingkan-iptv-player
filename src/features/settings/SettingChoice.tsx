import React, { useRef, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { createThemedStyles, controls, sizes, type } from "../../theme";
import { SettingRow } from "./SettingRows";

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
  const [anchor, setAnchor] = useState<{
    right: number;
    top: number;
    bottom: number;
  } | null>(null);
  const [error, setError] = useState(false);
  const trigger = useRef<React.ComponentRef<typeof View>>(null);
  const running = useRef(false);
  const { width, height } = useWindowDimensions();
  const menuWidth = Math.min(224, width - 32);
  const open = () => {
    if (running.current) return;
    setError(false);
    trigger.current?.measureInWindow(
      (windowX, windowY, measuredWidth, measuredHeight) => {
        setAnchor({
          right: windowX + measuredWidth,
          top: windowY,
          bottom: windowY + measuredHeight,
        });
      },
    );
  };
  const dismiss = () => {
    if (!running.current) setAnchor(null);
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
      setAnchor(null);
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
  const showBelow = !anchor || height - anchor.bottom >= anchor.top;
  const offset = anchor
    ? showBelow
      ? anchor.bottom + 6
      : height - anchor.top + 6
    : 0;
  return (
    <>
      <View ref={trigger} collapsable={false}>
        <SettingRow
          title={title}
          icon={icon}
          value={currentLabel}
          accessibilityLabel={
            currentLabel ? `${title} · ${currentLabel}` : title
          }
          trailing={<Text style={styles.arrow}>{anchor ? "▴" : "▾"}</Text>}
          onPress={onSave && !saving ? open : undefined}
        />
      </View>
      <Modal
        visible={anchor !== null}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={dismiss}
      >
        {anchor && (
          <View style={styles.overlay}>
            <Pressable
              accessible={false}
              importantForAccessibility="no"
              onPress={dismiss}
              style={StyleSheet.absoluteFill}
            />
            <View
              accessibilityViewIsModal
              style={[
                styles.menu,
                {
                  width: menuWidth,
                  left: Math.max(
                    16,
                    Math.min(anchor.right - menuWidth, width - menuWidth - 16),
                  ),
                  maxHeight: Math.max(1, height - offset - 16),
                  ...(showBelow ? { top: offset } : { bottom: offset }),
                },
              ]}
            >
              <ScrollView
                bounces={false}
                contentContainerStyle={styles.menuContent}
              >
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
                        style={[
                          styles.label,
                          preference === value && styles.active,
                        ]}
                      >
                        {label}
                      </Text>
                      {preference === value && (
                        <Text style={styles.active}>✓</Text>
                      )}
                    </Pressable>
                  ))}
                  {error && (
                    <Text accessibilityRole="alert" style={styles.error}>
                      {saveError}
                    </Text>
                  )}
                </View>
              </ScrollView>
            </View>
          </View>
        )}
      </Modal>
    </>
  );
}
const useStyles = createThemedStyles(({ colors }) => ({
  arrow: { ...type.body, color: colors.accent, paddingHorizontal: 4 },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.18)" },
  menu: {
    position: "absolute",
    borderRadius: 14,
    borderColor: colors.line,
    borderWidth: 1,
    backgroundColor: colors.surface,
    overflow: "hidden",
  },
  menuContent: { padding: 8 },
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
