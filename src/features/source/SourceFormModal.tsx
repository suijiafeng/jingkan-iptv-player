import { controls, createThemedStyles, sizes, useTheme } from "../../theme";
import { t } from "../../i18n/core";
import { useMemo } from "react";
import {
  Keyboard,
  useWindowDimensions,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { BottomSheet } from "../common/BottomSheet";
import { SourceEditActions } from "./SourceEditActions";
import { Notice } from "../../components/ui";
import { ChoiceButton } from "../../components/ChoiceButton";

import type { SourceFormState } from "./form";
import type { Source } from "../../domain/types";
import { ImportPreviewBody } from "./ImportPreview";
import { sourceDraftChannels } from "./sourceChannelSelection";

interface Props {
  form: SourceFormState | null;
  busy: boolean;
  stopped: boolean;
  error: string;
  onUpdate: (patch: Partial<SourceFormState>) => void;
  onChooseFile: () => void;
  onPreview: () => void;
  onOpenExisting: (source: Source) => void;
  onStop: () => void;
  onSave: () => void;
  /** 逐级返回：预览 → 编辑；编辑 → 离开，未保存时先确认。 */
  onBack: () => void;
  /** 原生弹层关闭完成后，才能关闭承载它的管理页。 */
  onDismiss: () => void;
}

/** 添加节目单的表单：输入 → 预览 → 明确保存。 */
export function SourceFormModal({
  form,
  busy,
  stopped,
  error,
  onUpdate,
  onChooseFile,
  onPreview,
  onOpenExisting,
  onStop,
  onSave,
  onBack,
  onDismiss,
}: Props) {
  const { styles, colors } = useTheme();
  const formStyles = useFormStyles();
  const preview = form?.preview;
  const canPreview =
    form?.kind === "url" ? Boolean(form.url.trim()) : Boolean(form?.fileName);
  const { height } = useWindowDimensions();
  const previewChannels = useMemo(
    () => (preview ? sourceDraftChannels("preview", preview.channels) : []),
    [preview],
  );
  const back = () => {
    Keyboard.dismiss();
    onBack();
  };
  return (
    <BottomSheet
      visible={!!form}
      close={back}
      onDismiss={onDismiss}
      testID="source-add-modal"
    >
      {form?.preview ? (
        <View style={{ maxHeight: height * 0.8, flexShrink: 1 }}>
          <Text
            accessibilityRole="header"
            style={[styles.heading, { padding: 20 }]}
          >
            {t("playlist.import.channelCount", {
              count: previewChannels.length,
            })}
          </Text>
          <ImportPreviewBody
            preview={form.preview}
            channels={previewChannels}
            header={error ? <Notice title={error} error /> : null}
            busy={busy}
            onSave={onSave}
            onBack={back}
          />
        </View>
      ) : (
        form && (
          <>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={[styles.content, { paddingBottom: 16 }]}
            >
              <Text accessibilityRole="header" style={styles.heading}>
                {t("playlist.import.addSource")}
              </Text>
              <View
                style={[styles.row, formStyles.methods]}
                accessibilityRole="tablist"
              >
                <ChoiceButton
                  accessibilityRole="tab"
                  selected={form.kind === "url"}
                  label={t("playlist.edit.link")}
                  disabled={busy}
                  onPress={() => onUpdate({ kind: "url" })}
                />
                <ChoiceButton
                  accessibilityRole="tab"
                  selected={form.kind === "file"}
                  label={t("playlist.edit.file")}
                  disabled={busy}
                  onPress={() => {
                    Keyboard.dismiss();
                    onUpdate({ kind: "file" });
                  }}
                />
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  {form.kind === "url" ? t("playlist.edit.url") : "M3U / TXT"}
                </Text>
                {form.kind === "url" ? (
                  <TextInput
                    accessibilityLabel={t("playlist.edit.url")}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    editable={!busy}
                    style={styles.input}
                    value={form.url}
                    onChangeText={(url) => onUpdate({ url })}
                    placeholder="https://"
                    placeholderTextColor={colors.muted}
                  />
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      form.fileName
                        ? t("playlist.edit.replaceNamedFile", {
                            fileName: form.fileName,
                          })
                        : t("playlist.import.choosePlaylistFile")
                    }
                    disabled={busy}
                    onPress={onChooseFile}
                    style={({ pressed }) => [
                      formStyles.fileBox,
                      pressed && { opacity: controls.pressedOpacity },
                    ]}
                  >
                    <Text
                      style={[styles.body, formStyles.fileName]}
                      numberOfLines={1}
                      ellipsizeMode="middle"
                    >
                      {form.fileName || t("playlist.import.chooseFile")}
                    </Text>
                    {!!form.fileName && (
                      <Text style={styles.muted}>
                        {t("playlist.import.replaceFileHint")}
                      </Text>
                    )}
                  </Pressable>
                )}
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  {t("playlist.import.optionalName")}
                </Text>
                <TextInput
                  accessibilityLabel={t("playlist.import.optionalName")}
                  editable={!busy}
                  style={styles.input}
                  value={form.name}
                  maxLength={100}
                  onChangeText={(name) => onUpdate({ name })}
                />
              </View>
            </ScrollView>
            <SourceEditActions
              label={t(
                busy
                  ? "common.stop"
                  : form.duplicate
                    ? "playlist.edit.title"
                    : "playlist.import.preview",
              )}
              disabled={!busy && !canPreview}
              onSubmit={() => {
                Keyboard.dismiss();
                if (busy) onStop();
                else if (form.duplicate) onOpenExisting(form.duplicate);
                else onPreview();
              }}
              onCancel={busy ? undefined : back}
            >
              {form.duplicate ? (
                <Text accessibilityLiveRegion="polite" style={styles.muted}>
                  {t("playlist.import.duplicate", {
                    sourceName: form.duplicate.name,
                  })}
                </Text>
              ) : error && !busy ? (
                <Text
                  accessibilityRole="alert"
                  style={[styles.muted, { color: colors.bad }]}
                >
                  {error}
                </Text>
              ) : (
                (busy || stopped) && (
                  <Text accessibilityLiveRegion="polite" style={styles.muted}>
                    {t(
                      busy ? "playlist.check.reading" : "source.importStopped",
                    )}
                  </Text>
                )
              )}
            </SourceEditActions>
          </>
        )
      )}
    </BottomSheet>
  );
}

const useFormStyles = createThemedStyles(({ colors }) => ({
  methods: { gap: 0 },
  fileBox: {
    minHeight: sizes.field,
    borderRadius: controls.radius,
    backgroundColor: colors.raised,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  fileName: { flexShrink: 1 },
}));
