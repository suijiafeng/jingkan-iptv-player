import { t } from "../i18n/core";
import { useLanguage } from "../i18n/react";
import React, { Component, type ReactNode } from "react";
import { ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Heading, Notice } from "./ui";
import { createThemedStyles, useTheme } from "../theme";

/**
 * 渲染和生命周期故障的最后一道恢复边界。失败子树会卸载并释放会话；
 * 重试会创建全新子树。绝不保留、展示或转发错误对象，因为它可能含来源令牌。
 * 异步操作和事件处理函数仍应自行处理错误。
 */
export class AppErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean; generation: number }
> {
  state = { failed: false, generation: 0 };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    // 刻意不接入应用日志或错误上报服务。
  }

  private retry = () => {
    this.setState(({ generation }) => ({
      failed: false,
      generation: generation + 1,
    }));
  };

  render() {
    if (this.state.failed) return <RecoveryScreen onRetry={this.retry} />;

    return (
      <React.Fragment key={this.state.generation}>
        {this.props.children}
      </React.Fragment>
    );
  }
}

function RecoveryScreen({ onRetry }: { onRetry: () => void }) {
  const { styles } = useTheme();
  const recoveryStyles = useRecoveryStyles();
  useLanguage();
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        contentContainerStyle={recoveryStyles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Heading title={t("app.name")} />
        <Notice
          title={t("app.screenFailed")}
          body={t("app.screenFailedHint")}
          error
        />
        <Button label={t("app.reopen")} onPress={onRetry} />
      </ScrollView>
    </SafeAreaView>
  );
}

const useRecoveryStyles = createThemedStyles(({ styles }) => ({
  content: { ...styles.content, flexGrow: 1, justifyContent: "center" },
}));
