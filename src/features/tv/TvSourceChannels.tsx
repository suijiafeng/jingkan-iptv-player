import { useContext, useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TVFocusGuideView,
  View,
} from "react-native";
import type { Repository } from "../../data/repository";
import type { Channel, Source } from "../../domain/types";
import { sourceGroupKey } from "../player/sourceFailover";
import { buildTvCatalog } from "./tvCatalog";
import { TvMarqueeText } from "./TvMarqueeText";
import { TvButton, TvTextScaleContext, tvColors } from "./TvUi";

interface Props {
  repository: Repository;
  source: Source;
}

interface ChannelEntry {
  channel: Channel;
  category: string;
}

type Result = {
  repository: Repository;
  key: string;
} & ({ status: "ready"; rows: ChannelEntry[] } | { status: "error" });

const TOP_OFFSET = { x: 0, y: 0 };

/** 来源内的只读名单；不受选台页中文范围或来源启停状态影响。 */
export function TvSourceChannels({ repository, source }: Props) {
  const scale = useContext(TvTextScaleContext);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<Result>();
  const [viewportHeight, setViewportHeight] = useState(0);
  const [initialFocus, setInitialFocus] = useState(true);
  const rowHeight = Math.round(58 * scale);
  const requestKey = JSON.stringify([
    source.id,
    source.revision,
    source.location,
    source.kind,
    source.enabled,
    retry,
  ]);
  const current =
    result?.repository === repository && result.key === requestKey
      ? result
      : undefined;

  useEffect(() => {
    let active = true;
    void Promise.all([
      repository.listChannels({
        sourceId: source.id,
        includeDisabled: true,
        includeHidden: true,
      }),
      repository.listChannelCatalogMetadata({
        sourceId: source.id,
        includeDisabled: true,
        includeHidden: true,
      }),
    ])
      .then(([channels, metadata]) => {
        if (!active) return;
        const catalog = buildTvCatalog(metadata, [source]);
        const rows = channels.map((channel) => {
          const classification = catalog.byGroupKey.get(
            sourceGroupKey(channel),
          );
          return {
            channel,
            category: classification?.chinese
              ? classification.categories.join(" · ") || "其他"
              : "国际频道",
          };
        });
        setResult({ repository, key: requestKey, status: "ready", rows });
      })
      .catch(() => {
        if (active) setResult({ repository, key: requestKey, status: "error" });
      });
    return () => {
      active = false;
    };
  }, [repository, requestKey, source]);

  return (
    <TVFocusGuideView
      style={styles.root}
      autoFocus
      trapFocusRight
      onFocusLeave={() => setInitialFocus(false)}
    >
      {!source.enabled ? (
        <Text
          style={[
            styles.secondary,
            { fontSize: 12 * scale, lineHeight: 18 * scale },
          ]}
        >
          此播放源已停用，仍可查看频道
        </Text>
      ) : null}
      <View
        style={styles.viewport}
        onLayout={({ nativeEvent }) =>
          setViewportHeight(Math.max(0, nativeEvent.layout.height))
        }
      >
        {!current ? (
          <View
            style={styles.message}
            focusable
            hasTVPreferredFocus={initialFocus}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="正在读取频道名单"
          >
            <ActivityIndicator color={tvColors.accent} />
            <Text style={[styles.secondary, { fontSize: 14 * scale }]}>
              正在读取频道名单…
            </Text>
          </View>
        ) : current.status === "error" ? (
          <View style={styles.message}>
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.error, { fontSize: 14 * scale }]}
            >
              无法读取频道名单，请重试。
            </Text>
            <TvButton
              title="重试"
              preferred={initialFocus}
              style={styles.retry}
              onPress={() => {
                setInitialFocus(true);
                setRetry((value) => value + 1);
              }}
            />
          </View>
        ) : !current.rows.length ? (
          <View
            style={styles.message}
            focusable
            hasTVPreferredFocus={initialFocus}
            accessible
            accessibilityLabel={
              source.kind === "url"
                ? "此播放源暂无频道，可返回详情刷新节目单"
                : "此播放源暂无频道，可按返回键返回详情"
            }
          >
            <Text style={[styles.text, { fontSize: 16 * scale }]}>
              此播放源暂无频道
            </Text>
            <Text style={[styles.secondary, { fontSize: 12 * scale }]}>
              {source.kind === "url"
                ? "返回详情后可刷新节目单"
                : "按返回键返回详情"}
            </Text>
          </View>
        ) : viewportHeight > 0 ? (
          <FlatList
            key={requestKey}
            style={{ height: viewportHeight }}
            data={current.rows}
            contentOffset={TOP_OFFSET}
            keyExtractor={(item) => sourceGroupKey(item.channel)}
            extraData={initialFocus}
            getItemLayout={(_data, index) => ({
              length: rowHeight,
              offset: rowHeight * index,
              index,
            })}
            initialNumToRender={16}
            maxToRenderPerBatch={16}
            windowSize={7}
            removeClippedSubviews={false}
            showsVerticalScrollIndicator={false}
            renderItem={({ item, index }) => (
              <Pressable
                accessible
                accessibilityRole="text"
                accessibilityLabel={`${item.channel.name}，${item.category}`}
                focusable
                hasTVPreferredFocus={initialFocus && index === 0}
                onFocus={() => setInitialFocus(false)}
                style={({ focused }) => [
                  styles.row,
                  { height: rowHeight },
                  focused && styles.focused,
                ]}
              >
                {({ focused }) => (
                  <View
                    style={styles.labels}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                  >
                    <TvMarqueeText
                      text={item.channel.name}
                      focused={focused}
                      style={[
                        styles.text,
                        { fontSize: 17 * scale },
                        focused && styles.focusedText,
                      ]}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.secondary,
                        { fontSize: 12 * scale },
                        focused && styles.focusedSecondary,
                      ]}
                    >
                      {item.category}
                    </Text>
                  </View>
                )}
              </Pressable>
            )}
          />
        ) : null}
      </View>
    </TVFocusGuideView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minWidth: 0, gap: 7 },
  viewport: { flex: 1, minWidth: 0 },
  message: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  row: { justifyContent: "center", paddingHorizontal: 9, borderRadius: 6 },
  labels: { minWidth: 0, gap: 5 },
  text: {
    color: tvColors.text,
    fontWeight: "500",
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  secondary: { color: tvColors.secondary },
  error: { color: tvColors.warning, textAlign: "center" },
  focused: { backgroundColor: tvColors.focus },
  focusedText: { color: tvColors.ink, textShadowRadius: 0 },
  focusedSecondary: { color: "#285153" },
  retry: { minWidth: 100 },
});
