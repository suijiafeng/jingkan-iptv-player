import { t } from "../../i18n/core";
import React, { type ReactNode, useState, useMemo } from "react";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenModal } from "../common/ScreenModal";
import { BackBar, ErrorNotice } from "../../components/ui";
import {
  groupSourceSubscriptions,
  subscriptionUrlKey,
} from "../../domain/sourceSubscriptions";
import type { Source, SourceKind } from "../../domain/types";
import { createThemedStyles, useTheme, type } from "../../theme";
import { Chevron, SettingRow, SettingSection } from "../settings/SettingRows";
import { sourceChoiceLabels } from "./sourceChoiceLabels";
import { SourceCard } from "./SourceCard";

interface ManagerProps {
  visible: boolean;
  sources: Source[];
  error?: string;
  onDismissError?: () => void;
  onClose: () => void;
  onDismiss: () => void;
  onShow: () => void;
  onAdd: (kind: SourceKind) => void;
  onOpen: (source: Source) => void;
  sourceSaving: ReadonlyMap<string, { enabled: boolean }>;
  onEnabledChange: (source: Source, enabled: boolean) => void;
  /** 从这里打开的页面；iOS 只能从当前弹层呈现它们。 */
  children?: ReactNode;
}

/**
 * 来源管理采用与入口设置页一致的布局：一行用于添加来源，
 * 随后每个来源各占一张卡片。
 */
export function SourceManagerModal(props: ManagerProps) {
  const { styles } = useTheme();
  const managerStyles = useManagerStyles();
  const { sources } = props;
  const [groupOrder, setGroupOrder] = useState<ReadonlyMap<string, number>>();
  const subscriptions = useMemo(
    () => groupSourceSubscriptions(sources, groupOrder),
    [sources, groupOrder],
  );
  const [expanded, setExpanded] = useState<string | null>(null);
  const labels = useMemo(() => sourceChoiceLabels(sources), [sources]);
  const close = () => {
    setGroupOrder(undefined);
    props.onClose();
  };
  const card = (source: Source) => {
    const pending = props.sourceSaving.get(source.id);
    return (
      <SourceCard
        key={source.id}
        label={labels.get(source.id) ?? source.name}
        source={pending ? { ...source, enabled: pending.enabled } : source}
        saving={pending !== undefined}
        onOpen={() => props.onOpen(source)}
        onEnabledChange={(enabled) => props.onEnabledChange(source, enabled)}
      />
    );
  };
  return (
    <ScreenModal
      visible={props.visible}
      animationType="slide"
      onRequestClose={close}
      onShow={() => {
        // Reopening can pick a new primary. While visible, keep rows in place.
        const order = new Map<string, number>();
        for (const { source, duplicates } of groupSourceSubscriptions(
          sources,
        )) {
          [source, ...duplicates].forEach((item, index) =>
            order.set(item.id, index),
          );
        }
        setGroupOrder(order);
        props.onShow();
      }}
      onDismiss={props.onDismiss}
    >
      <SafeAreaView style={styles.screen}>
        <BackBar title={t("source.title")} onBack={close} />
        <ScrollView
          contentContainerStyle={[styles.content, managerStyles.content]}
        >
          <ErrorNotice message={props.error} onDismiss={props.onDismissError} />
          {/* 在表单内选择链接或文件，不要重复选择两次。 */}
          <SettingSection label={t("playlist.import.add")}>
            <SettingRow
              title={t("playlist.import.addSource")}
              trailing={<Chevron />}
              onPress={() => props.onAdd("url")}
            />
          </SettingSection>
          {sources.length === 0 ? (
            <View style={managerStyles.emptyCard}>
              <View style={managerStyles.emptyMark} accessible={false}>
                <Text style={managerStyles.emptyMarkText}>＋</Text>
              </View>
              <Text style={styles.heading}>
                {t("playlist.import.noSources")}
              </Text>
            </View>
          ) : (
            <View style={managerStyles.list}>
              {subscriptions.map(({ source, duplicates }) => {
                const key =
                  source.kind === "url"
                    ? (subscriptionUrlKey(source.location) ?? source.id)
                    : source.id;
                const open = expanded === key;
                return (
                  <View key={key} style={managerStyles.group}>
                    {card(source)}
                    {duplicates.length > 0 && (
                      <View style={managerStyles.secondary}>
                        <SettingRow
                          title={t("source.otherConfigurations", {
                            count: duplicates.length,
                          })}
                          trailing={
                            <Text accessible={false} style={styles.caption}>
                              {open ? "▴" : "▾"}
                            </Text>
                          }
                          onPress={() => setExpanded(open ? null : key)}
                        />
                        {open && duplicates.map(card)}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
      {props.children}
    </ScreenModal>
  );
}

const useManagerStyles = createThemedStyles(({ colors }) => ({
  content: { gap: 16 },
  list: { gap: 10 },
  group: { gap: 2 },
  secondary: { marginLeft: 12, gap: 2 },
  emptyCard: {
    minHeight: 200,
    borderRadius: 14,
    padding: 28,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.surface,
  },
  emptyMark: {
    width: 48,
    height: 48,
    marginBottom: 4,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.raised,
  },
  emptyMarkText: { ...type.title, color: colors.accent },
}));
