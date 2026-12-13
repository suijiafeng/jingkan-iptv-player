import {
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentRef,
  type Ref,
} from "react";
import {
  Keyboard,
  TextInput,
  Text,
  View,
  type PressableProps,
} from "react-native";
import { SettingIcon } from "../settings/SettingIcon";
import { createTvStyles, useTvTheme } from "./tvTheme";
import { TvButton, TvLayoutContext, TvTextScaleContext } from "./TvUi";

function SearchIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 20, height: 20 }}>
      <View
        style={{
          width: 15,
          height: 15,
          borderRadius: 8,
          borderWidth: 1.6,
          borderColor: color,
        }}
      />
      <View
        style={{
          position: "absolute",
          top: 15,
          left: 12,
          width: 8,
          height: 2,
          backgroundColor: color,
          transform: [{ rotate: "45deg" }],
        }}
      />
    </View>
  );
}
export interface FieldHandle {
  back(): boolean;
}
export const TvSourceField = forwardRef<
  FieldHandle,
  {
    label: string;
    placeholder?: string;
    value: string;
    onChange(value: string): void;
    disabled?: boolean;
    url?: boolean;
    compact?: boolean;
    preferred?: boolean;
    nextFocusLeft?: number;
    nextFocusDown?: number;
    nextFocusRight?: number;
    nextFocusForward?: number;
    buttonRef?: Ref<ComponentRef<typeof View>>;
    active?: boolean;
    onFocus: NonNullable<PressableProps["onFocus"]>;
  }
>(function TvSourceField(
  {
    label,
    placeholder = label,
    value,
    onChange,
    disabled,
    url,
    compact,
    preferred,
    nextFocusLeft,
    nextFocusDown,
    nextFocusRight,
    nextFocusForward,
    buttonRef,
    active,
    onFocus,
  },
  ref,
) {
  const { tvColors } = useTvTheme();
  const styles = useStyles();
  const scale = useContext(TvTextScaleContext);
  const { compact: compactFrame } = useContext(TvLayoutContext);
  const [editing, setEditing] = useState(false);
  const [session, setSession] = useState(0);
  const [preferButton, setPreferButton] = useState(false);
  const sequence = useRef(0);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const blurFrame = useRef<number | undefined>(undefined);
  const finish = useCallback((dismiss: boolean) => {
    ++sequence.current;
    if (blurFrame.current !== undefined)
      cancelAnimationFrame(blurFrame.current);
    if (dismiss) {
      Keyboard.dismiss();
      input.current?.blur();
    }
    setEditing(false);
    setPreferButton(dismiss);
  }, []);
  useImperativeHandle(ref, () => ({
    back: () => {
      if (!editing) return false;

      finish(true);
      return true;
    },
  }));
  useEffect(() => {
    if (!editing) return;
    const frame = requestAnimationFrame(() => {
      if (sequence.current === session) input.current?.focus();
    });
    // Android 的输入法会先消费返回键，收起时一并恢复方向键导航。
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      if (sequence.current === session && input.current?.isFocused())
        finish(true);
    });
    return () => {
      cancelAnimationFrame(frame);
      hide.remove();
    };
  }, [editing, session, finish]);
  useEffect(
    () => () => {
      ++sequence.current;
      if (blurFrame.current !== undefined)
        cancelAnimationFrame(blurFrame.current);
    },
    [],
  );
  return (
    <View style={compact ? styles.grow : styles.field}>
      {!compact ? (
        <Text style={[styles.secondary, { fontSize: 14 * scale }]}>
          {label}
        </Text>
      ) : null}
      {editing ? (
        <TextInput
          ref={input}
          value={value}
          onChangeText={onChange}
          accessibilityLabel={label}
          placeholder={placeholder}
          placeholderTextColor={tvColors.secondary}
          editable={!disabled}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={url ? "url" : "default"}
          maxLength={url ? 8192 : compact ? 120 : 60}
          returnKeyType="done"
          style={[styles.input, { fontSize: 17 * scale }]}
          onSubmitEditing={() => finish(true)}
          onBlur={() => {
            if (sequence.current !== session) return;
            blurFrame.current = requestAnimationFrame(() => {
              if (sequence.current === session && !input.current?.isFocused())
                finish(false);
            });
          }}
        />
      ) : (
        <TvButton
          title={value || placeholder}
          marquee
          style={[styles.inputButton, compactFrame && styles.denseButton]}
          disabled={disabled}
          nextFocusLeft={nextFocusLeft}
          nextFocusDown={nextFocusDown}
          nextFocusRight={nextFocusRight}
          nextFocusForward={nextFocusForward}
          buttonRef={buttonRef}
          active={active}
          accessibilityLabel={value ? label + "，" + value : label}
          leading={
            compact ? (color) => <SearchIcon color={color} /> : undefined
          }
          trailing={
            !compact
              ? (color) => <SettingIcon name="edit" color={color} />
              : undefined
          }
          preferred={preferred || preferButton}
          onFocus={(event) => {
            setPreferButton(false);
            onFocus(event);
          }}
          onPress={() => {
            setSession(++sequence.current);
            setEditing(true);
          }}
        />
      )}
    </View>
  );
});

const useStyles = createTvStyles(({ tvColors }) => ({
  grow: { flex: 1, minWidth: 0 },
  field: { gap: 6 },
  secondary: { color: tvColors.secondary },
  inputButton: { minHeight: 46, backgroundColor: tvColors.panel },
  denseButton: { minHeight: 38, paddingVertical: 4 },
  input: {
    minHeight: 46,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: tvColors.selected,
    color: tvColors.text,
  },
}));
