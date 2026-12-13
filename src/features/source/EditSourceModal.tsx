import { currentToast, showToast } from "../../components/Toast";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import {
  Keyboard,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { ErrorNotice } from "../../components/ui";
import type { Repository } from "../../data/repository";
import type { Source } from "../../domain/types";
import { t } from "../../i18n/core";
import { useTheme } from "../../theme";
import { BottomSheet } from "../common/BottomSheet";
import { SettingIcon } from "../settings/SettingIcon";
import { SettingRow, SettingSection, Chevron } from "../settings/SettingRows";
import { useSourceEditKeyboard } from "./useSourceEditKeyboard";
import { SourceEditActions } from "./SourceEditActions";
import { SourceChannelsScreen } from "./SourceChannelsScreen";
import { useSourceEdit, type SourceEditDeps } from "./useSourceEdit";

export interface EditorProps {
  repo: Repository;
  changed: () => void;
  deps: SourceEditDeps;
  source: Source;
  close: () => void;
  requestCloseRef: MutableRefObject<() => void>;
  operationError: string;
  dismissOperationError: () => void;
}

export function EditSourceModal({
  source,
  channels,
  setChannels,
  close,
  onRemove,
  ...shared
}: Omit<EditorProps, "source" | "requestCloseRef"> & {
  source: Source | null;
  channels: Source | null;
  setChannels: (row: Source | null) => void;
  onRemove: (source: Source) => Promise<boolean>;
}) {
  const requestCloseRef = useRef(close);
  const requestClose = useCallback(() => requestCloseRef.current(), []);
  return (
    <>
      <BottomSheet
        visible={!!source}
        close={requestClose}
        testID="source-edit-modal"
      >
        {source && (
          <Details
            {...shared}
            source={source}
            close={close}
            requestCloseRef={requestCloseRef}
            onRemove={onRemove}
            key={source.id}
          />
        )}
      </BottomSheet>
      {channels && (
        <SourceChannelsScreen
          {...shared}
          source={channels}
          close={() => setChannels(null)}
          setChannels={setChannels}
          requestCloseRef={requestCloseRef}
        />
      )}
    </>
  );
}
function Details(
  props: EditorProps & { onRemove: (source: Source) => Promise<boolean> },
) {
  const { source, close, requestCloseRef } = props;
  const { styles, colors } = useTheme();
  const edit = useSourceEdit({
    ...props,
    detailsOnly: true,
    onSaved: () => {
      if (!currentToast()) showToast(t("source.saved"));
      close();
    },
  });
  const [removing, setRemoving] = useState(false);
  const { keyboardVisible, nameField, urlField, reveal, scrollProps } =
    useSourceEditKeyboard();
  const locked = removing || edit.busy;
  const task = !!edit.phase && !edit.committing;
  const canSubmit = edit.needsLinkUpdate
    ? edit.canRefresh && !!edit.url.trim()
    : edit.canSave;
  const back = () => {
    if (removing || edit.committing) return;
    Keyboard.dismiss();
    if (task) edit.stopTask();
    else edit.cancel();
  };
  useEffect(() => {
    requestCloseRef.current = back;
  });
  const submit = () => {
    Keyboard.dismiss();
    if (task) edit.stopTask();
    else if (!locked && edit.dirty && canSubmit) edit.save();
  };
  const remove = async () => {
    if (locked || edit.dirty) return;
    Keyboard.dismiss();
    setRemoving(true);
    try {
      if (await props.onRemove(source)) {
        if (!currentToast()) showToast(t("source.deleted"));
        close();
      }
    } finally {
      setRemoving(false);
    }
  };
  const notice = edit.error || props.operationError;
  return (
    <>
      <ScrollView
        {...scrollProps}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: keyboardVisible ? 16 : 0 },
        ]}
      >
        <Text accessibilityRole="header" style={styles.heading}>
          {t("source.settings")}
        </Text>
        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>{t("playlist.edit.sourceName")}</Text>
          <TextInput
            accessibilityLabel={t("playlist.edit.sourceName")}
            testID="source-edit-name"
            ref={nameField}
            onFocus={reveal}
            style={styles.input}
            value={edit.name}
            maxLength={100}
            editable={!locked}
            onChangeText={edit.setName}
            returnKeyType={source.kind === "url" ? "next" : "done"}
            submitBehavior={source.kind === "url" ? "submit" : "blurAndSubmit"}
            onSubmitEditing={() => urlField.current?.focus()}
          />
          {!edit.name.trim() && (
            <Text style={[styles.caption, { color: colors.bad }]}>
              {t("playlist.edit.missingName")}
            </Text>
          )}
        </View>
        {source.kind === "url" ? (
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{t("playlist.edit.url")}</Text>
            <TextInput
              accessibilityLabel={t("playlist.edit.url")}
              testID="source-edit-url"
              ref={urlField}
              onFocus={reveal}
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              editable={!locked}
              value={edit.url}
              onChangeText={edit.setUrl}
              returnKeyType="done"
              onSubmitEditing={() => {
                if (canSubmit && !locked) submit();
              }}
            />
            {!edit.url.trim() && (
              <Text style={[styles.caption, { color: colors.bad }]}>
                {t("playlist.edit.missingUrl")}
              </Text>
            )}
          </View>
        ) : (
          <SettingSection>
            <SettingRow
              title={t("playlist.edit.file")}
              caption={edit.fileName}
              value={t("playlist.import.replaceFileHint")}
              trailing={<Chevron />}
              dimmed={locked}
              onPress={!locked ? edit.chooseFile : undefined}
            />
          </SettingSection>
        )}

        {!keyboardVisible && (
          <Pressable
            accessibilityRole="button"
            testID="source-delete"
            disabled={locked || edit.dirty}
            onPress={() => void remove()}
            style={({ pressed }) => [
              styles.row,
              {
                minHeight: 44,
                justifyContent: "center",
                opacity: locked || edit.dirty || pressed ? 0.5 : 1,
              },
            ]}
          >
            <SettingIcon name="clear" color={colors.bad} />
            <Text style={[styles.muted, { color: colors.bad }]}>
              {t("playlist.edit.deleteSource")}
            </Text>
          </Pressable>
        )}
      </ScrollView>
      <SourceEditActions
        label={t(
          edit.committing
            ? "playlist.edit.saving"
            : task
              ? "common.stop"
              : "common.save",
        )}
        onSubmit={submit}
        onCancel={locked ? undefined : back}
        disabled={!task && (locked || !edit.dirty || !canSubmit)}
      >
        {!!notice && !edit.busy ? (
          <ErrorNotice
            message={notice}
            onDismiss={
              edit.error ? edit.dismissError : props.dismissOperationError
            }
          />
        ) : (
          !!edit.statusMessage &&
          !edit.committing && (
            <Text accessibilityLiveRegion="polite" style={styles.muted}>
              {edit.statusMessage}
            </Text>
          )
        )}
      </SourceEditActions>
    </>
  );
}
