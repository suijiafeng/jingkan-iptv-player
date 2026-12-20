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
  NativeModules,
  TextInput,
  Text,
  View,
  type PressableProps,
} from "react-native";
import { TvIcon } from "./TvIcon";
import { createTvStyles, useTvTheme } from "./tvTheme";
import { TvButton, TvLayoutContext, TvTextScaleContext } from "./TvUi";

export interface FieldHandle {
  back(): boolean;
}

async function hasPhysicalKeyboard(): Promise<boolean> {
  try {
    return (await NativeModules.TvInput?.hasPhysicalKeyboard()) === true;
  } catch {
    // 旧构建和不支持查询的电视仍可按遥控器返回退出编辑。
    return false;
  }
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
    inlineLabel?: boolean;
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
    inlineLabel,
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
  const hideFrame = useRef<number | undefined>(undefined);
  const hideRequest = useRef(0);
  const cancelHide = useCallback(() => {
    ++hideRequest.current;
    if (hideFrame.current !== undefined)
      cancelAnimationFrame(hideFrame.current);
    hideFrame.current = undefined;
  }, []);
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
    // 只响应本次编辑实际弹出的输入法。硬键盘继续输入或切换输入法时保留编辑态。
    let shown = false;
    const show = Keyboard.addListener("keyboardDidShow", () => {
      if (sequence.current !== session || !input.current?.isFocused()) return;
      shown = true;
      cancelHide();
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      if (!shown || sequence.current !== session || !input.current?.isFocused())
        return;
      shown = false;
      const request = ++hideRequest.current;
      // 接入实体键盘也会收起输入法。查询期间重新输入、切换输入法或离开时放弃恢复。
      void hasPhysicalKeyboard().then((physical) => {
        if (physical || hideRequest.current !== request) return;
        hideFrame.current = requestAnimationFrame(() => {
          hideFrame.current = undefined;
          if (
            sequence.current === session &&
            input.current?.isFocused() &&
            !Keyboard.isVisible()
          )
            finish(true);
        });
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelHide();
      show.remove();
      hide.remove();
    };
  }, [editing, session, finish, cancelHide]);
  useEffect(
    () => () => {
      ++sequence.current;
      if (blurFrame.current !== undefined)
        cancelAnimationFrame(blurFrame.current);
    },
    [],
  );
  return (
    <View
      style={
        compact ? styles.grow : [styles.field, inlineLabel && styles.inline]
      }
    >
      {!compact ? (
        <Text style={[styles.secondary, { fontSize: 14 * scale }]}>
          {label}
        </Text>
      ) : null}
      {editing ? (
        <TextInput
          ref={input}
          value={value}
          onChangeText={(text) => {
            cancelHide();
            onChange(text);
          }}
          accessibilityLabel={label}
          placeholder={placeholder}
          placeholderTextColor={tvColors.secondary}
          editable={!disabled}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={url ? "url" : "default"}
          maxLength={url ? 8192 : compact ? 120 : 60}
          returnKeyType="done"
          style={[
            styles.input,
            compactFrame && styles.denseButton,
            inlineLabel && styles.grow,
            { fontSize: 17 * scale },
          ]}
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
          style={[
            styles.inputButton,
            compactFrame && styles.denseButton,
            inlineLabel && styles.grow,
          ]}
          disabled={disabled}
          nextFocusLeft={nextFocusLeft}
          nextFocusDown={nextFocusDown}
          nextFocusRight={nextFocusRight}
          nextFocusForward={nextFocusForward}
          buttonRef={buttonRef}
          active={active}
          accessibilityLabel={value ? label + "，" + value : label}
          leading={
            compact
              ? (color) => <TvIcon name="search" color={color} />
              : undefined
          }
          trailing={
            !compact
              ? (color) => <TvIcon name="edit" color={color} />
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
  field: { gap: 8 },
  inline: { flexDirection: "row", alignItems: "center" },
  secondary: { color: tvColors.secondary },
  inputButton: { minHeight: 48, backgroundColor: tvColors.panel },
  denseButton: { minHeight: 40, paddingVertical: 4 },
  input: {
    minHeight: 48,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: tvColors.selected,
    color: tvColors.text,
  },
}));
