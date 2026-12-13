import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  Keyboard,
  Platform,
  ScrollView,
  TextInput,
  type LayoutChangeEvent,
  type ScrollViewProps,
} from "react-native";

export function useSourceEditKeyboard() {
  const [keyboardVisible, setKeyboardVisible] = useState(() =>
    Keyboard.isVisible(),
  );
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const nameField = useRef<ComponentRef<typeof TextInput>>(null);
  const urlField = useRef<ComponentRef<typeof TextInput>>(null);
  const viewport = useRef(0);
  const offset = useRef(0);

  useEffect(() => {
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(
      ios ? "keyboardWillShow" : "keyboardDidShow",
      () => setKeyboardVisible(true),
    );
    const hide = Keyboard.addListener(
      ios ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardVisible(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // 滚动区不包含底部操作栏。切换输入法或出现校验提示时，按实际可用高度重新定位。
  const reveal = () => {
    const content = scroll.current?.getInnerViewRef();
    const field = nameField.current?.isFocused()
      ? nameField.current
      : urlField.current;
    if (!content || !field?.isFocused() || !viewport.current) return;
    field.measureLayout(content, (_left, top, _width, height) => {
      if (!field.isFocused()) return;
      const margin = Math.min(12, Math.max(0, (viewport.current - height) / 2));
      const firstVisible = top - margin;
      const lastVisible = top + height + margin - viewport.current;
      let nextOffset = offset.current;
      if (offset.current > firstVisible) nextOffset = Math.max(0, firstVisible);
      else if (offset.current < lastVisible) nextOffset = lastVisible;
      if (Math.abs(nextOffset - offset.current) > 0.5) {
        scroll.current?.scrollTo({ y: nextOffset, animated: false });
      }
    });
  };

  const scrollProps = {
    ref: scroll,
    onLayout: ({ nativeEvent }: LayoutChangeEvent) => {
      viewport.current = nativeEvent.layout.height;
      reveal();
    },
    onContentSizeChange: reveal,
    onScroll: ({ nativeEvent }) => {
      offset.current = nativeEvent.contentOffset.y;
    },
    scrollEventThrottle: 16,
  } satisfies ScrollViewProps & { ref: typeof scroll };

  return { keyboardVisible, nameField, urlField, reveal, scrollProps };
}
