import {
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  TVFocusGuideView,
  View,
} from "react-native";
import {
  TvButton,
  TvLayoutContext,
  TvNotice,
  TvTextScaleContext,
} from "./TvUi";
import { createTvStyles } from "./tvTheme";
import { TvSourceActions } from "./TvSourceActions";
import { TvSourceField, type FieldHandle } from "./TvSourceField";
import { resolveTvFormRestoreFocus } from "./tvSourceFormFlow";
import { useTvSourceFocus } from "./useTvSourceFocus";
import type { TvConfirmation } from "./useTvConfirmation";
import type { TvSourcePageHandle } from "./useTvSourceEdit";

interface Props {
  add?: boolean;
  name: string;
  url: string;
  file?: string;
  enabled: boolean;
  setName: (value: string) => void;
  setUrl: (value: string) => void;
  setEnabled: (value: boolean) => void;
  canSave: boolean;
  onRemove?: () => void;
  save: () => void;
  cancel: () => void;
  backCancel?: () => void;
  stop?: () => void;
  error: string;
  progress: string;
  confirm: TvConfirmation;
}
export const TvSourceForm = forwardRef<TvSourcePageHandle, Props>(
  function TvSourceForm(props, ref) {
    const { add, confirm, progress, stop, canSave } = props;
    const styles = useStyles();
    const scale = useContext(TvTextScaleContext);
    const { compact } = useContext(TvLayoutContext);
    const name = useRef<FieldHandle>(null);
    const url = useRef<FieldHandle>(null);
    const blocked = !!progress || confirm.open;
    const focus = useTvSourceFocus(add ? "url" : "name", canSave);
    const { request } = focus;
    const previous = useRef<{ focus: string; fromConfirm: boolean } | null>(
      null,
    );
    const lastError = useRef(props.error);
    useEffect(() => {
      if (blocked) {
        previous.current ??= { focus: focus.focus, fromConfirm: confirm.open };
        if (confirm.open) previous.current.fromConfirm = true;
        if (stop && !confirm.open && focus.focus !== "cancel")
          request("cancel");
      } else if (previous.current) {
        const saved = previous.current;
        previous.current = null;
        request(
          resolveTvFormRestoreFocus({
            previous: saved.focus,
            origin: focus.origin.key,
            fromConfirm: saved.fromConfirm,
            hasError: !!props.error,
            hasUrlField: props.file === undefined,
            canSave,
          }),
        );
      }
    }, [
      blocked,
      stop,
      confirm.open,
      request,
      focus.focus,
      focus.origin.key,
      props.error,
      props.file,
      canSave,
    ]);
    useEffect(() => {
      const prevError = lastError.current;
      lastError.current = props.error;
      if (
        !blocked &&
        props.error &&
        props.error !== prevError &&
        focus.focus === "save"
      ) {
        request(props.file === undefined ? "url" : focus.origin.key);
      }
    }, [
      blocked,
      props.error,
      props.file,
      focus.focus,
      focus.origin.key,
      request,
    ]);
    useImperativeHandle(ref, () => ({
      back() {
        if (confirm.back() || name.current?.back() || url.current?.back())
          return true;
        if (progress) {
          stop?.();
          return true;
        }
        (props.backCancel ?? props.cancel)();
        return true;
      },
    }));
    const shortcuts = {
      disabled: blocked,
      nextFocusRight: focus.actionTag,
      nextFocusForward: focus.actionTag,
    };
    return (
      <View style={styles.scrim}>
        <TVFocusGuideView
          testID="tv-source-options"
          trapFocusLeft={!confirm.open}
          trapFocusRight={!confirm.open}
          trapFocusDown={!confirm.open}
          trapFocusUp={!confirm.open}
          focusable={!confirm.open}
          style={[
            styles.drawer,
            {
              paddingHorizontal: compact ? 16 : 24,
              paddingTop: compact ? 12 : 24,
            },
          ]}
        >
          <Text
            accessibilityRole="header"
            style={[styles.title, { fontSize: (compact ? 21 : 25) * scale }]}
          >
            {add ? "添加来源" : "来源设置"}
          </Text>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={{
              gap: compact ? 8 : 16,
              paddingVertical: compact ? 12 : 20,
            }}
            keyboardShouldPersistTaps="handled"
          >
            <TvSourceField
              ref={name}
              label="来源名称"
              placeholder={add ? "可选" : "输入名称"}
              value={props.name}
              onChange={props.setName}
              {...focus.bind("name")}
              {...shortcuts}
            />
            {props.file !== undefined ? (
              <Text
                numberOfLines={2}
                style={[styles.subtitle, { fontSize: 15 * scale }]}
              >
                {props.file}
              </Text>
            ) : (
              <TvSourceField
                ref={url}
                label="订阅地址"
                placeholder="https://"
                url
                value={props.url}
                onChange={props.setUrl}
                {...focus.bind("url")}
                {...shortcuts}
              />
            )}
            <TvButton
              {...focus.bind("enabled")}
              {...shortcuts}
              title="启用来源"
              accessibilityLabel={
                props.enabled ? "启用来源，已开启" : "启用来源，已关闭"
              }
              nextFocusDown={focus.actionTag}
              trailing={(_color, focused) => (
                <View
                  style={[
                    styles.track,
                    props.enabled && styles.trackOn,
                    focused &&
                      (props.enabled
                        ? styles.trackFocused
                        : styles.trackOffFocused),
                  ]}
                >
                  <View
                    style={[
                      styles.thumb,
                      props.enabled && styles.thumbOn,
                      focused &&
                        (props.enabled
                          ? styles.thumbFocused
                          : styles.thumbOffFocused),
                    ]}
                  />
                </View>
              )}
              onPress={() => props.setEnabled(!props.enabled)}
            />
          </ScrollView>
          {blocked && progress ? (
            <View
              focusable={!stop}
              hasTVPreferredFocus={!stop && !confirm.open}
            >
              <TvNotice>{progress}</TvNotice>
            </View>
          ) : props.error ? (
            <TvNotice error>{props.error}</TvNotice>
          ) : null}
          <TvSourceActions
            focus={focus}
            canSave={canSave}
            disabled={confirm.open || (!!progress && !stop)}
            stopping={!!stop}
            remove={props.onRemove}
            cancel={stop ?? props.cancel}
            save={props.save}
          />
        </TVFocusGuideView>
        {confirm.dialog}
      </View>
    );
  },
);
const useStyles = createTvStyles(({ tvColors }) => ({
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#040a12a8",
    alignItems: "flex-end",
  },
  drawer: {
    flex: 1,
    width: "56%",
    minWidth: 420,
    maxWidth: "100%",
    backgroundColor: tvColors.sidebar,
  },
  title: { color: tvColors.text, fontWeight: "600" },
  subtitle: { color: tvColors.secondary },
  scroll: { flex: 1, minHeight: 0 },
  track: {
    backgroundColor: tvColors.border,
    borderRadius: 12,
    width: 42,
    height: 24,
    padding: 3,
    alignItems: "flex-start",
  },
  trackOn: { backgroundColor: tvColors.accent, alignItems: "flex-end" },
  trackFocused: { backgroundColor: tvColors.focusSecondary },
  trackOffFocused: {
    backgroundColor: "transparent",
    borderWidth: 2,
    borderColor: tvColors.ink,
    padding: 1,
  },
  thumb: {
    height: 18,
    width: 18,
    borderRadius: 10,
    backgroundColor: tvColors.text,
  },
  thumbOn: { backgroundColor: tvColors.background },
  thumbFocused: { backgroundColor: tvColors.focus },
  thumbOffFocused: { backgroundColor: tvColors.ink },
}));
