import { useEffect, useRef, useState } from "react";
import { TvButton, TvDialog, TvNotice } from "./TvUi";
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
  const ask = (
    title: string,
    message: string,
    acceptLabel: string,
    cancelLabel = "取消",
    danger: ConfirmPrompt["danger"] = true,
  ) => {
    if (pending.current) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const next = {
        title,
        message,
        acceptLabel,
        cancelLabel,
        danger,
        resolve,
      };
      pending.current = next;
      setPrompt(next);
    });
  };
  const finish = (accepted: boolean) => {
    const current = pending.current;
    pending.current = null;
    setPrompt(null);
    current?.resolve(accepted);
  };
  return {
    ask,
    open: !!prompt,
    back: () => {
      if (!pending.current) return false;
      finish(false);
      return true;
    },
    dialog: prompt ? (
      <TvConfirmDialog
        prompt={prompt}
        onAccept={() => finish(true)}
        onCancel={() => finish(false)}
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
  return (
    <TvDialog
      inset
      title={prompt.title}
      actions={
        <>
          <TvButton
            title={prompt.cancelLabel}
            compactAction
            titleLines={2}
            preferred
            onPress={onCancel}
          />
          <TvButton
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
