import { useTheme } from "../../theme";
import React from "react";
import { StyleSheet, Text, View } from "react-native";

import {
  ClockIcon,
  HeadphonesIcon,
  PictureInPictureIcon,
} from "../player/playerIcons";

type SettingIconName =
  | "sleep"
  | "sources"
  | "edit"
  | "diagnostics"
  | "language"
  | "theme"
  | "network"
  | "lan"
  | "artwork"
  | "background"
  | "floating"
  | "backup"
  | "tv"
  | "version"
  | "about"
  | "clear";

/** 设置菜单的装饰图标：沿用原生 View 线条，不依赖图标字体。 */
export function SettingIcon({
  name,
  color,
}: {
  name: SettingIconName;
  color?: string;
}) {
  const { colors } = useTheme();
  color ??= colors.muted;
  if (name === "edit")
    return (
      <View
        style={{
          width: 18,
          height: 18,
          alignItems: "center",
          justifyContent: "center",
          transform: [{ rotate: "-45deg" }],
        }}
        accessible={false}
      >
        <View
          style={{
            borderColor: color,
            borderWidth: 1.5,
            borderRadius: 2,
            width: 15,
            height: 6,
          }}
        />
        <View
          style={{
            position: "absolute",
            left: -1,
            width: 2,
            height: 3,
            backgroundColor: color,
          }}
        />
      </View>
    );
  const line = { borderColor: color };
  const fill = { backgroundColor: color };
  let shape: React.ReactNode;
  switch (name) {
    case "sleep":
      shape = <ClockIcon color={color} />;
      break;
    case "theme":
      shape = (
        <>
          <View style={[iconStyles.themeRing, line]} />
          <View style={[iconStyles.themeHalf, fill]} />
        </>
      );
      break;
    case "language":
      shape = (
        <>
          <Text
            allowFontScaling={false}
            style={[
              iconStyles.languageGlyph,
              iconStyles.languageHan,
              { color },
            ]}
          >
            文
          </Text>
          <Text
            allowFontScaling={false}
            style={[
              iconStyles.languageGlyph,
              iconStyles.languageLatin,
              { color },
            ]}
          >
            A
          </Text>
        </>
      );
      break;
    case "sources":
    case "diagnostics":
      shape = (
        <>
          <View style={[iconStyles.document, line]} />
          {[6, 10, 14].map((top) => (
            <View key={top} style={[iconStyles.documentLine, fill, { top }]} />
          ))}
        </>
      );
      break;
    case "network":
      shape = (
        <>
          <View style={[iconStyles.globe, line]} />
          <View style={[iconStyles.meridian, line]} />
          <View style={[iconStyles.equator, fill]} />
        </>
      );
      break;
    case "lan":
      shape = (
        <>
          <View style={[iconStyles.lanNode, line, { top: 0 }]} />
          <View style={[iconStyles.lanStem, fill]} />
          <View style={[iconStyles.lanBranches, line]} />
          <View style={[iconStyles.lanNode, line, { bottom: 0, left: 0 }]} />
          <View style={[iconStyles.lanNode, line, { bottom: 0, right: 0 }]} />
        </>
      );
      break;
    case "artwork":
      shape = (
        <>
          <View style={[iconStyles.picture, line]} />
          <View style={[iconStyles.sun, fill]} />
          <View style={[iconStyles.mountain, line]} />
        </>
      );
      break;
    case "background":
      shape = <HeadphonesIcon size={20} color={color} />;
      break;
    case "floating":
      shape = <PictureInPictureIcon size={20} color={color} />;
      break;
    case "tv":
      shape = (
        <>
          <View style={[iconStyles.tv, line]} />
          <View style={[iconStyles.tvStand, fill]} />
        </>
      );
      break;
    case "backup":
      shape = (
        <>
          <View style={[iconStyles.archive, line]} />
          <View style={[iconStyles.archiveLid, line]} />
          <View style={[iconStyles.archiveHandle, fill]} />
        </>
      );
      break;
    case "about":
      shape = (
        <>
          <View style={[iconStyles.globe, line]} />
          <View style={[iconStyles.infoDot, fill]} />
          <View style={[iconStyles.infoStem, fill]} />
        </>
      );
      break;
    case "version":
      shape = (
        <View style={[iconStyles.tag, line]}>
          <View style={[iconStyles.tagHole, fill]} />
        </View>
      );
      break;
    case "clear":
      shape = (
        <>
          <View style={[iconStyles.bin, line]} />
          <View style={[iconStyles.binLid, fill]} />
          <View style={[iconStyles.binHandle, line]} />
          {[7, 11].map((left) => (
            <View key={left} style={[iconStyles.binLine, fill, { left }]} />
          ))}
        </>
      );
      break;
  }
  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={iconStyles.box}
    >
      {shape}
    </View>
  );
}

