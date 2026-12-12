import { createThemedStyles, useTheme } from "../../theme";
import { t } from "../../i18n/core";
import React, { useMemo } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenModal } from "../common/ScreenModal";
import { BackBar, Button, Notice } from "../../components/ui";

import type { SourceFormState } from "./form";
import { ImportPreviewBody } from "./ImportPreview";
import { sourceDraftChannels } from "./sourceChannelSelection";

interface Props {
  form: SourceFormState | null;
  busy: boolean;
  error: string;
  onUpdate: (patch: Partial<SourceFormState>) => void;
  /** 预览中的“自动补全语言”开关。 */
  onFillLanguages: (on: boolean) => void;
  onChooseFile: () => void;
  onPreview: () => void;
  onSave: () => void;
  /** 逐级返回：预览 → 编辑；编辑 → 离开，未保存时先确认。 */
  onBack: () => void;
  /** 原生弹层关闭完成后，才能关闭承载它的管理页。 */
  onDismiss: () => void;
}

/** 添加或刷新节目单的表单：输入 → 预览 → 明确保存。 */
export function SourceFormModal({
  form,
  busy,
  error,
  onUpdate,
  onFillLanguages,
  onChooseFile,
  onPreview,
  onSave,
  onBack,
  onDismiss,
}: Props) {
  const { styles, colors } = useTheme();
  const formStyles = useFormStyles();
  const preview = form?.preview;
  const canPreview =
    form?.kind === "url" ? Boolean(form.url.trim()) : Boolean(form?.fileName);
  const previewSourceId = form?.refresh?.sourceId ?? "preview";
  const previewChannels = useMemo(
    () =>
      preview ? sourceDraftChannels(previewSourceId, preview.channels) : [],
    [previewSourceId, preview],
  );
  return (
    <ScreenModal
      visible={!!form}
      animationType="slide"
      onRequestClose={onBack}
      onDismiss={onDismiss}
    >
      <SafeAreaView style={styles.screen}>
        {/* 预览返回编辑，编辑则离开表单。 */}
        {form && (
          <BackBar
            title={
              form.preview
                ? t("playlist.import.channelCount", {
                    count: previewChannels.length,
                  })
                : form.refresh
                  ? t("source.refresh")
                  : t("library.addPlaylist")
            }
            onBack={onBack}
          />
        )}
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          {form?.preview ? (
            // 使用独立布局：完整频道列表按需渲染并滚动，而
            // 嵌套在表单 ScrollView 中的列表无法做到这一点。
            <ImportPreviewBody
              preview={form.preview}
              channels={previewChannels}
              header={error ? <Notice title={error} error /> : null}
              busy={busy}
              fillLanguages={form.fillLanguages}
              onFillLanguages={onFillLanguages}
              onSave={onSave}
              onBack={() => onUpdate({ preview: null })}
            />
          ) : (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.content}
            >
              {form && (
                <>
                  {error && <Notice title={error} error />}
                  <>
                    {!form.refresh && (
                      <View
                        style={[styles.row, formStyles.methods]}
                        accessibilityRole="tablist"
                      >
                        <Button
                          style={
                            form.kind === "url"
                              ? formStyles.selectedMethod
                              : formStyles.method
                          }
                          secondary
                          accessibilityRole="tab"
                          selected={form.kind === "url"}
                          label={t("playlist.edit.link")}
                          disabled={busy}
                          onPress={() => onUpdate({ kind: "url" })}
                        />
                        <Button
                          style={
                            form.kind === "file"
                              ? formStyles.selectedMethod
                              : formStyles.method
                          }
                          secondary
                          accessibilityRole="tab"
                          selected={form.kind === "file"}
                          label={t("playlist.edit.file")}
                          disabled={busy}
                          // 直接打开文件选择器；下方的方框用于
                          // 仅用于更换已经选择的文件。
                          onPress={() => {
                            onUpdate({ kind: "file" });
                            if (!form.fileName) onChooseFile();
                          }}
                        />
                      </View>
                    )}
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
                          editable={!busy && !form.refresh}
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
                          pressed && { opacity: 0.7 },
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
                    <View style={styles.fieldGroup}>
                      <Text style={styles.fieldLabel}>
                        {t("playlist.import.optionalName")}
                      </Text>
                      <TextInput
                        accessibilityLabel={t("playlist.import.optionalName")}
                        editable={!busy && !form.refresh}
                        style={styles.input}
                        value={form.name}
                        maxLength={100}
                        onChangeText={(name) => onUpdate({ name })}
                      />
                    </View>
                    <Button
                      label={
                        busy
                          ? t("playlist.edit.reading")
                          : t("playlist.import.preview")
                      }
                      disabled={busy || !canPreview}
                      onPress={onPreview}
                    />
                  </>
                </>
              )}
            </ScrollView>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ScreenModal>
  );
}

const useFormStyles = createThemedStyles(({ colors }) => ({
  methods: { gap: 8 },
  method: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  selectedMethod: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSoft,
  },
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
