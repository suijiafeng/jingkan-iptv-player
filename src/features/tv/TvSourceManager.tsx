import {
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, Text, View, TVFocusGuideView } from "react-native";
import type { Channel } from "../../domain/types";
import { createTvStyles, useTvTheme } from "./tvTheme";
import {
  TvButton,
  TvNotice,
  TvLayoutContext,
  TvTextScaleContext,
} from "./TvUi";
import { TvSourceActions } from "./TvSourceActions";
import { TvSourceField, type FieldHandle } from "./TvSourceField";
import { TvSourceCategories } from "./TvSourceCategories";
import { TvSourceChannelList } from "./TvSourceChannelList";
import { useTvChannelChoices } from "./useTvChannelChoices";
import { useButtonTag, useTvSourceFocus } from "./useTvSourceFocus";
import {
  useTvSourceEdit,
  type TvSourcePageHandle,
  type TvSourceSession,
} from "./useTvSourceEdit";

export const TvSourceManager = forwardRef<
  TvSourcePageHandle,
  TvSourceSession & { detectOnOpen: boolean }
>(function TvSourceManager(props, ref) {
  const { source, repository } = props;
  const { edit, confirm, mounted } = useTvSourceEdit(props);
  const { tvColors } = useTvTheme();
  const styles = useStyles();
  const scale = useContext(TvTextScaleContext);
  const { compact } = useContext(TvLayoutContext);
  const [projection, setProjection] = useState<Channel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const field = useRef<FieldHandle>(null);
  const search = useButtonTag();
  const detectPending = useRef(props.detectOnOpen);
  // TV 按别名合并显示，每个勾选仍写回该来源的原始分组。
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void repository
      .listChannels({
        sourceId: source.id,
        includeVariants: true,
        includeInactive: true,
        includeHidden: true,
      })
      .then((rows) => {
        if (active) setProjection(rows);
      })
      .catch(() => {
        if (active) setError("线路分组未能读取，请重试。");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [repository, source.id, retry]);

  const model = useTvChannelChoices(source.id, edit, projection);
  const reading = !!edit.phase && !edit.committing;
  const pending = edit.channelsLoading || loading;
  const failure = edit.channelsError || error;
  const disabled = edit.busy || pending || !!failure || confirm.open;
  const canSave = edit.canSave && edit.dirty && !pending && !failure;
  const focus = useTvSourceFocus("first", canSave);
  const { request } = focus;
  const previous = useRef<string | null>("first");
  const showUpdate = source.kind === "url" || reading;
  const selected = model.count;
  const total = model.choices.length;
  const hideAll = total > 0 && !selected;
  const save = async () => {
    if (!canSave) return;
    if (
      hideAll &&
      !(await confirm.ask(
        "隐藏全部频道？",
        "保存后，这个来源的频道将从观看列表中隐藏。",
        "保存",
      ))
    )
      return;
    if (mounted.current) edit.save();
  };
  useEffect(() => {
    if (!disabled && detectPending.current && edit.canDetect) {
      detectPending.current = false;
      edit.detect();
    }
  }, [edit, disabled]);
  useEffect(() => {
    if (confirm.open) {
      previous.current ??= focus.focus;
      return;
    }
    if (reading) {
      if (previous.current !== "update") request("update");
      previous.current = "update";
    } else if (!pending && !edit.committing) {
      if (failure) {
        previous.current = "first";
        request(
          edit.channelsError && !edit.channelsRetryable ? "cancel" : "retry",
        );
      } else if (previous.current) {
        if (
          previous.current === "first" &&
          model.rows.length &&
          !focus.firstRow.tag
        )
          return;
        const old = previous.current;
        previous.current = null;
        if (old === "first" || old === "update")
          request(model.rows.length ? "first" : "search");
        else request(old);
      }
    }
  }, [
    confirm.open,
    reading,
    focus.focus,
    focus.firstRow.tag,
    pending,
    edit.committing,
    failure,
    edit.channelsError,
    edit.channelsRetryable,
    model.rows.length,
    request,
  ]);

  useImperativeHandle(ref, () => ({
    back() {
      if (confirm.back() || field.current?.back() || edit.committing)
        return true;
      if (reading) edit.stopTask();
      else if (pending || failure || !focus.restore()) edit.cancel();
      return true;
    },
  }));
  const status = edit.busy
    ? edit.statusMessage
    : edit.hasPendingPlaylist || edit.hasPendingCheckResults
      ? "待保存"
      : edit.statusMessage;
  const empty = !model.rows.length;
  const canUpdate = !disabled && edit.canRefresh && !edit.dirty;
  const down = empty ? focus.actionTag : focus.channelTag;
  return (
    <View style={styles.root} testID="tv-source-channels">
      <TVFocusGuideView
        trapFocusLeft
        trapFocusRight
        trapFocusUp
        trapFocusDown
        focusable={!confirm.open}
        style={[styles.layout, { gap: compact ? 12 : 20 }]}
      >
        <TvSourceCategories
          model={model}
          focus={focus}
          disabled={disabled}
          searchTag={search.tag}
        />
        <View style={[styles.main, { gap: compact ? 8 : 12 }]}>
          <View style={styles.bar}>
            <TvSourceField
              ref={field}
              label="搜索频道"
              compact
              buttonRef={search.ref}
              value={edit.query}
              {...focus.bind("search")}
              disabled={disabled}
              nextFocusDown={down}
              nextFocusLeft={focus.categoryTag}
              nextFocusRight={
                !edit.query && !canUpdate ? focus.actionTag : undefined
              }
              nextFocusForward={focus.actionTag}
              onChange={(value) => {
                focus.resetChannel();
                edit.setQuery(value);
              }}
            />
            {!!edit.query && (
              <TvButton
                {...focus.bind("clear")}
                title="清空"
                nextFocusDown={down}
                nextFocusRight={canUpdate ? undefined : focus.actionTag}
                compactAction
                style={styles.clear}
                disabled={disabled}
                onPress={() => {
                  focus.resetChannel();
                  edit.setQuery("");
                  request("search");
                }}
              />
            )}
            {showUpdate && (
              <TvButton
                {...focus.bind("update")}
                title={reading ? "停止" : "更新并检测"}
                compactAction
                style={styles.update}
                disabled={
                  confirm.open || edit.committing || (!reading && !canUpdate)
                }
                nextFocusDown={reading ? focus.actionTag : down}
                nextFocusRight={focus.actionTag}
                onPress={() => {
                  if (reading) edit.stopTask();
                  else {
                    focus.resetChannel();
                    edit.refreshAndDetect();
                  }
                }}
              />
            )}
          </View>
          {!!edit.error && <TvNotice error>{edit.error}</TvNotice>}
          {!!status && (
            <View
              focusable={edit.committing}
              hasTVPreferredFocus={edit.committing}
            >
              <TvNotice>{status}</TvNotice>
            </View>
          )}
          {pending ? (
            <View style={styles.message}>
              <ActivityIndicator color={tvColors.accent} />
            </View>
          ) : failure ? (
            <View style={styles.message}>
              <TvNotice error>{failure}</TvNotice>
              {(!edit.channelsError || edit.channelsRetryable) && (
                <TvButton
                  {...focus.bind("retry")}
                  compactAction
                  title="重试"
                  onPress={() => {
                    if (error) setRetry((value) => value + 1);
                    if (edit.channelsError) edit.reloadChannels();
                  }}
                />
              )}
            </View>
          ) : empty ? (
            <View style={styles.message}>
              <TvNotice>没有匹配的频道</TvNotice>
            </View>
          ) : (
            <TvSourceChannelList
              model={model}
              focus={focus}
              edit={edit}
              disabled={disabled}
              searchTag={search.tag}
            />
          )}
          <TvSourceActions
            focus={focus}
            canSave={canSave}
            save={() => void save()}
            cancel={edit.cancel}
            disabled={
              confirm.open || edit.committing || edit.phase === "refreshing"
            }
          >
            <Text
              numberOfLines={1}
              style={[
                styles.total,
                { fontSize: (compact ? 13 : 15) * scale },
                hideAll && styles.warning,
              ]}
            >
              {hideAll
                ? "将隐藏全部频道"
                : pending || failure
                  ? ""
                  : `已选 ${selected} / ${total}`}
            </Text>
          </TvSourceActions>
        </View>
      </TVFocusGuideView>
      {confirm.dialog}
    </View>
  );
});
const useStyles = createTvStyles(({ tvColors }) => ({
  root: { flex: 1, minHeight: 0 },
  layout: { flex: 1, minHeight: 0, flexDirection: "row" },
  main: { flex: 1, minWidth: 0 },
  bar: { flexDirection: "row", alignItems: "center", gap: 8 },
  clear: { minWidth: 48, paddingHorizontal: 8, alignSelf: "stretch" },
  update: { minWidth: 88, paddingHorizontal: 12, alignSelf: "stretch" },
  message: { flex: 1, justifyContent: "center", alignItems: "center", gap: 10 },
  total: {
    color: tvColors.secondary,
    maxWidth: "46%",
    fontVariant: ["tabular-nums"],
  },
  warning: { color: tvColors.warning },
}));
