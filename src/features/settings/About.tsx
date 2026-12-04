import { ScrollView, StyleSheet, Text, View } from "react-native";
import { t } from "../../i18n/core";
import { createThemedStyles, type } from "../../theme";
import { RISK } from "../common/confirm";

const SECTIONS: { title: string; paragraphs: string[] }[] = [
  {
    title: "关于播放器",
    paragraphs: [
      "静看 TV 是一款由你自行添加节目单的播放器，不内置或提供节目来源。请仅导入可信且有权使用的节目单。",
      "支持从链接或本地 M3U/TXT 文件导入。同一频道的多个播放地址可在“线路”中选择；连接超时或部分网络、媒体故障时，会尝试其他线路。实际播放效果取决于来源、网络和设备支持。",
    ],
  },
  {
    title: "隐私与资料",
    paragraphs: [
      "无需注册账号。节目来源、完整地址（可能含访问令牌）、频道、收藏、最近播放记录与偏好保存在设备本地。最近列表最多保留 100 个频道。",
      "播放、导入和地址检测会直接访问相应服务器；台标与语言补全也会访问外部服务，服务器可能收到你的 IP 地址和请求信息。",
      "可在最近页管理观看记录，或在设置中清除所有本地资料。清除资料不会删除你原来的节目单文件，也不会删除此前导出的备份文件。",
      "JSON 备份包含节目来源、频道、收藏及部分偏好，不包含最近播放记录和联网、台标许可。备份未加密，可能包含完整地址与访问令牌，请妥善保管。当前备份导出仅支持 Android。",
    ],
  },
  {
    title: "后台播放",
    paragraphs: [
      "后台播放默认开启。播放时切换应用或锁屏后，仍可继续播放并显示系统媒体控制，会持续耗电并消耗网络流量。实际行为受系统限制影响。",
    ],
  },
  { title: "联网说明", paragraphs: [RISK] },
  {
    title: "台标、地区与语言",
    paragraphs: [
      "台标默认关闭，开启前会单独征求同意。应用仅接受 HTTPS 台标地址；服务器重定向后无法保证全程加密。台标缺失或加载失败时显示频道首字。",
      "地区筛选参考设备的地区、语言和时区设置，不通过 IP 查询地区，也不使用 GPS 定位。手动选择的地区优先。",
      "导入时开启“自动补全语言”，保存后会访问 iptv-org 的公开数据库（约 8 MB），查询符合条件的频道语言信息。该数据库不提供本应用的节目来源。",
    ],
  },
  {
    title: "开源组件",
    paragraphs: [
      "基于 Expo、React Native、Expo Video、SQLite 等开源组件，许可证见发行包 THIRD_PARTY_NOTICES.txt。",
    ],
  },
];

export function About() {
  const aboutStyles = useAboutStyles();
  return (
    <ScrollView contentContainerStyle={aboutStyles.content}>
      {SECTIONS.map(({ title, paragraphs }) => (
        <View key={title} style={aboutStyles.section}>
          <Text accessibilityRole="header" style={aboutStyles.sectionTitle}>
            {t(title)}
          </Text>
          {paragraphs.map((paragraph) => (
            <Text key={paragraph} style={aboutStyles.paragraph}>
              {t(paragraph)}
            </Text>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

const useAboutStyles = createThemedStyles(({ styles, colors }) => ({
  content: { ...styles.content, gap: 20 },
  section: {
    gap: 8,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  sectionTitle: { ...styles.heading },
  paragraph: { ...type.muted, color: colors.muted, lineHeight: 22 },
}));
