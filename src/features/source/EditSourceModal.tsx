import { t } from "../../i18n/core";
import React, {
  memo,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenModal } from "../common/ScreenModal";
import { BackBar, Button, ErrorNotice } from "../../components/ui";
import { channelRowHeight } from "../../components/ChannelRow";
import { displayGroups } from "../../domain/channelLabels";
import type { Source } from "../../domain/types";
import { colors, styles, type } from "../../theme";
import type { Repository } from "../../data/repository";
import {
  useSourceEdit,
  type SourceEdit,
  type SourceEditDeps,
} from "./useSourceEdit";
import type { SourceChannelChoice } from "./sourceChannelSelection";

/**
 * 在一个页面编辑来源名称、链接（本地列表显示文件，点击可重选）。
 * 点击一次“保存”统一应用。
 * 每个来源都挂载新页面，使字段从该来源的原有数据开始。
 */
export function EditSourceModal({
  source,
  repo,
  close,
  changed,
  deps,
}: {
  source: Source | null;
  repo: Repository;
  close: () => void;
  changed: () => void;
  deps: SourceEditDeps;
}) {
  // 内部页面负责未保存内容的放弃确认；系统返回键
  // 此处仍可处理关闭，而弹层本身保持挂载以完成退出动画。
  const requestCloseRef = useRef<() => void>(close);
  return (
    <ScreenModal
      testID="source-edit-modal"
      visible={!!source}
      animationType="slide"
      onRequestClose={() => requestCloseRef.current()}
    >
      {source && (
        <EditSourceScreen
          key={source.id}
          source={source}
          repo={repo}
          close={close}
          changed={changed}
          deps={deps}
          requestCloseRef={requestCloseRef}
        />
      )}
    </ScreenModal>
  );
}

function EditSourceScreen(props: {
  source: Source;
  repo: Repository;
  close: () => void;
  changed: () => void;
  deps: SourceEditDeps;
  requestCloseRef: MutableRefObject<() => void>;
}) {
  const edit = useSourceEdit(props);
  const { requestCloseRef } = props;
  useEffect(() => {
    requestCloseRef.current = edit.cancel;
  });
  return <EditSourceView source={props.source} edit={edit} />;
}

