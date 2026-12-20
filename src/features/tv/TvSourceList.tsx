import { useContext, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import {
  groupSourceSubscriptions,
  subscriptionUrlKey,
} from "../../domain/sourceSubscriptions";
import type { Source } from "../../domain/types";
import { sourceChoiceLabels } from "../source/sourceChoiceLabels";
import { TvIcon } from "./TvIcon";
import { TvMarqueeText } from "./TvMarqueeText";
import { TvButton, TvLayoutContext, TvTextScaleContext } from "./TvUi";
import { createTvStyles, useTvTheme } from "./tvTheme";
import { useButtonTag } from "./useTvSourceFocus";
import {
  resolveTvSourceListFocus,
  tvSourceNeighbor,
  type ListTarget,
  type SourceEntry,
} from "./tvSourceListFocus";

type RowTags = { id: string; channels?: number; settings?: number };
interface RowProps {
  source: Source;
  label: string;
  disabled: boolean;
  preferred?: SourceEntry;
  onOpen: (source: Source, entry: SourceEntry) => void;
  onTarget: (target: ListTarget) => void;
  addTag?: number;
  narrow: boolean;
  destination?: (tags: RowTags) => void;
}
function SourceRow({
  source,
  label,
  disabled,
  preferred,
  onOpen,
  onTarget,
  addTag,
  narrow,
  destination,
}: RowProps) {
  const { tvColors } = useTvTheme();
  const styles = useStyles();
  const { compact } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);
  const { tag: editTag, ref: editRef } = useButtonTag();
  const { tag: rowTag, ref: rowRef } = useButtonTag();
  useEffect(() => {
    destination?.({ id: source.id, channels: rowTag, settings: editTag });
  }, [destination, source.id, rowTag, editTag]);
  const seen = source.visibleChannelCount ?? source.channelCount;
  const count =
    seen === source.channelCount
      ? String(seen)
      : `${seen} / ${source.channelCount}`;
  const [editing, setEditing] = useState(false);
  const rowSize = (compact ? 44 : 56) * scale;
  return (
    <View style={styles.row}>
      <Pressable
        ref={rowRef}
        focusable={!disabled}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`频道管理，${label}，${count} 个频道${source.enabled ? "" : "，已停用"}`}
        nextFocusRight={editTag}
        hasTVPreferredFocus={!disabled && preferred === "channels"}
        onFocus={() => onTarget({ id: source.id, entry: "channels" })}
        onPress={() => onOpen(source, "channels")}
        style={({ focused }) => [
          styles.entry,
          { minHeight: rowSize },
          editing && styles.selected,
          focused && styles.focused,
        ]}
      >
        {({ focused }) => {
          const color = focused ? tvColors.ink : tvColors.secondary;
          return (
            <>
              <TvIcon
                name={source.kind === "file" ? "file" : "network"}
                color={color}
              />
              <View style={styles.name}>
                <TvMarqueeText
                  text={label}
                  focused={focused}
                  style={{
                    color: focused || !source.enabled ? color : tvColors.text,
                    fontSize: 18 * scale,
                    fontWeight: "500",
                  }}
                />
                {!source.enabled && narrow && (
                  <Text style={{ fontSize: 12 * scale, color }}>已停用</Text>
                )}
              </View>
              {!source.enabled && !narrow && (
                <Text style={{ fontSize: 13 * scale, color }}>已停用</Text>
              )}
              <Text style={[styles.count, { color, fontSize: 14 * scale }]}>
                {count}
                {narrow ? "" : " 个频道"}
              </Text>
              <TvIcon name="chevron" color={color} size={16} />
            </>
          );
        }}
      </Pressable>
      <Pressable
        ref={editRef}
        focusable={!disabled}
        disabled={disabled}
        hasTVPreferredFocus={!disabled && preferred === "settings"}
        nextFocusLeft={rowTag}
        nextFocusRight={addTag}
        accessibilityRole="button"
        accessibilityLabel={`来源设置，${label}`}
        style={({ focused }) => [
          styles.edit,
          { width: rowSize },
          focused && styles.focused,
        ]}
        onFocus={() => {
          setEditing(true);
          onTarget({ id: source.id, entry: "settings" });
        }}
        onBlur={() => setEditing(false)}
        onPress={() => onOpen(source, "settings")}
      >
        {({ focused }) => (
          <TvIcon
            name="edit"
            color={focused ? tvColors.ink : tvColors.secondary}
          />
        )}
      </Pressable>
    </View>
  );
}

