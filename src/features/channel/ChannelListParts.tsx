import { t } from "../../i18n/core";
import React, { useEffect, useState } from "react";
import {
  BackHandler,
  Keyboard,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { Button, Notice } from "../../components/ui";
import { ChoiceButton } from "../../components/ChoiceButton";
import { GroupTabs } from "../../components/GroupTabs";
import { mobileColors } from "../../mobileTheme";
import type { Source } from "../../domain/types";
import {
  createThemedStyles,
  useTheme,
  controls,
  sizes,
  type,
} from "../../theme";

export type Tab = "all" | "favorites" | "recent" | "settings";
export type ListTab = Exclude<Tab, "settings">;

export interface HeaderProps {
  tab: ListTab;
  sources: Source[];
  sourceLabels: ReadonlyMap<string, string>;
  search: string;
  sourceId: string;
  groups: string[];
  group: string | null;
  onSearchChange: (text: string) => void;
  onClearSearch: () => void;
  onSourceChange: (sourceId: string) => void;
  onGroupChange: (group: string | null) => void;
  onManageSources?: () => void;
}

/** 在频道页及播放选台面板中复用同一搜索输入。 */
export function ChannelSearchInput(
  props: Pick<HeaderProps, "search" | "onSearchChange" | "onClearSearch">,
) {
  const { colors } = useTheme();
  const partStyles = usePartStyles();
  return (
    <View style={[partStyles.searchRow, { flex: 1 }]}>
      <TextInput
        accessibilityLabel={t("channel.search.placeholder")}
        style={partStyles.searchInput}
        placeholder={t("channel.search.action")}
        placeholderTextColor={colors.muted}
        value={props.search}
        onChangeText={props.onSearchChange}
        returnKeyType="search"
        onSubmitEditing={Keyboard.dismiss}
        autoCorrect={false}
      />
      {!!props.search && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("channel.search.clear")}
          onPress={props.onClearSearch}
          style={({ pressed }) => [
            partStyles.clearSearch,
            pressed && partStyles.controlPressed,
          ]}
        >
          <Text accessible={false} style={partStyles.clearText}>
            ×
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/** 搜索、来源选择和分类标签始终固定在顶部，长列表滚动后也无需返回顶部才能筛选。 */
export function ChannelFilterBar(props: HeaderProps) {
  const partStyles = usePartStyles();
  const { tab } = props;
  const [sourceMenuKey, setSourceMenuKey] = useState<string | null>(null);
  const { sourceLabels } = props;
  const sourceKey = JSON.stringify(props.sources.map((source) => source.id));
  const sourcesOpen = props.sources.length > 1 && sourceMenuKey === sourceKey;
  const showSourceSelect = tab === "all" && props.sources.length > 1;
  useEffect(() => {
    if (!sourcesOpen) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        setSourceMenuKey(null);
        return true;
      },
    );
    return () => subscription.remove();
  }, [sourcesOpen]);
  if (tab === "all" && !props.sources.length) return null;
  const selectedSource = props.sources.find(
    (source) => source.id === props.sourceId,
  );
  return (
    <View style={partStyles.filterBar}>
      <View style={partStyles.searchLine}>
        <ChannelSearchInput {...props} />
        {showSourceSelect && (
          <View style={partStyles.sourceGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                sourcesOpen
                  ? t("filter.collapseSources")
                  : t("filter.expandSources")
              }
              accessibilityState={{ expanded: sourcesOpen }}
              onPress={() => {
                setSourceMenuKey((value) =>
                  value === sourceKey ? null : sourceKey,
                );
              }}
              style={({ pressed }) => [
                partStyles.sourceToggle,
                !!props.sourceId && partStyles.sourceToggleOn,
                pressed && partStyles.controlPressed,
              ]}
            >
              <Text numberOfLines={1} style={partStyles.sourceText}>
                {props.sourceId
                  ? (selectedSource && sourceLabels.get(selectedSource.id)) ||
                    t("filter.source")
                  : t("filter.sourceToggle", {
                      indicator: sourcesOpen ? "▴" : "▾",
                    })}
              </Text>
            </Pressable>
            {/* 标签本身已显示范围，旁边的 × 用于清除它。 */}
            {!!props.sourceId && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("filter.clearSource")}
                onPress={() => {
                  props.onSourceChange("");
                  setSourceMenuKey(null);
                }}
                style={({ pressed }) => [
                  partStyles.sourceClear,
                  pressed && partStyles.controlPressed,
                ]}
              >
                <Text style={partStyles.sourceText}>×</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
      {showSourceSelect && sourcesOpen && (
        <View style={{ gap: 6 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            <ChoiceButton
              label={t("filter.allSources")}
              selected={!props.sourceId}
              onPress={() => {
                props.onSourceChange("");
                setSourceMenuKey(null);
              }}
            />
            {props.sources.map((source) => (
              <ChoiceButton
                key={source.id}
                label={sourceLabels.get(source.id) ?? source.name}
                selected={props.sourceId === source.id}
                onPress={() => {
                  props.onSourceChange(source.id);
                  setSourceMenuKey(null);
                }}
              />
            ))}
          </ScrollView>
        </View>
      )}
      {tab === "all" && (
        <GroupTabs
          groups={props.groups}
          selected={props.group}
          onChange={props.onGroupChange}
          testID="channel-facet-filters-content-tabs"
        />
      )}
    </View>
  );
}

interface EmptyProps {
  tab: ListTab;
  loading: boolean;
  showSkeleton: boolean;
  error: string;
  hasSources: boolean;
  hasEnabledSources: boolean;
  filtered: boolean;
  onRetry: () => void;
  onAddUrl: () => void;
  onAddFile: () => void;
  onShowAll: () => void;
  onResetFilters: () => void;
  onManageSources: () => void;
}

export function ChannelListEmpty(props: EmptyProps) {
  const { styles } = useTheme();
  const partStyles = usePartStyles();
  if (props.loading)
    return (
      <View style={partStyles.loadingState}>
        {props.showSkeleton && <ChannelListSkeleton />}
        <Text style={styles.muted} accessibilityLiveRegion="polite">
          {t("library.loading")}
        </Text>
      </View>
    );
  if (props.error)
    return (
      <View style={{ gap: 12 }}>
        <Notice title={props.error} error />
        <Button label={t("library.retry")} onPress={props.onRetry} />
      </View>
    );
  if (props.tab === "all" && !props.hasEnabledSources)
    return (
      <View style={{ gap: 12, paddingTop: 32 }}>
        <Text style={[styles.muted, { textAlign: "center", marginBottom: 8 }]}>
          {t(
            props.hasSources ? "library.noEnabledSources" : "library.noSources",
          )}
        </Text>
        {props.hasSources ? (
          <Button label={t("source.manage")} onPress={props.onManageSources} />
        ) : (
          <>
            <Button label={t("onboarding.addLink")} onPress={props.onAddUrl} />
            <Button
              label={t("library.importFile")}
              secondary
              onPress={props.onAddFile}
            />
          </>
        )}
      </View>
    );
  return (
    <View style={{ gap: 12 }}>
      <Notice
        title={
          !props.hasSources
            ? t("library.onboarding")
            : props.filtered
              ? t("library.noMatches")
              : props.tab === "favorites"
                ? t("library.noFavorites")
                : props.tab === "recent"
                  ? t("library.noHistory")
                  : t("library.noAvailableChannels")
        }
        // 下方按钮已经说明操作，只有星标需要补充文字。
        body={
          props.hasSources && !props.filtered && props.tab === "favorites"
            ? t("library.favoriteHint")
            : undefined
        }
      />
      {!props.hasSources ? (
        <>
          <Button label={t("library.addPlaylist")} onPress={props.onAddUrl} />
          <Button
            label={t("library.importFile")}
            secondary
            onPress={props.onAddFile}
          />
        </>
      ) : props.filtered ? (
        <Button
          label={
            props.tab === "all"
              ? t("library.clearSearchAndFilters")
              : t("library.clearSearch")
          }
          onPress={props.onResetFilters}
        />
      ) : props.tab === "all" ? (
        <Button label={t("source.manage")} onPress={props.onManageSources} />
      ) : (
        <Button label={t("library.viewAll")} onPress={props.onShowAll} />
      )}
    </View>
  );
}

function ChannelListSkeleton() {
  const partStyles = usePartStyles();
  return (
    <View
      accessibilityLabel={t("library.loadingList")}
      accessibilityRole="progressbar"
      style={partStyles.skeletonList}
    >
      {Array.from({ length: 6 }, (_unused, rowIndex) => (
        <View key={rowIndex} style={partStyles.skeletonRow}>
          <View style={partStyles.skeletonLogo} />
          <View style={partStyles.skeletonCopy}>
            <View style={[partStyles.skeletonLine, partStyles.skeletonTitle]} />
            <View style={[partStyles.skeletonLine, partStyles.skeletonMeta]} />
          </View>
          <View style={partStyles.skeletonAction} />
        </View>
      ))}
    </View>
  );
}

const usePartStyles = createThemedStyles(({ colors, mode }) => ({
  loadingState: { gap: 12 },
  skeletonList: { gap: 10 },
  skeletonRow: {
    minHeight: 68,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.raised,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  skeletonLogo: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: colors.line,
  },
  skeletonCopy: { flex: 1, gap: 8 },
  skeletonLine: { height: 10, borderRadius: 5, backgroundColor: colors.line },
  skeletonTitle: { width: "62%" },
  skeletonMeta: { width: "38%", opacity: 0.7 },
  skeletonAction: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.line,
  },
  // 使用不透明背景，防止下方滚动的行透过固定栏显示。
  filterBar: { gap: 10, paddingVertical: 8, backgroundColor: colors.bg },
  searchLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  sourceToggle: {
    flexShrink: 1,
    minWidth: sizes.field,
    minHeight: sizes.field,
    maxWidth: 144,
    paddingHorizontal: 12,
    justifyContent: "center",
    borderRadius: controls.radius,
    backgroundColor: mobileColors[mode].search,
  },
  sourceToggleOn: {
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
    backgroundColor: colors.accentSoft,
  },
  sourceGroup: { flexDirection: "row", flexShrink: 1, maxWidth: "60%" },
  sourceClear: {
    minWidth: sizes.field,
    minHeight: sizes.field,
    alignItems: "center",
    justifyContent: "center",
    borderTopRightRadius: controls.radius,
    borderBottomRightRadius: controls.radius,
    backgroundColor: colors.accentSoft,
  },
  sourceText: { ...type.body, color: colors.accent },
  dangerText: { ...type.body, color: colors.bad },
  searchRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: mobileColors[mode].search,
    borderRadius: controls.radius,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: sizes.field,
    paddingHorizontal: 14,
    paddingVertical: 8,
    color: colors.text,
    ...type.body,
  },
  clearSearch: {
    minWidth: sizes.field,
    minHeight: sizes.field,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  clearText: { ...type.muted, color: colors.accent },
  controlPressed: { opacity: controls.pressedOpacity },
}));
