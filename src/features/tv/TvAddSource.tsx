import { forwardRef, useEffect, useRef, useState } from "react";
import { downloadPlaylist, ImportIOError } from "../../data/importIO";
import { RepositoryError, type Repository } from "../../data/repository";
import { parseM3U, M3UParseError } from "../../domain/m3u";
import {
  normalizeRemoteUrl,
  safeHostname,
  UrlValidationError,
} from "../../domain/url";
import type { Source } from "../../domain/types";
import { useTvConfirmation } from "./useTvConfirmation";
import { TvSourceForm } from "./TvSourceForm";
import {
  isTvAddSourceDirty,
  shouldConfirmTvBackExit,
} from "./tvSourceFormFlow";
import type { TvSourcePageHandle } from "./useTvSourceEdit";

interface Props {
  repository: Repository;
  close: () => void;
  added: (source: Source) => void;
  existing: (source: Source) => void;
}
export const TvAddSource = forwardRef<TvSourcePageHandle, Props>(
  function TvAddSource({ repository, close, added, existing }, ref) {
    const [name, setName] = useState("");
    const [url, setUrl] = useState("");
    const [enabled, setEnabled] = useState(true);
    const [error, setError] = useState<string | { url: string }>("");
    const [phase, setPhase] = useState<"reading" | "saving" | null>(null);
    const task = useRef<{
      controller: AbortController;
      saving: boolean;
    } | null>(null);
    const confirm = useTvConfirmation();
    useEffect(
      () => () => {
        task.current?.controller.abort();
        task.current = null;
      },
      [],
    );
    const stop = () => {
      if (!task.current || task.current.saving) return;
      task.current.controller.abort();
      task.current = null;
      setPhase(null);
    };
    const dirty = isTvAddSourceDirty({ name, url, enabled });
    const canSave = !phase && !!url.trim();
    const missing =
      !phase && !error && (name.trim() || !enabled) && !url.trim()
        ? "请输入订阅地址"
        : "";
    const discard = () => {
      if (task.current) return;
      close();
    };
    const backCancel = async () => {
      if (task.current) return;
      if (
        shouldConfirmTvBackExit({ dirty, canSave, hasError: !!error }) &&
        !(await confirm.askDiscard())
      )
        return;
      close();
    };
    const save = async () => {
      if (task.current || !url.trim()) return;
      const current = { controller: new AbortController(), saving: false };
      const { signal } = current.controller;
      task.current = current;
      setError("");
      setPhase("reading");
      try {
        const location = normalizeRemoteUrl(url);
        const duplicate = await repository.findSourceByUrl(location);
        if (signal.aborted) return;
        if (duplicate) {
          existing(duplicate);
          return;
        }
        const downloaded = await downloadPlaylist(location, signal, true);
        if (signal.aborted) return;
        const preview = await parseM3U(downloaded.text, {
          baseUrl: downloaded.url,
          signal,
        });
        if (signal.aborted) return;
        if (!preview.channels.length) {
          setError({ url: "节目单中没有可导入的频道。" });
          return;
        }
        // 写入开始后，即使旧的「停止」按键事件晚到也要保留保存结果。
        current.saving = true;
        setPhase("saving");
        const source = await repository.importSource({
          name: name.trim() || safeHostname(location),
          kind: "url",
          location,
          preview,
          enabled,
        });
        if (signal.aborted) return;
        if (source.alreadyExists) existing(source);
        else added(source);
      } catch (cause) {
        if (signal.aborted) return;
        if (
          cause instanceof UrlValidationError ||
          cause instanceof ImportIOError ||
          cause instanceof M3UParseError ||
          (cause instanceof RepositoryError &&
            (cause.code === "duplicate_source_url" ||
              cause.code === "empty_import"))
        ) {
          setError({
            url:
              cause instanceof UrlValidationError &&
              cause.code === "relative_without_base"
                ? "请输入完整的 HTTP 或 HTTPS 地址"
                : cause.message,
          });
        } else {
          setError(
            cause instanceof RepositoryError
              ? cause.message
              : "添加失败，请重试。",
          );
        }
      } finally {
        if (task.current === current) {
          task.current = null;
          setPhase(null);
        }
      }
    };
    return (
      <TvSourceForm
        ref={ref}
        add
        name={name}
        url={url}
        enabled={enabled}
        setName={(value) => {
          setName(value);
          setError("");
        }}
        setUrl={(value) => {
          setUrl(value);
          setError("");
        }}
        setEnabled={(value) => {
          setEnabled(value);
          setError("");
        }}
        canSave={canSave}
        cancel={discard}
        backCancel={() => void backCancel()}
        save={() => void save()}
        stop={phase === "reading" ? stop : undefined}
        error={typeof error === "string" ? error || missing : error.url}
        urlError={typeof error !== "string"}
        progress={
          phase === "reading"
            ? "正在读取节目单…"
            : phase === "saving"
              ? "正在保存…"
              : ""
        }
        confirm={confirm}
      />
    );
  },
);
