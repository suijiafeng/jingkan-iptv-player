import { forwardRef, useRef, useState } from "react";
import { TvSourceForm } from "./TvSourceForm";
import { shouldConfirmTvBackExit } from "./tvSourceFormFlow";
import {
  useTvSourceEdit,
  type TvSourcePageHandle,
  type TvSourceSession,
} from "./useTvSourceEdit";

export const TvSourceSettings = forwardRef<TvSourcePageHandle, TvSourceSession>(
  function TvSourceSettings(props, ref) {
    const { source } = props;
    const [enabled, setEnabled] = useState(source.enabled);
    const [removing, setRemoving] = useState(false);
    const [removeError, setRemoveError] = useState("");
    const locked = useRef(false);
    const { edit, confirm, repo, mounted } = useTvSourceEdit(props, {
      enabled,
    });
    const canSave =
      edit.dirty &&
      !removing &&
      !edit.busy &&
      (edit.needsLinkUpdate
        ? edit.canRefresh && !!edit.url.trim()
        : edit.canSave);
    const confirmDisable = async () => {
      const accepted = await confirm.ask(
        "停用正在播放的来源？",
        "当前频道若没有其他线路，将停止播放。",
        "停用",
        "保留",
      );
      return accepted && mounted.current;
    };
    const save = () => {
      if (!canSave || locked.current) return;
      setRemoveError("");
      edit.save();
    };
    const remove = async () => {
      if (removing || edit.busy || locked.current) return;
      if (
        !(await confirm.ask(
          "移除来源？",
          `将移除“${source.name}”及其频道。`,
          "移除来源",
          "保留",
          "strong",
        )) ||
        !mounted.current
      )
        return;
      locked.current = true;
      setRemoveError("");
      edit.dismissError();
      setRemoving(true);
      try {
        await repo.deleteSource(source.id);
        if (mounted.current) {
          props.onChanged({ removed: source.id });
          props.onClose();
        }
      } catch {
        if (mounted.current) setRemoveError("来源未能移除，请重试。");
      } finally {
        locked.current = false;
        if (mounted.current) setRemoving(false);
      }
    };
    const missing = !edit.name.trim()
      ? "请输入来源名称"
      : source.kind === "url" && !edit.url.trim()
        ? "请输入订阅地址"
        : "";
    const discard = () => {
      if (removing || edit.busy || locked.current || confirm.open) return;
      props.onClose();
    };
    const backCancel = () => {
      if (removing || edit.busy || locked.current || confirm.open) return;
      if (
        shouldConfirmTvBackExit({
          dirty: edit.dirty,
          canSave,
          hasError: !!edit.error,
        })
      )
        edit.cancel();
      else props.onClose();
    };
    return (
      <TvSourceForm
        ref={ref}
        name={edit.name}
        url={edit.url}
        file={source.kind === "file" ? source.location : undefined}
        setName={(value) => {
          setRemoveError("");
          edit.setName(value);
        }}
        setUrl={(value) => {
          setRemoveError("");
          edit.setUrl(value);
        }}
        enabled={enabled}
        setEnabled={(value) => {
          setRemoveError("");
          edit.dismissError();
          setEnabled(value);
        }}
        canSave={canSave}
        confirmSave={
          source.enabled && !enabled && props.currentSourceId === source.id
            ? confirmDisable
            : undefined
        }
        save={save}
        onRemove={() => void remove()}
        cancel={discard}
        backCancel={backCancel}
        stop={
          edit.phase === "reading" || edit.phase === "refreshing"
            ? edit.stopTask
            : undefined
        }
        error={removeError || edit.error || missing}
        urlError={edit.urlError}
        progress={removing ? "正在移除…" : edit.busy ? edit.statusMessage : ""}
        confirm={confirm}
      />
    );
  },
);
