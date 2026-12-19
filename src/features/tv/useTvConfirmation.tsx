import { useEffect, useRef, useState } from "react";
import { TvButton, TvDialog, TvNotice } from "./TvUi";
import { useButtonTag } from "./useTvSourceFocus";
interface ConfirmPrompt {
  title: string;
  message: string;
  acceptLabel: string;
  cancelLabel: string;
  danger: boolean | "strong";
  resolve(accepted: boolean): void;
}

export function useTvConfirmation() {
  const [prompt, setPrompt] = useState<ConfirmPrompt | null>(null);
  const pending = useRef<ConfirmPrompt | null>(null);
  useEffect(
    () => () => {
      pending.current?.resolve(false);
      pending.current = null;
    },
    [],
  );
  const finish = (current: ConfirmPrompt | null, accepted: boolean) => {
    if (!current || pending.current !== current) return false;
    pending.current = null;
    setPrompt(null);
    current.resolve(accepted);
    return true;
  };
  const ask = (
    title: string,
    message: string,
    acceptLabel: string,
    cancelLabel = "取消",
    danger: ConfirmPrompt["danger"] = true,
    signal?: AbortSignal,
  ) => {
    if (pending.current || signal?.aborted) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const next: ConfirmPrompt = {
        title,
        message,
        acceptLabel,
        cancelLabel,
        danger,
        resolve(accepted) {
          signal?.removeEventListener("abort", abort);
          resolve(accepted);
        },
      };
      const abort = () => finish(next, false);
      signal?.addEventListener("abort", abort);
      pending.current = next;
      setPrompt(next);
    });
  };
  return {
    ask,
    open: !!prompt,
    back: () => finish(pending.current, false),
    dialog: prompt ? (
      <TvConfirmDialog
        prompt={prompt}
        onAccept={() => finish(prompt, true)}
        onCancel={() => finish(prompt, false)}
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
  prompt: ConfirmPrompt;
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
