import { useContext } from "react";
import { ScrollView, View, Text } from "react-native";
import { groupLabel } from "../../domain/channelLabels";
import { createTvStyles } from "./tvTheme";
import { TvButton, TvTextScaleContext, TvLayoutContext } from "./TvUi";
import type { TvSourceFocus } from "./useTvSourceFocus";
import type { TvChannelChoices } from "./useTvChannelChoices";
import type { TvSourceChoice } from "./tvSourceChoices";

export function TvSourceCategories({
  model,
  focus,
  disabled,
  searchTag,
}: {
  model: TvChannelChoices;
  focus: TvSourceFocus;
  disabled: boolean;
  searchTag?: number;
}) {
  const styles = useStyles();
  const scale = useContext(TvTextScaleContext);
  const { compact } = useContext(TvLayoutContext);
  const group = (choices: TvSourceChoice[], name?: string) => {
    const key = name === undefined ? "group:all" : "group:filter:" + name;
    const active =
      name === undefined ? !model.selected.size : model.selected.has(name);
    const selected = choices.filter(
      (choice) => model.states.get(choice.groupKey)?.selected,
    ).length;
    const label = name === undefined ? "全部频道" : groupLabel(name);
    return (
      <TvButton
        key={key}
        {...focus.bind(key)}
        buttonRef={key === model.categoryKey ? focus.entryGroup.ref : undefined}
        title={label}
        active={active}
        marquee
        detail={String(choices.length)}
        style={compact ? styles.compact : styles.item}
        accessibilityLabel={`${label}，已选 ${selected} / ${choices.length}`}
        accessibilityHint="短按确定筛选，长按确定勾选或取消整组"
        disabled={disabled || !choices.length}
        nextFocusRight={model.rows.length ? focus.channelTag : focus.actionTag}
        nextFocusForward={focus.actionTag}
        nextFocusUp={name === undefined ? searchTag : undefined}
        onPress={() => {
          focus.resetChannel();
          model.filter(name);
        }}
        onLongPress={() => model.toggleGroup(choices)}
      />
    );
  };
  return (
    <View
      style={[
        styles.sidebar,
        { width: Math.round((compact ? 136 : 164) * scale) },
      ]}
    >
      <Text
        accessibilityRole="header"
        style={[
          styles.title,
          { fontSize: (compact ? 20 : 24) * scale },
          compact && styles.compactTitle,
        ]}
      >
        频道管理
      </Text>
      <ScrollView
        style={styles.groups}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.list}
      >
        {group(model.choices)}
        {model.categories.map((category) =>
          group(category.channels, category.name),
        )}
      </ScrollView>
      {focus.focus.startsWith("group:") && (
        <Text style={[styles.hint, { fontSize: 12 * scale }]}>
          长按 OK 整组勾选
        </Text>
      )}
    </View>
  );
}
const useStyles = createTvStyles(({ tvColors }) => ({
  sidebar: {
    paddingRight: 12,
    borderRightColor: tvColors.subtleBorder,
    borderRightWidth: 1,
    paddingBottom: 12,
  },
  title: {
    color: tvColors.text,
    fontWeight: "600",
    paddingHorizontal: 12,
    minHeight: 48,
    textAlignVertical: "center",
    marginBottom: 12,
  },
  compactTitle: { minHeight: 44, marginBottom: 8, paddingHorizontal: 8 },
  list: { gap: 4 },
  groups: { flex: 1 },
  item: { minHeight: 48, paddingHorizontal: 12 },
  compact: { minHeight: 40, paddingVertical: 4, paddingHorizontal: 8 },
  hint: { color: tvColors.secondary, paddingTop: 8, textAlign: "center" },
}));
