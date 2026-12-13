import { currentToast, showToast, ToastHost } from "../../components/Toast";
import { useEffect, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  View,
  Text,
  Pressable,
  ActivityIndicator,
  ScrollView,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackBar, Button, ErrorNotice } from "../../components/ui";
import type { Source } from "../../domain/types";
import { t } from "../../i18n/core";
import { sizes, useTheme } from "../../theme";
import { confirm } from "../common/confirm";
import { BottomSheet } from "../common/BottomSheet";
import { ScreenModal } from "../common/ScreenModal";
import { RefreshIcon } from "../player/playerIcons";
import { ChannelSelection } from "./ChannelSelection";
import type { EditorProps } from "./EditSourceModal";
import { useSourceEdit } from "./useSourceEdit";
import type { PlaylistChanges } from "./sourceSelectionDraft";

export function SourceChannelsScreen({
  setChannels,
  ...props
}: EditorProps & { setChannels: (row: Source) => void }) {
  const [summary, setSummary] = useState<PlaylistChanges>();
  const [added, setAdded] = useState<ReadonlySet<string>>();
  const { styles } = useTheme();
  const dismiss = () => setSummary(undefined);
  const saved = (row: Source, changes?: PlaylistChanges) => {
    if (!changes) {
      if (!currentToast()) showToast(t("source.selectionSaved"));
      props.close();
      return;
    }
    setChannels(row);
    setAdded(undefined);
    if (!changes.added.size && !changes.removed) {
      if (!currentToast()) showToast(t("source.sameChannels"));
      return;
    }
    setSummary(changes);
  };
  return (
    <ScreenModal
      visible
      animationType="slide"
      onRequestClose={() => props.requestCloseRef.current()}
      testID="source-channels-modal"
    >
      <Content
        key={props.source.id + ":" + props.source.revision}
        {...props}
        onSaved={saved}
        added={added}
        showAll={() => setAdded(undefined)}
      />
      <BottomSheet visible={!!summary} close={dismiss}>
        {summary && (
          <ScrollView contentContainerStyle={styles.content}>
            <Text accessibilityRole="header" style={styles.heading}>
              {t("source.updatedPlaylist")}
            </Text>
            <Text style={styles.muted}>
              {props.source.name} · {t("source.keptSelection")}
            </Text>
            <Text style={styles.body}>
              {t("source.playlistDelta", {
                added: summary.added.size,
                removed: summary.removed,
              })}
            </Text>
            <Text style={styles.body}>
              {t("playlist.import.channelCount", { count: summary.before })} →{" "}
              {t("playlist.import.channelCount", { count: summary.after })}
            </Text>
            <View style={styles.row}>
              <Button
                style={{ flex: 1 }}
                secondary={summary.added.size > 0}
                label={t("common.done")}
                onPress={dismiss}
              />
              {summary.added.size > 0 && (
                <Button
                  style={{ flex: 1 }}
                  label={t("source.viewAdded")}
                  onPress={() => {
                    setAdded(summary.added);
                    dismiss();
                  }}
                />
              )}
            </View>
          </ScrollView>
        )}
      </BottomSheet>
      <ToastHost announce={false} />
    </ScreenModal>
  );
}

function Content(
  props: EditorProps & {
    onSaved: (row: Source, changes?: PlaylistChanges) => void;
    added?: ReadonlySet<string>;
    showAll: () => void;
  },
) {
  const { source, requestCloseRef, deps } = props;
  const { styles, colors } = useTheme();
  const edit = useSourceEdit(props);
  const [asking, setAsking] = useState(false);
  const reading = !!edit.phase && !edit.committing;
  const back = () => {
    Keyboard.dismiss();
    if (edit.committing || asking) return;
    if (reading) edit.stopTask();
    else edit.cancel();
  };
  useEffect(() => {
    requestCloseRef.current = back;
  });
  const save = async () => {
    Keyboard.dismiss();
    if (edit.busy || !edit.canSave || asking) return;
    const hidesCurrent =
      deps.playing?.sourceId === source.id &&
      edit.channels.some(
        (row) =>
          edit.hiddenGroupKeys.has(row.groupKey) &&
          row.variants.some(
            (route) => route.identityKey === deps.playing?.identityKey,
          ),
      );
    if (!edit.selectedCount || hidesCurrent) {
      setAsking(true);
      try {
        if (
          !(await confirm(
            t("playlist.edit.channels"),
            t(
              !edit.selectedCount
                ? "source.confirmHideAll"
                : "source.hidePlaying",
            ),
            t("common.save"),
          ))
        )
          return;
      } finally {
        setAsking(false);
      }
    }
    edit.save();
  };
  const canUpdate = !edit.dirty && edit.canRefresh && !asking;
  const { width, fontScale } = useWindowDimensions();
  const compactRefresh = !reading && width / Math.max(fontScale, 1) < 360;
  const actionLabel = t(reading ? "common.stop" : "source.refresh");
  return (
    <SafeAreaView style={styles.screen}>
      <View style={[styles.row, { gap: 4, flexWrap: "wrap" }]}>
        <View style={{ flex: 1 }}>
          <BackBar title={t("playlist.edit.channels")} onBack={back} />
        </View>
        {source.kind === "url" && (
          <Pressable
            testID="source-refresh"
            accessibilityLabel={actionLabel}
            accessibilityRole="button"
            disabled={!reading && !canUpdate}
            onPress={() => {
              Keyboard.dismiss();
              if (reading) edit.stopTask();
              else edit.refresh();
            }}
            style={({ pressed }) => [
              styles.row,
              {
                minHeight: sizes.touch,
                minWidth: sizes.touch,
                marginRight: compactRefresh ? 8 : 20,
                justifyContent: "center",
                paddingTop: 8,
                gap: 4,
                opacity: pressed || (!reading && !canUpdate) ? 0.45 : 1,
              },
            ]}
          >
            {!reading && (
              <RefreshIcon
                size={compactRefresh ? 22 : 16}
                color={colors.accent}
              />
            )}
            {!compactRefresh && (
              <Text
                style={[styles.muted, { color: colors.accent, flexShrink: 1 }]}
              >
                {actionLabel}
              </Text>
            )}
          </Pressable>
        )}
      </View>
      <View style={{ paddingHorizontal: 20 }}>
        <ErrorNotice
          message={edit.channelsError || edit.error || props.operationError}
          onDismiss={
            edit.channelsError
              ? undefined
              : edit.error
                ? edit.dismissError
                : props.dismissOperationError
          }
        />
        {edit.channelsError && edit.channelsRetryable && (
          <Button label={t("library.retry")} onPress={edit.reloadChannels} />
        )}
        {edit.channelsLoading && <ActivityIndicator color={colors.accent} />}
        {!!edit.statusMessage && (
          <Text accessibilityLiveRegion="polite" style={styles.muted}>
            {edit.statusMessage}
          </Text>
        )}
      </View>
      {!edit.channelsLoading && !edit.channelsError && (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <ChannelSelection
            edit={edit}
            changed={edit.dirty && !asking}
            finish={() => void save()}
            cancel={back}
            added={props.added}
            showAll={props.showAll}
          />
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}
