import {
  forwardRef,
  useContext,
  useImperativeHandle,
  useLayoutEffect,
  useReducer,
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
import { TvQrTransfer } from "./TvQrTransfer";
import type { TvTransferPayload } from "./tvTransferNative";
import { TvSourceField, type FieldHandle } from "./TvSourceField";
import { resolveTvFormRestoreFocus } from "./tvSourceFormFlow";
import { useButtonTag, useTvSourceFocus } from "./useTvSourceFocus";
import type { TvConfirmation } from "./useTvConfirmation";
import type { TvSourcePageHandle } from "./useTvSourceEdit";

interface Props {
  onTransfer?: (payload: TvTransferPayload) => Promise<void>;
  name: string;
  url: string;
  file?: string;
  enabled: boolean;
  setName: (value: string) => void;
  setUrl: (value: string) => void;
  setEnabled: (value: boolean) => void;
  canSave: boolean;
  onRemove?: () => void;
  confirmSave?: () => Promise<boolean>;
  save: () => void;
  cancel: () => void;
  stop?: () => void;
  error: string;
  urlError: boolean;
  progress: string;
  confirming?: boolean;
  confirm: TvConfirmation;
}
export const TvSourceForm = forwardRef<TvSourcePageHandle, Props>(
  function TvSourceForm(props, ref) {
    const { onTransfer, confirm, progress, stop, canSave } = props;
    const add = !!onTransfer;
    const styles = useStyles();
    const scale = useContext(TvTextScaleContext);
    const { compact, short } = useContext(TvLayoutContext);
    const name = useRef<FieldHandle>(null);
    const url = useRef<FieldHandle>(null);
    const urlButton = useButtonTag();
    // 手机来源确认后可能紧接着请求局域网权限，期间不把焦点交还表单。
    const confirming = confirm.open || !!props.confirming;
    const blocked = !!progress || confirming;
    const focus = useTvSourceFocus(add ? "url" : "name", canSave);
    const { request } = focus;
    const previous = useRef<{ focus: string; fromConfirm: boolean } | null>(
      null,
    );
    // 地址校验可能同步失败，连续两次提交时进度和错误文案都可能不变。
    const [saveAttempt, recordSave] = useReducer(
      (attempt: number) => attempt + 1,
      0,
    );
    const handledAttempt = useRef(0);
    const submit = async () => {
      if (props.confirmSave && !(await props.confirmSave())) return;
      // 只记录实际提交，取消停用时仍回到原来的表单项。
      recordSave();
      props.save();
    };
    useLayoutEffect(() => {
      const submitted = saveAttempt !== handledAttempt.current;
      handledAttempt.current = saveAttempt;
      if (blocked) {
        previous.current ??= { focus: focus.focus, fromConfirm: confirming };
        // 提交后还可能弹出隐藏全部频道的确认，不能覆盖本次保存的错误定位。
        if (submitted) previous.current.fromConfirm = false;
        if (stop && !confirming && focus.focus !== "stop") request("stop");
        return;
      }
      const target = resolveTvFormRestoreFocus({
        previous: previous.current?.focus,
        fromConfirm: previous.current?.fromConfirm,
        origin: focus.origin.key,
        submitted,
        hasError: !!props.error,
        urlError: props.urlError,
      });
      previous.current = null;
      if (target) request(target);
    }, [
      blocked,
      stop,
      confirming,
      request,
      focus.focus,
      focus.origin.key,
      props.error,
      props.urlError,
      saveAttempt,
    ]);
    useImperativeHandle(ref, () => ({
      back() {
        if (confirm.back() || name.current?.back() || url.current?.back())
          return true;
        if (progress) {
          stop?.();
          return true;
        }
        props.cancel();
        return true;
      },
    }));
    const shortcuts = {
      inlineLabel: add && short,
      disabled: blocked,
      nextFocusRight: focus.actionTag,
      nextFocusForward: focus.actionTag,
    };
    const sectionTitle = [
      styles.sectionTitle,
      { fontSize: (compact ? 16 : 18) * scale },
    ];
    const gap = short ? 8 : compact ? 12 : 20;
    const inset = short ? 8 : compact ? 12 : 16;
    const nameField = (
      <TvSourceField
        ref={name}
        label="来源名称"
        placeholder={add ? "选填" : "输入名称"}
        value={props.name}
        onChange={props.setName}
        {...focus.bind("name")}
        {...shortcuts}
      />
    );
    return (
      <View style={styles.scrim}>
        <TVFocusGuideView
          testID="tv-source-options"
          trapFocusLeft={!confirming}
          trapFocusRight={!confirming}
          trapFocusDown={!confirming}
          trapFocusUp={!confirming}
          focusable={!confirming}
          style={[
            styles.drawer,
            add && styles.addSheet,
            {
              paddingHorizontal: compact ? 16 : 24,
              paddingTop: compact ? 12 : 20,
            },
          ]}
        >
          <Text
            accessibilityRole="header"
            style={[styles.title, { fontSize: (compact ? 20 : 24) * scale }]}
          >
            {add ? "添加来源" : "来源设置"}
          </Text>
          <View
            style={[
              styles.body,
              add && {
                alignItems: "center",
                gap: compact ? 16 : 24,
                paddingVertical: gap,
              },
            ]}
          >
            {onTransfer && (
              <View style={[styles.scan, { paddingVertical: inset, gap: 8 }]}>
                <Text style={sectionTitle}>手机扫码</Text>
                <TvQrTransfer
                  onReceive={(payload) => {
                    // 手机提交可以发生在输入法打开时，先结束编辑再把焦点交给确认框。
                    name.current?.back();
                    url.current?.back();
                    return onTransfer(payload);
                  }}
                  focus={focus}
                  nextFocusRight={urlButton.tag}
                  blocked={blocked}
                  busy={!!progress}
                />
              </View>
            )}
            <ScrollView
              style={[styles.scroll, add && styles.column]}
              contentContainerStyle={[
                add && styles.fields,
                { gap: compact ? 8 : 16, paddingVertical: add ? inset : gap },
              ]}
              keyboardShouldPersistTaps="handled"
            >
              {add && <Text style={sectionTitle}>手动输入</Text>}
              {!add && nameField}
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
                  buttonRef={urlButton.ref}
                  label="订阅地址"
                  placeholder="https://"
                  url
                  value={props.url}
                  onChange={props.setUrl}
                  {...focus.bind("url")}
                  {...shortcuts}
                />
              )}
              {add && nameField}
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
          </View>
          {blocked && progress ? (
            <View focusable={!stop} hasTVPreferredFocus={!stop && !confirming}>
              <TvNotice>{progress}</TvNotice>
            </View>
          ) : props.error ? (
            <TvNotice error>{props.error}</TvNotice>
          ) : null}
          <TvSourceActions
            focus={focus}
            canSave={canSave}
            disabled={confirming || (!!progress && !stop)}
            stopping={!!stop}
            remove={props.onRemove}
            cancel={stop ?? props.cancel}
            save={() => void submit()}
          >
            {add && !blocked && (
              <Text style={[styles.subtitle, { fontSize: 14 * scale }]}>
                返回键 · 退出添加
              </Text>
            )}
          </TvSourceActions>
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
  addSheet: { width: "100%", minWidth: 0 },
  column: { height: "100%", maxHeight: 384 },
  body: { flex: 1, minHeight: 0, flexDirection: "row" },
  scan: {
    width: "40%",
    maxWidth: 344,
    height: "100%",
    maxHeight: 384,
    paddingHorizontal: 12,
    alignItems: "center",
    backgroundColor: tvColors.panel,
    borderRadius: 14,
  },
  fields: { flexGrow: 1, justifyContent: "space-between" },
  title: { color: tvColors.text, fontWeight: "600" },
  sectionTitle: { color: tvColors.text, fontWeight: "500" },
  subtitle: { color: tvColors.secondary },
  scroll: { flex: 1, minHeight: 0, minWidth: 0 },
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
