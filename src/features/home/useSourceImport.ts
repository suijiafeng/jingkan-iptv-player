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
import { normalizeRemoteUrl } from "../../domain/url";
import { parseM3U } from "../../domain/m3u";
import {
  downloadPlaylist,
  ImportIOError,
  readPickedFile,
} from "../../data/importIO";
import { confirmDiscard } from "../source/confirmDiscard";
import { initialForm, type SourceFormState } from "../source/form";
import {
  withPrivateNetworkAccess,
  type PrivateNetworkGuard,
} from "../source/sourceNetworkAccess";

/**
 * 添加节目来源：选择文件或下载，预览解析结果，
 * 再通过一次事务保存。只有最新任务可以更新表单。
 */
export function useSourceImport({
  repo,
  setError,
  mounted,
  remoteRef,
  guardRemote,
  guardPrivateNetwork,
  checkNetwork,
  changed,
  onImported,
  onExistingSource,
  onReturnToManagement,
}: {
  repo: Repository | null;
  setError: (message: string) => void;
  mounted: MutableRefObject<boolean>;
  remoteRef: MutableRefObject<boolean>;
  guardRemote: (signal?: AbortSignal) => Promise<boolean>;
  guardPrivateNetwork: PrivateNetworkGuard;
  checkNetwork: (signal?: AbortSignal) => Promise<boolean>;
  changed: () => void;
  /** 从来源管理添加后，留在管理页。 */
  onImported: (fromManagement: boolean) => void;
  onExistingSource: (source: Source) => void;
  /** 从来源管理打开的表单被取消后，应返回来源管理。 */
  onReturnToManagement: () => void;
}) {
  const [stopped, setStopped] = useState(false);
  const [form, setForm] = useState<SourceFormState | null>(null),
    [busy, setBusy] = useState(false),
    [formError, setFormError] = useState("");
  const controller = useRef<AbortController | null>(null),
    generation = useRef(0),
    picking = useRef(false),
    saving = useRef(false),
    confirming = useRef(false),
    fromManagement = useRef(false),
    pendingImport = useRef(false),
    pendingExistingSource = useRef<Source | null>(null);

  useEffect(
    () => () => {
      generation.current++;
      controller.current?.abort();
    },
    [],
  );

  const cancelTask = useCallback(() => {
    generation.current++;
    if (controller.current) setStopped(true);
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
    pendingImport.current = false;
    if (!imported || !mounted.current) return;
    const stay = fromManagement.current;
    fromManagement.current = false;
    onImported(stay);
  };

  const openExisting = (source: Source) => {
    pendingExistingSource.current = source;
    setForm(null);
    // iOS notifies us once its sheet has closed. Android removes the host on the next render.
    if (Platform.OS !== "ios") requestAnimationFrame(onFormDismiss);
  };

  const startForm = (kind: SourceKind, openedFromManagement = false) => {
    cancelTask();
    fromManagement.current = openedFromManagement;
    setError("");
    setStopped(false);
    setForm(initialForm(kind));
    setFormError("");
  };
  const updateForm = (patch: Partial<SourceFormState>) => {
    if (picking.current && patch.kind && patch.kind !== form?.kind)
      cancelTask();
    setFormError("");
    setStopped(false);
    setForm((current) =>
      current
        ? { ...current, ...patch, preview: null, duplicate: undefined }
        : current,
    );
  };
  const closeForm = async () => {
    if (saving.current || confirming.current) return;
    if (form && (form.name || form.url || form.content || busy)) {
      confirming.current = true;
      const task = generation.current;
      try {
        if (
          !(await confirmDiscard("import")) ||
          task !== generation.current ||
          !mounted.current
        )
          return;
      } finally {
        confirming.current = false;
      }
    }
    cancelTask();
    setForm(null);
    setFormError("");
    if (fromManagement.current) {
      fromManagement.current = false;
      onReturnToManagement();
    }
  };

  const chooseFile = async () => {
    if (form?.kind !== "file" || busy || controller.current || picking.current)
      return;
    // 系统选择器会让应用进入后台。单独防止重复打开，选定文件后才开始可停止的读取。
    picking.current = true;
    setStopped(false);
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
      }).finally(() => {
        picking.current = false;
      });
      if (result.canceled || task !== generation.current) return;
      const asset = result.assets[0];
      const abort = new AbortController();
      controller.current = abort;
      setBusy(true);
      const content = await readPickedFile(asset.uri, abort.signal);
      if (task === generation.current) {
        updateForm({ content, fileName: asset.name });
      }
    } catch (failure) {
      if (task === generation.current) {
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
    if (form.kind === "file" && picking.current) return;
    const snapshot = form;
    setStopped(false);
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
        const existing = await repo.findSourceByUrl(snapshot.url);
        if (task !== generation.current || abort.signal.aborted) return;
        if (existing) {
          setForm({ ...snapshot, duplicate: existing });
          return;
        }
        const url = await withPrivateNetworkAccess(
          () => normalizeRemoteUrl(snapshot.url),
          abort.signal,
          guardPrivateNetwork,
        );
        if (!url || task !== generation.current || abort.signal.aborted) return;
        if (!(await guardRemote(abort.signal)) || task !== generation.current)
          return;
        if (!(await checkNetwork(abort.signal)) || task !== generation.current)
          return;
        const downloaded = await downloadPlaylist(
          url,
          abort.signal,
          remoteRef.current,
        );
        text = downloaded.text;
        baseUrl = downloaded.url;
      } else if (!text)
        throw new ImportIOError(t("playlist.import.selectFileFirst"));
      if (task !== generation.current || abort.signal.aborted) return;
      const parsed = await withPrivateNetworkAccess(
        () => parseM3U(text, { baseUrl, signal: abort.signal }),
        abort.signal,
        guardPrivateNetwork,
      );
      if (!parsed || task !== generation.current || abort.signal.aborted)
        return;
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
      const name =
        submitted.name.trim() ||
        (submitted.kind === "file"
          ? submitted.fileName
          : new URL(submitted.url).hostname);
      const source = await repo.importSource({
        name,
        kind: submitted.kind,
        location:
          submitted.kind === "file" ? submitted.fileName : submitted.url.trim(),
        preview: submitted.preview!,
        content: submitted.kind === "file" ? submitted.content : undefined,
      });
      if (source.alreadyExists) {
        changed();
        setForm({ ...submitted, preview: null, duplicate: source });
        return;
      }
      pendingImport.current = true;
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

  /** 返回一层：预览返回编辑；编辑返回上层，未保存时先确认。 */
  const backForm = async () => {
    if (controller.current) {
      cancelTask();
      return;
    }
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
    closeForm,
    backForm,
    chooseFile,
    preview,
    openExisting,
    save,
    onFormDismiss,
    stopped,
    cancelTask,
    taskRunning,
  };
}

export type SourceImport = ReturnType<typeof useSourceImport>;
