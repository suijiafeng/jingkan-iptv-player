import {
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TVFocusGuideView,
  View,
} from "react-native";
import Constants from "expo-constants";
import { downloadPlaylist, ImportIOError } from "../../data/importIO";
import { RepositoryError, type Repository } from "../../data/repository";
import { M3UParseError, parseM3U } from "../../domain/m3u";
import type { Source } from "../../domain/types";
import {
  normalizeRemoteUrl,
  safeHostname,
  UrlValidationError,
} from "../../domain/url";
import { TvButton, TvNotice, TvTextScaleContext, tvColors } from "./TvUi";
import { TvSourceChannels } from "./TvSourceChannels";
import type { TvPreferences } from "./tvPreferences";
import { UpdatePanel, type UpdatePanelHandle } from "../update/UpdatePanel";

type Section = "sources" | "playback" | "display" | "about";
type Page = "list" | "detail" | "channels" | "add" | "edit";
type Confirmation =
  { kind: "remove" | "disable"; source: Source } | { kind: "discard" };
type Task = {
  controller: AbortController;
  committing: boolean;
  sourceId?: string;
};
type TaskContext = {
  signal: AbortSignal;
  current: () => boolean;
  commit: () => boolean;
  refreshSource: (id: string) => void;
};

export interface TvSettingsHandle {
  back: () => boolean;
}

interface TvSettingsProps {
  repository: Repository;
  sources: Source[];
  initialPage?: "sources" | "add";
  currentSourceId?: string;
  preferences: TvPreferences;
  onPreferencesChange: (patch: Partial<TvPreferences>) => Promise<void>;
  onChanged: () => void;
  onClose: () => void;
  onImported?: (source: Source) => void;
}

const sections: { id: Section; label: string }[] = [
  { id: "sources", label: "播放源" },
  { id: "playback", label: "播放" },
  { id: "display", label: "显示" },
  { id: "about", label: "关于" },
];

function errorMessage(cause: unknown): string {
  if (
    cause instanceof UrlValidationError &&
    cause.code === "relative_without_base"
  ) {
    return "请输入以 http:// 或 https:// 开头的完整地址。";
  }
  return cause instanceof ImportIOError ||
    cause instanceof M3UParseError ||
    cause instanceof UrlValidationError ||
    cause instanceof RepositoryError
    ? cause.message
    : "操作未完成，请稍后重试。";
}

