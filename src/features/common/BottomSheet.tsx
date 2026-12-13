import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "../../theme";
import { ScreenModal } from "./ScreenModal";

/** 表单与单选共用底部弹层。子组件的滚动区随键盘缩小，操作区留在底部。 */
export function BottomSheet({
  visible,
  close,
  children,
  testID,
  onDismiss,
}: {
  visible: boolean;
  close: () => void;
  children: ReactNode;
  testID?: string;
  onDismiss?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <ScreenModal
      visible={visible}
      transparent
      presentationStyle="overFullScreen"
      animationType="fade"
      onRequestClose={close}
      testID={testID}
      onDismiss={onDismiss}
    >
      <KeyboardAvoidingView
        style={sheet.frame}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          onPress={close}
          style={StyleSheet.absoluteFill}
        />
        <SafeAreaView
          edges={["top", "left", "right"]}
          pointerEvents="box-none"
          style={sheet.safe}
        >
          <View
            accessibilityViewIsModal
            style={[sheet.panel, { backgroundColor: colors.surface }]}
          >
            <SafeAreaView edges={["bottom"]} style={sheet.inner}>
              {children}
            </SafeAreaView>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </ScreenModal>
  );
}
const sheet = StyleSheet.create({
  frame: { flex: 1, justifyContent: "flex-end", backgroundColor: "#0008" },
  safe: { flexShrink: 1, maxHeight: "100%" },
  panel: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: "hidden",
    flexShrink: 1,
  },
  inner: { flexShrink: 1 },
});
