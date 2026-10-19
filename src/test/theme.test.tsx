import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PreferencesCard } from "../features/settings/preferences-security";
import {
  BACKGROUND_STORAGE_KEY,
  BACKGROUND_OPACITY_STORAGE_KEY,
  DEFAULT_BACKGROUND_OPACITY,
} from "../lib/background";
import { THEME_STORAGE_KEY } from "../lib/theme";
import { ThemeProvider } from "../providers/theme";

let media: MediaQueryList;
let listeners: Set<() => void>;
beforeEach(() => {
  localStorage.removeItem(THEME_STORAGE_KEY);
  localStorage.removeItem(BACKGROUND_STORAGE_KEY);
  localStorage.removeItem(BACKGROUND_OPACITY_STORAGE_KEY);
  listeners = new Set();
  media = {
    matches: true,
    addEventListener: vi.fn((_event, listener: () => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_event, listener: () => void) => listeners.delete(listener)),
  } as unknown as MediaQueryList;
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => media),
  );
});
afterEach(() => {
  localStorage.removeItem(THEME_STORAGE_KEY);
  localStorage.removeItem(BACKGROUND_STORAGE_KEY);
  localStorage.removeItem(BACKGROUND_OPACITY_STORAGE_KEY);
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.background;
  document.documentElement.style.removeProperty("--background-opacity");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const mount = () =>
  render(
    <ThemeProvider>
      <PreferencesCard />
    </ThemeProvider>,
  );
async function choose(label: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Appearance" }));
  await user.click(screen.getByRole("option", { name: label }));
}
function systemChange(dark: boolean) {
  Object.defineProperty(media, "matches", { value: dark, configurable: true });
  act(() => listeners.forEach((listener) => listener()));
}

it("defaults to system appearance, follows live changes, and cleans up listeners", () => {
  const view = mount();
  expect(screen.getByRole("button", { name: "Appearance" })).toHaveTextContent("System default");
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  systemChange(false);
  expect(document.documentElement).toHaveAttribute("data-theme", "light");
  view.unmount();
  expect(listeners.size).toBe(0);
});

it("saves explicit themes, restores them on remount, and returns to system mode", async () => {
  const first = mount();
  await choose("Light");
  systemChange(true);
  expect(document.documentElement).toHaveAttribute("data-theme", "light");
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  await choose("Dark");
  systemChange(false);
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  first.unmount();
  mount();
  expect(screen.getByRole("button", { name: "Appearance" })).toHaveTextContent("Dark");
  await choose("System default");
  expect(document.documentElement).toHaveAttribute("data-theme", "light");
  systemChange(true);
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
});

it("falls back for invalid preferences and stays usable when storage is blocked", async () => {
  localStorage.setItem(THEME_STORAGE_KEY, "invalid");
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("Blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Blocked");
  });
  mount();
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  await choose("Light");
  expect(document.documentElement).toHaveAttribute("data-theme", "light");
});

it("syncs preference changes and removal from another browser tab", () => {
  mount();
  act(() =>
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: THEME_STORAGE_KEY,
        newValue: "light",
        storageArea: localStorage,
      }),
    ),
  );
  expect(screen.getByRole("button", { name: "Appearance" })).toHaveTextContent("Light");
  expect(document.documentElement).toHaveAttribute("data-theme", "light");
  act(() =>
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: THEME_STORAGE_KEY,
        newValue: null,
        storageArea: localStorage,
      }),
    ),
  );
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
});

it("keeps Liquid Glass light, persists it, and removes it when returning to an existing theme", async () => {
  const first = mount();
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  await choose("Liquid Glass");
  expect(document.documentElement).toHaveAttribute("data-theme", "glass");
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("glass");
  systemChange(false);
  systemChange(true);
  expect(document.documentElement).toHaveAttribute("data-theme", "glass");
  first.unmount();
  mount();
  expect(screen.getByRole("button", { name: "Appearance" })).toHaveTextContent("Liquid Glass");
  expect(document.documentElement).toHaveAttribute("data-theme", "glass");
  await choose("System default");
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  await choose("Light");
  expect(document.documentElement).toHaveAttribute("data-theme", "light");
});

