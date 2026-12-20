import type { ComponentProps } from "react";
import { useTheme } from "../theme";
import { Button } from "./ui";

/** 手机端的常规单选项。保留主按钮的实色背景给提交操作。 */
export function ChoiceButton({
  selected,
  ...props
}: Pick<
  ComponentProps<typeof Button>,
  "label" | "onPress" | "disabled" | "accessibilityRole"
> & {
  selected: boolean;
}) {
  const { colors } = useTheme();
  const tab = props.accessibilityRole === "tab";
  return (
    <Button
      {...props}
      secondary
      selected={selected}
      style={
        tab
          ? {
              flex: 1,
              backgroundColor: "transparent",
              borderRadius: 0,
              borderWidth: 0,
              borderBottomWidth: 2,
              borderColor: selected ? colors.accent : "transparent",
            }
          : {
              backgroundColor: selected ? colors.accentSoft : colors.surface,
              borderColor: selected ? colors.accentBorder : colors.line,
            }
      }
    />
  );
}
