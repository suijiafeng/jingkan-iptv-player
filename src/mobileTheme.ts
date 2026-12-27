import { darkColors } from "./theme";

/** 仅用于手机页面，避免调整通用配色时改变电视端的焦点和对比度。 */
export const mobileColors = {
  dark: {
    search: darkColors.raised,
    searchBorder: darkColors.fieldLine,
    chipBg: "#162229",
    selectedGroup: "#133130",
    starOutline: "#8C9FA6B3",
    divider: "#24343D",
    switch: {
      thumbOn: darkColors.accent,
      thumbOff: "#B8C7CC",
      trackOn: "#1F6B60",
      trackOff: "#495B64",
    },
  },
  light: {
    search: "#FCFDFD",
    searchBorder: "#B8C8C8",
    chipBg: "#E5EDED",
    selectedGroup: "#E3F4EF",
    starOutline: "#52676BB3",
    divider: "#E4ECEC",
    switch: {
      thumbOn: "#FCFDFD",
      thumbOff: "#FCFDFD",
      trackOn: "#006B5E",
      trackOff: "#B8C8C8",
    },
  },
};
