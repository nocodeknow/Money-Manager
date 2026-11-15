import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ImportMethodsCard } from "../features/settings/import-methods";
import { StoreProvider } from "../store";
import { apiRepository } from "../data/repository";
it("switches exclusively between imports and allows turning all methods off", async () => {
  const user = userEvent.setup();
  render(
    <StoreProvider>
      <ImportMethodsCard />
    </StoreProvider>,
  );
  const local = await screen.findByRole("switch", { name: "JSON upload" });
  const sheets = screen.getByRole("switch", { name: "Google Sheets" });
  expect(local).toHaveAttribute("aria-checked", "true");
  expect(sheets).toHaveAttribute("aria-checked", "false");
  await user.click(sheets);
  await waitFor(() => expect(sheets).toHaveAttribute("aria-checked", "true"));
  expect(local).toHaveAttribute("aria-checked", "false");
  await user.click(sheets);
  await waitFor(() => expect(sheets).toHaveAttribute("aria-checked", "false"));
  expect((await apiRepository.loadImportSettings()).enabledMethods).toEqual([]);
});
it("retains the selected method when saving fails", async () => {
  vi.spyOn(apiRepository, "saveImportSettings").mockRejectedValueOnce(new Error("Save failed"));
  render(
    <StoreProvider>
      <ImportMethodsCard />
    </StoreProvider>,
  );
  await userEvent.click(await screen.findByRole("switch", { name: "Google Sheets" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Save failed");
  expect(screen.getByRole("switch", { name: "JSON upload" })).toHaveAttribute("aria-checked", "true");
});
