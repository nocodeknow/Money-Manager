export type ThemePreference = "light" | "dark" | "system" | "glass";
export const THEME_STORAGE_KEY = "money-manager.theme";

export function parseTheme(value: string | null): ThemePreference {
  return value === "light" || value === "dark" || value === "glass" ? value : "system";
}

export function readTheme(): ThemePreference {
  try {
    return parseTheme(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

export function applyTheme(preference: ThemePreference) {
  const dark =
    preference === "dark" ||
    (preference === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = preference === "glass" ? "glass" : dark ? "dark" : "light";
}
