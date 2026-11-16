import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { InstallApp } from "../components/install-app";
import { initializePwa } from "../lib/pwa";

let dispose: () => void;
beforeEach(() => {
  dispose = initializePwa();
});
afterEach(() => {
  dispose();
  vi.restoreAllMocks();
});

it("shows installation instructions when no browser prompt is available", async () => {
  render(<InstallApp />);
  const user = userEvent.setup();
  const button = screen.getByRole("button", { name: "Install app" });
  await user.click(button);
  expect(screen.getByRole("dialog", { name: "Install Money Manager" })).toHaveTextContent(
    "Add to Home Screen",
  );
  await user.keyboard("{Escape}");
  expect(button).toHaveFocus();
});

it.each(["accepted", "dismissed"])("uses a captured browser prompt once when %s", async (outcome) => {
  const prompt = vi.fn().mockResolvedValue(undefined);
  const event = new Event("beforeinstallprompt", { cancelable: true });
  Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome }) });
  // The event can arrive before the authenticated portal is mounted.
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  render(<InstallApp />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Install app" }));
  expect(prompt).toHaveBeenCalledOnce();
  await user.click(screen.getByRole("button", { name: "Install app" }));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(prompt).toHaveBeenCalledOnce();
});

it("hides the install icon after successful installation", () => {
  render(<InstallApp />);
  act(() => window.dispatchEvent(new Event("appinstalled")));
  expect(screen.queryByRole("button", { name: "Install app" })).not.toBeInTheDocument();
});

it("recovers with instructions when the native prompt fails", async () => {
  const event = new Event("beforeinstallprompt", { cancelable: true });
  Object.assign(event, {
    prompt: vi.fn().mockRejectedValue(new Error("unavailable")),
    userChoice: Promise.resolve({ outcome: "dismissed" }),
  });
  window.dispatchEvent(event);
  render(<InstallApp />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Install app" }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
});
