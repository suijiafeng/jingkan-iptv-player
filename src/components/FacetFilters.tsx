import { t } from "../i18n/core";
import React, { useRef, useState } from "react";
import {
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import {
  COUNTRY_LANGUAGE_FACETS,
  FACET_KINDS,
  facetLabel,
  type ChannelFacetOptions,
  type ChannelFacetSelection,
  type FacetKind,
} from "../domain/channelFacets";
import { createThemedStyles, controls, sizes, type } from "../theme";
import { UNGROUPED } from "../domain/channelLabels";
import { GroupTabs } from "./GroupTabs";

export interface FacetFiltersProps {
  options: ChannelFacetOptions;
  selected: ChannelFacetSelection;
  onChange: (selection: ChannelFacetSelection, kind?: FacetKind) => void;
  /** 国家判断的依据：在国家菜单顶部用一行简短文字说明。 */
  countryHint?: string;
  /** 内容分类使用一键标签，而不是第三个菜单。 */
  contentAsTabs?: boolean;
  /** 只显示内容分类标签；国家和语言入口保持折叠。 */
  tabsOnly?: boolean;
  testID?: string;
}

const LABELS = {
  country: "filter.country",
  language: "filter.language",
  content: "filter.content",
} as const;
const OPTION_KEYS = {
  country: "countries",
  language: "languages",
  content: "contents",
} as const;

/** 每个菜单只清除自身维度；null 与“未标注”含义不同。 */
export function FacetFilters({
  options,
  selected,
  onChange,
  countryHint,
  contentAsTabs = false,
  tabsOnly = false,
  testID = "facet-filters",
}: FacetFiltersProps) {
  const styles = useStyles();
  const [dropdown, setDropdown] = useState<{
    kind: FacetKind;
    left: number;
    right: number;
    top: number;
    bottom: number;
  } | null>(null);
  const triggers = useRef<
    Partial<Record<FacetKind, React.ComponentRef<typeof View>>>
  >({});
  const { width, height } = useWindowDimensions();
  const open = dropdown?.kind ?? null;
  const dismiss = () => setDropdown(null);
  const showDropdown = (kind: FacetKind) => {
    Keyboard.dismiss();
    triggers.current[kind]?.measureInWindow(
      (windowX, windowY, triggerWidth, triggerHeight) => {
        setDropdown({
          kind,
          left: windowX,
          right: windowX + triggerWidth,
          top: windowY,
          bottom: windowY + triggerHeight,
        });
      },
    );
  };
  const choose = (value: string | null) => {
    if (!open) return;
    const kind = open;
    dismiss();
    // 再次点击相同国家/地区，仍会记录明确的手动偏好。
    if (kind === "country" || selected[kind] !== value)
      onChange({ ...selected, [kind]: value }, kind);
  };
  const choices = open
    ? [...new Set([null, ...options[OPTION_KEYS[open]], selected[open]])]
    : [];
  const menuWidth = Math.max(1, Math.min(260, width * 0.68, width - 32));
  const below =
    !dropdown || height - dropdown.bottom >= Math.min(180, dropdown.top);
  const offset = dropdown
    ? below
      ? dropdown.bottom + 6
      : height - dropdown.top + 6
    : 0;
  const menuLeft = dropdown
    ? open === "language"
      ? dropdown.right - menuWidth
      : dropdown.left
    : 16;
  const menuKinds = contentAsTabs ? COUNTRY_LANGUAGE_FACETS : FACET_KINDS;
  // 空字符串（未标注）在标签中显示为“未分组”。
  const contentTabs = options.contents.map((value) => value || UNGROUPED);
  const selectedTab = selected.content === "" ? UNGROUPED : selected.content;
  return (
    <View style={styles.column}>
      <View
        testID={testID}
        style={[styles.bar, tabsOnly && styles.hidden]}
        collapsable={false}
      >
        {menuKinds.map((kind) => (
          <Pressable
            key={kind}
            ref={(view) => {
              if (view) triggers.current[kind] = view;
              else delete triggers.current[kind];
            }}
            testID={`${testID}-${kind}`}
            accessibilityRole="button"
            accessibilityLabel={`${t(LABELS[kind])}: ${facetLabel(kind, selected[kind])}`}
            accessibilityState={{ expanded: open === kind }}
            onPress={() => showDropdown(kind)}
            style={({ pressed }) => [
              styles.trigger,
              selected[kind] !== null && styles.selectedTrigger,
              pressed && { opacity: controls.pressedOpacity },
            ]}
          >
            <Text numberOfLines={1} style={styles.triggerText}>
              <Text style={styles.dimension}>{t(LABELS[kind])} </Text>
              <Text style={styles.value}>
                {facetLabel(kind, selected[kind])}
              </Text>
            </Text>
            <Text style={styles.arrow}>{open === kind ? "▴" : "▾"}</Text>
          </Pressable>
        ))}
        <Modal
          testID={`${testID}-native-modal`}
          visible={open !== null}
          transparent
          statusBarTranslucent
          animationType="fade"
          onRequestClose={dismiss}
        >
          {dropdown && open && (
            <View
              accessibilityViewIsModal
              style={styles.overlay}
              testID={`${testID}-modal`}
            >
              <Pressable
                style={StyleSheet.absoluteFill}
                accessibilityRole="button"
                accessibilityLabel={t("filter.close")}
                onPress={dismiss}
              />
              <View
                style={[
                  styles.panel,
                  {
                    width: menuWidth,
                    left: Math.max(
                      16,
                      Math.min(menuLeft, width - menuWidth - 16),
                    ),
                    maxHeight: Math.max(1, Math.min(440, height - offset - 16)),
                    ...(below ? { top: offset } : { bottom: offset }),
                  },
                ]}
              >
                <ScrollView
                  testID={`${testID}-options`}
                  accessibilityRole="radiogroup"
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator
                  contentContainerStyle={styles.menuContent}
                >
                  {open === "country" && !!countryHint && (
                    <Text testID={`${testID}-country-hint`} style={styles.hint}>
                      {countryHint}
                    </Text>
                  )}
                  {choices.map((value, index) => {
                    const label = facetLabel(open, value);
                    const isSelected = selected[open] === value;
                    return (
                      <Pressable
                        key={value === null ? "all" : `value:${value}`}
                        testID={`${testID}-option-${index}`}
                        accessibilityRole="radio"
                        accessibilityLabel={`${label}${value === "全部" ? t("filter.contentSuffix") : ""}`}
                        accessibilityState={{ checked: isSelected }}
                        onPress={() => choose(value)}
                        style={({ pressed }) => [
                          styles.option,
                          isSelected && styles.chosenOption,
                          pressed && { opacity: controls.pressedOpacity },
                        ]}
                      >
                        <Text
                          style={[
                            styles.optionText,
                            isSelected && styles.chosenText,
                          ]}
                        >
                          {label}
                          {value === "全部" ? t("filter.contentSuffix") : ""}
                        </Text>
                        {isSelected && <Text style={styles.chosenText}>✓</Text>}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            </View>
          )}
        </Modal>
      </View>
      {contentAsTabs && (
        <GroupTabs
          groups={contentTabs}
          selected={selectedTab}
          onChange={(name) =>
            onChange(
              {
                ...selected,
                content: name === null ? null : name === UNGROUPED ? "" : name,
              },
              "content",
            )
          }
          testID={`${testID}-content-tabs`}
        />
      )}
    </View>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  column: { gap: 8 },
  hidden: { display: "none" },
  bar: { flexDirection: "row", gap: 8 },
  trigger: {
    flex: 1,
    minWidth: 0,
    minHeight: sizes.field,
    borderRadius: controls.radius,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.raised,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: colors.line,
  },
  selectedTrigger: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSoft,
  },
  triggerText: { flex: 1, minWidth: 0 },
  dimension: { ...type.caption, color: colors.muted },
  value: { ...type.chip, color: colors.text, fontWeight: "600" },
  arrow: { color: colors.accent, fontSize: type.body.fontSize },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.18)" },
  panel: {
    position: "absolute",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 14,
    overflow: "hidden",
  },
  menuContent: { padding: 8, gap: 4 },
  hint: {
    ...type.caption,
    color: colors.muted,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  option: {
    minHeight: sizes.button,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: controls.radius,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  chosenOption: { backgroundColor: colors.accentSoft },
  optionText: { ...type.body, flex: 1, color: colors.text },
  chosenText: { color: colors.accent, fontWeight: "600" },
}));
