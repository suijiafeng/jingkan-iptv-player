import { t } from "../../i18n/core";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import type { Repository } from "../../data/repository";
import type { Source, SourceKind } from "../../domain/types";
import { parseM3U } from "../../domain/m3u";
import {
  downloadPlaylist,
  ImportIOError,
  readPickedFile,
} from "../../data/importIO";
import { confirm } from "../common/confirm";
import { initialForm, type SourceFormState } from "../source/form";
import { needsLanguageLookup } from "../source/iptvOrgLanguages";

/**
 * 添加或刷新节目单的表单：选择文件或下载，预览解析结果，
 * 再通过一次事务保存。只有最新任务可以更新表单。
 */
export function useSourceImport({
  repo,
  setError,
  mounted,
  remoteRef,
  guardRemote,
  checkNetwork,
  reconcilePlayingSources,
  changed,
  onImported,
  onExistingSource,
  onReturnToManagement,
  onFillLanguages,
}: {
  repo: Repository | null;
  setError: (message: string) => void;
  mounted: MutableRefObject<boolean>;
  remoteRef: MutableRefObject<boolean>;
  guardRemote: () => Promise<boolean>;
  checkNetwork: () => Promise<boolean>;
  reconcilePlayingSources: () => Promise<void>;
  changed: () => void;
  /** 导入或刷新保存成功后，重新显示完整频道列表。 */
  onImported: () => void;
  onExistingSource: (source: Source) => void;
  /** 从来源管理打开的表单被取消后，应返回来源管理。 */
  onReturnToManagement: () => void;
  /** 保存后的列表若在预览中请求补全，则继续补全其语言。 */
  onFillLanguages: (sourceId: string) => void;
}) {
  const [form, setForm] = useState<SourceFormState | null>(null),
    [busy, setBusy] = useState(false),
    [formError, setFormError] = useState("");
  const controller = useRef<AbortController | null>(null),
    generation = useRef(0),
    saving = useRef(false),
    fromManagement = useRef(false),
    pendingImport = useRef<{
      sourceId: string;
      fillLanguages: boolean;
    } | null>(null),
    pendingExistingSource = useRef<Source | null>(null),
    pendingLanguageSource = useRef<string | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const cancelTask = useCallback(() => {
    generation.current++;
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
  }, []);
  const taskRunning = useCallback(() => controller.current !== null, []);

  /** iOS 先结束内层表单的原生关闭动画，再退出下方管理页。 */
  const onFormDismiss = () => {
    const existing = pendingExistingSource.current;
    pendingExistingSource.current = null;
    if (existing && mounted.current) {
      fromManagement.current = false;
      onExistingSource(existing);
      return;
    }
    const imported = pendingImport.current;
    pendingImport.current = null;
    if (!imported || !mounted.current) return;
    const waitForManagement = Platform.OS === "ios" && fromManagement.current;
    fromManagement.current = false;
    // 语言补全可能请求联网许可，也要等下方管理页关闭后再呈现。
    if (imported.fillLanguages && waitForManagement)
      pendingLanguageSource.current = imported.sourceId;
    onImported();
    if (imported.fillLanguages && !waitForManagement)
      onFillLanguages(imported.sourceId);
  };

  const openExisting = (source: Source) => {
    pendingExistingSource.current = source;
    setForm(null);
    // iOS notifies us once its sheet has closed. Android removes the host on the next render.
    if (Platform.OS !== "ios") requestAnimationFrame(onFormDismiss);
  };

  const onManagementDismiss = () => {
    const sourceId = pendingLanguageSource.current;
    pendingLanguageSource.current = null;
    if (sourceId && mounted.current) onFillLanguages(sourceId);
  };

  const startForm = (kind: SourceKind, openedFromManagement = false) => {
    fromManagement.current = openedFromManagement;
    setError("");
    setForm(initialForm(kind));
    setFormError("");
  };
  const updateForm = (patch: Partial<SourceFormState>) => {
    // 错误只属于产生它的输入类型；另一个页面
    // 从干净状态开始。
    if (patch.kind !== undefined) setFormError("");
    setForm((current) =>
      current ? { ...current, ...patch, preview: null } : current,
    );
  };
  /** 预览中的语言开关；与 updateForm 不同，它不会清除预览。 */
  const setFillLanguages = (fillLanguages: boolean) =>
    setForm((current) => (current ? { ...current, fillLanguages } : current));

  const closeForm = async () => {
    if (saving.current) return;
    if (
      form &&
      (form.name || form.url || form.content || busy) &&
      !(await confirm(
        t("playlist.import.discardTitle"),
        t("playlist.import.discardDescription"),
        t("playlist.import.discard"),
      ))
    )
      return;
    cancelTask();
    if (form?.refresh) repo?.cancelRefresh(form.refresh.sourceId);
    setForm(null);
    setFormError("");
    if (fromManagement.current) {
      fromManagement.current = false;
      onReturnToManagement();
    }
  };

  const chooseFile = async () => {
    if (busy) return;
    const task = ++generation.current;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          "audio/x-mpegurl",
          "application/vnd.apple.mpegurl",
          "text/plain",
          "application/octet-stream",
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || task !== generation.current) return;
      const asset = result.assets[0];
      const abort = new AbortController();
      controller.current = abort;
      setBusy(true);
      const content = await readPickedFile(asset.uri, abort.signal);
      if (task === generation.current) {
        updateForm({ content, fileName: asset.name, kind: "file" });
        setFormError("");
      }
    } catch (failure) {
      if (task === generation.current) {
        updateForm({ fileName: "", content: "" });
        setFormError(
          failure instanceof ImportIOError
            ? failure.message
            : t("playlist.read.inaccessible"),
        );
      }
    } finally {
      if (task === generation.current) {
        setBusy(false);
        controller.current = null;
      }
    }
  };

  const preview = async () => {
    if (!form || !repo || busy || controller.current) return;
    const snapshot = form;
    const task = ++generation.current;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    setFormError("");
    try {
      let text = snapshot.content,
        baseUrl: string | undefined;
      if (snapshot.kind === "url") {
        if (!snapshot.refresh) {
          const existing = await repo.findSourceByUrl(snapshot.url.trim());
          if (task !== generation.current || abort.signal.aborted) return;
          if (existing) {
            openExisting(existing);
            return;
          }
        }
        if (!(await guardRemote()) || task !== generation.current) return;
        if (!(await checkNetwork()) || task !== generation.current) return;
        const downloaded = await downloadPlaylist(
          snapshot.url.trim(),
          abort.signal,
          remoteRef.current,
        );
        text = downloaded.text;
        baseUrl = downloaded.url;
      } else if (!text)
        throw new ImportIOError(t("playlist.import.selectFileFirst"));
      const parsed = await parseM3U(text, { baseUrl, signal: abort.signal });
      if (task !== generation.current || abort.signal.aborted) return;
      setForm((current) =>
        current ? { ...current, preview: parsed } : current,
      );
    } catch (failure) {
      if (task === generation.current) {
        setFormError(
          failure instanceof Error
            ? failure.message
            : t("playlist.import.parseFailed"),
        );
        if (snapshot.refresh && !abort.signal.aborted)
          void repo
            ?.setSourceError(
              snapshot.refresh.sourceId,
              "refresh_failed",
              snapshot.refresh.revision,
            )
            .then(changed)
            .catch(() => {});
      }
    } finally {
      if (task === generation.current) {
        setBusy(false);
        controller.current = null;
      }
    }
  };

  const save = async () => {
    if (!repo || !form?.preview || saving.current) return;
    saving.current = true;
    setBusy(true);
    const submitted = form;
    try {
      let sourceId: string;
      if (submitted.refresh) {
        sourceId = submitted.refresh.sourceId;
        await repo.refreshSource(
          submitted.refresh.sourceId,
          submitted.refresh.revision,
          submitted.preview!,
          {
            generation: submitted.refresh.generation,
            content: submitted.kind === "file" ? submitted.content : undefined,
            location:
              submitted.kind === "file" ? submitted.fileName : undefined,
          },
        );
        try {
          await reconcilePlayingSources();
        } catch {
          if (mounted.current) setError(t("playlist.import.savedReopen"));
        }
      } else {
        const name =
          submitted.name.trim() ||
          (submitted.kind === "file"
            ? submitted.fileName
            : new URL(submitted.url).hostname);
        const source = await repo.importSource({
          name,
          kind: submitted.kind,
          location:
            submitted.kind === "file"
              ? submitted.fileName
              : submitted.url.trim(),
          preview: submitted.preview!,
          content: submitted.kind === "file" ? submitted.content : undefined,
        });
        if (source.alreadyExists) {
          changed();
          openExisting(source);
          return;
        }
        sourceId = source.id;
      }
      pendingImport.current = {
        sourceId,
        fillLanguages:
          submitted.fillLanguages &&
          submitted.preview!.channels.some(needsLanguageLookup),
      };
      setForm(null);
      changed();
      // Android 不提供 onDismiss，保存后的跳转直接执行。
      if (Platform.OS !== "ios") onFormDismiss();
    } catch {
      setFormError(t("playlist.import.saveFailed"));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  /** 打开已预填内容的刷新表单，并持有来源令牌。 */
  const refresh = async (source: Source, openedFromManagement = false) => {
    if (!repo || busy) return;
    fromManagement.current = openedFromManagement;
    setError("");
    try {
      const token = await repo.beginRefresh(source.id);
      const content =
        source.kind === "file"
          ? (await repo.getSourceContent(source.id)) || ""
          : "";
      setForm({
        ...initialForm(source.kind),
        name: source.name,
        url: source.kind === "url" ? source.location : "",
        fileName: source.kind === "file" ? source.location : "",
        content,
        refresh: token,
      });
      setFormError("");
    } catch {
      setError(t("playlist.import.sourceBusy"));
      if (openedFromManagement) {
        fromManagement.current = false;
        onReturnToManagement();
      }
    }
  };

  /** 返回一层：预览返回编辑；编辑返回上层，未保存时先确认。 */
  const backForm = async () => {
    if (form?.preview) {
      // 正在保存预览列表时，在保存完成之前没有可返回的上一步。
      if (!busy) updateForm({});
      return;
    }
    await closeForm();
  };

  return {
    form,
    busy,
    formError,
    startForm,
    updateForm,
    setFillLanguages,
    closeForm,
    backForm,
    chooseFile,
    preview,
    save,
    onFormDismiss,
    onManagementDismiss,
    refresh,
    cancelTask,
    taskRunning,
  };
}

export type SourceImport = ReturnType<typeof useSourceImport>;
