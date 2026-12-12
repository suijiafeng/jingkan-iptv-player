import { darkColors } from "./theme";

/** 仅用于手机页面，避免调整通用配色时改变电视端的焦点和对比度。 */
export const mobileColors = {
  dark: {
    search: darkColors.raised,
    selectedGroup: darkColors.line,
    starOutline: "#A6B6BDB3",
    divider: "#2A3B43",
    switch: {
      thumbOn: darkColors.accent,
      thumbOff: "#BCC9CE",
      trackOn: "#27766B",
      trackOff: "#5A6C75",
    },
  },
  light: {
    search: "#DFE7E7",
    selectedGroup: "#CEDCDB",
    starOutline: "#4C6265D9",
    divider: "#D2DCDB",
    switch: {
      thumbOn: "#004B42",
      thumbOff: "#35474F",
      trackOn: "#419E8E",
      trackOff: "#899698",
    },
  },
};
