export interface TvPrompt {
  title: string;
  message: string;
  acceptLabel: string;
  cancelLabel: string;
  danger: boolean | "strong";
  backAction: "cancel" | "discard";
}

export function createTvConfirmation(show: (prompt: TvPrompt | null) => void) {
  let pending: {
    prompt: TvPrompt;
    resolve: (accepted: boolean) => void;
  } | null = null;

  function finish(prompt: TvPrompt, accepted: boolean) {
    if (pending?.prompt !== prompt) return;
    const { resolve } = pending;
    pending = null;
    show(null);
    resolve(accepted);
  }

  function open(prompt: TvPrompt, signal?: AbortSignal) {
    if (pending || signal?.aborted) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const abort = () => finish(prompt, false);
      pending = {
        prompt,
        resolve(accepted) {
          signal?.removeEventListener("abort", abort);
          resolve(accepted);
        },
      };
      signal?.addEventListener("abort", abort);
      show(prompt);
    });
  }

  return {
    ask(
      title: string,
      message: string,
      acceptLabel: string,
      cancelLabel = "取消",
      danger: TvPrompt["danger"] = true,
      signal?: AbortSignal,
    ) {
      return open(
        {
          title,
          message,
          acceptLabel,
          cancelLabel,
          danger,
          backAction: "cancel",
        },
        signal,
      );
    },
    askDiscard() {
      return open({
        title: "放弃修改？",
        message: "再按一次返回键将放弃修改并退出。",
        acceptLabel: "放弃修改",
        cancelLabel: "继续编辑",
        danger: true,
        backAction: "discard",
      });
    },
    back(visible: TvPrompt | null) {
      if (!pending) return !!visible;
      // 弹窗尚未显示，或按键来自上一个弹窗时，不确认新操作。
      if (visible === pending.prompt)
        finish(visible, visible.backAction === "discard");
      return true;
    },
    finish,
    dispose() {
      pending?.resolve(false);
      pending = null;
    },
  };
}
