export const BACKGROUND_STORAGE_KEY = "money-manager.background";
export const backgrounds = [
  { value: "plain", label: "Plain" },
  { value: "geometric", label: "Teal geometry" },
] as const;
export type BackgroundPreference = (typeof backgrounds)[number]["value"];

export function parseBackground(value: string | null): BackgroundPreference {
  return value === "geometric" ? value : "plain";
}

export function readBackground(): BackgroundPreference {
  try {
    return parseBackground(localStorage.getItem(BACKGROUND_STORAGE_KEY));
  } catch {
    return "plain";
  }
}

export function applyBackground(value: BackgroundPreference) {
  document.documentElement.dataset.background = value;
}

export const BACKGROUND_OPACITY_STORAGE_KEY = "money-manager.background-opacity";
export const DEFAULT_BACKGROUND_OPACITY = 18;

export function parseBackgroundOpacity(value: string | null): number {
  const number = value === null || value.trim() === "" ? NaN : Number(value);
  return Number.isFinite(number)
    ? Math.max(0, Math.min(100, Math.round(number)))
    : DEFAULT_BACKGROUND_OPACITY;
}

export function readBackgroundOpacity(): number {
  try {
    return parseBackgroundOpacity(localStorage.getItem(BACKGROUND_OPACITY_STORAGE_KEY));
  } catch {
    return DEFAULT_BACKGROUND_OPACITY;
  }
}

export function applyBackgroundOpacity(value: number) {
  document.documentElement.style.setProperty("--background-opacity", `${value}%`);
}
