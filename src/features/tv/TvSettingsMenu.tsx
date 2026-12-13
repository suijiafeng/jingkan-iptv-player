import { useContext } from "react";
import { TVFocusGuideView, Text, View } from "react-native";
import { SettingIcon } from "../settings/SettingIcon";
import { PlayIcon, ScreenIcon } from "../player/playerIcons";
import { TvButton, TvLayoutContext, TvTextScaleContext } from "./TvUi";
import { createTvStyles, useTvTheme } from "./tvTheme";

const sections = [
  {
    id: "sources",
    label: "节目来源",
    icon: (color: string) => <ScreenIcon color={color} size={18} />,
  },
  {
    id: "playback",
    label: "播放",
    icon: (color: string) => <PlayIcon size={18} color={color} />,
  },
  {
    id: "display",
    label: "显示",
    icon: (color: string) => <SettingIcon name="theme" color={color} />,
  },
  {
    id: "diagnostics",
    label: "日志",
    icon: (color: string) => <SettingIcon name="diagnostics" color={color} />,
  },
  {
    id: "about",
    label: "关于",
    icon: (color: string) => <SettingIcon name="about" color={color} />,
  },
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
  const { tvColors } = useTvTheme();
  return (
    <TVFocusGuideView
      style={[
        styles.menu,
        { width: Math.round((compact ? 141 : 162) * scale) },
      ]}
      autoFocus
      focusable={!disabled}
      trapFocusUp
      trapFocusDown
    >
      <Text style={[styles.title, { fontSize: 21 * scale }]}>设置</Text>
      {sections
        .filter((item) => item.id !== "diagnostics" || diagnostics)
        .map((item) => (
          <TvButton
            key={item.id}
            title={item.label}
            style={compact ? styles.dense : styles.item}
            active={section === item.id}
            leading={item.icon}
            preferred={preferred && section === item.id}
            disabled={disabled}
            onFocus={disabled ? undefined : () => preview(item.id)}
            nextFocusRight={item.id === "sources" ? sourceTag : undefined}
            onPress={enter}
          />
        ))}
      {!compact && (
        <View style={styles.brand}>
          <View style={styles.mark}>
            <PlayIcon size={15} color={tvColors.accent} />
            {[16, 11, 6].map((width, index) => (
              <View
                key={width}
                style={{
                  height: 1.5,
                  width,
                  backgroundColor: tvColors.accent,
                  opacity: 1 - index * 0.3,
                }}
              />
            ))}
          </View>
          <Text style={[styles.wordmark, { fontSize: 15 * scale }]}>
            静看 TV
          </Text>
        </View>
      )}
    </TVFocusGuideView>
  );
}
const useStyles = createTvStyles(({ tvColors }) => ({
  menu: {
    gap: 4,
    paddingRight: 10,
    borderRightWidth: 1,
    borderColor: tvColors.subtleBorder,
  },
  title: {
    fontWeight: "600",
    color: tvColors.text,
    minHeight: 44,
    textAlignVertical: "center",
    marginBottom: 8,
    paddingHorizontal: 10,
  },
  item: { paddingHorizontal: 10, minHeight: 48 },
  dense: { minHeight: 36, paddingVertical: 4, paddingHorizontal: 6 },
  brand: {
    marginTop: "auto",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 12,
    gap: 10,
  },
  mark: { gap: 2, alignItems: "center" },
  wordmark: { fontWeight: "500", color: tvColors.secondary },
}));
