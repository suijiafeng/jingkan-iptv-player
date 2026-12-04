import type { ViewStyle } from "react-native";
import {
  createThemedStyles,
  useTheme,
  type NativeStyles,
  type Theme,
  type ThemeMode,
} from "../../theme";
import { tvPanelBackground, type TvPreferences } from "./tvPreferences";

export const darkTvColors = {
  background: "#080f18",
  sidebar: "#111e2c",
  panel: "#162637",
  border: "#354d61",
  subtleBorder: "#263b50",
  selected: "#203c47",
  text: "#f1f6fc",
  secondary: "#afc4d4",
  accent: "#82dfd3",
  focus: "#6bbdb3",
  focusOutline: "#e0fff8",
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
  border: "#A9C1CC",
  subtleBorder: "#D1DEE4",
  selected: "#DEEFEF",
  text: "#102835",
  secondary: "#405E6C",
  accent: "#00645D",
  focus: "#00645D",
  focusOutline: "#A6F1E7",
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

const lightPanelBackground: Record<TvPreferences["background"], string> = {
  light: "rgba(248,251,252,0.93)",
  medium: "rgba(238,246,249,0.97)",
  dark: "#E2EDF2",
};

function buildTvTheme(
  tvColors: typeof darkTvColors,
  panelBackground: Record<TvPreferences["background"], string>,
) {
  const tvFocusOutline = {
    outlineWidth: 3,
    outlineOffset: -3,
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
    tvPanelBackground: panelBackground,
  };
}

const tvThemes = {
  dark: buildTvTheme(darkTvColors, tvPanelBackground),
  light: buildTvTheme(lightTvColors, lightPanelBackground),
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
