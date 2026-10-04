import { useCallback, useEffect, useState, type ReactNode } from "react";
import { applyTheme, parseTheme, readTheme, THEME_STORAGE_KEY, type ThemePreference } from "../lib/theme";
import { ThemeContext } from "../theme-context";

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setTheme] = useState(readTheme);
  const setPreference = useCallback((value: ThemePreference) => {
    applyTheme(value);
    setTheme(value);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, value);
    } catch {
      // Appearance remains usable when browser storage is unavailable.
    }
  }, []);

  useEffect(() => {
    applyTheme(preference);
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onSystemChange = () => applyTheme(preference);
    media?.addEventListener("change", onSystemChange);
    return () => media?.removeEventListener("change", onSystemChange);
  }, [preference]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) return;
      if (event.key === THEME_STORAGE_KEY || event.key === null) {
        const value = parseTheme(event.newValue);
        applyTheme(value);
        setTheme(value);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return <ThemeContext.Provider value={{ preference, setPreference }}>{children}</ThemeContext.Provider>;
}
