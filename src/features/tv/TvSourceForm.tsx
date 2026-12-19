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
import { TvIcon } from "./TvIcon";
import { TvSourceActions } from "./TvSourceActions";
import { TvSourceField, type FieldHandle } from "./TvSourceField";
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
  canDetect?: boolean;
  onDetect?: () => void;
  onRemove?: () => void;
  save: () => void;
  cancel: () => void;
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
    const previous = useRef<string | null>(null);
    useEffect(() => {
      if (blocked) {
        previous.current ??= focus.focus;
        if (stop && !confirm.open && focus.focus !== "cancel")
          request("cancel");
      } else if (previous.current) {
        const target = previous.current;
        previous.current = null;
        request(target === "save" && !canSave ? "cancel" : target);
      }
    }, [blocked, stop, confirm.open, request, focus.focus, canSave]);
    useImperativeHandle(ref, () => ({
      back() {
        if (confirm.back() || name.current?.back() || url.current?.back())
          return true;
        if (progress) {
          stop?.();
          return true;
        }
        if (!focus.restore()) props.cancel();
        return true;
      },
    }));
    const shortcuts = {
      disabled: blocked,
      nextFocusRight: focus.actionTag,
      nextFocusForward: focus.actionTag,
    };
    const detect = !!props.onDetect && !!props.canDetect;
    return (
      <View style={styles.scrim}>
        <TVFocusGuideView
          testID="tv-source-options"
          trapFocusLeft
          trapFocusRight
          trapFocusDown
          trapFocusUp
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
              nextFocusDown={detect ? undefined : focus.actionTag}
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
            {props.onDetect && (
              <TvButton
                {...focus.bind("detect")}
                {...shortcuts}
                title="检测现有线路"
                trailing={(color) => (
                  <TvIcon name="chevron" color={color} size={16} />
                )}
                disabled={blocked || !detect}
                nextFocusDown={focus.actionTag}
                onPress={props.onDetect}
              />
            )}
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
