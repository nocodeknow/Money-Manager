import { afterEach, expect, it, vi } from "vitest";
import { measureStartupPhase } from "../lib/startup-performance";
afterEach(() => vi.unstubAllGlobals());
it("records fixed phase names and preserves success and failure results", async () => {
  const measure = vi.fn();
  vi.stubGlobal("performance", { now: () => 42, measure });
  expect(await measureStartupPhase("session", async () => "ok")).toBe("ok");
  const error = new Error("offline");
  await expect(
    measureStartupPhase("snapshot-download", async () => {
      throw error;
    }),
  ).rejects.toBe(error);
  expect(measure.mock.calls.map(([name]) => name)).toEqual([
    "money-manager:session",
    "money-manager:snapshot-download",
  ]);
});
it("keeps diagnostics failures from breaking the app", async () => {
  vi.stubGlobal("performance", {
    now: () => 42,
    measure: () => {
      throw new Error("unsupported");
    },
  });
  expect(await measureStartupPhase("route", async () => "ready")).toBe("ready");
});

it("records readiness once after paint frames and cancels abandoned mounts", async () => {
  vi.resetModules();
  const { scheduleLedgerReady } = await import("../lib/startup-performance");
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  const measure = vi.fn();
  vi.stubGlobal("performance", { now: () => 100, measure });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (key: number) => {
    frames.delete(key);
  });
  const flush = () => {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach((callback) => callback(0));
  };
  const abandoned = scheduleLedgerReady();
  flush();
  abandoned();
  flush();
  expect(measure).not.toHaveBeenCalled();
  scheduleLedgerReady();
  flush();
  expect(measure).not.toHaveBeenCalled();
  flush();
  scheduleLedgerReady();
  flush();
  expect(measure).toHaveBeenCalledExactlyOnceWith("money-manager:ledger-ready", { start: 0, end: 100 });
});
