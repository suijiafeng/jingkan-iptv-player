import { useContext } from "react";
import { TVFocusGuideView, Text, View } from "react-native";
import { TvIcon } from "./TvIcon";
import { TvButton, TvLayoutContext, TvTextScaleContext } from "./TvUi";
import { createTvStyles, useTvTheme } from "./tvTheme";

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
  const { tvColors } = useTvTheme();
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
          { fontSize: 21 * scale, minHeight: scale > 1 ? 48 : 44 },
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
      {!compact && (
        <View style={styles.brand}>
          <View style={styles.mark}>
            <TvIcon name="playback" size={15} color={tvColors.accent} />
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
  dense: { minHeight: 36, paddingVertical: 4, paddingHorizontal: 6 },
  brand: {
    marginTop: "auto",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 8,
  },
  mark: { gap: 2, alignItems: "center" },
  wordmark: { fontWeight: "500", color: tvColors.secondary },
}));