const iconStyles = StyleSheet.create({
  themeRing: { width: 15, height: 15, borderRadius: 8, borderWidth: 1.5 },
  themeHalf: {
    position: "absolute",
    left: 10,
    top: 4,
    width: 6,
    height: 12,
    borderTopRightRadius: 6,
    borderBottomRightRadius: 6,
  },
  languageGlyph: {
    position: "absolute",
    fontSize: 11,
    lineHeight: 12,
    fontWeight: "700",
    includeFontPadding: false,
  },
  languageHan: { top: 0, left: 0 },
  languageLatin: { bottom: 0, right: 0 },
  box: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  lanNode: {
    position: "absolute",
    width: 7,
    height: 6,
    borderWidth: 1.5,
    borderRadius: 1.5,
  },
  lanStem: { position: "absolute", top: 6, width: 1.5, height: 4 },
  lanBranches: {
    position: "absolute",
    top: 9,
    width: 14.5,
    height: 5,
    borderWidth: 1.5,
    borderBottomWidth: 0,
  },
  tv: {
    width: 19,
    height: 13,
    borderRadius: 2,
    borderWidth: 1.6,
    marginBottom: 2,
  },
  tvStand: { position: "absolute", bottom: 1, width: 10, height: 1.6 },
  document: {
    position: "absolute",
    top: 1,
    left: 3,
    width: 14,
    height: 18,
    borderWidth: 1.6,
    borderRadius: 2,
  },
  documentLine: { position: "absolute", left: 6, width: 8, height: 1.5 },
  globe: { width: 18, height: 18, borderWidth: 1.6, borderRadius: 9 },
  meridian: {
    position: "absolute",
    top: 1,
    left: 6,
    width: 8,
    height: 18,
    borderWidth: 1.4,
    borderRadius: 5,
  },
  equator: { position: "absolute", top: 9.3, left: 2, width: 16, height: 1.4 },
  picture: { width: 18, height: 16, borderWidth: 1.6, borderRadius: 2 },
  sun: {
    position: "absolute",
    top: 5,
    left: 5,
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  mountain: {
    position: "absolute",
    top: 10,
    left: 8,
    width: 7,
    height: 7,
    borderTopWidth: 1.6,
    borderLeftWidth: 1.6,
    transform: [{ rotate: "45deg" }],
  },
  archive: {
    position: "absolute",
    left: 3,
    top: 7,
    width: 14,
    height: 12,
    borderWidth: 1.6,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  archiveLid: {
    position: "absolute",
    left: 1,
    top: 3,
    width: 18,
    height: 5,
    borderWidth: 1.6,
    borderRadius: 1,
  },
  archiveHandle: {
    position: "absolute",
    top: 11,
    left: 7,
    width: 6,
    height: 1.6,
  },
  infoDot: {
    position: "absolute",
    top: 5,
    left: 9,
    width: 2,
    height: 2,
    borderRadius: 1,
  },
  infoStem: { position: "absolute", top: 9, left: 9, width: 2, height: 6 },
  tag: {
    width: 17,
    height: 12,
    borderRadius: 3,
    borderWidth: 1.6,
    justifyContent: "center",
    paddingLeft: 2,
    transform: [{ rotate: "-40deg" }],
  },
  tagHole: { width: 2.5, height: 2.5, borderRadius: 1.25 },
  bin: {
    position: "absolute",
    left: 4,
    top: 6,
    width: 12,
    height: 13,
    borderWidth: 1.6,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  binLid: { position: "absolute", left: 2, top: 4, width: 16, height: 1.6 },
  binHandle: {
    position: "absolute",
    left: 7,
    top: 1,
    width: 6,
    height: 4,
    borderTopWidth: 1.6,
    borderLeftWidth: 1.6,
    borderRightWidth: 1.6,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  binLine: { position: "absolute", top: 9, width: 1.4, height: 7 },
});
