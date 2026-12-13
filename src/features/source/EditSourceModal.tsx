import { t } from "../../i18n/core";
import { useLanguage } from "../../i18n/react";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { confirm } from "../common/confirm";
import { MobileSwitch } from "../../components/MobileSwitch";
import { SettingRow, SettingSection, Chevron } from "../settings/SettingRows";
import { SettingIcon } from "../settings/SettingIcon";
import { ScreenIcon, RefreshIcon } from "../player/playerIcons";
import { sourceDate } from "./SourceCard";
import { ScreenModal } from "../common/ScreenModal";
import { BackBar, Button, ErrorNotice } from "../../components/ui";
import { channelRowHeight } from "../../components/ChannelRow";
import { displayGroups, groupLabel } from "../../domain/channelLabels";
import type { Source } from "../../domain/types";
import { createThemedStyles, useTheme, type } from "../../theme";
import { mobileColors } from "../../mobileTheme";
import type { Repository } from "../../data/repository";
import {
  useSourceEdit,
  type SourceEdit,
  type SourceEditDeps,
} from "./useSourceEdit";
import {
  type SourceDraftChannel,
  sameSourceChannelSelection,
  filterBySourceCategories,
  groupSourceChannelChoices,
  toggleCategorySelection,
} from "./sourceChannelSelection";
import type { SourceDraftStatus } from "./sourceDraftCheck";

interface Props {
  source: Source | null;
  repo: Repository;
  close: () => void;
  changed: () => void;
  deps: SourceEditDeps;
  onSaved: (source: Source) => void;
  onEnabledChange: (source: Source, enabled: boolean) => Promise<boolean>;
  onRemove: (source: Source) => Promise<boolean>;
  operationError: string;
  dismissOperationError: () => void;
}

const DETECTION_STATUS_LABELS = {
  available: "playlist.check.available",
  unavailable: "playlist.check.temporarilyUnavailable",
} as const;

function getDetectionStatusText(status: SourceDraftStatus): string {
  if (status === "available") return t(DETECTION_STATUS_LABELS.available);
  if (status === "unavailable") return t(DETECTION_STATUS_LABELS.unavailable);
  return t("playlist.check.unknown");
}

function extractChannelKey(channel: SourceDraftChannel): string {
  return channel.groupKey;
}

export function EditSourceModal(props: Props) {
  const requestCloseRef = useRef(props.close);
  const [saved, setSaved] = useState<Source>();
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(undefined), 2500);
    return () => clearTimeout(timer);
  }, [saved]);
  const handleRequestClose = useCallback(() => {
    requestCloseRef.current();
  }, []);

  return (
    <ScreenModal
      testID="source-edit-modal"
      visible={Boolean(props.source)}
      animationType="slide"
      onRequestClose={handleRequestClose}
    >
      {props.source && (
        <EditSourceScreen
          {...props}
          saved={saved === props.source}
          onSaved={(row) => {
            setSaved(row);
            props.onSaved(row);
          }}
          key={props.source.id + ":" + props.source.revision}
          source={props.source}
          requestCloseRef={requestCloseRef}
        />
      )}
    </ScreenModal>
  );
}

