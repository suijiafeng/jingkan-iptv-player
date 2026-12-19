import { type ComponentRef, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { t } from "../../i18n/core";
import { controls, createThemedStyles, useTheme } from "../../theme";
import { DEFAULT_TV_PORT, type TvTarget } from "../update/tvTarget";
import { SettingIcon } from "./SettingIcon";

const searchIcon = require("../../../assets/tv-icons/search.png");
const chevronIcon = require("../../../assets/tv-icons/chevron.png");
const checkIcon = require("../../../assets/tv-icons/check.png");

export function TvAddressField({
  target,
  state,
  onEdit,
}: {
  target: TvTarget;
  state: ReturnType<TvTarget["getSnapshot"]>;
  onEdit: () => void;
}) {
  const { styles, colors } = useTheme();
  const ui = useAddressStyles();
  const { host, port, devices, status, expanded } = state;
  const hostField = useRef<ComponentRef<typeof TextInput>>(null);
  const portField = useRef<ComponentRef<typeof TextInput>>(null);
  // Keep the IME's composing text intact. Replacing punctuation mid-keystroke
  // can move the Android cursor before the next digit arrives.
  const [editing, setEditing] = useState<{ host?: string; port?: string }>();
  const { width, fontScale } = useWindowDimensions();
  const [rowWidth, setRowWidth] = useState(width - 40);
  const searching = status === "searching";
  const label = t(searching ? "tvInstall.finding" : "tvInstall.nearby");
  const compact = rowWidth < 220 + (40 + 14 * label.length) * fontScale;
  const endEditing = () => {
    hostField.current?.blur();
    portField.current?.blur();
    setEditing(undefined);
    Keyboard.dismiss();
  };
  const toggle = () => {
    endEditing();
    target.toggle();
  };
  const inputProps = {
    style: [ui.input, rowWidth < 350 && { fontSize: 14 }],
    maxFontSizeMultiplier: 1.15,
    onFocus: () => {
      target.dismiss();
      setEditing({});
    },
    onBlur: () => setEditing(undefined),
    placeholderTextColor: colors.muted,
    autoCorrect: false,
  };
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.fieldLabel}>{t("tvInstall.endpoint")}</Text>
      <View
        style={ui.row}
        onLayout={(event) => setRowWidth(event.nativeEvent.layout.width)}
      >
        <View
          style={[
            ui.address,
            (editing || expanded) && { borderColor: colors.accent },
          ]}
        >
          <TextInput
            {...inputProps}
            ref={hostField}
            accessibilityLabel={t("tvInstall.address")}
            autoCapitalize="none"
            keyboardType="url"
            placeholder={t("tvInstall.placeholder")}
            value={editing?.host ?? host}
            onChangeText={(value) => {
              setEditing(/[:：]/.test(value) ? {} : { host: value });
              onEdit();
              if (target.editHost(value) === "port") portField.current?.focus();
            }}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => portField.current?.focus()}
          />
          <Text accessible={false} style={styles.muted}>
            :
          </Text>
          <TextInput
            {...inputProps}
            ref={portField}
            accessibilityLabel={t("tvInstall.port")}
            style={[inputProps.style, ui.port]}
            keyboardType="number-pad"
            selectTextOnFocus
            returnKeyType="done"
            placeholder={DEFAULT_TV_PORT}
            value={editing?.port ?? port}
            onBlur={() => {
              setEditing(undefined);
              target.restoreDefaultPort();
            }}
            onChangeText={(value) => {
              setEditing({ port: value });
              onEdit();
              target.editPort(value);
            }}
          />
          {!!devices.length && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("tvInstall.nearby")}
              accessibilityState={{ expanded }}
              onPress={toggle}
              style={ui.arrow}
            >
              <Image
                accessible={false}
                source={chevronIcon}
                style={[
                  ui.icon,
                  {
                    tintColor: expanded ? colors.accent : colors.muted,
                    transform: [{ rotate: expanded ? "-90deg" : "90deg" }],
                  },
                ]}
              />
            </Pressable>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(
            searching ? "tvInstall.searching" : "tvInstall.find",
          )}
          accessibilityState={{ busy: searching, disabled: searching }}
          style={({ pressed }) => [ui.find, pressed && ui.pressed]}
          disabled={searching}
          onPress={() => {
            endEditing();
            onEdit();
            void target.search();
          }}
        >
          {searching ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <Image accessible={false} source={searchIcon} style={ui.icon} />
          )}
          {!compact && <Text style={ui.findText}>{label}</Text>}
        </Pressable>
      </View>
      {searching && compact && (
        <Text accessibilityLiveRegion="polite" style={styles.muted}>
          {t("tvInstall.searching")}
        </Text>
      )}
      {(status === "empty" || status === "failed") && (
        <Text accessibilityLiveRegion="polite" style={styles.muted}>
          {t(
            status === "empty"
              ? "tvInstall.searchEmpty"
              : "tvInstall.searchFailed",
          )}
        </Text>
      )}
      {expanded && (
        <View style={ui.list}>
          <ScrollView
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            style={{ maxHeight: 224 }}
          >
            {devices.map((device, index) => {
              const selected = host === device.ip;
              return (
                <Pressable
                  key={device.ip}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={device.name + " · " + device.ip}
                  onPress={() => {
                    endEditing();
                    onEdit();
                    target.editHost(device.ip);
                  }}
                  style={({ pressed }) => [
                    ui.device,
                    index > 0 && ui.divider,
                    selected && ui.selected,
                    pressed && ui.pressed,
                  ]}
                >
                  <SettingIcon
                    name="tv"
                    color={selected ? colors.accent : colors.muted}
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      numberOfLines={1}
                      style={[styles.body, selected && ui.accent]}
                    >
                      {device.name}
                    </Text>
                    <Text style={styles.muted}>{device.ip}</Text>
                  </View>
                  {selected && (
                    <Image
                      source={checkIcon}
                      accessible={false}
                      style={ui.icon}
                    />
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const useAddressStyles = createThemedStyles(({ colors, styles }) => ({
  row: { flexDirection: "row", alignItems: "stretch", gap: 8 },
  address: {
    flexDirection: "row",
    flex: 1,
    alignItems: "center",
    paddingLeft: 10,
    backgroundColor: colors.raised,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: controls.radius,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    padding: 0,
    color: colors.text,
    fontSize: 16,
    fontVariant: ["tabular-nums"],
  },
  port: { flex: 0, width: 56, textAlign: "center" },
  arrow: {
    alignItems: "center",
    justifyContent: "center",
    width: 34,
    minHeight: 46,
  },
  icon: { width: 19, height: 19, tintColor: colors.accent },
  accent: { color: colors.accent },
  findText: { ...styles.muted, fontWeight: "500", color: colors.accent },
  find: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 8,
    minWidth: 48,
    minHeight: 48,
    borderRadius: controls.radius,
    backgroundColor: colors.accentSoft,
  },
  list: {
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  device: {
    ...styles.row,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 64,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  pressed: { opacity: controls.pressedOpacity },
  selected: { backgroundColor: colors.accentSoft },
}));
