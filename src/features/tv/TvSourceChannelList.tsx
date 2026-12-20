import { memo, useContext, useState } from "react";
import {
  type PressableProps,
  FlatList,
  Pressable,
  Text,
  View,
} from "react-native";
import { TvMarqueeText } from "./TvMarqueeText";
import { createTvStyles, useTvTheme } from "./tvTheme";
import { TvIcon } from "./TvIcon";
import { TvLayoutContext, TvTextScaleContext } from "./TvUi";
import type { TvSourceFocus } from "./useTvSourceFocus";
import type { TvChannelChoices } from "./useTvChannelChoices";
import type { TvSourceChoice } from "./tvSourceChoices";
import type { SourceEdit } from "../source/useSourceEdit";

const TOP_OFFSET = { x: 0, y: 0 };

const Row = memo(function Row({
  item,
  buttonRef,
  checked,
  bad,
  focusedBefore,
  preferred,
  disabled,
  onFocus,
  onToggle,
  left,
  right,
  up,
  down,
  height,
}: {
  item: TvSourceChoice;
  buttonRef?: TvSourceFocus["entryRow"]["ref"];
  checked: boolean | "mixed";
  bad: boolean;
  focusedBefore: boolean;
  preferred: boolean;
  disabled: boolean;
  onFocus: TvSourceFocus["track"];
  onToggle: SourceEdit["setChannelKeysVisible"];
  left?: number;
  right?: number;
  up?: number;
  down?: number;
  height: number;
}) {
  const styles = useStyles();
  const scale = useContext(TvTextScaleContext);
  const { tvColors } = useTvTheme();
  const track: PressableProps["onFocus"] = (event) =>
    onFocus("channel:" + item.groupKey, event);
  return (
    <Pressable
      ref={buttonRef}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={
        item.name +
        (checked === "mixed" ? "，部分选中" : "") +
        (bad ? "，暂不可用" : "")
      }
      focusable={!disabled}
      disabled={disabled}
      hasTVPreferredFocus={preferred}
      nextFocusRight={right}
      nextFocusForward={right}
      nextFocusLeft={left}
      nextFocusUp={up}
      nextFocusDown={down}
      onFocus={track}
      onPress={() => onToggle(item.rawKeys, checked !== true)}
      style={({ focused }) => [
        styles.row,
        { height },
        focusedBefore && styles.previous,
        focused && styles.focused,
      ]}
    >
      {({ focused }) => (
        <>
          <View
            style={[
              styles.box,
              { width: 20 * scale, height: 20 * scale },
              !!checked && styles.checked,
              focused && styles.boxFocused,
            ]}
          >
            {!!checked && (
              <TvIcon
                name={checked === "mixed" ? "minus" : "check"}
                color={focused ? tvColors.ink : tvColors.accent}
                size={15}
              />
            )}
          </View>
          <View style={styles.grow}>
            <TvMarqueeText
              text={item.name}
              focused={focused}
              style={[
                styles.name,
                { fontSize: 17 * scale },
                focused && styles.ink,
              ]}
            />
          </View>
          {bad && (
            <Text
              style={[
                styles.warning,
                { fontSize: 13 * scale },
                focused && styles.ink,
              ]}
            >
              暂不可用
            </Text>
          )}
        </>
      )}
    </Pressable>
  );
});
export function TvSourceChannelList({
  model,
  focus,
  edit,
  disabled,
  searchTag,
}: {
  model: TvChannelChoices;
  focus: TvSourceFocus;
  edit: SourceEdit;
  disabled: boolean;
  searchTag?: number;
}) {
  const styles = useStyles();
  const scale = useContext(TvTextScaleContext);
  const { compact } = useContext(TvLayoutContext);
  const [height, setHeight] = useState(0);
  const minimum = Math.round((compact ? 40 : 48) * scale);
  const count = Math.max(1, Math.floor(height / minimum));
  const rowHeight = Math.max(minimum, Math.floor(height / count));
  const left = focus.categoryTag;
  return (
    <View
      style={styles.viewport}
      onLayout={(event) =>
        setHeight(Math.floor(event.nativeEvent.layout.height))
      }
    >
      {height > 0 && (
        <FlatList
          key={model.key}
          data={model.rows}
          keyExtractor={(choice) => choice.groupKey}
          style={{ height: Math.min(height, rowHeight * count), flexGrow: 0 }}
          showsVerticalScrollIndicator={false}
          initialNumToRender={Math.max(count, 12)}
          initialScrollIndex={model.anchorIndex}
          contentOffset={model.anchorIndex === 0 ? TOP_OFFSET : undefined}
          getItemLayout={(_rows, index) => ({
            length: rowHeight,
            offset: rowHeight * index,
            index,
          })}
          windowSize={7}
          maxToRenderPerBatch={12}
          removeClippedSubviews={false}
          renderItem={({ item, index }) => {
            const state = model.states.get(item.groupKey)!;
            const key = "channel:" + item.groupKey;
            return (
              <Row
                item={item}
                buttonRef={
                  index === model.anchorIndex ? focus.entryRow.ref : undefined
                }
                checked={state.checked}
                bad={state.status === "unavailable"}
                focusedBefore={focus.inFooter && focus.origin.key === key}
                preferred={
                  !disabled &&
                  (focus.requested === key ||
                    (focus.requested === "first" && index === 0))
                }
                disabled={disabled}
                height={rowHeight}
                onFocus={focus.track}
                onToggle={edit.setChannelKeysVisible}
                left={left}
                right={focus.actionTag}
                up={index === 0 ? searchTag : undefined}
                down={
                  index === model.rows.length - 1 ? focus.actionTag : undefined
                }
              />
            );
          }}
        />
      )}
    </View>
  );
}
const useStyles = createTvStyles(({ tvColors, tvFocusSurface }) => ({
  grow: { flex: 1, minWidth: 0 },
  viewport: { flex: 1, minHeight: 0 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderBottomWidth: 1,
    borderBottomColor: tvColors.subtleBorder,
  },
  previous: {
    backgroundColor: tvColors.selected,
    borderBottomColor: "transparent",
  },
  focused: { ...tvFocusSurface, borderBottomColor: "transparent" },
  name: { fontWeight: "500", color: tvColors.text },
  box: {
    borderWidth: 1.5,
    borderRadius: 4,
    borderColor: tvColors.secondary,
    alignItems: "center",
    justifyContent: "center",
  },
  checked: {
    borderColor: tvColors.focusOutline,
    backgroundColor: tvColors.selected,
  },
  boxFocused: { borderColor: tvColors.ink, backgroundColor: "transparent" },
  ink: { color: tvColors.ink },
  warning: { color: tvColors.warning },
}));
