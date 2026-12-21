import { useState, useSyncExternalStore } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { channelArtworkUrl } from "../domain/channelArtwork";
import { subscribePrivateNetwork } from "../domain/url";
import { channelMonogram } from "../domain/channelLabels";
import { createThemedStyles, useTheme, sizes } from "../theme";

export interface ChannelLogoProps {
  uri: string | null | undefined;
  title: string;
  enabled: boolean;
  size?: number;
  showLoadingPlaceholder?: boolean;
}

export function ChannelLogo({
  uri,
  title,
  enabled,
  size = sizes.logo,
  showLoadingPlaceholder = false,
}: ChannelLogoProps) {
  const logoStyles = useLogoStyles();
  // 频道行可能被 memo 复用，台标地址仍须随局域网许可变化重新校验。
  const getUri = () => (enabled ? channelArtworkUrl(uri) : null);
  const safeUri = useSyncExternalStore(subscribePrivateNetwork, getUri, getUri);
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[logoStyles.badge, { width: size, height: size }]}
    >
      {safeUri ? (
        <RemoteLogo
          key={safeUri}
          uri={safeUri}
          title={title}
          size={size}
          showLoadingPlaceholder={showLoadingPlaceholder}
        />
      ) : (
        <Monogram title={title} />
      )}
    </View>
  );
}

function Monogram({ title }: { title: string }) {
  const { styles } = useTheme();
  const logoStyles = useLogoStyles();
  const mark = channelMonogram(title);
  return (
    <Text
      // 首字属于固定方框内的装饰标识；实际频道名称在列表中独立缩放。
      allowFontScaling={false}
      style={[
        styles.heading,
        logoStyles.monogram,
        mark.length > 1 && logoStyles.monogramWide,
      ]}
    >
      {mark}
    </Text>
  );
}

// 以 URI 为 key，确保延迟到达的原生回调只属于旧图片。
function RemoteLogo({
  uri,
  title,
  size,
  showLoadingPlaceholder,
}: {
  uri: string;
  title: string;
  size: number;
  showLoadingPlaceholder: boolean;
}) {
  const logoStyles = useLogoStyles();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const loading = showLoadingPlaceholder && !loaded;
  return failed ? (
    <Monogram title={title} />
  ) : (
    <>
      <Image
        testID="channel-logo-image"
        source={{ uri }}
        resizeMode="contain"
        style={{
          width: size,
          height: size,
          ...(loading ? { opacity: 0 } : {}),
        }}
        accessible={false}
        onLoad={showLoadingPlaceholder ? () => setLoaded(true) : undefined}
        onError={() => setFailed(true)}
      />
      {loading ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, logoStyles.loadingPlaceholder]}
        >
          <Monogram title={title} />
        </View>
      ) : null}
    </>
  );
}

const useLogoStyles = createThemedStyles(({ colors }) => ({
  monogram: { color: colors.muted },
  // “15”“5+”“CG”：40dp 标识内必须容纳两到三个字符。
  monogramWide: { fontSize: 14 },
  loadingPlaceholder: { alignItems: "center", justifyContent: "center" },
  badge: {
    borderRadius: 10,
    backgroundColor: colors.raised,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
}));
