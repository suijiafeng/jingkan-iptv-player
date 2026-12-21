import { useEffect, useRef, useState } from "react";
import type { Repository } from "../../data/repository";
import type { Source } from "../../domain/types";
import { t } from "../../i18n/core";
import { SourceFormModal } from "../source/SourceFormModal";
import { EditSourceModal } from "../source/EditSourceModal";
import type { SourceEditDeps } from "../source/useSourceEdit";
import { SourceManagerModal } from "../source/SourceManagerModal";
import type { SourceImport } from "./useSourceImport";

export type SourceEditor = { page: "details" | "channels"; source: Source };

/** 来源管理及其打开的对话页，包括将名称和链接一次保存的编辑页，以及添加表单。二者均叠在仍保持打开的管理页之上，退出时只需露出下面的管理页。Android 上若同一时刻关闭一个模态页并打开另一个，新页面可能尚未绘制却已拦截触摸。 */
export function SourceDialogs({
  repo,
  sources,
  managing,
  setManaging,
  onManagementShow,
  editor,
  setEditor,
  error,
  setError,
  importer,
  onRemoveSource,
  onSetSourceEnabled,
  changed,
  editDeps,
}: {
  repo: Repository;
  sources: Source[];
  managing: boolean;
  onManagementShow: () => void;
  setManaging: (open: boolean) => void;
  editor: SourceEditor | null;
  setEditor: (editor: SourceEditor | null) => void;
  error: string;
  setError: (message: string) => void;
  importer: SourceImport;
  onRemoveSource: (source: Source) => Promise<boolean>;
  onSetSourceEnabled: (source: Source, enabled: boolean) => Promise<boolean>;
  changed: () => void;
  /** 编辑页保存操作使用的联网许可和播放相关接口。 */
  editDeps: SourceEditDeps;
}) {
  const [sourceSaving, setSourceSaving] = useState<
    ReadonlyMap<string, { enabled: boolean }>
  >(() => new Map());
  const pendingSources = useRef(new Map<string, { enabled: boolean }>());
  const saveQueue = useRef(Promise.resolve());

  useEffect(() => {
    if (!managing) setEditor(null);
  }, [managing, setEditor]);
  // iOS 只能从下方页面呈现新页面，因此从其中打开的页面
  // 管理页位于它的内部。
  const sourceForm = (
    <SourceFormModal
      form={importer.form}
      busy={importer.busy}
      stopped={importer.stopped}
      error={importer.formError || error}
      onUpdate={importer.updateForm}
      onChooseFile={() => void importer.chooseFile()}
      onPreview={() => void importer.preview()}
      onOpenExisting={importer.openExisting}
      onStop={importer.cancelTask}
      onSave={() => void importer.save()}
      onBack={() => void importer.backForm()}
      onDismiss={importer.onFormDismiss}
    />
  );
  return (
    <>
      <SourceManagerModal
        visible={managing}
        // 上层对话框已经自行显示共享错误。
        error={editor || importer.form ? undefined : error}
        onDismissError={() => setError("")}
        sources={sources}
        onClose={() => setManaging(false)}
        onShow={onManagementShow}
        onAdd={(kind) => importer.startForm(kind, true)}
        onChannels={(source) => {
          setError("");
          setEditor({ page: "channels", source });
        }}
        onOpen={(source) => {
          setError("");
          setEditor({ page: "details", source });
        }}
        sourceSaving={sourceSaving}
        onEnabledChange={(source, enabled) => {
          const request = { enabled };
          pendingSources.current.set(source.id, request);
          setSourceSaving(new Map(pendingSources.current));
          // Keep persistence and playback reconciliation in tap order.
          saveQueue.current = saveQueue.current.then(async () => {
            if (pendingSources.current.get(source.id) !== request) return;
            try {
              await onSetSourceEnabled(source, enabled);
            } catch {
              setError(
                enabled ? t("source.enableFailed") : t("source.disableFailed"),
              );
            } finally {
              if (pendingSources.current.get(source.id) === request) {
                pendingSources.current.delete(source.id);
                setSourceSaving(new Map(pendingSources.current));
              }
            }
          });
        }}
      >
        <EditSourceModal
          source={editor?.page === "details" ? editor.source : null}
          channels={editor?.page === "channels" ? editor.source : null}
          setChannels={(source) =>
            setEditor(source ? { page: "channels", source } : null)
          }
          repo={repo}
          close={() => setEditor(null)}
          changed={changed}
          deps={editDeps}
          onRemove={onRemoveSource}
          operationError={error}
          dismissOperationError={() => setError("")}
        />
        {managing && sourceForm}
      </SourceManagerModal>
      {!managing && sourceForm}
    </>
  );
}
