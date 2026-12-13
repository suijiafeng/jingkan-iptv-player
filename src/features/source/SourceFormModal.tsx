import { controls, createThemedStyles, useTheme } from "../../theme";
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
                  stretch
                  accessibilityRole="tab"
                  selected={form.kind === "url"}
                  label={t("playlist.edit.link")}
                  disabled={busy}
                  onPress={() => onUpdate({ kind: "url" })}
                />
                <ChoiceButton
                  stretch
                  accessibilityRole="tab"
                  selected={form.kind === "file"}
                  label={t("playlist.edit.file")}
                  disabled={busy}
                  onPress={() => {
                    onUpdate({ kind: "file" });
                    if (!form.fileName) onChooseFile();
                  }}
                />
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
              {form.kind === "url" ? (
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    {t("playlist.edit.url")}
                  </Text>
                  <TextInput
                    accessibilityLabel={t("playlist.edit.url")}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    editable={!busy}
                    style={styles.input}
                    value={form.url}
                    onChangeText={(url) => onUpdate({ url })}
                    placeholder="https://example.com/channels.m3u"
                    placeholderTextColor={colors.muted}
                  />
                </View>
              ) : (
                // 只有在确有需要时，才说明编码和大小限制，
                // 文件会使这些链接无法解析；到时通过错误提示说明。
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
                  <Text style={styles.heading} numberOfLines={1}>
                    {form.fileName || t("playlist.import.chooseFile")}
                  </Text>
                  <Text style={styles.muted}>
                    {form.fileName
                      ? t("playlist.import.replaceFileHint")
                      : "M3U / TXT"}
                  </Text>
                </Pressable>
              )}
            </ScrollView>
            <SourceEditActions
              label={t(busy ? "common.stop" : "playlist.import.preview")}
              disabled={!busy && !canPreview}
              onSubmit={() => {
                Keyboard.dismiss();
                if (busy) onStop();
                else onPreview();
              }}
              onCancel={busy ? undefined : back}
            >
              {error && !busy ? (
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
  methods: { gap: 8 },
  fileBox: {
    minHeight: 88,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 16,
  },
}));
