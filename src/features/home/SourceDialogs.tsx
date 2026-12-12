import React, { useEffect, useRef, useState } from "react";
import type { Repository } from "../../data/repository";
import type { Source } from "../../domain/types";
import { t } from "../../i18n/core";
import { SourceFormModal } from "../source/SourceFormModal";
import { EditSourceModal } from "../source/EditSourceModal";
import type { SourceEditDeps } from "../source/useSourceEdit";
import { SourceManagerModal } from "../source/SourceManagerModal";
import type { SourceImport } from "./useSourceImport";

/** 来源管理及其打开的对话页，包括将名称和链接一次保存的编辑页，以及添加表单。二者均叠在仍保持打开的管理页之上，退出时只需露出下面的管理页。Android 上若同一时刻关闭一个模态页并打开另一个，新页面可能尚未绘制却已拦截触摸。 */
export function SourceDialogs({
  repo,
  sources,
  managing,
  setManaging,
  onManagementShow,
  renaming,
  setRenaming,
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
  renaming: Source | null;
  setRenaming: (source: Source | null) => void;
  error: string;
  setError: (message: string) => void;
  importer: SourceImport;
  onRemoveSource: (source: Source) => Promise<boolean>;
  onSetSourceEnabled: (source: Source, enabled: boolean) => Promise<void>;
  changed: () => void;
  /** 编辑页保存操作使用的联网许可和播放相关接口。 */
  editDeps: SourceEditDeps;
}) {
  const [sourceSaving, setSourceSaving] = useState<
    ReadonlyMap<string, { enabled: boolean }>
  >(() => new Map());
  const pendingSources = useRef(new Map<string, { enabled: boolean }>());
  const saveQueue = useRef(Promise.resolve());

  // 编辑页从属于来源管理；管理页关闭时它也应关闭，
  // 例如从编辑页保存更新后，界面切换到了频道列表。
  useEffect(() => {
    if (!managing) setRenaming(null);
  }, [managing, setRenaming]);
  // iOS 只能从下方页面呈现新页面，因此从其中打开的页面
  // 管理页位于它的内部。
  const sourceForm = (
    <SourceFormModal
      form={importer.form}
      busy={importer.busy}
      error={importer.formError || error}
      onUpdate={importer.updateForm}
      onFillLanguages={importer.setFillLanguages}
      onChooseFile={() => void importer.chooseFile()}
      onPreview={() => void importer.preview()}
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
        error={renaming || importer.form ? undefined : error}
        onDismissError={() => setError("")}
        sources={sources}
        onClose={() => setManaging(false)}
        onDismiss={importer.onManagementDismiss}
        onShow={onManagementShow}
        onAdd={(kind) => importer.startForm(kind, true)}
        onOpen={(source) => {
          setError("");
          setRenaming(source);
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
          source={renaming}
          repo={repo}
          close={() => setRenaming(null)}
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