/** 将页面视图与状态分离，使页面本身能够单独展示。 */
export function EditSourceView({
  source,
  edit,
}: {
  source: Source;
  edit: SourceEdit;
}) {
  const { fontScale } = useWindowDimensions();
  const rowHeight = channelRowHeight(fontScale);
  const [headerHeight, setHeaderHeight] = useState(0);
  const searching = !!edit.query.trim();
  return (
    <SafeAreaView style={styles.screen}>
      <BackBar title={t("编辑节目来源")} onBack={edit.cancel} />
      <KeyboardAvoidingView
        style={editStyles.root}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <FlatList
          testID="source-edit-channel-list"
          style={editStyles.root}
          data={edit.filteredChannels}
          keyExtractor={(channel) => channel.groupKey}
          extraData={edit.hiddenGroupKeys}
          renderItem={({ item }) => (
            <SourceChannelRow
              channel={item}
              selected={!edit.hiddenGroupKeys.has(item.groupKey)}
              disabled={edit.busy}
              height={rowHeight}
              toggle={edit.toggleChannel}
            />
          )}
          getItemLayout={(_rows, index) => ({
            index,
            length: rowHeight,
            offset: headerHeight + rowHeight * index,
          })}
          initialNumToRender={16}
          maxToRenderPerBatch={16}
          windowSize={9}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={editStyles.content}
          ListHeaderComponent={
            <View
              style={editStyles.header}
              onLayout={(event) =>
                setHeaderHeight(event.nativeEvent.layout.height)
              }
            >
              <ErrorNotice message={edit.error} onDismiss={edit.dismissError} />
              <Text style={styles.caption}>{t("名称")}</Text>
              <TextInput
                accessibilityLabel={t("来源名称")}
                style={styles.input}
                value={edit.name}
                editable={!edit.busy}
                onChangeText={edit.setName}
                maxLength={100}
              />
              <Text style={styles.caption}>
                {source.kind === "file" ? t("文件") : t("链接")}
              </Text>
              {source.kind === "file" ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("更换文件，当前 {value0}", {
                    value0: edit.fileName,
                  })}
                  disabled={edit.busy}
                  onPress={edit.chooseFile}
                  style={({ pressed }) => [
                    styles.input,
                    editStyles.fileRow,
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <Text
                    style={[styles.body, editStyles.fileName]}
                    numberOfLines={1}
                  >
                    {edit.fileName}
                  </Text>
                  <Text style={editStyles.fileAction}>{t("更换")}</Text>
                </Pressable>
              ) : (
                <TextInput
                  accessibilityLabel={t("节目单链接")}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  style={styles.input}
                  value={edit.url}
                  editable={!edit.busy}
                  onChangeText={edit.setUrl}
                  placeholder="https://example.com/channels.m3u"
                  placeholderTextColor={colors.muted}
                />
              )}
              <View style={editStyles.sectionTitle}>
                <Text accessibilityRole="header" style={styles.heading}>
                  {t("频道显示")}
                </Text>
                {!edit.channelsLoading && !edit.channelsError && (
                  <Text style={styles.caption} accessibilityLiveRegion="polite">
                    {t("已选 {value0}/{value1} 个频道", {
                      value0: edit.selectedCount,
                      value1: edit.channels.length,
                    })}
                  </Text>
                )}
              </View>
              <Text style={styles.muted}>
                {t(
                  "勾选的频道会显示在观看列表中；取消勾选不会删除收藏或播放记录。",
                )}
              </Text>
              {edit.playlistChanged && (
                <Text style={styles.caption}>
                  {t("当前显示已保存的频道；更换节目单后，新频道默认显示。")}
                </Text>
              )}
              {edit.channelsLoading ? (
                <View
                  style={editStyles.loading}
                  accessibilityLiveRegion="polite"
                >
                  <ActivityIndicator color={colors.accent} size="small" />
                  <Text style={styles.muted}>{t("正在读取频道…")}</Text>
                </View>
              ) : edit.channelsError ? (
                <>
                  <ErrorNotice message={edit.channelsError} />
                  {edit.channelsRetryable && (
                    <Button
                      label={t("重新读取频道")}
                      secondary
                      disabled={edit.busy}
                      onPress={edit.reloadChannels}
                    />
                  )}
                </>
              ) : (
                <>
                  <View style={editStyles.search}>
                    <TextInput
                      accessibilityLabel={t("搜索频道名称")}
                      placeholder={t("搜索频道名称")}
                      placeholderTextColor={colors.muted}
                      style={[styles.input, editStyles.searchInput]}
                      value={edit.query}
                      onChangeText={edit.setQuery}
                      editable={!edit.busy}
                      autoCorrect={false}
                      autoCapitalize="none"
                      returnKeyType="search"
                    />
                    {!!edit.query && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t("清除搜索")}
                        disabled={edit.busy}
                        onPress={() => edit.setQuery("")}
                        style={editStyles.clearSearch}
                      >
                        <Text style={editStyles.clearIcon}>×</Text>
                      </Pressable>
                    )}
                  </View>
                  <View style={editStyles.bulkActions}>
                    <Button
                      label={searching ? t("选中搜索结果") : t("全选")}
                      secondary
                      compact
                      disabled={edit.busy || !edit.filteredChannels.length}
                      onPress={() => edit.setFilteredVisible(true)}
                    />
                    <Button
                      label={searching ? t("取消选中搜索结果") : t("全不选")}
                      secondary
                      compact
                      disabled={edit.busy || !edit.filteredChannels.length}
                      onPress={() => edit.setFilteredVisible(false)}
                    />
                  </View>
                </>
              )}
            </View>
          }
          ListEmptyComponent={
            !edit.channelsLoading && !edit.channelsError ? (
              <Text style={[styles.muted, editStyles.empty]}>
                {t(
                  edit.channels.length
                    ? "没有匹配的频道"
                    : "此来源没有可选频道",
                )}
              </Text>
            ) : undefined
          }
        />
        {edit.committing && (
          <Text
            style={[styles.muted, editStyles.commitNotice]}
            accessibilityLiveRegion="polite"
          >
            {t("正在写入本地资料，完成后即可返回")}
          </Text>
        )}
        <View style={editStyles.footer}>
          <Button
            style={editStyles.footerButton}
            label={t("取消")}
            secondary
            disabled={edit.committing}
            onPress={edit.cancel}
          />
          <Button
            style={editStyles.footerButton}
            label={
              edit.committing
                ? t("正在保存…")
                : edit.busy
                  ? t("正在读取…")
                  : t("保存")
            }
            disabled={!edit.canSave}
            onPress={edit.save}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const SourceChannelRow = memo(function SourceChannelRow({
  channel,
  selected,
  disabled,
  height,
  toggle,
}: {
  channel: SourceChannelChoice;
  selected: boolean;
  disabled: boolean;
  height: number;
  toggle: (groupKey: string) => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={channel.name}
      accessibilityHint={t("控制此频道是否显示在观看列表")}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={() => toggle(channel.groupKey)}
      style={({ pressed }) => [
        editStyles.channelRow,
        { height, opacity: disabled ? 0.5 : pressed ? 0.7 : 1 },
      ]}
    >
      <View
        style={[editStyles.checkbox, selected && editStyles.checkboxSelected]}
      >
        {selected && <Text style={editStyles.checkmark}>✓</Text>}
      </View>
      <View style={editStyles.channelText}>
        <Text numberOfLines={1} style={editStyles.channelName}>
          {channel.name}
        </Text>
        <Text numberOfLines={1} style={styles.caption}>
          {displayGroups(channel.groupName) || t("未分组")}
        </Text>
      </View>
    </Pressable>
  );
});

const editStyles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 16 },
  header: { paddingTop: 16, paddingBottom: 8, gap: 12 },
  sectionTitle: { marginTop: 12, gap: 4 },
  fileRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  fileName: { flex: 1 },
  fileAction: { color: colors.accent, fontWeight: "600" },
  loading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    backgroundColor: colors.raised,
  },
  searchInput: { flex: 1 },
  clearSearch: {
    width: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  clearIcon: { fontSize: 26, lineHeight: 30, color: colors.muted },
  bulkActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  empty: { paddingVertical: 20 },
  channelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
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
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  checkmark: {
    fontSize: 17,
    lineHeight: 20,
    fontWeight: "700",
    color: colors.ink,
  },
  channelText: { flex: 1, gap: 2 },
  channelName: { ...type.rowTitle, color: colors.text },
  commitNotice: { paddingHorizontal: 20, paddingTop: 8 },
  footer: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    backgroundColor: colors.bg,
  },
  footerButton: { flex: 1 },
});
