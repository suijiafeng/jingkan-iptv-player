import { forwardRef, useEffect, useRef, useState } from "react";
import { downloadPlaylist, ImportIOError } from "../../data/importIO";
import { RepositoryError, type Repository } from "../../data/repository";
import { parseM3U, M3UParseError } from "../../domain/m3u";
import {
  isPrivateNetworkAllowed,
  normalizeRemoteUrl,
  safeHostname,
  UrlValidationError,
} from "../../domain/url";
import type { ImportPreview, Source } from "../../domain/types";
import { useTvConfirmation } from "./useTvConfirmation";
import { TvSourceForm } from "./TvSourceForm";
import {
  isTvAddSourceDirty,
  shouldConfirmTvBackExit,
} from "./tvSourceFormFlow";
import type { TvSourcePageHandle } from "./useTvSourceEdit";
import type { TvTransferPayload } from "./tvTransferNative";

interface Props {
  repository: Repository;
  enablePrivateNetwork: () => Promise<boolean>;
  close: () => void;
  added: (source: Source) => void;
  existing: (source: Source) => void;
}
export const TvAddSource = forwardRef<TvSourcePageHandle, Props>(
  function TvAddSource(
    { repository, enablePrivateNetwork, close, added, existing },
    ref,
  ) {
    const [name, setName] = useState("");
    const [url, setUrl] = useState("");
    const [enabled, setEnabled] = useState(true);
    const [error, setError] = useState<string | { url: string }>("");
    const [transferError, setTransferError] = useState("");
    const clearErrors = () => {
      setError("");
      setTransferError("");
    };
    const [phase, setPhase] = useState<
      "confirming" | "reading" | "saving" | null
    >(null);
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
    const save = async (transfer?: TvTransferPayload) => {
      if (task.current || confirm.open || (!transfer && !url.trim())) return;
      const input = transfer ?? { kind: "url", url, name };
      const current = { controller: new AbortController(), saving: false };
      const { signal } = current.controller;
      task.current = current;
      // 手机错误不参与电视草稿的退出判定和地址框定位。
      const fail = (message: string, urlError = false) => {
        if (transfer) setTransferError(message);
        else setError(urlError ? { url: message } : message);
      };
      const requestPermission = async () => {
        if (signal.aborted) return false;
        setPhase("confirming");
        const accept = await confirm.ask(
          "允许局域网地址？",
          "此来源需要访问局域网。仅在信任来源时开启，之后可在「设置 → 播放」中关闭。",
          "允许并继续",
          "取消",
          false,
          signal,
        );
        if (!accept || signal.aborted) return false;
        setPhase("reading");
        const saved = await enablePrivateNetwork();
        if (signal.aborted) return false;
        if (!saved || !isPrivateNetworkAllowed()) {
          fail("未能开启局域网地址，请重试。");
          return false;
        }
        return true;
      };
      try {
        if (transfer && (name.trim() || url.trim())) {
          setPhase("confirming");
          const accept = await confirm.ask(
            "使用手机发来的来源？",
            "添加后，电视上未保存的输入将被放弃。",
            "使用手机来源",
            "继续编辑",
          );
          if (!accept || signal.aborted) return;
        }
        setTransferError("");
        if (!transfer) setError("");
        let location: string;
        let text: string;
        let baseUrl: string | undefined;
        if (input.kind === "url") {
          // 普通地址同步校验，确保本次保存和错误定位在同一轮更新。
          try {
            location = normalizeRemoteUrl(input.url);
          } catch (cause) {
            if (!(
              cause instanceof UrlValidationError && cause.privateNetworkBlocked
            ))
              throw cause;
            if (!(await requestPermission()) || signal.aborted) return;
            location = normalizeRemoteUrl(input.url);
          }
          setPhase("reading");
          const duplicate = await repository.findSourceByUrl(location);
          if (signal.aborted) return;
          if (duplicate) {
            existing(duplicate);
            return;
          }
          const downloaded = await downloadPlaylist(location, signal, true);
          if (signal.aborted) return;
          text = downloaded.text;
          baseUrl = downloaded.url;
        } else {
          location = input.fileName;
          text = input.content;
          setPhase("reading");
        }
        let preview: ImportPreview;
        try {
          preview = await parseM3U(text, { baseUrl, signal });
        } catch (cause) {
          if (!(cause instanceof M3UParseError && cause.privateNetworkBlocked))
            throw cause;
          if (!(await requestPermission()) || signal.aborted) return;
          // 只重解析一次，复用手机文件或已下载的内容。
          preview = await parseM3U(text, { baseUrl, signal });
        }
        if (signal.aborted) return;
        // 写入开始后，即使旧的「停止」按键事件晚到也要保留保存结果。
        current.saving = true;
        setPhase("saving");
        const source = await repository.importSource({
          name:
            input.name.trim() ||
            (input.kind === "file" ? location : safeHostname(location)),
          kind: input.kind,
          content: input.kind === "file" ? input.content : undefined,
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
          fail(
            cause instanceof UrlValidationError &&
              cause.code === "relative_without_base"
              ? "请输入完整的 HTTP 或 HTTPS 地址"
              : cause.message,
            true,
          );
        } else {
          fail(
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
        onTransfer={save}
        name={name}
        url={url}
        enabled={enabled}
        setName={(value) => {
          setName(value);
          clearErrors();
        }}
        setUrl={(value) => {
          setUrl(value);
          clearErrors();
        }}
        setEnabled={(value) => {
          setEnabled(value);
          clearErrors();
        }}
        canSave={canSave}
        cancel={discard}
        backCancel={() => void backCancel()}
        save={() => void save()}
        stop={phase === "reading" ? stop : undefined}
        error={
          transferError ||
          (typeof error === "string" ? error || missing : error.url)
        }
        urlError={!transferError && typeof error !== "string"}
        progress={
          phase === "reading"
            ? "正在读取节目单…"
            : phase === "saving"
              ? "正在保存…"
              : ""
        }
        confirming={phase === "confirming"}
        confirm={confirm}
      />
    );
  },
);
