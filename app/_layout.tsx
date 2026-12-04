import React, { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { NavigationBar } from "expo-navigation-bar";
import { setBackgroundColorAsync } from "expo-system-ui";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppErrorBoundary } from "../src/components/AppErrorBoundary";
import { LanguageRuntime } from "../src/i18n/react";
import { ThemeRuntime } from "../src/features/settings/ThemeRuntime";
import { useTheme } from "../src/theme";

export default function Layout() {
  return (
    <LanguageRuntime>
      <ThemeRuntime>
        <SafeAreaProvider>
          <ThemedStack />
        </SafeAreaProvider>
      </ThemeRuntime>
    </LanguageRuntime>
  );
}

function ThemedStack() {
  const { colors, mode } = useTheme();
  const systemBarStyle = mode === "light" ? "dark" : "light";
  useEffect(() => {
    // The stack still supplies a matching background if the native API fails.
    void setBackgroundColorAsync(colors.bg).catch(() => undefined);
  }, [colors.bg]);
  return (
    <>
      <StatusBar style={systemBarStyle} />
      <NavigationBar style={systemBarStyle} />
      <AppErrorBoundary>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.bg },
          }}
        />
      </AppErrorBoundary>
    </>
  );
}
