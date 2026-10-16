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
