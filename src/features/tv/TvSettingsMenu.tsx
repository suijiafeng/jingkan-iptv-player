import { useContext } from "react";
import { TVFocusGuideView, Text } from "react-native";
import { TvIcon } from "./TvIcon";
import { TvButton, TvLayoutContext, TvTextScaleContext } from "./TvUi";
import { createTvStyles } from "./tvTheme";

const sections = [
  { id: "sources", label: "节目来源" },
  { id: "playback", label: "播放" },
  { id: "display", label: "显示" },
  { id: "diagnostics", label: "日志" },
  { id: "about", label: "关于" },
] as const;
export type Section = (typeof sections)[number]["id"];
export function TvSettingsMenu({
  disabled,
  preferred,
  diagnostics,
  section,
  preview,
  enter,
  sourceTag,
}: {
  disabled: boolean;
  preferred: boolean;
  diagnostics: boolean;
  section: Section;
  preview: (value: Section) => void;
  enter: () => void;
  sourceTag?: number;
}) {
  const { compact } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);
  const styles = useStyles();
  return (
    <TVFocusGuideView
      style={[
        styles.menu,
        (compact || diagnostics) && styles.tightMenu,
        { width: Math.round((compact ? 144 : 164) * scale) },
      ]}
      autoFocus
      focusable={!disabled}
      trapFocusUp
      trapFocusDown
    >
      <Text
        style={[
          styles.title,
          { fontSize: 20 * scale, minHeight: scale > 1 ? 48 : 44 },
        ]}
      >
        设置
      </Text>
      {sections
        .filter((item) => item.id !== "diagnostics" || diagnostics)
        .map((item) => (
          <TvButton
            key={item.id}
            title={item.label}
            style={
              compact
                ? styles.dense
                : [styles.item, { minHeight: diagnostics ? 48 : 56 * scale }]
            }
            active={section === item.id}
            leading={(color) => <TvIcon name={item.id} color={color} />}
            preferred={preferred && section === item.id}
            disabled={disabled}
            onFocus={disabled ? undefined : () => preview(item.id)}
            nextFocusRight={item.id === "sources" ? sourceTag : undefined}
            onPress={enter}
          />
        ))}
    </TVFocusGuideView>
  );
}
const useStyles = createTvStyles(({ tvColors }) => ({
  menu: {
    gap: 8,
    paddingRight: 12,
    borderRightWidth: 1,
    borderColor: tvColors.subtleBorder,
  },
  tightMenu: { gap: 4 },
  title: {
    fontWeight: "600",
    color: tvColors.text,
    textAlignVertical: "center",
    marginBottom: 8,
    paddingHorizontal: 12,
  },
  item: { paddingHorizontal: 12 },
  dense: { minHeight: 36, paddingVertical: 4, paddingHorizontal: 8 },
}));
