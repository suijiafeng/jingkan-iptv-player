import { useEffect, useState } from "react";
import { TvButton, TvDialog, TvNotice } from "./TvUi";
import { createTvConfirmation, type TvPrompt } from "./tvConfirmation";
import { useButtonTag } from "./useTvSourceFocus";

export function useTvConfirmation() {
  const [prompt, setPrompt] = useState<TvPrompt | null>(null);
  const [controller] = useState(() => createTvConfirmation(setPrompt));
  useEffect(() => controller.dispose, [controller]);
  return {
    ask: controller.ask,
    askDiscard: controller.askDiscard,
    open: !!prompt,
    back: () => controller.back(prompt),
    dialog: prompt ? (
      <TvConfirmDialog
        prompt={prompt}
        onAccept={() => controller.finish(prompt, true)}
        onCancel={() => controller.finish(prompt, false)}
      />
    ) : null,
  };
}
export type TvConfirmation = ReturnType<typeof useTvConfirmation>;
function TvConfirmDialog({
  prompt,
  onCancel,
  onAccept,
}: {
  prompt: TvPrompt;
  onCancel: () => void;
  onAccept: () => void;
}) {
  const cancel = useButtonTag();
  const accept = useButtonTag();
  return (
    <TvDialog
      inset
      title={prompt.title}
      actions={
        <>
          <TvButton
            buttonRef={cancel.ref}
            nextFocusRight={accept.tag}
            title={prompt.cancelLabel}
            compactAction
            titleLines={2}
            preferred
            onPress={onCancel}
          />
          <TvButton
            buttonRef={accept.ref}
            nextFocusLeft={cancel.tag}
            title={prompt.acceptLabel}
            danger={prompt.danger}
            primaryAction={!prompt.danger}
            compactAction
            titleLines={2}
            onPress={onAccept}
          />
        </>
      }
    >
      <TvNotice>{prompt.message}</TvNotice>
    </TvDialog>
  );
}
