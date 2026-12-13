import { ToastHost } from "../../components/Toast";
import { t } from "../../i18n/core";
import { type ReactNode, useState, useMemo } from "react";
import {
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenModal } from "../common/ScreenModal";
import { BackBar, ErrorNotice } from "../../components/ui";
import {
  groupSourceSubscriptions,
  subscriptionUrlKey,
} from "../../domain/sourceSubscriptions";
import type { Source, SourceKind } from "../../domain/types";
import { createThemedStyles, useTheme, type } from "../../theme";
import { SettingRow } from "../settings/SettingRows";
import { sourceChoiceLabels } from "./sourceChoiceLabels";
import { SourceCard } from "./SourceCard";

interface ManagerProps {
  visible: boolean;
  sources: Source[];
  error?: string;
  onDismissError?: () => void;
  onClose: () => void;
  onShow: () => void;
  onAdd: (kind: SourceKind) => void;
  onOpen: (source: Source) => void;
  onChannels: (source: Source) => void;
  sourceSaving: ReadonlyMap<string, { enabled: boolean }>;
  onEnabledChange: (source: Source, enabled: boolean) => void;
  /** 从这里打开的页面；iOS 只能从当前弹层呈现它们。 */
  children?: ReactNode;
}

/** 顶栏添加来源，同一订阅地址的其他配置可展开。 */
export function SourceManagerModal(props: ManagerProps) {
  const { styles } = useTheme();
  const managerStyles = useManagerStyles();
  const { sources } = props;
  const { width, fontScale } = useWindowDimensions();
  const compact = width / Math.max(fontScale, 1) < 360;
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
        onChannels={() => props.onChannels(source)}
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
    >
      <SafeAreaView style={styles.screen}>
        <View style={managerStyles.top}>
          <View style={{ flex: 1 }}>
            <BackBar
              title={
                subscriptions.length && !compact
                  ? `${t("source.title")} (${subscriptions.length})`
                  : t("source.title")
              }
              onBack={close}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("playlist.import.addSource")}
            onPress={() => props.onAdd("url")}
            style={managerStyles.add}
          >
            <Text style={compact ? managerStyles.plus : managerStyles.addLabel}>
              {compact ? "＋" : `＋ ${t("playlist.import.addSource")}`}
            </Text>
          </Pressable>
        </View>
        <ScrollView
          contentContainerStyle={[styles.content, managerStyles.content]}
        >
          <ErrorNotice message={props.error} onDismiss={props.onDismissError} />

          {compact && subscriptions.length > 0 && (
            <Text style={styles.caption}>
              {t("source.count", { count: subscriptions.length })}
            </Text>
          )}
          {subscriptions.length === 0 ? (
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
      <ToastHost announce={false} />
    </ScreenModal>
  );
}

const useManagerStyles = createThemedStyles(({ colors }) => ({
  top: { flexDirection: "row", alignItems: "center" },
  add: {
    minWidth: 48,
    maxWidth: "48%",
    minHeight: 48,
    justifyContent: "center",
    paddingRight: 20,
    paddingTop: 8,
  },
  plus: { ...type.title, color: colors.accent },
  addLabel: { ...type.chip, color: colors.accent },
  content: { gap: 16 },
  list: { gap: 12 },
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
