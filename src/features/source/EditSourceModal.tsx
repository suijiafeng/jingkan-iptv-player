import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type MutableRefObject,
} from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackBar, Button, ErrorNotice } from "../../components/ui";
import type { Repository } from "../../data/repository";
import type { Source } from "../../domain/types";
import { t } from "../../i18n/core";
import { useTheme } from "../../theme";
import { confirm } from "../common/confirm";
import { ScreenModal } from "../common/ScreenModal";
import { RefreshIcon, ScreenIcon } from "../player/playerIcons";
import { SettingIcon } from "../settings/SettingIcon";
import { SettingRow, SettingSection, Chevron } from "../settings/SettingRows";
import { ChannelSelection } from "./ChannelSelection";
import { sourceDate } from "./SourceCard";
import { SourceEditActions } from "./SourceEditActions";
import { sameSourceChannelSelection } from "./sourceChannelSelection";
import { useSourceEdit, type SourceEditDeps } from "./useSourceEdit";

interface Props {
  source: Source | null;
  repo: Repository;
  close: () => void;
  changed: () => void;
  deps: SourceEditDeps;
  onSaved: (source: Source) => void;
  onRemove: (source: Source) => Promise<boolean>;
  operationError: string;
  dismissOperationError: () => void;
}

export function EditSourceModal(props: Props) {
  const requestCloseRef = useRef(props.close);
  const [saved, setSaved] = useState<Source>();
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(undefined), 2500);
    return () => clearTimeout(timer);
  }, [saved]);
  const handleRequestClose = useCallback(() => {
    requestCloseRef.current();
  }, []);

  return (
    <ScreenModal
      testID="source-edit-modal"
      visible={Boolean(props.source)}
      animationType="slide"
      onRequestClose={handleRequestClose}
    >
      {props.source && (
        <EditSourceScreen
          {...props}
          saved={saved === props.source}
          onSaved={(row) => {
            setSaved(row);
            props.onSaved(row);
          }}
          key={props.source.id + ":" + props.source.revision}
          source={props.source}
          requestCloseRef={requestCloseRef}
        />
      )}
    </ScreenModal>
  );
}

