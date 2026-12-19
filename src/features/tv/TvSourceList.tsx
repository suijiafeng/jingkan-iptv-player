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

export type SourceEntry = "channels" | "settings";
export type ListTarget = { id?: string; entry: SourceEntry | "add" };
interface RowProps {
  source: Source;
  label: string;
  disabled: boolean;
  preferred?: SourceEntry;
  onOpen: (source: Source, entry: SourceEntry) => void;
  onTarget: (target: ListTarget) => void;
  addTag?: number;
  narrow: boolean;
  destination?: (tag: number | undefined) => void;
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
    destination?.(rowTag);
  }, [destination, rowTag]);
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
  onOpen: RowProps["onOpen"];
  onAdd: () => void;
  onDestination: NonNullable<RowProps["destination"]>;
}) {
  const styles = useStyles();
  const { compact } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);
  const { tag: addTag, ref: addRef } = useButtonTag();
  const [available, setAvailable] = useState(0);
  const narrow = compact || available < 424 * scale;
  const [rowTag, setRowTag] = useState<number>();
  const groups = useMemo(() => groupSourceSubscriptions(sources), [sources]);
  const labels = useMemo(() => sourceChoiceLabels(sources), [sources]);
  const [expanded, setExpanded] = useState<string | null>();
  const targetId = target?.id;
  const linked = groups.find((group) =>
    group.duplicates.some((item) => item.id === targetId),
  );
  const keyOf = (source: Source) =>
    source.kind === "url"
      ? (subscriptionUrlKey(source.location) ?? source.id)
      : source.id;
  const openKey =
    expanded === undefined && linked ? keyOf(linked.source) : expanded;
  const fallback = groups[0]?.source.id;
  const primary =
    linked && keyOf(linked.source) !== openKey
      ? linked.source.id
      : targetId && labels.has(targetId)
        ? targetId
        : fallback;
  const destination = primary ? rowTag : addTag;
  useEffect(() => {
    onDestination(destination);
    return () => onDestination(undefined);
  }, [destination, onDestination]);
  const row = (source: Source) => (
    <SourceRow
      key={source.id}
      source={source}
      label={labels.get(source.id) ?? source.name}
      onOpen={onOpen}
      onTarget={onTarget}
      disabled={disabled}
      addTag={addTag}
      narrow={narrow}
      destination={source.id === primary ? setRowTag : undefined}
      preferred={
        restore && target?.entry !== "add" && source.id === primary
          ? (target?.entry ?? "channels")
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
          style={[styles.title, { fontSize: (narrow ? 21 : 25) * scale }]}
        >
          节目来源
        </Text>
        <TvButton
          title={narrow ? "添加" : "添加来源"}
          leading={(color) => <TvIcon name="plus" color={color} size={17} />}
          compactAction
          style={styles.add}
          buttonRef={addRef}
          nextFocusDown={primary ? rowTag : undefined}
          onFocus={() => onTarget({ entry: "add", id: targetId })}
          disabled={disabled}
          preferred={restore && (!groups.length || target?.entry === "add")}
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
          const open = key === openKey;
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
                    onPress={() => setExpanded(open ? null : key)}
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
    paddingVertical: 6,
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
