import { useCallback, useState, type ComponentRef } from "react";
import { findNodeHandle, type PressableProps, type View } from "react-native";

type Target = { key: string; tag?: number };
export const isFooter = (key: string) =>
  key === "save" || key === "cancel" || key === "stop" || key === "remove";

export function useButtonTag() {
  const [tag, setTag] = useState<number>();
  const ref = useCallback((node: ComponentRef<typeof View> | null) => {
    setTag(node ? (findNodeHandle(node) ?? undefined) : undefined);
  }, []);
  return { tag, ref };
}

// 原生 D-pad 路径直接指向当前行，无需滚动或重建虚拟列表。
export function useTvSourceFocus(initial: string, canSave: boolean) {
  const entryRow = useButtonTag();
  const entryGroup = useButtonTag();
  const save = useButtonTag();
  const cancel = useButtonTag();
  const [focused, setFocused] = useState(initial);
  const [requested, request] = useState<string | null>(initial);
  const [origin, setOrigin] = useState<Target>({ key: initial });
  const [channel, setChannel] = useState<Target>();
  const [category, setCategory] = useState<Target>();
  const inFooter = isFooter(focused);
  const actionTag = canSave ? save.tag : cancel.tag;
  const track = useCallback(
    (
      key: string,
      event: Parameters<NonNullable<PressableProps["onFocus"]>>[0],
    ) => {
      setFocused(key);
      request(null);
      if (isFooter(key)) return;
      const tag =
        typeof event.currentTarget === "number"
          ? event.currentTarget
          : (findNodeHandle(event.currentTarget) ?? undefined);
      const target = { key, tag };
      setOrigin(target);
      if (key.startsWith("channel:")) setChannel(target);
      if (key.startsWith("group:")) setCategory(target);
    },
    [],
  );
  function bind(key: string) {
    const onFocus: PressableProps["onFocus"] = (event) => track(key, event);
    return {
      onFocus,
      preferred: requested === key,
      active: inFooter && origin.key === key,
    };
  }
  const restore = () => {
    // 原行被虚拟列表回收时，下一次返回仍应允许退出。
    if (!inFooter || requested === origin.key) return false;
    request(origin.key);
    return true;
  };
  // 临时按钮消失后清理旧的原生焦点目标，用户已移开时保持当前位置。
  const forget = (key: string) => {
    if (origin.key === key) setOrigin({ key: initial });
    if (focused === key || requested === key) request(initial);
  };
  return {
    focus: focused,
    requested,
    request,
    bind,
    track,
    restore,
    forget,
    origin,
    inFooter,
    channelKey: channel?.key,
    categoryKey: category?.key,
    channelTag: channel?.tag ?? entryRow.tag,
    categoryTag: category?.tag ?? entryGroup.tag,
    entryRow,
    entryGroup,
    actionTag,
    save,
    cancel,
    resetChannel: () => setChannel(undefined),
  };
}
export type TvSourceFocus = ReturnType<typeof useTvSourceFocus>;