it("saves and restores a background independently of theme, then returns to Plain", async () => {
  const user = userEvent.setup();
  const first = mount();
  expect(screen.getByRole("button", { name: "Plain" })).toHaveAttribute("aria-pressed", "true");
  await user.click(screen.getByRole("button", { name: "Teal geometry" }));
  expect(document.documentElement).toHaveAttribute("data-background", "geometric");
  expect(localStorage.getItem(BACKGROUND_STORAGE_KEY)).toBe("geometric");
  await choose("Dark");
  expect(document.documentElement).toHaveAttribute("data-background", "geometric");
  await choose("Liquid Glass");
  expect(document.documentElement).toHaveAttribute("data-background", "geometric");
  first.unmount();
  mount();
  expect(screen.getByRole("button", { name: "Teal geometry" })).toHaveAttribute("aria-pressed", "true");
  expect(document.documentElement).toHaveAttribute("data-theme", "glass");
  await user.click(screen.getByRole("button", { name: "Plain" }));
  expect(document.documentElement).toHaveAttribute("data-background", "plain");
  expect(document.documentElement).toHaveAttribute("data-theme", "glass");
});

it("syncs background changes across tabs and resets an invalid or cleared preference", () => {
  localStorage.setItem(BACKGROUND_STORAGE_KEY, "unknown");
  mount();
  expect(document.documentElement).toHaveAttribute("data-background", "plain");
  for (const [value, expected] of [
    ["geometric", "geometric"],
    [null, "plain"],
  ]) {
    act(() =>
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: BACKGROUND_STORAGE_KEY,
          newValue: value,
          storageArea: localStorage,
        }),
      ),
    );
    expect(document.documentElement).toHaveAttribute("data-background", expected);
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  }
});

it("previews background opacity live, restores it after remount, and resets it", async () => {
  const user = userEvent.setup();
  const first = mount();
  expect(screen.getByRole("slider", { name: "Background opacity" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Teal geometry" }));
  const slider = screen.getByRole("slider", { name: "Background opacity" });
  expect(slider).toHaveValue(String(DEFAULT_BACKGROUND_OPACITY));
  fireEvent.change(slider, { target: { value: "65" } });
  expect(document.documentElement.style.getPropertyValue("--background-opacity")).toBe("65%");
  expect(localStorage.getItem(BACKGROUND_OPACITY_STORAGE_KEY)).toBe("65");
  await choose("Liquid Glass");
  expect(slider).toHaveValue("65");
  first.unmount();
  mount();
  expect(screen.getByRole("slider", { name: "Background opacity" })).toHaveValue("65");
  await user.click(screen.getByRole("button", { name: "Reset" }));
  expect(document.documentElement.style.getPropertyValue("--background-opacity")).toBe(
    `${DEFAULT_BACKGROUND_OPACITY}%`,
  );
  expect(localStorage.getItem(BACKGROUND_OPACITY_STORAGE_KEY)).toBe(String(DEFAULT_BACKGROUND_OPACITY));
});

it("clamps stored opacity, synchronizes changes from other tabs, and falls back on removal", () => {
  localStorage.setItem(BACKGROUND_OPACITY_STORAGE_KEY, "999");
  mount();
  expect(document.documentElement.style.getPropertyValue("--background-opacity")).toBe("100%");
  for (const [value, expected] of [
    ["0", "0%"],
    ["invalid", `${DEFAULT_BACKGROUND_OPACITY}%`],
    [null, `${DEFAULT_BACKGROUND_OPACITY}%`],
  ]) {
    act(() =>
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: BACKGROUND_OPACITY_STORAGE_KEY,
          newValue: value,
          storageArea: localStorage,
        }),
      ),
    );
    expect(document.documentElement.style.getPropertyValue("--background-opacity")).toBe(expected);
  }
});
