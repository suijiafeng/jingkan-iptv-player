import {
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, Text, View, TVFocusGuideView } from "react-native";
import type { Channel, Source } from "../../domain/types";
import type { PlaylistChanges } from "../source/sourceSelectionDraft";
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
import { tvRefreshChanges, type TvRefreshGroup } from "./tvSourceRefresh";
import {
  resolveTvManagerRestoreFocus,
  shouldConfirmTvBackExit,
} from "./tvSourceFormFlow";
import { useButtonTag, useTvSourceFocus } from "./useTvSourceFocus";
import {
  useTvSourceEdit,
  type TvSourcePageHandle,
  type TvSourceSession,
} from "./useTvSourceEdit";

function formatTvRefreshNotice(
  before: readonly TvRefreshGroup[],
  after: readonly TvRefreshGroup[],
): string {
  const { added, removed } = tvRefreshChanges(before, after);
  if (!added && !removed) return "节目单已更新，频道没有增减";
  return `节目单已更新，新增 ${added} 个频道，移除 ${removed} 个`;
}

export const TvSourceManager = forwardRef<
  TvSourcePageHandle,
  TvSourceSession & { onUpdated: (source: Source) => void }
>(function TvSourceManager({ onUpdated, ...props }, ref) {
  const [previous, setPrevious] = useState<{
    id: string;
    revision: number;
    groups: TvRefreshGroup[];
  }>();
  const onRefreshed = (row: Source, groups: readonly TvRefreshGroup[]) => {
    setPrevious({
      id: row.id,
      revision: row.revision,
      groups: groups.map(({ groupKey, rawKeys }) => ({ groupKey, rawKeys })),
    });
    onUpdated(row);
  };
  return (
    <TvSourceManagerContent
      key={`${props.source.id}:${props.source.revision}`}
      ref={ref}
      {...props}
      onRefreshed={onRefreshed}
      previousGroups={
        previous?.id === props.source.id &&
        previous.revision === props.source.revision
          ? previous.groups
          : undefined
      }
      clearRefreshNotice={() => setPrevious(undefined)}
    />
  );
});

const TvSourceManagerContent = forwardRef<
  TvSourcePageHandle,
  TvSourceSession & {
    onRefreshed: (source: Source, groups: readonly TvRefreshGroup[]) => void;
    previousGroups?: readonly TvRefreshGroup[];
    clearRefreshNotice: () => void;
  }
>(function TvSourceManagerContent(props, ref) {
  const { source, repository } = props;
  const { edit, confirm, mounted } = useTvSourceEdit(props, { onSaved });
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
  function onSaved(row: Source, changes?: PlaylistChanges) {
    if (changes) props.onRefreshed(row, model.choices);
    else props.onClose();
  }
  const reading = edit.phase === "reading" || edit.phase === "refreshing";
  const pending = edit.channelsLoading || loading;
  const failure = edit.channelsError || error;
  const refreshNotice = useMemo(
    () =>
      props.previousGroups && !pending && !failure
        ? formatTvRefreshNotice(props.previousGroups, model.choices)
        : "",
    [props.previousGroups, pending, failure, model.choices],
  );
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
        request(
          resolveTvManagerRestoreFocus({
            previous: old,
            origin: focus.origin.key,
            hasRows: model.rows.length > 0,
          }),
        );
      }
    }
  }, [
    confirm.open,
    reading,
    focus.focus,
    focus.origin.key,
    focus.firstRow.tag,
    pending,
    edit.committing,
    failure,
    edit.channelsError,
    edit.channelsRetryable,
    model.rows.length,
    request,
  ]);

  const discard = () => {
    if (confirm.open || edit.busy) return;
    props.onClose();
  };

  useImperativeHandle(ref, () => ({
    back() {
      if (confirm.back() || field.current?.back() || edit.committing)
        return true;
      if (reading) edit.stopTask();
      else if (pending || failure || !focus.restore()) {
        if (
          !pending &&
          !failure &&
          shouldConfirmTvBackExit({
            dirty: edit.dirty,
            canSave,
            hasError: !!edit.error,
          })
        )
          edit.cancel();
        else props.onClose();
      }
      return true;
    },
  }));
  const status = edit.busy
    ? edit.statusMessage
    : edit.statusMessage || (edit.error || edit.dirty ? "" : refreshNotice);
  const empty = !model.rows.length;
  const canUpdate = !disabled && edit.canRefresh && !edit.dirty;
  const down = empty ? focus.actionTag : focus.channelTag;
  return (
    <View style={styles.root} testID="tv-source-channels">
      <TVFocusGuideView
        trapFocusLeft={!confirm.open}
        trapFocusRight={!confirm.open}
        trapFocusUp={!confirm.open}
        trapFocusDown={!confirm.open}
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
                title={reading ? "停止" : "更新节目单"}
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
                    props.clearRefreshNotice();
                    focus.resetChannel();
                    edit.refresh();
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
            cancel={discard}
            disabled={confirm.open || edit.busy}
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
