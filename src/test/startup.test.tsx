import { StrictMode } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import App from "../App";
import { FullScreenLoadingProvider } from "../components/ui/full-screen-loading-provider";
import { apiRepository } from "../data/repository";
import type { AppState } from "../state/store-model";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

it("opens the real owner app without replacing the startup animation or exposing the ledger early", async () => {
  window.history.replaceState(null, "", "/");
  let session!: (value: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          session = resolve;
        }),
    ),
  );
  const snapshot = apiRepository.initialSnapshot!;
  delete apiRepository.initialSnapshot;
  let finishSnapshot!: (value: AppState) => void;
  vi.spyOn(apiRepository, "loadSnapshot").mockImplementation(
    () =>
      new Promise((resolve) => {
        finishSnapshot = resolve;
      }),
  );
  const { container } = render(
    <StrictMode>
      <FullScreenLoadingProvider>
        <App />
      </FullScreenLoadingProvider>
    </StrictMode>,
  );
  const book = container.querySelector(".initial-loading-book");
  expect(book).not.toBeNull();
  expect(screen.queryByRole("navigation")).toBeNull();
  await act(async () =>
    session(
      Response.json({
        mode: "cloud",
        configured: true,
        user: { name: "Owner", email: "owner@example.test", role: "admin", passwordSet: true },
      }),
    ),
  );
  await waitFor(() => expect(apiRepository.loadSnapshot).toHaveBeenCalled(), { timeout: 5000 });
  expect(screen.getByRole("status")).toHaveTextContent("Loading your ledger");
  expect(container.querySelector(".initial-loading-book")).toBe(book);
  expect(screen.queryByRole("navigation")).toBeNull();
  await act(async () => finishSnapshot(snapshot));
  expect(await screen.findByRole("link", { name: "Overview" })).toBeVisible();
  expect(container.querySelector(".initial-loading-book")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});
