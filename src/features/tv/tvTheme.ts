import type { ViewStyle } from "react-native";
import {
  createThemedStyles,
  useTheme,
  type NativeStyles,
  type Theme,
  type ThemeMode,
} from "../../theme";

export const darkTvColors = {
  background: "#0B1115",
  sidebar: "#0F171C",
  panel: "#152026",
  border: "#2D404B",
  subtleBorder: "#24343D",
  selected: "#133130",
  text: "#F1F5F5",
  secondary: "#B8C7CC",
  accent: "#8CE7D4",
  focus: "#8CE7D4",
  focusOutline: "#32766E",
  focusSecondary: "#153E39",
  ink: "#092B26",
  warning: "#F0C284",
  toast: "rgba(11,17,21,0.88)",
  textShadow: "#00000080",
  dangerSurface: "#361D22",
  dangerSurfaceSubtle: "#271A1E",
  dangerSurfaceStrong: "#4C2229",
  dangerBorder: "#8E4B52",
  dangerBorderSubtle: "#7B4A50",
  dangerBorderStrong: "#B55D65",
  dangerText: "#F59B95",
  dangerFocus: "#F59B95",
  dangerFocusSubtle: "#E7A9A3",
  dangerFocusStrong: "#F28B87",
  dangerFocusInk: "#321113",
};

const lightTvColors: typeof darkTvColors = {
  background: "#F6F8F8",
  sidebar: "#FCFDFD",
  panel: "#FCFDFD",
  border: "#B8C8C8",
  subtleBorder: "#D4DFDF",
  selected: "#E3F4EF",
  text: "#101E20",
  secondary: "#4A6165",
  accent: "#006B5E",
  focus: "#006B5E",
  focusOutline: "#529B91",
  focusSecondary: "#E3F4EF",
  ink: "#FCFDFD",
  warning: "#8A4F10",
  toast: "#FCFDFD",
  textShadow: "transparent",
  dangerSurface: "#FBE9E8",
  dangerSurfaceSubtle: "#FDF3F2",
  dangerSurfaceStrong: "#F7DAD8",
  dangerBorder: "#C57A7B",
  dangerBorderSubtle: "#D19495",
  dangerBorderStrong: "#B4282A",
  dangerText: "#B4282A",
  dangerFocus: "#B4282A",
  dangerFocusSubtle: "#C63F41",
  dangerFocusStrong: "#9B1F21",
  dangerFocusInk: "#FCFDFD",
};

function buildTvTheme(tvColors: typeof darkTvColors, panelRgb: string) {
  const tvFocusOutline = {
    outlineWidth: 1,
    outlineOffset: -1,
    outlineColor: tvColors.focusOutline,
  } satisfies ViewStyle;
  const tvFocusSurface = {
    backgroundColor: tvColors.focus,
  } satisfies ViewStyle;
  return {
    tvColors,
    tvFocusOutline,
    tvFocusSurface,
    tvPanelBackground: {
      light: `rgba(${panelRgb}, 0.96)`,
      medium: `rgba(${panelRgb}, 0.98)`,
      dark: `rgb(${panelRgb})`,
    },
  };
}

const tvThemes = {
  dark: buildTvTheme(darkTvColors, "15, 23, 28"),
  light: buildTvTheme(lightTvColors, "252, 253, 253"),
};

export function useTvTheme(override?: ThemeMode) {
  return tvThemes[useTheme(override).mode];
}

export function createTvStyles<T extends NativeStyles>(
  create: (theme: Theme & ReturnType<typeof buildTvTheme>) => T,
) {
  return createThemedStyles((theme) =>
    create({ ...theme, ...tvThemes[theme.mode] }),
  );
}
