import { Platform, Switch, type SwitchProps } from "react-native";
import { mobileColors } from "../mobileTheme";
import { useTheme } from "../theme";

type Props = Pick<
  SwitchProps,
  "accessibilityLabel" | "accessibilityHint" | "disabled" | "onValueChange" | "value"
>;

/** Android 用突出轨道的滑块表示状态，iOS 的整块轨道承担强调色。 */
export function MobileSwitch(props: Props) {
  const { mode, colors } = useTheme();
  const palette = mobileColors[mode].switch;
  const ios = Platform.OS === "ios";
  const thumb = props.value ? palette.thumbOn : palette.thumbOff;
  return (
    <Switch
      {...props}
      trackColor={{
        true: ios ? colors.accent : palette.trackOn,
        false: palette.trackOff,
      }}
      thumbColor={ios ? colors.ink : thumb}
      ios_backgroundColor={palette.trackOff}
      style={!ios && props.disabled ? { opacity: 0.5 } : undefined}
    />
  );
}
