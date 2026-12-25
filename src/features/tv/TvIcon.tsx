import { useContext } from "react";
import { Image } from "react-native";
import { TvTextScaleContext } from "./TvUi";

// 用同一大小的透明图形避开电视字库缺字和细边框的取整偏差。
// 可用 Android 构建环境中的 java scripts/GenerateTvIcons.java 重新生成。
const icons = {
  sources: require("../../../assets/tv-icons/sources.png"),
  playback: require("../../../assets/tv-icons/playback.png"),
  display: require("../../../assets/tv-icons/display.png"),
  diagnostics: require("../../../assets/tv-icons/diagnostics.png"),
  about: require("../../../assets/tv-icons/about.png"),
  network: require("../../../assets/tv-icons/network.png"),
  file: require("../../../assets/tv-icons/file.png"),
  edit: require("../../../assets/tv-icons/edit.png"),
  search: require("../../../assets/tv-icons/search.png"),
  plus: require("../../../assets/tv-icons/plus.png"),
  chevron: require("../../../assets/tv-icons/chevron.png"),
  check: require("../../../assets/tv-icons/check.png"),
  minus: require("../../../assets/tv-icons/minus.png"),
  close: require("../../../assets/tv-icons/close.png"),
  star: require("../../../assets/tv-icons/star.png"),
  starFilled: require("../../../assets/tv-icons/star-filled.png"),
};

export function TvIcon({
  name,
  color,
  size = 20,
}: {
  name: keyof typeof icons;
  color: string;
  size?: number;
}) {
  const scale = useContext(TvTextScaleContext);
  const side = Math.round(size * scale);
  return (
    <Image
      source={icons[name]}
      accessible={false}
      importantForAccessibility="no"
      pointerEvents="none"
      fadeDuration={0}
      style={{ width: side, height: side, flexShrink: 0, tintColor: color }}
    />
  );
}