function EditSourceScreen(
  props: Omit<Props, "source"> & {
    source: Source;
    saved: boolean;
    requestCloseRef: MutableRefObject<() => void>;
  },
) {
  const { styles, colors } = useTheme();
  const editStyles = useEditStyles();
  const {
    source,
    close,
    onRemove,
    operationError,
    dismissOperationError,
    requestCloseRef,
  } = props;
  const [channelDraft, setChannelDraft] = useState<{
    hidden: ReadonlySet<string>;
    nested: boolean;
  }>();
  const [changing, setChanging] = useState(false);
  const [enabled, setEnabled] = useState(source.enabled);
  const [field, setField] = useState<"name" | "url">();
  const [confirming, setConfirming] = useState(false);
  const edit = useSourceEdit(props);
  const locked = changing || confirming || edit.busy;
  const changedChannels =
    channelDraft &&
    !sameSourceChannelSelection(channelDraft.hidden, edit.hiddenGroupKeys);
  const handleBack = async () => {
    if (changing || edit.committing || confirming) return;
    Keyboard.dismiss();
    if (field) {
      setField(undefined);
      return;
    }
    if (channelDraft) {
      if (
        changedChannels &&
        !(await confirm(
          t("playlist.edit.discardTitle"),
          t("playlist.edit.discardChanges"),
          t("playlist.edit.discard"),
        ))
      )
        return;
      edit.restoreHidden(channelDraft.hidden);
      setChannelDraft(undefined);
      return;
    }
    if (edit.phase) {
      edit.stopTask();
      return;
    }
    edit.cancel();
  };
  useEffect(() => {
    requestCloseRef.current = () => void handleBack();
  });
  const change = async (next?: boolean) => {
    if (locked) return;
    setChanging(true);
    try {
      if (next === undefined) {
        if (await onRemove(source)) close();
      } else if (await props.onEnabledChange({ ...source, enabled }, next))
        setEnabled(next);
    } finally {
      setChanging(false);
    }
  };
  const save = async () => {
    if (locked || !edit.canSave) return;
    if (edit.replacingLink) {
      setConfirming(true);
      try {
        if (
          !(await confirm(
            t("source.replaceTitle"),
            t("source.replaceBody"),
            t("common.save"),
          ))
        )
          return;
      } finally {
        setConfirming(false);
      }
    }
    Keyboard.dismiss();
    edit.save();
  };
  const error = (
    <ErrorNotice
      message={edit.error || operationError}
      onDismiss={edit.error ? edit.dismissError : dismissOperationError}
    />
  );
  const keyboardBehavior = Platform.OS === "ios" ? "padding" : undefined;
  const ready = !edit.channelsLoading && !edit.channelsError;
  const checking = edit.phase === "checking";
  const summary = edit.summary;
  const total = summary?.total ?? source.addressCount;
  const available = summary?.available ?? source.reachableCount;
  const unavailable = summary?.unavailable ?? source.unreachableCount;
  const stats = [
    {
      label: t("playlist.check.available"),
      count: available,
      color: colors.accent,
    },
    {
      label: t("playlist.check.temporarilyUnavailable"),
      count: unavailable,
      color: colors.warn,
    },
    {
      label: t("playlist.check.unknown"),
      count: Math.max(0, total - available - unavailable),
      color: colors.muted,
    },
  ];
  const openChannels = () => {
    Keyboard.dismiss();
    setField(undefined);
    edit.setQuery("");
    setChannelDraft({ hidden: edit.hiddenGroupKeys, nested: edit.dirty });
  };
  const finishChannels = () => {
    if (channelDraft?.nested || !changedChannels) setChannelDraft(undefined);
    else edit.save();
  };
  const blurredUrl = () => {
    try {
      return new URL(edit.url).hostname + "/••••";
    } catch {
      return "••••";
    }
  };
  const validated =
    edit.replacingLink && summary?.canReplace && !edit.needsLinkUpdate;
  const task = edit.phase && !edit.committing;
  const run = (action: () => void) => {
    Keyboard.dismiss();
    setField(undefined);
    action();
  };
  const editable = !locked && ready;
  return (
    <SafeAreaView style={styles.screen}>
      <BackBar
        title={t(channelDraft ? "playlist.edit.channels" : "source.settings")}
        onBack={() => void handleBack()}
      />
      <KeyboardAvoidingView style={editStyles.root} behavior={keyboardBehavior}>
        {channelDraft ? (
          <ChannelSelection
            edit={edit}
            error={error}
            nested={channelDraft.nested}
            changed={!!changedChannels}
            finish={finishChannels}
          />
        ) : (
          <>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.content}
            >
              <SettingSection label={t("source.basic")}>
                {field === "name" ? (
                  <TextInput
                    autoFocus
                    accessibilityLabel={t("playlist.edit.sourceName")}
                    style={styles.input}
                    value={edit.name}
                    editable={!locked}
                    maxLength={100}
                    onChangeText={edit.setName}
                    onEndEditing={() =>
                      setField((current) =>
                        current === "name" ? undefined : current,
                      )
                    }
                  />
                ) : (
                  <SettingRow
                    title={t("playlist.edit.sourceName")}
                    value={edit.name || t("playlist.edit.missingName")}
                    trailing={<Chevron />}
                    onPress={editable ? () => setField("name") : undefined}
                  />
                )}
                {source.kind === "file" ? (
                  <SettingRow
                    title={t("playlist.edit.file")}
                    caption={edit.fileName}
                    trailing={<Chevron />}
                    onPress={editable ? edit.chooseFile : undefined}
                  />
                ) : field === "url" ? (
                  <TextInput
                    autoFocus
                    accessibilityLabel={t("playlist.edit.url")}
                    style={styles.input}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    value={edit.url}
                    editable={!locked}
                    onChangeText={edit.setUrl}
                    onEndEditing={() =>
                      setField((current) =>
                        current === "url" ? undefined : current,
                      )
                    }
                  />
                ) : (
                  <SettingRow
                    title={t("playlist.edit.url")}
                    value={
                      edit.url ? blurredUrl() : t("playlist.edit.missingUrl")
                    }
                    trailing={<Chevron />}
                    onPress={editable ? () => setField("url") : undefined}
                  />
                )}
                <SettingRow
                  title={t("source.enable")}
                  trailing={
                    <MobileSwitch
                      accessibilityLabel={t("source.enableNamed", {
                        sourceName: source.name,
                      })}
                      value={enabled}
                      disabled={locked}
                      onValueChange={(next) => void change(next)}
                    />
                  }
                />
              </SettingSection>
              {!edit.name.trim() && (
                <Text style={styles.muted}>
                  {t("playlist.edit.missingName")}
                </Text>
              )}
              {edit.channelsLoading && (
                <ActivityIndicator color={colors.accent} />
              )}
              {!!edit.channelsError && (
                <ErrorNotice message={edit.channelsError} />
              )}
              {!!edit.channelsError && edit.channelsRetryable && (
                <Button
                  secondary
                  label={t("library.retry")}
                  onPress={edit.reloadChannels}
                />
              )}
              {edit.needsLinkUpdate && !locked && (
                <Button
                  label={t("source.validate")}
                  disabled={!edit.canRefresh}
                  onPress={() => run(edit.refreshAndDetect)}
                />
              )}
              {error}
              {props.saved && !edit.dirty && !locked && (
                <Text
                  style={[styles.muted, { color: colors.accent }]}
                  accessibilityLiveRegion="polite"
                >
                  {t("source.saved")}
                </Text>
              )}
              {!validated && !!edit.statusMessage && (
                <Text style={styles.muted} accessibilityLiveRegion="polite">
                  {edit.statusMessage}
                </Text>
              )}
              {task && (
                <Button
                  secondary
                  label={t(checking ? "playlist.check.stop" : "common.cancel")}
                  onPress={edit.stopTask}
                />
              )}
              <SettingSection label={t("source.channels")}>
                <SettingRow
                  title={t("playlist.edit.channels")}
                  icon={<ScreenIcon size={20} color={colors.muted} />}
                  value={
                    ready
                      ? t("source.shown", {
                          visible: edit.selectedCount,
                          count: edit.channels.length,
                        })
                      : undefined
                  }
                  trailing={<Chevron />}
                  dimmed={!editable || edit.needsLinkUpdate}
                  onPress={
                    editable && !edit.needsLinkUpdate ? openChannels : undefined
                  }
                />
                {source.kind === "url" && !edit.replacingLink && (
                  <SettingRow
                    title={t("source.refresh")}
                    icon={<RefreshIcon size={20} color={colors.muted} />}
                    trailing={<View style={editStyles.arrowSpace} />}
                    value={sourceDate(source.lastSuccessAt)}
                    dimmed={locked || !edit.canRefresh || edit.dirty}
                    onPress={
                      !locked && edit.canRefresh && !edit.dirty
                        ? () => run(edit.refresh)
                        : undefined
                    }
                  />
                )}
                {!edit.replacingLink && (
                  <SettingRow
                    title={t("playlist.check.checkAvailability")}
                    icon={<SettingIcon name="diagnostics" />}
                    trailing={<View style={editStyles.arrowSpace} />}
                    value={
                      source.lastCheckedAt && !edit.hasPendingPlaylist
                        ? sourceDate(source.lastCheckedAt)
                        : undefined
                    }
                    dimmed={locked || !edit.canDetect}
                    onPress={
                      !locked && edit.canDetect
                        ? () => run(() => edit.detect())
                        : undefined
                    }
                  />
                )}
              </SettingSection>
              {source.kind === "url" && !edit.replacingLink && (
                <Text style={styles.caption}>{t("source.refreshHint")}</Text>
              )}
              {(summary || (!edit.replacingLink && !edit.hasPendingPlaylist)) &&
                total > 0 && (
                  <SettingSection
                    label={
                      t("playlist.import.channelCount", {
                        count: summary?.channels ?? source.channelCount,
                      }) +
                      " · " +
                      t("player.routes.count", { count: total })
                    }
                  >
                    <View style={editStyles.stats}>
                      <View style={editStyles.line}>
                        <Text style={styles.body}>
                          {t(
                            edit.replacingLink
                              ? "source.linkResults"
                              : "source.availability",
                          )}
                        </Text>
                        <Text style={[styles.heading, editStyles.percentage]}>
                          {available + unavailable === 0
                            ? "—"
                            : `${Math.round((available * 100) / total)}%`}
                        </Text>
                      </View>
                      <View style={editStyles.bar}>
                        {stats.map(
                          (item) =>
                            item.count > 0 && (
                              <View
                                key={item.label}
                                style={{
                                  flex: item.count,
                                  backgroundColor: item.color,
                                }}
                              />
                            ),
                        )}
                      </View>
                      <View style={editStyles.line}>
                        {stats.map((item) => (
                          <View key={item.label} style={editStyles.legend}>
                            <View
                              style={[
                                editStyles.dot,
                                { backgroundColor: item.color },
                              ]}
                            />
                            <Text style={[styles.caption, { flexShrink: 1 }]}>
                              {item.label}
                            </Text>
                            <Text style={[styles.muted, editStyles.count]}>
                              {item.count}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  </SettingSection>
                )}
              {!edit.dirty && !locked && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void change()}
                  style={({ pressed }) => [
                    editStyles.remove,
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <Text style={[styles.muted, { color: colors.bad }]}>
                    {t("playlist.edit.deleteSource")}
                  </Text>
                </Pressable>
              )}
            </ScrollView>
            {edit.dirty && !edit.needsLinkUpdate && !task && (
              <View style={[editStyles.footer, editStyles.line]}>
                {validated && !edit.committing ? (
                  <View
                    accessibilityLiveRegion="polite"
                    style={editStyles.confirmation}
                  >
                    <Text style={styles.body}>
                      {t("source.checkedPending")}
                    </Text>
                    <Text style={styles.caption}>
                      {t("source.replaceHint")}
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.muted}>{t("playlist.edit.unsaved")}</Text>
                )}
                <Button
                  label={t(
                    edit.committing
                      ? "playlist.edit.saving"
                      : validated
                        ? "source.saveLink"
                        : "common.save",
                  )}
                  disabled={!edit.canSave || locked}
                  onPress={() => void save()}
                />
              </View>
            )}
          </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ChannelSelection({
  edit,
  error,
  nested,
  changed,
  finish,
}: {
  edit: SourceEdit;
  error: React.ReactNode;
  nested: boolean;
  changed: boolean;
  finish: () => void;
}) {
  const { styles, colors } = useTheme();
  const sheet = useEditStyles();
  const { fontScale, height } = useWindowDimensions();
  const rowHeight = channelRowHeight(fontScale);
  const scrollHeader = fontScale >= 1.25 || height < 600;
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const categories = useMemo(
    () => groupSourceChannelChoices(edit.channels),
    [edit.channels],
  );
  const visible = useMemo(
    () => filterBySourceCategories(edit.filteredChannels, selected),
    [edit.filteredChannels, selected],
  );
  const header = (
    <View style={[sheet.header, scrollHeader && sheet.headerFlush]}>
      <TextInput
        style={styles.input}
        accessibilityLabel={t("channel.search.placeholder")}
        placeholder={t("channel.search.placeholder")}
        placeholderTextColor={colors.muted}
        value={edit.query}
        onChangeText={edit.setQuery}
        clearButtonMode="while-editing"
        autoCorrect={false}
      />
      {categories.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={sheet.categoryChips}
          keyboardShouldPersistTaps="handled"
        >
          <Button
            label={t("filter.all")}
            compact
            selected={!selected.size}
            onPress={() => setSelected(new Set())}
          />
          {categories.map((category) => (
            <Button
              key={category.name}
              compact
              selected={selected.has(category.name)}
              label={groupLabel(category.name)}
              onPress={() =>
                setSelected((prev) =>
                  toggleCategorySelection(prev, category.name),
                )
              }
            />
          ))}
        </ScrollView>
      )}
      <View style={sheet.line}>
        <Text style={styles.caption}>
          {t("playlist.import.channelCount", { count: visible.length })}
        </Text>
        {[true, false].map((show) => (
          <Pressable
            key={String(show)}
            accessibilityRole="button"
            style={({ pressed }) => [sheet.bulk, pressed && { opacity: 0.7 }]}
            disabled={edit.busy || !visible.length}
            onPress={() =>
              edit.setChannelKeysVisible(
                visible.map((row) => row.groupKey),
                show,
              )
            }
          >
            <Text
              style={[
                styles.caption,
                {
                  color:
                    edit.busy || !visible.length ? colors.muted : colors.text,
                },
              ]}
            >
              {t(
                show
                  ? "playlist.edit.selectResults"
                  : "playlist.edit.deselectResults",
              )}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
  return (
    <>
      {!scrollHeader && header}
      <FlatList
        testID="source-edit-channel-list"
        style={sheet.root}
        data={visible}
        keyExtractor={extractChannelKey}
        ListHeaderComponent={scrollHeader ? header : undefined}
        getItemLayout={
          scrollHeader
            ? undefined
            : (_rows, index) => ({
                length: rowHeight,
                offset: index * rowHeight,
                index,
              })
        }
        renderItem={({ item }) => (
          <SourceChannelRow
            channel={item}
            selected={!edit.hiddenGroupKeys.has(item.groupKey)}
            status={edit.channelStatus.get(item.groupKey) ?? "unknown"}
            disabled={edit.busy}
            height={rowHeight}
            onToggle={edit.toggleChannel}
          />
        )}
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        windowSize={9}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={sheet.content}
        ListEmptyComponent={
          <Text style={styles.muted}>
            {t(
              edit.channels.length
                ? "playlist.selection.noMatches"
                : "playlist.selection.empty",
            )}
          </Text>
        }
      />
      <View style={sheet.footer}>
        {error}
        {!edit.selectedCount && !!edit.channels.length && (
          <Text style={styles.caption}>
            {t("playlist.check.hideAllWarning")}
          </Text>
        )}
        {nested && (
          <Text style={styles.caption}>{t("source.saveTogether")}</Text>
        )}
        <View style={sheet.line}>
          <Text style={styles.muted}>
            {t("playlist.selection.selectedCount", {
              selected: edit.selectedCount,
              count: edit.channels.length,
            })}
          </Text>
          <Button
            label={t(nested ? "common.done" : "common.save")}
            disabled={edit.busy || !changed}
            onPress={finish}
          />
        </View>
      </View>
    </>
  );
}

const SourceChannelRow = memo(function SourceChannelRow({
  channel,
  selected,
  status,
  disabled,
  height,
  onToggle,
}: {
  channel: SourceDraftChannel;
  selected: boolean;
  status: SourceDraftStatus;
  disabled: boolean;
  height: number;
  onToggle: (groupKey: string) => void;
}) {
  const { styles, colors } = useTheme();
  const editStyles = useEditStyles();
  useLanguage();
  const statusText = getDetectionStatusText(status);
  const accessibilityLabel = `${channel.name} · ${statusText}`;
  const groupSubtitle =
    displayGroups(channel.groupName) || t("category.ungrouped");
  const dotColor =
    status === "available"
      ? colors.accent
      : status === "unavailable"
        ? colors.warn
        : colors.muted;
  const checkboxStyle = [
    editStyles.checkbox,
    selected && editStyles.checkboxSelected,
    disabled && editStyles.checkboxDisabled,
  ];

  const handlePress = useCallback(() => {
    onToggle(channel.groupKey);
  }, [onToggle, channel.groupKey]);

  const getRowStyle = useCallback(
    ({ pressed }: { pressed: boolean }) => [
      editStyles.channelRow,
      { height, opacity: pressed ? 0.7 : 1 },
    ],
    [height, editStyles.channelRow],
  );

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={handlePress}
      style={getRowStyle}
    >
      <View style={checkboxStyle}>
        {selected && <Text style={editStyles.checkmark}>✓</Text>}
      </View>
      <View style={editStyles.sourceTitle}>
        <Text numberOfLines={1} style={editStyles.channelName}>
          {channel.name}
        </Text>
        <Text numberOfLines={1} style={styles.caption}>
          {groupSubtitle} ·{" "}
          {t("player.routes.count", { count: channel.variants.length })}
        </Text>
      </View>
      <View style={editStyles.status}>
        <View style={[editStyles.dot, { backgroundColor: dotColor }]} />
        <Text numberOfLines={2} style={[styles.caption, editStyles.statusText]}>
          {statusText}
        </Text>
      </View>
    </Pressable>
  );
});

const useEditStyles = createThemedStyles(({ colors, mode }) => ({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 16 },
  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8, gap: 8 },
  headerFlush: { paddingHorizontal: 0 },
  stats: { padding: 16, gap: 12 },
  bar: {
    height: 8,
    flexDirection: "row",
    borderRadius: 4,
    overflow: "hidden",
    gap: 2,
  },
  bulk: { minHeight: 44, justifyContent: "center" },
  categoryChips: { flexDirection: "row", gap: 8, alignItems: "center" },
  line: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
    justifyContent: "space-between",
  },
  sourceTitle: { flex: 1, gap: 2 },
  channelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: mobileColors[mode].divider,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.muted,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxSelected: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accentBorder,
  },
  checkboxDisabled: { opacity: 0.5 },
  checkmark: {
    fontSize: 17,
    lineHeight: 20,
    fontWeight: "600",
    color: colors.accent,
  },
  channelName: { ...type.rowTitle, color: colors.text },
  arrowSpace: { width: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  legend: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    maxWidth: "100%",
  },
  count: { fontVariant: ["tabular-nums"], color: colors.text },
  percentage: { fontVariant: ["tabular-nums"], color: colors.accent },
  remove: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  confirmation: { flexGrow: 1, flexBasis: 148, gap: 4 },
  status: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    maxWidth: "42%",
  },
  statusText: { minWidth: 60, flexShrink: 1 },
  footer: {
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: mobileColors[mode].divider,
    backgroundColor: colors.surface,
  },
}));