export function TvSourceList({
  sources,
  disabled,
  target,
  restore,
  onTarget,
  onOpen,
  onAdd,
  onDestination,
}: {
  sources: Source[];
  disabled: boolean;
  target: ListTarget | null;
  restore: boolean;
  onTarget: (target: ListTarget) => void;
  onOpen: (source: Source, entry: SourceEntry, fallbackId?: string) => void;
  onAdd: () => void;
  onDestination: (tag: number | undefined) => void;
}) {
  const styles = useStyles();
  const { compact } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);
  const { tag: addTag, ref: addRef } = useButtonTag();
  const [available, setAvailable] = useState(0);
  const narrow = compact || available < 424 * scale;
  const [tags, setTags] = useState<RowTags>();
  const duplicatesButton = useButtonTag();
  const groups = useMemo(() => groupSourceSubscriptions(sources), [sources]);
  const labels = useMemo(() => sourceChoiceLabels(sources), [sources]);
  const {
    id: primary,
    entry,
    expandedId,
  } = resolveTvSourceListFocus(groups, target);
  // 恢复后由「其他配置」控制展开，移到其他行时不自动折叠。
  const [expanded, setExpanded] = useState(expandedId);
  const keyOf = (source: Source) =>
    source.kind === "url"
      ? (subscriptionUrlKey(source.location) ?? source.id)
      : source.id;
  const currentTags = tags?.id === primary ? tags : undefined;
  const destination =
    entry === "add"
      ? addTag
      : entry === "duplicates"
        ? duplicatesButton.tag
        : currentTags?.[entry];
  useEffect(() => {
    onDestination(destination);
    return () => onDestination(undefined);
  }, [destination, onDestination]);
  const row = (source: Source) => (
    <SourceRow
      key={source.id}
      source={source}
      label={labels.get(source.id) ?? source.name}
      onOpen={(item, action) =>
        onOpen(
          item,
          action,
          action === "settings" ? tvSourceNeighbor(groups, item.id) : undefined,
        )
      }
      onTarget={onTarget}
      disabled={disabled}
      addTag={addTag}
      narrow={narrow}
      destination={source.id === primary ? setTags : undefined}
      preferred={
        restore &&
        entry !== "add" &&
        entry !== "duplicates" &&
        source.id === primary
          ? entry
          : undefined
      }
    />
  );
  return (
    <View
      style={styles.root}
      onLayout={(event) => setAvailable(event.nativeEvent.layout.width)}
    >
      <View style={[styles.header, compact && styles.compactHeader]}>
        <Text
          accessibilityRole="header"
          style={[styles.title, { fontSize: (narrow ? 20 : 24) * scale }]}
        >
          节目来源
        </Text>
        <TvButton
          title={available < 256 * scale ? "添加" : "添加来源"}
          leading={(color) => <TvIcon name="plus" color={color} size={17} />}
          compactAction
          style={styles.add}
          buttonRef={addRef}
          nextFocusDown={currentTags?.channels}
          onFocus={() => onTarget({ entry: "add", id: primary })}
          disabled={disabled}
          preferred={restore && entry === "add"}
          onPress={onAdd}
        />
      </View>
      <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
        {!groups.length && (
          <Text style={[styles.muted, { fontSize: 16 * scale }]}>
            尚未添加来源
          </Text>
        )}
        {groups.map(({ source, duplicates }) => {
          const key = keyOf(source);
          const open = source.id === expanded;
          const remember = (expanded: boolean) =>
            onTarget({ id: source.id, entry: "duplicates", expanded });
          return (
            <View key={key} style={styles.group}>
              {row(source)}
              {!!duplicates.length && (
                <View style={styles.duplicates}>
                  <TvButton
                    title={`其他配置（${duplicates.length}）`}
                    detail={open ? "收起" : "展开"}
                    disabled={disabled}
                    active={open}
                    buttonRef={
                      source.id === primary ? duplicatesButton.ref : undefined
                    }
                    preferred={
                      restore && source.id === primary && entry === "duplicates"
                    }
                    onFocus={() => remember(open)}
                    onPress={() => {
                      setExpanded(open ? undefined : source.id);
                      remember(!open);
                    }}
                  />
                  {open && duplicates.map(row)}
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}
const useStyles = createTvStyles(({ tvColors, tvFocusSurface }) => ({
  root: { flex: 1, minHeight: 0 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  compactHeader: { marginBottom: 4 },
  title: { fontWeight: "600", color: tvColors.text },
  add: {
    backgroundColor: tvColors.panel,
    borderColor: "transparent",
    paddingHorizontal: 12,
  },
  scroll: { flex: 1, minHeight: 0 },
  group: {
    borderBottomColor: tvColors.subtleBorder,
    borderBottomWidth: 1,
    paddingVertical: 4,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  entry: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  selected: { backgroundColor: tvColors.selected },
  focused: tvFocusSurface,
  name: { flex: 1, minWidth: 0 },
  count: { fontVariant: ["tabular-nums"] },
  edit: {
    alignSelf: "stretch",
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  muted: { color: tvColors.secondary, paddingVertical: 12 },
  duplicates: { marginLeft: 16, gap: 4 },
}));
