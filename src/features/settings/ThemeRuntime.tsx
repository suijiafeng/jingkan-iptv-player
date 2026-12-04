import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useColorScheme } from "react-native";
import type { Repository } from "../../data/repository";
import { ThemeModeContext } from "../../theme";
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_SETTING,
  type ThemePreference,
} from "./themePreference";

interface ThemeControls {
  preference: ThemePreference;
  applyPreference: (preference: ThemePreference) => void;
  savePreference: (
    repo: Pick<Repository, "setSetting">,
    preference: ThemePreference,
  ) => Promise<void>;
}

const ThemeControlsContext = createContext<ThemeControls | null>(null);

export function ThemeRuntime({ children }: { children: ReactNode }) {
  const [preference, applyPreference] = useState<ThemePreference>(
    DEFAULT_THEME_PREFERENCE,
  );
  const system = useColorScheme();
  const mode = preference === "system" ? (system ?? "dark") : preference;
  const controls = useMemo<ThemeControls>(
    () => ({
      preference,
      applyPreference,
      async savePreference(repo, value) {
        await repo.setSetting(THEME_SETTING, value);
        applyPreference(value);
      },
    }),
    [preference],
  );
  return (
    <ThemeControlsContext.Provider value={controls}>
      <ThemeModeContext.Provider value={mode}>
        {children}
      </ThemeModeContext.Provider>
    </ThemeControlsContext.Provider>
  );
}

export function useThemePreference() {
  const controls = useContext(ThemeControlsContext);
  if (!controls) throw new Error("ThemeRuntime is required");
  return controls;
}
