import type { ComponentProps } from "react";
import { useTheme } from "../theme";
import { Button } from "./ui";

/** 手机端的常规单选项。保留主按钮的实色背景给提交操作。 */
export function ChoiceButton({
  selected,
  stretch,
  ...props
}: Pick<
  ComponentProps<typeof Button>,
  "label" | "onPress" | "disabled" | "accessibilityRole"
> & {
  selected: boolean;
  stretch?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Button
      {...props}
      secondary
      selected={selected}
      style={{
        flex: stretch ? 1 : undefined,
        backgroundColor: selected ? colors.accentSoft : colors.surface,
        borderColor: selected ? colors.accentBorder : colors.line,
      }}
    />
  );
}
