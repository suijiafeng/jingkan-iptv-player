import { createContext, useContext } from "react";
import { StyleSheet, type TextStyle } from "react-native";

export type ThemeMode = "dark" | "light";
export const ThemeModeContext = createContext<ThemeMode>("dark");

export const darkColors = {
  bg: "#0B1115",
  surface: "#131D23",
  panelOverlay: "#0B1115F5",
  raised: "#1C2A31",
  text: "#F1F5F5",
  muted: "#A6B6BD",
  /** 行旁未选中的星标或图标：使用次要色的 60% 不透明度。 */
  mutedFaint: "#A6B6BD99",
  accent: "#8CE7D4",
  accentBorder: "#8CE7D480",
  /** 选中筛选标签的底色：强调色的 16% 不透明度。 */
  accentSoft: "#8CE7D429",
  ink: "#092B26",
  line: "#22323A",
  warn: "#F3C58B",
  bad: "#FFB4AC",
};

const lightColors: typeof darkColors = {
  bg: "#F4F6F6",
  surface: "#FFFFFF",
  panelOverlay: "#F4F6F6F5",
  raised: "#E9EEEE",
  text: "#18282A",
  muted: "#4C6265",
  mutedFaint: "#4C6265B3",
  accent: "#00695C",
  accentBorder: "#00695C80",
  accentSoft: "#00695C17",
  ink: "#FFFFFF",
  line: "#DEE6E5",
  warn: "#855015",
  bad: "#A42624",
};
export const controls = { radius: 10, pressedOpacity: 0.7 };
/** 以 16 号正文为基准；频道页与播放器面板共享字号和行高，文字继续跟随系统字体缩放。 */
export const type = {
  /** 大标题。 */
  title: { fontSize: 24, lineHeight: 32, fontWeight: "600" },
  /** 手机顶栏的页签、设置入口和返回页标题。 */
  navigation: { fontSize: 18, lineHeight: 26, fontWeight: "500" },
  /** 分区标题和卡片标题。 */
  heading: { fontSize: 18, lineHeight: 26, fontWeight: "600" },
  /** 正文、输入框和主按钮。 */
  body: { fontSize: 16, lineHeight: 24 },
  /** 标题或列表行下方的次要说明。 */
  muted: { fontSize: 14, lineHeight: 20 },
  /** 紧凑标签：频道行的分组或筛选维度名称。 */
  caption: { fontSize: 12, lineHeight: 18 },
  /** 筛选标签或页签。 */
  chip: { fontSize: 14, lineHeight: 20, fontWeight: "500" },
  /** 频道行的名称。 */
  rowTitle: { fontSize: 16, lineHeight: 24, fontWeight: "500" },
} satisfies Record<string, TextStyle>;
/** 页面、弹层和播放器共享的控件高度，单位 dp。 */
export const sizes = {
  /** 主按钮、次按钮和选项行。 */
  button: 44,
  /** 筛选标签和范围标签。 */
  chip: 34,
  /** 搜索框和维度筛选触发区域。 */
  field: 44,
  /** 纯文字操作（清除、管理、删除）的点击区域。 */
  touch: 48,
  /** 列表行中的频道台标或首字标识。 */
  logo: 40,
  /** 频道行的最小高度；实际高度还会根据文字行高和系统字体缩放增加。 */
  row: 56,
};
const sharedStyles = (colors: typeof darkColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 20, gap: 16, paddingBottom: 32 },
    navigationBar: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 20,
      paddingTop: 8,
    },
    navigationLabel: {
      ...type.navigation,
      color: colors.text,
      paddingVertical: 8,
    },
    title: { ...type.title, color: colors.text },
    heading: { ...type.heading, color: colors.text },
    body: { ...type.body, color: colors.text },
    muted: { ...type.muted, color: colors.muted },
    caption: { ...type.caption, color: colors.muted },
    fieldGroup: { gap: 4 },
    fieldLabel: { ...type.muted, color: colors.text },
    row: { flexDirection: "row", alignItems: "center", gap: 12 },
    input: {
      minHeight: sizes.field,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: controls.radius,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.raised,
      color: colors.text,
      ...type.body,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.line,
      padding: 16,
      gap: 12,
    },
  });

const themes = {
  dark: { mode: "dark", colors: darkColors, styles: sharedStyles(darkColors) },
  light: {
    mode: "light",
    colors: lightColors,
    styles: sharedStyles(lightColors),
  },
} as const;

export type Theme = (typeof themes)[ThemeMode];
export type NativeStyles = Parameters<typeof StyleSheet.create>[0];

export function useTheme(override?: ThemeMode): Theme {
  const mode = useContext(ThemeModeContext);
  return themes[override ?? mode];
}

export function createThemedStyles<T extends NativeStyles>(
  create: (theme: Theme) => T,
) {
  const dark = StyleSheet.create(create(themes.dark));
  const light = StyleSheet.create(create(themes.light));
  return function useThemedStyles(override?: ThemeMode) {
    const { mode } = useTheme(override);
    return mode === "light" ? light : dark;
  };
}
