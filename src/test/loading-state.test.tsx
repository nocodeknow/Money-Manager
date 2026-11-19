import { StrictMode, Suspense, lazy } from "react";
import { act, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { FullScreenLoadingProvider } from "../components/ui/full-screen-loading-provider";
import { LoadingState } from "../components/ui/loading-state";

it("preserves the animation through session, lazy chunk and ledger handoffs", async () => {
  let finishChunk!: (value: { default: typeof LedgerLoading }) => void;
  function LedgerLoading() {
    return <LoadingState fullScreen label="Loading your ledger…" />;
  }
  const LazyLedger = lazy(
    () =>
      new Promise<{ default: typeof LedgerLoading }>((resolve) => {
        finishChunk = resolve;
      }),
  );
  function Startup({ stage }: { stage: "session" | "chunk" | "ready" }) {
    return (
      <StrictMode>
        <FullScreenLoadingProvider>
          {stage === "session" ? (
            <LoadingState fullScreen label="Checking your session…" />
          ) : stage === "chunk" ? (
            <Suspense fallback={<LoadingState fullScreen label="Opening your ledger…" />}>
              <LazyLedger />
            </Suspense>
          ) : (
            <p>Ledger ready</p>
          )}
        </FullScreenLoadingProvider>
      </StrictMode>
    );
  }
  const { container, rerender } = render(<Startup stage="session" />);
  const book = container.querySelector(".initial-loading-book");
  expect(book).not.toBeNull();
  rerender(<Startup stage="chunk" />);
  expect(screen.getByRole("status")).toHaveTextContent("Opening your ledger");
  expect(container.querySelector(".initial-loading-book")).toBe(book);
  await act(async () => finishChunk({ default: LedgerLoading }));
  expect(screen.getByRole("status")).toHaveTextContent("Loading your ledger");
  expect(container.querySelector(".initial-loading-book")).toBe(book);
  rerender(<Startup stage="ready" />);
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByText("Ledger ready")).toBeVisible();
});
