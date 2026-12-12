import { createThemedStyles, darkColors, type } from "../../theme";
import { mobileColors } from "../../mobileTheme";

/** ChannelSession 的样式：竖屏、全屏及停靠小窗布局。 */
export const useSessionStyles = createThemedStyles(({ colors, mode }) => ({
  flex: { flex: 1 },
  audioStage: {
    backgroundColor: darkColors.surface,
    alignItems: "center",
    // 位于中央按钮上方；按钮本身在画面中心。
    paddingTop: 12,
    gap: 4,
  },
  audioSymbol: { color: darkColors.accent, fontSize: 32 },
  // 停靠窗口不显示中央按钮，因此音符居中放置。
  miniAudioStage: { justifyContent: "center", paddingTop: 0 },
  miniTitleStrip: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: "#0B1115B3",
  },
  miniTitleText: { ...type.caption, color: darkColors.text },
  audioCaption: { ...type.muted, color: darkColors.muted },
  fullscreenSources: {
    position: "absolute",
    top: 82,
    right: 24,
    width: 300,
    maxHeight: "65%",
    borderRadius: 16,
    padding: 8,
    backgroundColor: colors.panelOverlay,
  },
  fullscreenVideo: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: undefined,
  },
  // 停靠时，画面填满外层浮窗，由外层绘制
  // 边框、关闭键和缩放边缘。
  miniWindow: { flex: 1 },
  osd: {
    position: "absolute",
    top: 24,
    alignSelf: "center",
    maxWidth: "70%",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: "#0A1214D9",
  },
  // 拖动调整亮度或音量时，在画面中央显示。
  adjustOsd: { top: "45%" },
  osdText: {
    ...type.heading,
    color: darkColors.text,
  },
  portraitInfo: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    gap: 10,
    borderBottomWidth: 1,
    borderColor: mobileColors[mode].divider,
  },
  infoRow: {
    // 点击范围不能超出父视图，为 40dp 收藏按钮的四周留出 4dp。
    marginVertical: -4,
    paddingVertical: 4,
    marginRight: -4,
    paddingRight: 4,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  infoTitle: {
    ...type.heading,
    color: colors.text,
  },
  infoSubtitle: {
    ...type.muted,
    color: colors.muted,
    marginTop: 2,
  },
  portraitBottom: {
    position: "absolute",
    left: 6,
    right: 6,
    bottom: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  portraitTopLeft: { position: "absolute", top: 6, left: 6 },
  portraitTopRight: {
    position: "absolute",
    top: 6,
    right: 6,
    flexDirection: "row",
    gap: 6,
  },
  videoNotice: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "#060A0CD6",
    alignItems: "center",
    justifyContent: "center",
  },
  centerLayer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  videoNoticeSoft: { backgroundColor: "#060A0C8C" },
  videoStage: {
    width: "100%",
    backgroundColor: "#000000",
    overflow: "hidden",
  },
  warning: { ...type.muted, color: colors.warn },
}));