function EditSourceScreen(
  props: Omit<Props, "source"> & {
    source: Source;
    saved: boolean;
    requestCloseRef: MutableRefObject<() => void>;
  },
) {
  const { styles, colors } = useTheme();
  const { source, requestCloseRef } = props;
  const edit = useSourceEdit(props);
  const urlField = useRef<ComponentRef<typeof TextInput>>(null);
  const [snapshot, setSnapshot] = useState<ReadonlySet<string>>();
  const [removing, setRemoving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const locked = removing || confirming || edit.busy;
  const ready = !edit.channelsLoading && !edit.channelsError;
  const changed =
    !!snapshot && !sameSourceChannelSelection(snapshot, edit.hiddenGroupKeys);
  const task = !!edit.phase && !edit.committing;

  const leaveChannels = (discard: boolean) => {
    Keyboard.dismiss();
    if (discard && snapshot) edit.restoreHidden(snapshot);
    setSnapshot(undefined);
  };
  const back = async () => {
    if (removing || confirming || edit.committing) return;
    Keyboard.dismiss();
    if (snapshot) {
      if (changed) {
        setConfirming(true);
        try {
          if (
            !(await confirm(
              t("playlist.edit.discardTitle"),
              t("playlist.edit.discardChanges"),
              t("playlist.edit.discard"),
            ))
          )
            return;
        } finally {
          setConfirming(false);
        }
      }
      leaveChannels(true);
    } else if (task) edit.stopTask();
    else edit.cancel();
  };
  useEffect(() => {
    requestCloseRef.current = () => void back();
  });
  const remove = async () => {
    if (locked || edit.dirty) return;
    Keyboard.dismiss();
    setRemoving(true);
    try {
      if (await props.onRemove(source)) props.close();
    } finally {
      setRemoving(false);
    }
  };
  const submit = () => {
    Keyboard.dismiss();
    if (task) edit.stopTask();
    else if (!locked && edit.dirty) edit.save();
  };
  const canSubmit = edit.needsLinkUpdate
    ? edit.canRefresh && !!edit.url.trim()
    : edit.canSave;
  const notice = edit.error || props.operationError;
  const message = edit.busy
    ? edit.statusMessage
    : notice ||
      (props.saved && !edit.dirty ? t("source.saved") : edit.statusMessage);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={[styles.row, { gap: 0 }]}>
        <View style={{ flex: 1 }}>
          <BackBar
            title={t(snapshot ? "playlist.edit.channels" : "source.settings")}
            onBack={() => void back()}
          />
        </View>
      </View>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {snapshot ? (
          <ChannelSelection
            edit={edit}
            changed={changed}
            finish={() => leaveChannels(false)}
            cancel={() => leaveChannels(true)}
          />
        ) : (
          <>
            <ScrollView
              style={{ flex: 1 }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={styles.content}
            >
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  {t("playlist.edit.sourceName")}
                </Text>
                <TextInput
                  accessibilityLabel={t("playlist.edit.sourceName")}
                  testID="source-edit-name"
                  style={styles.input}
                  value={edit.name}
                  maxLength={100}
                  editable={!locked}
                  onChangeText={edit.setName}
                  returnKeyType={source.kind === "url" ? "next" : "done"}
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
                  <Text style={styles.fieldLabel}>
                    {t("playlist.edit.url")}
                  </Text>
                  <TextInput
                    accessibilityLabel={t("playlist.edit.url")}
                    testID="source-edit-url"
                    ref={urlField}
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
                  {!edit.url.trim() ? (
                    <Text style={[styles.caption, { color: colors.bad }]}>
                      {t("playlist.edit.missingUrl")}
                    </Text>
                  ) : (
                    edit.needsLinkUpdate &&
                    !locked && (
                      <Text style={styles.caption}>
                        {t("source.replaceHint")}
                      </Text>
                    )
                  )}
                </View>
              ) : (
                <SettingSection>
                  <SettingRow
                    title={t("playlist.edit.file")}
                    caption={edit.fileName}
                    trailing={<Chevron />}
                    dimmed={locked || !ready}
                    onPress={!locked && ready ? edit.chooseFile : undefined}
                  />
                </SettingSection>
              )}
              {edit.channelsLoading && (
                <ActivityIndicator color={colors.accent} />
              )}
              {!!edit.channelsError && (
                <ErrorNotice message={edit.channelsError} />
              )}
              {!!edit.channelsError && edit.channelsRetryable && (
                <Button
                  label={t("library.retry")}
                  secondary
                  onPress={edit.reloadChannels}
                />
              )}
              <SettingSection>
                {source.kind === "url" && (
                  <SettingRow
                    title={t("source.refresh")}
                    icon={<RefreshIcon size={20} color={colors.muted} />}
                    value={sourceDate(source.lastSuccessAt)}
                    dimmed={locked || edit.dirty || !edit.canRefresh}
                    onPress={
                      locked || edit.dirty || !edit.canRefresh
                        ? undefined
                        : () => {
                            Keyboard.dismiss();
                            edit.refresh();
                          }
                    }
                  />
                )}
                <SettingRow
                  title={t("playlist.edit.channels")}
                  icon={<ScreenIcon size={20} color={colors.muted} />}
                  value={
                    ready
                      ? t("source.shown", {
                          visible: edit.selectedCount,
                          count: edit.channels.length,
                        })
                      : undefined
                  }
                  trailing={<Chevron />}
                  dimmed={!ready || locked || edit.needsLinkUpdate}
                  onPress={
                    !ready || locked || edit.needsLinkUpdate
                      ? undefined
                      : () => {
                          Keyboard.dismiss();
                          edit.setQuery("");
                          setSnapshot(edit.hiddenGroupKeys);
                        }
                  }
                />
              </SettingSection>
              <SettingSection>
                <SettingRow
                  title={t("playlist.edit.deleteSource")}
                  danger
                  icon={<SettingIcon name="clear" color={colors.bad} />}
                  dimmed={locked || edit.dirty}
                  onPress={
                    locked || edit.dirty ? undefined : () => void remove()
                  }
                />
              </SettingSection>
              {!edit.busy && !!notice && (
                <ErrorNotice
                  message={notice}
                  onDismiss={
                    edit.error ? edit.dismissError : props.dismissOperationError
                  }
                />
              )}
              {!edit.dirty && !edit.busy && !notice && !!message && (
                <Text style={styles.muted} accessibilityLiveRegion="polite">
                  {message}
                </Text>
              )}
            </ScrollView>
            {(edit.dirty || edit.busy) && (
              <SourceEditActions
                label={t(
                  edit.committing
                    ? "playlist.edit.saving"
                    : task
                      ? "playlist.check.stop"
                      : "common.save",
                )}
                onSubmit={submit}
                onCancel={() => void back()}
                cancelDisabled={locked}
                disabled={!task && (locked || !edit.dirty || !canSubmit)}
              >
                {!!message && (!notice || edit.busy) && (
                  <Text style={styles.muted} accessibilityLiveRegion="polite">
                    {message}
                  </Text>
                )}
              </SourceEditActions>
            )}
          </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
