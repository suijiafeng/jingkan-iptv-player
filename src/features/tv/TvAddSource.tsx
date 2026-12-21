import { forwardRef, useEffect, useRef, useState } from "react";
import { downloadPlaylist, ImportIOError } from "../../data/importIO";
import { RepositoryError, type Repository } from "../../data/repository";
import { parseM3U, M3UParseError } from "../../domain/m3u";
import {
  normalizeRemoteUrl,
  normalizeStoredUrl,
  safeHostname,
  UrlValidationError,
} from "../../domain/url";
import type { ImportPreview, Source } from "../../domain/types";
import { withPrivateNetworkAccess } from "../source/sourceNetworkAccess";
import { useTvConfirmation } from "./useTvConfirmation";
import { requestTvPrivateNetwork } from "./tvSourceNetwork";
import { TvSourceForm } from "./TvSourceForm";
import { isTvAddSourceDirty } from "./tvSourceFormFlow";
import type { TvSourcePageHandle } from "./useTvSourceEdit";
import type { TvTransferPayload, TvTransferResult } from "./tvTransferNative";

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
    const cancel = async () => {
      if (task.current || confirm.open) return;
      // 未填完或校验失败的草稿也需要保护。空表单直接返回。
      if (dirty && !(await confirm.askDiscard())) return;
      close();
    };
    const save = async (
      transfer?: TvTransferPayload,
    ): Promise<TvTransferResult> => {
      if (task.current || confirm.open || (!transfer && !url.trim()))
        return "cancelled";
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
        return requestTvPrivateNetwork(signal, confirm.ask, () => {
          setPhase("reading");
          return enablePrivateNetwork();
        });
      };
      try {
        const replacingDraft = transfer && (name.trim() || url.trim());
        if (replacingDraft) {
          setPhase("confirming");
          const accept = await confirm.ask(
            "使用手机发来的来源？",
            "添加后，电视上未保存的输入将被放弃。",
            "使用手机来源",
            "继续编辑",
          );
          if (!accept || signal.aborted) return "cancelled";
        }
        setTransferError("");
        if (!transfer) setError("");
        let location: string;
        let text: string;
        let baseUrl: string | undefined;
        if (input.kind === "url") {
          // 同步定位格式错误。查重期间保持手机来源确认状态，避免两次确认之间抢焦点。
          const lookupUrl = normalizeStoredUrl(input.url);
          if (!replacingDraft) setPhase("reading");
          const duplicate = await repository.findSourceByUrl(lookupUrl);
          if (signal.aborted) return "cancelled";
          if (duplicate) {
            existing(duplicate);
            return "duplicate";
          }
          const validatedUrl = await withPrivateNetworkAccess(
            () => normalizeRemoteUrl(lookupUrl),
            signal,
            requestPermission,
          );
          if (!validatedUrl || signal.aborted) return "cancelled";
          location = validatedUrl;
          setPhase("reading");
          const downloaded = await downloadPlaylist(location, signal, true);
          if (signal.aborted) return "cancelled";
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
          if (!(await requestPermission()) || signal.aborted)
            return "cancelled";
          // 只重解析一次，复用手机文件或已下载的内容。
          preview = await parseM3U(text, { baseUrl, signal });
        }
        if (signal.aborted) return "cancelled";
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
        if (!signal.aborted) {
          if (source.alreadyExists) existing(source);
          else added(source);
        }
        return source.alreadyExists ? "duplicate" : "added";
      } catch (cause) {
        if (signal.aborted) return "cancelled";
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
        return cause instanceof UrlValidationError ||
          cause instanceof M3UParseError
          ? "invalid"
          : "failed";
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
        cancel={() => void cancel()}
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