/** This sheet never owns the channel chooser's idle timer. */
export const TvSettings = forwardRef<TvSettingsHandle, TvSettingsProps>(
  function TvSettings(
    {
      repository,
      sources,
      initialPage = "sources",
      currentSourceId,
      preferences,
      onPreferencesChange,
      onChanged,
      onClose,
      onImported,
    },
    ref,
  ) {
    const scale = useContext(TvTextScaleContext);
    const [section, setSection] = useState<Section>("sources");
    const [page, setPage] = useState<Page>(
      initialPage === "add" ? "add" : "list",
    );
    const [sourceSnapshot, setSourceSnapshot] = useState<Source | null>(null);
    const [draftName, setDraftName] = useState("");
    const [draftUrl, setDraftUrl] = useState("");
    const [original, setOriginal] = useState({ name: "", url: "" });
    const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
    const [busy, setBusy] = useState("");
    const [committing, setCommitting] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [help, setHelp] = useState(false);
    const [updates, setUpdates] = useState(false);
    const updatePanel = useRef<UpdatePanelHandle>(null);
    const [detailFocus, setDetailFocus] = useState<
      "channels" | "refresh" | "edit" | "enabled" | "remove"
    >("channels");
    const [preferenceFocus, setPreferenceFocus] = useState("first");
    const [focusVersion, setFocusVersion] = useState(0);
    const [focusedInput, setFocusedInput] = useState<"name" | "url" | null>(
      null,
    );
    const [inputSession, setInputSession] = useState(0);
    const inputSequence = useRef(0);
    const blurFrame = useRef<number | null>(null);
    const [formFocus, setFormFocus] = useState<"name" | "url" | "save">("url");
    const task = useRef<Task | null>(null);
    const alive = useRef(true);
    const keyboardShown = useRef(false);
    const afterDiscard = useRef<(() => void) | null>(null);
    const nameInput = useRef<ComponentRef<typeof TextInput>>(null);
    const urlInput = useRef<ComponentRef<typeof TextInput>>(null);
    // Keep the just-committed detail while the parent reloads its source list.
    const selected = sourceSnapshot;
    const dirty =
      (page === "add" || page === "edit") &&
      (draftName !== original.name || draftUrl !== original.url);

    useEffect(() => {
      alive.current = true;
      const show = Keyboard.addListener("keyboardDidShow", () => {
        keyboardShown.current = true;
      });
      const hide = Keyboard.addListener("keyboardDidHide", () => {
        keyboardShown.current = false;
        // IME 切换或硬件输入也会隐藏键盘，不能据此卸载正在编辑的输入框。
      });
      return () => {
        alive.current = false;
        show.remove();
        hide.remove();
        if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current);
        const current = task.current;
        current?.controller.abort();
        if (current?.sourceId && !current.committing)
          repository.cancelRefresh(current.sourceId);
      };
    }, [repository]);

    useEffect(() => {
      if (!focusedInput) return;
      const frame = requestAnimationFrame(() => {
        if (inputSequence.current === inputSession)
          (focusedInput === "url" ? urlInput : nameInput).current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }, [focusedInput, inputSession]);

    const clearMessage = () => {
      setError("");
      setNotice("");
    };
    const restoreFocus = () => setFocusVersion((value) => value + 1);
    const beginInput = (field: "name" | "url") => {
      if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current);
      blurFrame.current = null;
      setInputSession(++inputSequence.current);
      setFormFocus(field);
      setFocusedInput(field);
    };
    const blurInput = (field: "name" | "url", session: number) => {
      if (inputSequence.current !== session) return;
      if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current);
      // 等待本帧焦点交接完成；旧输入框的迟到事件不能关闭新编辑会话。
      blurFrame.current = requestAnimationFrame(() => {
        blurFrame.current = null;
        if (!alive.current || inputSequence.current !== session) return;
        const input = (field === "url" ? urlInput : nameInput).current;
        if (input?.isFocused()) return;
        ++inputSequence.current;
        setFocusedInput(null);
      });
    };
    const dismissKeyboard = () => {
      ++inputSequence.current;
      if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current);
      blurFrame.current = null;
      Keyboard.dismiss();
      nameInput.current?.blur();
      urlInput.current?.blur();
      keyboardShown.current = false;
      setFocusedInput(null);
    };

    const run = (
      label: string,
      action: (context: TaskContext) => Promise<void>,
      suffix = "",
    ) => {
      if (task.current) return;
      const owned: Task = {
        controller: new AbortController(),
        committing: false,
      };
      task.current = owned;
      clearMessage();
      setBusy(label);
      const current = () =>
        alive.current &&
        task.current === owned &&
        !owned.controller.signal.aborted;
      const context: TaskContext = {
        signal: owned.controller.signal,
        current,
        commit: () => {
          if (!current()) return false;
          owned.committing = true;
          setCommitting(true);
          setBusy("正在保存…");
          return true;
        },
        refreshSource: (id) => {
          owned.sourceId = id;
        },
      };
      void action(context)
        .catch((cause: unknown) => {
          if (!alive.current || task.current !== owned) return;
          if (!owned.controller.signal.aborted)
            setError(`${errorMessage(cause)}${suffix}`);
        })
        .finally(() => {
          if (task.current !== owned) return;
          task.current = null;
          if (alive.current) {
            setBusy("");
            setCommitting(false);
          }
        });
    };

    const navigate = (action: () => void) => {
      if (task.current) return;
      dismissKeyboard();
      if (dirty) {
        afterDiscard.current = action;
        setConfirmation({ kind: "discard" });
      } else action();
    };

    const closeForm = () => {
      setPage(page === "edit" ? "detail" : "list");
      clearMessage();
      restoreFocus();
    };

    const back = () => {
      const keyboardVisible = keyboardShown.current || Keyboard.isVisible();
      if (focusedInput || keyboardVisible) {
        dismissKeyboard();
        // 系统可能先消费返回键收起 IME；再次返回不额外停留在输入框层。
        if (keyboardVisible) return true;
      }
      if (task.current) {
        if (!task.current.committing) {
          task.current.controller.abort();
          if (task.current.sourceId)
            repository.cancelRefresh(task.current.sourceId);
          setBusy("正在取消…");
          setNotice("已取消，输入内容已保留。");
        }
        return true;
      }
      if (confirmation) {
        setConfirmation(null);
        afterDiscard.current = null;
        restoreFocus();
        return true;
      }
      if (section === "about" && updates) {
        if (!updatePanel.current?.back()) {
          setUpdates(false);
          restoreFocus();
        }
      } else if (section === "about" && help) {
        setHelp(false);
        restoreFocus();
      } else if (section === "sources" && (page === "add" || page === "edit")) {
        navigate(closeForm);
      } else if (section === "sources" && page === "channels") {
        setPage("detail");
        setDetailFocus("channels");
        clearMessage();
        restoreFocus();
      } else if (section === "sources" && page === "detail") {
        setPage("list");
        clearMessage();
        restoreFocus();
      } else onClose();
      return true;
    };
    useImperativeHandle(ref, () => ({ back }));

    const selectSection = (next: Section) => {
      if (section === next && (next !== "sources" || page === "list")) return;
      navigate(() => {
        setSection(next);
        setPreferenceFocus("first");
        setPage("list");
        setHelp(false);
        setUpdates(false);
        clearMessage();
        restoreFocus();
      });
    };

    const openAdd = () => {
      setDraftName("");
      setDraftUrl("");
      setOriginal({ name: "", url: "" });
      setFormFocus("url");
      setPage("add");
      clearMessage();
    };
    const openEdit = (source: Source) => {
      setDetailFocus("edit");
      setDraftName(source.name);
      setDraftUrl(source.location);
      setOriginal({ name: source.name, url: source.location });
      setFormFocus(source.kind === "url" ? "url" : "name");
      setPage("edit");
      clearMessage();
    };

    const readDraft = () => {
      dismissKeyboard();
      setFormFocus("save");
      if (!draftUrl.trim()) {
        setError("请输入节目单地址。");
        return;
      }
      run("正在读取节目单…", async (context) => {
        const address = normalizeRemoteUrl(draftUrl);
        const freshSources = await repository.listSources();
        if (!context.current()) return;
        if (freshSources.some((source) => source.location === address)) {
          setError("该播放源已添加，请到播放源列表中刷新。");
          return;
        }
        const downloaded = await downloadPlaylist(
          address,
          context.signal,
          true,
        );
        const preview = await parseM3U(downloaded.text, {
          baseUrl: downloaded.url,
          signal: context.signal,
        });
        if (!context.current()) return;
        if (!preview.channels.length) {
          setError("节目单中没有可导入的频道。");
          return;
        }
        if (!context.commit()) return;
        const source = await repository.importSource({
          name: draftName.trim() || safeHostname(address),
          kind: "url",
          location: address,
          preview,
        });
        if (!context.current()) return;
        setSourceSnapshot(source);
        setOriginal({ name: draftName, url: draftUrl });
        setPage("list");
        if (!onImported) setNotice(`已添加 ${source.channelCount} 个频道。`);
        onChanged();
        onImported?.(source);
      });
    };

    const refreshSource = (source: Source) => {
      run(
        "正在刷新节目单…",
        async (context) => {
          context.refreshSource(source.id);
          const token = await repository.beginRefresh(source.id);
          if (!context.current()) {
            repository.cancelRefresh(source.id);
            return;
          }
          const downloaded = await downloadPlaylist(
            source.location,
            context.signal,
            true,
          );
          const preview = await parseM3U(downloaded.text, {
            baseUrl: downloaded.url,
            signal: context.signal,
          });
          if (!preview.channels.length) throw new M3UParseError("no_channels");
          if (!context.commit()) return;
          const updated = await repository.refreshSource(
            source.id,
            token.revision,
            preview,
            { generation: token.generation },
          );
          if (!context.current()) return;
          setSourceSnapshot(updated);
          setNotice(`已刷新，现有 ${updated.channelCount} 个频道。`);
          onChanged();
        },
        " 原频道已保留。",
      );
    };

    const saveEdit = () => {
      if (!selected) return;
      dismissKeyboard();
      setFormFocus("save");
      const source = selected;
      if (!draftName.trim()) {
        setError("请输入播放源名称。");
        return;
      }
      if (source.kind === "url" && !draftUrl.trim()) {
        setError("请输入节目单地址。");
        return;
      }
      const name = draftName.trim();
      run("正在验证节目单…", async (context) => {
        const address =
          source.kind === "url"
            ? normalizeRemoteUrl(draftUrl)
            : source.location;
        let updated = source;
        if (address !== source.location) {
          const freshSources = await repository.listSources();
          if (!context.current()) return;
          if (
            freshSources.some(
              (item) => item.id !== source.id && item.location === address,
            )
          ) {
            setError("该地址已由其他播放源使用。");
            return;
          }
          context.refreshSource(source.id);
          const token = await repository.beginRefresh(source.id);
          if (!context.current()) {
            repository.cancelRefresh(source.id);
            return;
          }
          const downloaded = await downloadPlaylist(
            address,
            context.signal,
            true,
          );
          const preview = await parseM3U(downloaded.text, {
            baseUrl: downloaded.url,
            signal: context.signal,
          });
          if (!preview.channels.length) throw new M3UParseError("no_channels");
          if (!context.commit()) return;
          updated = await repository.refreshSource(
            source.id,
            token.revision,
            preview,
            {
              generation: token.generation,
              location: address,
            },
          );
          if (!context.current()) return;
          setSourceSnapshot(updated);
          // Updating the address and renaming use distinct repository writes.
          // Publish a successful first write even if the following rename fails.
          onChanged();
        } else if (!context.commit()) return;
        try {
          if (updated.name !== name)
            await repository.renameSource(source.id, name);
        } catch (cause) {
          if (context.current() && address !== source.location) {
            setOriginal({ name: updated.name, url: address });
            setDraftUrl(address);
            setError("节目单已更新，但名称未能保存。请再次保存名称。");
            return;
          }
          throw cause;
        }
        if (!context.current()) return;
        setSourceSnapshot({ ...updated, name });
        setOriginal({ name, url: address });
        setDraftName(name);
        setDraftUrl(address);
        setPage("detail");
        setNotice("修改已保存。");
        onChanged();
      });
    };

    const changeEnabled = (source: Source) => {
      run("正在保存…", async (context) => {
        if (!context.commit()) return;
        await repository.setSourceEnabled(source.id, !source.enabled);
        if (!context.current()) return;
        setSourceSnapshot({ ...source, enabled: !source.enabled });
        setConfirmation(null);
        setNotice(
          source.enabled ? "播放源已停用，可随时重新启用。" : "播放源已启用。",
        );
        onChanged();
        restoreFocus();
      });
    };
    const removeSource = (source: Source) => {
      run("正在移除…", async (context) => {
        if (!context.commit()) return;
        await repository.deleteSource(source.id);
        if (!context.current()) return;
        setConfirmation(null);
        setSourceSnapshot(null);
        setPage("list");
        setNotice("播放源已移除。");
        onChanged();
        restoreFocus();
      });
    };
    const savePreference = (patch: Partial<TvPreferences>) => {
      run("正在保存设置…", async (context) => {
        if (!context.commit()) return;
        await onPreferencesChange(patch);
        if (context.current()) setNotice("设置已保存。");
      });
    };

    const title =
      section === "sources"
        ? page === "list"
          ? "播放源"
          : page === "add"
            ? "添加播放源"
            : page === "edit"
              ? "修改播放源"
              : page === "channels"
                ? `${selected?.name ?? "播放源"} · 频道`
                : (selected?.name ?? "播放源")
        : section === "playback"
          ? "播放设置"
          : section === "display"
            ? "显示设置"
            : updates
              ? "检查更新"
              : help
                ? "操作说明"
                : "关于静看";
    const bodyText = { fontSize: 14 * scale, lineHeight: 21 * scale };
    const smallText = { fontSize: 12 * scale, lineHeight: 18 * scale };
    const baseDisabled = !!busy || !!confirmation;

    return (
      <View style={styles.root}>
        <View
          style={styles.layout}
          pointerEvents={confirmation ? "none" : "auto"}
          importantForAccessibility={
            confirmation ? "no-hide-descendants" : "auto"
          }
        >
          <TVFocusGuideView style={styles.sidebar} trapFocusUp trapFocusDown>
            {sections.map((item) => (
              <TvButton
                key={item.id}
                title={item.label}
                active={section === item.id}
                disabled={baseDisabled}
                onPress={() => selectSection(item.id)}
              />
            ))}
          </TVFocusGuideView>
          <TVFocusGuideView
            key={`${section}:${page}:${sourceSnapshot?.id ?? ""}:${focusVersion}`}
            style={styles.main}
            autoFocus
            trapFocusRight
          >
            <Text
              numberOfLines={2}
              style={[styles.title, { fontSize: 20 * scale }]}
            >
              {title}
            </Text>
            {section === "sources" && page === "channels" && selected ? (
              <TvSourceChannels repository={repository} source={selected} />
            ) : (
              <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {busy ? (
                  <View
                    style={styles.progress}
                    focusable={!confirmation}
                    hasTVPreferredFocus={!confirmation}
                    accessibilityRole="progressbar"
                    accessibilityLabel={
                      !committing && !task.current?.controller.signal.aborted
                        ? `${busy}，按返回键取消`
                        : busy
                    }
                  >
                    <ActivityIndicator color={tvColors.accent} />
                    <View style={styles.progressText}>
                      <Text style={[styles.text, bodyText]}>{busy}</Text>
                      {!committing &&
                      !task.current?.controller.signal.aborted ? (
                        <Text style={[styles.secondary, smallText]}>
                          按返回键取消
                        </Text>
                      ) : null}
                    </View>
                  </View>
                ) : null}
                {error && !confirmation ? (
                  <TvNotice error>{error}</TvNotice>
                ) : null}
                {notice && !busy ? <TvNotice>{notice}</TvNotice> : null}

                {section === "sources" && page === "list" ? (
                  <>
                    <TvButton
                      title="添加播放源"
                      preferred={
                        !sources.some(
                          (source) => source.id === sourceSnapshot?.id,
                        )
                      }
                      disabled={baseDisabled}
                      onPress={openAdd}
                    />
                    {!sources.length ? (
                      <TvNotice>
                        尚未添加播放源。添加 M3U / TXT 节目单后即可选台。
                      </TvNotice>
                    ) : null}
                    {sources.map((source) => (
                      <TvButton
                        key={source.id}
                        title={source.name}
                        subtitle={`${source.channelCount} 个频道 · ${source.enabled ? "已启用" : "已停用"}`}
                        preferred={source.id === sourceSnapshot?.id}
                        disabled={baseDisabled}
                        onPress={() => {
                          setSourceSnapshot(source);
                          setDetailFocus("channels");
                          setPage("detail");
                          clearMessage();
                        }}
                      />
                    ))}
                  </>
                ) : null}

                {section === "sources" && page === "detail" && selected ? (
                  <>
                    <Text style={[styles.secondary, bodyText]}>
                      {selected.channelCount} 个频道 ·{" "}
                      {selected.enabled ? "已启用" : "已停用"}
                    </Text>
                    {selected.kind !== "url" ||
                    selected.name.trim() !== safeHostname(selected.location) ? (
                      <Text
                        numberOfLines={2}
                        style={[styles.secondary, smallText]}
                      >
                        {selected.kind === "url"
                          ? safeHostname(selected.location)
                          : "本地节目单"}
                      </Text>
                    ) : null}
                    <TvButton
                      title="查看频道"
                      preferred={detailFocus === "channels"}
                      disabled={baseDisabled}
                      onPress={() => {
                        setDetailFocus("channels");
                        setPage("channels");
                        clearMessage();
                      }}
                    />
                    {selected.kind === "url" ? (
                      <TvButton
                        title="刷新节目单"
                        preferred={detailFocus === "refresh"}
                        disabled={baseDisabled}
                        onPress={() => {
                          setDetailFocus("refresh");
                          refreshSource(selected);
                        }}
                      />
                    ) : null}
                    <TvButton
                      title={
                        selected.kind === "url" ? "修改名称和链接" : "修改名称"
                      }
                      preferred={detailFocus === "edit"}
                      disabled={baseDisabled}
                      onPress={() => openEdit(selected)}
                    />
                    <TvButton
                      title={selected.enabled ? "停用播放源" : "启用播放源"}
                      preferred={detailFocus === "enabled"}
                      disabled={baseDisabled}
                      onPress={() => {
                        setDetailFocus("enabled");
                        if (
                          selected.enabled &&
                          currentSourceId === selected.id
                        ) {
                          clearMessage();
                          setConfirmation({
                            kind: "disable",
                            source: selected,
                          });
                        } else changeEnabled(selected);
                      }}
                    />
                    <TvButton
                      title="移除播放源"
                      preferred={detailFocus === "remove"}
                      disabled={baseDisabled}
                      onPress={() => {
                        setDetailFocus("remove");
                        clearMessage();
                        setConfirmation({ kind: "remove", source: selected });
                      }}
                    />
                  </>
                ) : null}

                {section === "sources" &&
                (page === "add" || page === "edit") ? (
                  <>
                    {page === "add" || selected?.kind === "url" ? (
                      <>
                        <Text style={[styles.text, bodyText]}>节目单地址</Text>
                        {focusedInput === "url" ? (
                          <TextInput
                            ref={urlInput}
                            value={draftUrl}
                            maxLength={8192}
                            accessibilityLabel="节目单地址"
                            placeholder="https://…"
                            placeholderTextColor={tvColors.secondary}
                            editable={!baseDisabled}
                            style={[
                              styles.input,
                              bodyText,
                              styles.inputFocused,
                            ]}
                            autoCapitalize="none"
                            autoCorrect={false}
                            keyboardType="url"
                            onChangeText={setDraftUrl}
                            onBlur={() => blurInput("url", inputSession)}
                            onSubmitEditing={() => {
                              if (inputSequence.current === inputSession)
                                dismissKeyboard();
                            }}
                            returnKeyType="done"
                          />
                        ) : (
                          <TvButton
                            title={draftUrl || "https://…"}
                            style={styles.fieldButton}
                            preferred={formFocus === "url"}
                            disabled={baseDisabled}
                            onPress={() => beginInput("url")}
                          />
                        )}
                        <Text style={[styles.secondary, smallText]}>
                          支持 M3U / TXT 节目单链接
                        </Text>
                      </>
                    ) : null}
                    <Text style={[styles.text, bodyText]}>
                      {page === "add" ? "名称（可选）" : "名称"}
                    </Text>
                    {focusedInput === "name" ? (
                      <TextInput
                        ref={nameInput}
                        value={draftName}
                        maxLength={60}
                        accessibilityLabel="播放源名称"
                        placeholder="例如：中国频道"
                        placeholderTextColor={tvColors.secondary}
                        editable={!baseDisabled}
                        style={[styles.input, bodyText, styles.inputFocused]}
                        autoCorrect={false}
                        onChangeText={setDraftName}
                        onBlur={() => blurInput("name", inputSession)}
                        onSubmitEditing={() => {
                          if (inputSequence.current === inputSession)
                            dismissKeyboard();
                        }}
                        returnKeyType="done"
                      />
                    ) : (
                      <TvButton
                        title={draftName || "例如：中国频道"}
                        style={styles.fieldButton}
                        preferred={formFocus === "name"}
                        disabled={baseDisabled}
                        onPress={() => beginInput("name")}
                      />
                    )}
                    <TvButton
                      title={page === "add" ? "添加播放源" : "保存修改"}
                      preferred={formFocus === "save"}
                      disabled={baseDisabled}
                      onPress={page === "add" ? readDraft : saveEdit}
                    />
                  </>
                ) : null}

                {section === "playback" ? (
                  <>
                    <TvButton
                      title="画面比例"
                      preferred={preferenceFocus === "first"}
                      disabled={baseDisabled}
                      detail={
                        {
                          contain: "原始比例",
                          cover: "填满并裁切",
                          fill: "拉伸铺满",
                        }[preferences.contentFit]
                      }
                      onPress={() => {
                        setPreferenceFocus("first");
                        const choices = ["contain", "cover", "fill"] as const;
                        savePreference({
                          contentFit:
                            choices[
                              (choices.indexOf(preferences.contentFit) + 1) %
                                choices.length
                            ],
                        });
                      }}
                    />
                    <TvButton
                      title="自动尝试备用线路"
                      preferred={preferenceFocus === "second"}
                      disabled={baseDisabled}
                      detail={preferences.autoFallback ? "开启" : "关闭"}
                      onPress={() => {
                        setPreferenceFocus("second");
                        savePreference({
                          autoFallback: !preferences.autoFallback,
                        });
                      }}
                    />
                    <TvButton
                      title="隐藏暂不可用频道"
                      preferred={preferenceFocus === "third"}
                      disabled={baseDisabled}
                      detail={preferences.hideUnavailable ? "开启" : "关闭"}
                      onPress={() => {
                        setPreferenceFocus("third");
                        savePreference({
                          hideUnavailable: !preferences.hideUnavailable,
                        });
                      }}
                    />
                    <Text style={[styles.secondary, smallText]}>
                      已确认不可用的频道暂时隐藏，恢复后重新显示。关闭后可查看全部频道并手动重试。
                    </Text>
                    <Text style={[styles.secondary, smallText]}>
                      按 OK 更改选项。启动时自动播放上次观看的频道。
                    </Text>
                  </>
                ) : null}

                {section === "display" ? (
                  <>
                    <TvButton
                      title="文字大小"
                      preferred={preferenceFocus === "first"}
                      disabled={baseDisabled}
                      detail={preferences.fontSize === "large" ? "大" : "标准"}
                      onPress={() => {
                        setPreferenceFocus("first");
                        savePreference({
                          fontSize:
                            preferences.fontSize === "large"
                              ? "standard"
                              : "large",
                        });
                      }}
                    />
                    <TvButton
                      title="浮框背景"
                      preferred={preferenceFocus === "second"}
                      disabled={baseDisabled}
                      detail={
                        { light: "浅", medium: "中", dark: "深" }[
                          preferences.background
                        ]
                      }
                      onPress={() => {
                        setPreferenceFocus("second");
                        const choices = ["light", "medium", "dark"] as const;
                        savePreference({
                          background:
                            choices[
                              (choices.indexOf(preferences.background) + 1) %
                                choices.length
                            ],
                        });
                      }}
                    />
                    <Text style={[styles.secondary, smallText]}>
                      频道浮框在 6
                      秒无操作后收起。设置、输入和确认页面不会自动关闭。
                    </Text>
                  </>
                ) : null}

                {section === "about" ? (
                  updates ? (
                    <UpdatePanel ref={updatePanel} tv />
                  ) : help ? (
                    <>
                      <Text style={[styles.text, bodyText]}>
                        观看时按 OK：打开频道浮框。
                      </Text>
                      <Text style={[styles.text, bodyText]}>
                        观看时上下键换台、左右键调音量；浮框内方向键选择分类和频道。
                      </Text>
                      <Text style={[styles.text, bodyText]}>
                        左侧使用固定分类。“全部中文”默认展示按频道信息识别的中文频道；其他语种或语言未识别的频道可在“国际频道”找到。
                      </Text>
                      <Text style={[styles.text, bodyText]}>
                        “收藏”保留你收藏的全部频道，不受语言分类影响。
                      </Text>
                      <Text style={[styles.text, bodyText]}>
                        频道上短按 OK：播放；长按 OK：收藏或取消收藏。
                      </Text>
                      <Text style={[styles.text, bodyText]}>
                        返回键：先收起键盘，再返回上一层。
                      </Text>
                      <Text style={[styles.text, bodyText]}>
                        长频道名聚焦后滚动，移开焦点后复位。
                      </Text>
                      <TvButton
                        title="返回关于"
                        preferred
                        onPress={() => setHelp(false)}
                      />
                    </>
                  ) : (
                    <>
                      <Text style={[styles.text, { fontSize: 22 * scale }]}>
                        静看 TV
                      </Text>
                      <Text style={[styles.secondary, bodyText]}>
                        电视版 {Constants.expoConfig?.version ?? "1.1.1"}
                      </Text>
                      <TvButton
                        title="检查更新"
                        preferred
                        onPress={() => setUpdates(true)}
                      />
                      <TvButton
                        title="操作说明"
                        onPress={() => setHelp(true)}
                      />
                      <Text style={[styles.secondary, smallText]}>
                        播放源、收藏和观看记录保存在本机。
                      </Text>
                    </>
                  )
                ) : null}
              </ScrollView>
            )}
            <Text
              style={[styles.footer, smallText]}
              accessible={!busy && !confirmation}
              accessibilityElementsHidden={!!busy || !!confirmation}
              importantForAccessibility={busy || confirmation ? "no" : "auto"}
            >
              {busy || confirmation ? " " : "返回键 · 上一级"}
            </Text>
          </TVFocusGuideView>
        </View>

        {confirmation ? (
          <TVFocusGuideView
            style={styles.confirmationLayer}
            autoFocus
            trapFocusUp
            trapFocusDown
            trapFocusLeft
            trapFocusRight
          >
            <View style={styles.confirmation} accessibilityViewIsModal>
              <Text style={[styles.title, { fontSize: 20 * scale }]}>
                {confirmation.kind === "discard"
                  ? "放弃未保存的修改？"
                  : confirmation.kind === "remove"
                    ? "移除这个播放源？"
                    : "停用正在播放的来源？"}
              </Text>
              <Text style={[styles.secondary, bodyText]}>
                {confirmation.kind === "discard"
                  ? "输入内容尚未保存。"
                  : confirmation.kind === "remove"
                    ? "来自此来源的频道将移除，其他播放源不受影响。"
                    : "当前频道若没有其他可用线路，将返回选台界面。"}
              </Text>
              {busy ? (
                <View
                  focusable
                  hasTVPreferredFocus
                  accessibilityRole="progressbar"
                  accessibilityLabel={busy}
                >
                  <TvNotice>{busy}</TvNotice>
                </View>
              ) : null}
              {error ? <TvNotice error>{error}</TvNotice> : null}
              <View style={styles.confirmationActions}>
                <TvButton
                  title={confirmation.kind === "discard" ? "继续编辑" : "保留"}
                  style={styles.action}
                  preferred
                  disabled={!!busy}
                  onPress={() => {
                    setConfirmation(null);
                    afterDiscard.current = null;
                    clearMessage();
                    restoreFocus();
                  }}
                />
                <TvButton
                  title={
                    confirmation.kind === "discard"
                      ? "放弃修改"
                      : confirmation.kind === "remove"
                        ? "移除"
                        : "停用"
                  }
                  style={styles.action}
                  disabled={!!busy}
                  onPress={() => {
                    if (confirmation.kind === "discard") {
                      const action = afterDiscard.current;
                      afterDiscard.current = null;
                      setConfirmation(null);
                      action?.();
                    } else if (confirmation.kind === "remove")
                      removeSource(confirmation.source);
                    else changeEnabled(confirmation.source);
                  }}
                />
              </View>
            </View>
          </TVFocusGuideView>
        ) : null}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  root: { flex: 1 },
  layout: { flex: 1, flexDirection: "row", padding: 12 },
  sidebar: {
    width: 103,
    gap: 5,
    paddingRight: 9,
    paddingTop: 4,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: "rgba(255,255,255,0.2)",
  },
  main: { flex: 1, minWidth: 0, paddingLeft: 14 },
  title: { color: tvColors.text, fontWeight: "600", marginBottom: 12 },
  scroll: { flex: 1 },
  content: { gap: 10, paddingBottom: 14 },
  text: {
    color: tvColors.text,
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  secondary: { color: tvColors.secondary },
  footer: { color: tvColors.secondary, paddingTop: 6, textAlign: "right" },
  input: {
    minHeight: 38,
    paddingVertical: 7,
    paddingHorizontal: 9,
    color: tvColors.text,
    backgroundColor: "rgba(6,14,19,0.25)",
    borderWidth: 1,
    borderColor: "rgba(234,243,244,0.45)",
    borderRadius: 5,
  },
  fieldButton: {
    minHeight: 38,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: "rgba(234,243,244,0.45)",
    backgroundColor: "rgba(6,14,19,0.25)",
  },
  inputFocused: {
    borderColor: tvColors.accent,
    backgroundColor: "rgba(6,14,19,0.5)",
  },
  progress: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingVertical: 4,
  },
  progressText: { flex: 1 },
  confirmationLayer: {
    ...StyleSheet.absoluteFill,
    justifyContent: "center",
    padding: 20,
    backgroundColor: "rgba(6,12,16,0.8)",
  },
  confirmation: {
    padding: 18,
    borderRadius: 9,
    gap: 12,
    backgroundColor: "#17272d",
  },
  confirmationActions: { flexDirection: "row", gap: 10, marginTop: 7 },
  action: { flex: 1 },
});
