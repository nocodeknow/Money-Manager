import { useCallback, useEffect, useState, type ReactNode } from "react";
import { applyTheme, parseTheme, readTheme, THEME_STORAGE_KEY, type ThemePreference } from "../lib/theme";
import {
  applyBackground,
  readBackground,
  parseBackground,
  BACKGROUND_STORAGE_KEY,
  type BackgroundPreference,
} from "../lib/background";
import { ThemeContext } from "../theme-context";

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [background, setBackgroundState] = useState(readBackground);
  const setBackground = useCallback((value: BackgroundPreference) => {
    applyBackground(value);
    setBackgroundState(value);
    try {
      localStorage.setItem(BACKGROUND_STORAGE_KEY, value);
    } catch {
      // Background selection remains usable when storage is unavailable.
    }
  }, []);
  useEffect(() => applyBackground(background), [background]);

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
      if (event.key === BACKGROUND_STORAGE_KEY || event.key === null) {
        const value = parseBackground(event.newValue);
        applyBackground(value);
        setBackgroundState(value);
      }
      if (event.key === THEME_STORAGE_KEY || event.key === null) {
        const value = parseTheme(event.newValue);
        applyTheme(value);
        setTheme(value);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return (
    <ThemeContext.Provider value={{ preference, setPreference, background, setBackground }}>
      {children}
    </ThemeContext.Provider>
  );
}
