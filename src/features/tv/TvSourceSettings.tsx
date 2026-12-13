import { forwardRef, useRef, useState } from "react";
import { TvSourceForm } from "./TvSourceForm";
import {
  useTvSourceEdit,
  type TvSourcePageHandle,
  type TvSourceSession,
} from "./useTvSourceEdit";

export const TvSourceSettings = forwardRef<
  TvSourcePageHandle,
  TvSourceSession & { onDetect: () => void }
>(function TvSourceSettings(props, ref) {
  const { source } = props;
  const [enabled, setEnabled] = useState(source.enabled);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  const { edit, confirm, repo, mounted } = useTvSourceEdit(props, enabled);
  const canSave =
    edit.dirty &&
    !removing &&
    !edit.busy &&
    (edit.needsLinkUpdate
      ? edit.canRefresh && !!edit.url.trim()
      : edit.canSave);
  const save = async () => {
    if (!canSave || locked.current) return;
    if (source.enabled && !enabled && props.currentSourceId === source.id) {
      if (
        !(await confirm.ask(
          "停用正在播放的来源？",
          "当前频道若没有其他线路，将停止播放。",
          "停用",
          "保留",
        )) ||
        !mounted.current
      )
        return;
    }
    setError("");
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
    setError("");
    setRemoving(true);
    try {
      await repo.deleteSource(source.id);
      if (mounted.current) {
        props.onChanged();
        props.onClose();
      }
    } catch {
      if (mounted.current) setError("来源未能移除，请重试。");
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
  return (
    <TvSourceForm
      ref={ref}
      name={edit.name}
      url={edit.url}
      file={source.kind === "file" ? source.location : undefined}
      setName={edit.setName}
      setUrl={edit.setUrl}
      enabled={enabled}
      setEnabled={setEnabled}
      canSave={canSave}
      canDetect={!edit.dirty}
      onDetect={props.onDetect}
      save={() => void save()}
      onRemove={() => void remove()}
      cancel={edit.cancel}
      stop={edit.phase && !edit.committing ? edit.stopTask : undefined}
      error={error || edit.error || missing}
      progress={removing ? "正在移除…" : edit.busy ? edit.statusMessage : ""}
      confirm={confirm}
    />
  );
});
