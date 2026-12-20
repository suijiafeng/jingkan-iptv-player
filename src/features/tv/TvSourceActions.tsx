import { useContext, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { TvButton, TvLayoutContext, TvTextScaleContext } from "./TvUi";
import { createTvStyles } from "./tvTheme";
import type { TvSourceFocus } from "./useTvSourceFocus";

export function TvSourceActions({
  focus,
  canSave,
  cancel,
  save,
  disabled = false,
  stopping = false,
  remove,
  children,
}: {
  focus: TvSourceFocus;
  canSave: boolean;
  cancel: () => void;
  save: () => void;
  disabled?: boolean;
  stopping?: boolean;
  remove?: () => void;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const { compact } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);
  const [hintWidth, setHintWidth] = useState(0);
  const target = focus.origin.tag;
  const compactButton = {
    minWidth: compact ? 64 : 76,
    paddingHorizontal: compact ? 8 : 10,
    minHeight: compact ? 36 : 44,
    paddingVertical: compact ? 4 : 8,
  };
  const back = focus.origin.key.startsWith("channel:")
    ? "回到频道"
    : focus.origin.key.startsWith("group:")
      ? "回到分类"
      : focus.origin.key === "search"
        ? "回到搜索"
        : "返回";
  const jump = focus.inFooter
    ? "上键 " + back
    : focus.focus.startsWith("group:") ||
        ["search", "clear", "update", "first"].includes(focus.focus)
      ? ""
      : "右键 操作区";
  return (
    <View style={[styles.row, { paddingVertical: compact ? 8 : 12 }]}>
      {remove && (
        <TvButton
          {...focus.bind("remove")}
          compactAction
          title="移除来源"
          style={[compactButton, styles.remove]}
          danger="subtle"
          disabled={disabled || stopping}
          nextFocusLeft={target}
          nextFocusUp={target}
          onPress={remove}
        />
      )}
      {children}
      <View
        style={styles.hint}
        onLayout={(event) => setHintWidth(event.nativeEvent.layout.width)}
      >
        {!disabled && !stopping && hintWidth >= 84 * scale && (
          <Text
            numberOfLines={1}
            style={[styles.secondary, { fontSize: 13 * scale }]}
          >
            {jump}
          </Text>
        )}
      </View>
      <TvButton
        key={stopping ? "stop" : "cancel"}
        {...focus.bind(stopping ? "stop" : "cancel")}
        compactAction
        title={stopping ? "停止" : "取消"}
        buttonRef={focus.cancel.ref}
        style={compactButton}
        nextFocusUp={target}
        nextFocusForward={target}
        nextFocusLeft={remove ? undefined : target}
        nextFocusRight={canSave ? focus.save.tag : undefined}
        disabled={disabled}
        onPress={cancel}
      />
      <TvButton
        {...focus.bind("save")}
        compactAction
        primaryAction
        title="保存"
        buttonRef={focus.save.ref}
        style={compactButton}
        nextFocusUp={target}
        nextFocusForward={target}
        nextFocusLeft={focus.cancel.tag}
        disabled={!canSave || disabled}
        onPress={save}
      />
    </View>
  );
}
const useStyles = createTvStyles(({ tvColors }) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    borderColor: tvColors.subtleBorder,
  },
  secondary: { color: tvColors.secondary },
  hint: { flex: 1, minWidth: 0, alignItems: "flex-end", paddingRight: 4 },
  remove: { backgroundColor: "transparent", borderColor: "transparent" },
}));
