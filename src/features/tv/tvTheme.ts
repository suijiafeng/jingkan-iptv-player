import type { ViewStyle } from "react-native";
import {
  createThemedStyles,
  useTheme,
  type NativeStyles,
  type Theme,
  type ThemeMode,
} from "../../theme";

export const darkTvColors = {
  background: "#080f18",
  sidebar: "#111e2c",
  panel: "#162637",
  border: "#2B4052",
  subtleBorder: "#203244",
  selected: "#203c47",
  text: "#f1f6fc",
  secondary: "#afc4d4",
  accent: "#82dfd3",
  focus: "#6bbdb3",
  focusOutline: "#32766E",
  focusSecondary: "#23444a",
  ink: "#091f27",
  warning: "#ffbcb1",
  toast: "rgba(11,17,21,0.85)",
  textShadow: "#00000080",
  dangerSurface: "#3b222b",
  dangerSurfaceSubtle: "#2b222d",
  dangerSurfaceStrong: "#582833",
  dangerBorder: "#96535c",
  dangerBorderSubtle: "#855861",
  dangerBorderStrong: "#bc6870",
  dangerText: "#ffc2bd",
};

const lightTvColors: typeof darkTvColors = {
  background: "#EDF3F6",
  sidebar: "#F8FBFC",
  panel: "#FFFFFF",
  border: "#C6D7DF",
  subtleBorder: "#E1E9ED",
  selected: "#DEEFEF",
  text: "#102835",
  secondary: "#405E6C",
  accent: "#00645D",
  focus: "#00645D",
  focusOutline: "#589B93",
  focusSecondary: "#C9F3EF",
  ink: "#FFFFFF",
  warning: "#9E2E2D",
  toast: "#F8FBFC",
  textShadow: "transparent",
  dangerSurface: "#FBE4E1",
  dangerSurfaceSubtle: "#FFF1EF",
  dangerSurfaceStrong: "#F9D5D2",
  dangerBorder: "#B66865",
  dangerBorderSubtle: "#B66865",
  dangerBorderStrong: "#A34844",
  dangerText: "#972C2B",
};

function buildTvTheme(tvColors: typeof darkTvColors, panelRgb: string) {
  const tvFocusOutline = {
    outlineWidth: 1,
    outlineOffset: -1,
    outlineColor: tvColors.focusOutline,
  } satisfies ViewStyle;
  const tvFocusSurface = {
    ...tvFocusOutline,
    backgroundColor: tvColors.focus,
  } satisfies ViewStyle;
  return {
    tvColors,
    tvFocusOutline,
    tvFocusSurface,
    tvPanelBackground: {
      light: `rgba(${panelRgb}, 0.93)`,
      medium: `rgba(${panelRgb}, 0.96)`,
      dark: `rgba(${panelRgb}, 0.98)`,
    },
  };
}

const tvThemes = {
  dark: buildTvTheme(darkTvColors, "14, 26, 39"),
  light: buildTvTheme(lightTvColors, "248, 251, 252"),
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
