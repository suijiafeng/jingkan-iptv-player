import { useCallback, useState, type ComponentRef } from "react";
import { findNodeHandle, type PressableProps, type View } from "react-native";

type Target = { key: string; tag?: number };
export const isFooter = (key: string) =>
  key === "save" || key === "cancel" || key === "remove";

export function useButtonTag() {
  const [tag, setTag] = useState<number>();
  const ref = useCallback((node: ComponentRef<typeof View> | null) => {
    setTag(node ? (findNodeHandle(node) ?? undefined) : undefined);
  }, []);
  return { tag, ref };
}

// 原生 D-pad 路径直接指向当前行，无需滚动或重建虚拟列表。
export function useTvSourceFocus(initial: string, canSave: boolean) {
  const firstRow = useButtonTag();
  const firstGroup = useButtonTag();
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
    if (!inFooter) return false;
    request(origin.key);
    return true;
  };
  return {
    focus: focused,
    requested,
    request,
    bind,
    track,
    restore,
    origin,
    inFooter,
    channelTag: channel?.tag ?? firstRow.tag,
    categoryTag: category?.tag ?? firstGroup.tag,
    firstRow,
    firstGroup,
    actionTag,
    save,
    cancel,
    resetChannel: () => setChannel(undefined),
  };
}
export type TvSourceFocus = ReturnType<typeof useTvSourceFocus>;
