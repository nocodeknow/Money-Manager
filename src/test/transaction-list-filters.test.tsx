import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { createAppRouter } from "../router";

function mount(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<RouterProvider router={router} />);
  return router;
}
const descriptions = (table: HTMLElement) =>
  within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[2].textContent);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  ["10,000", ["Earnings"]],
  ["10000.00", ["Earnings"]],
  ["₹10,000.0", ["Earnings"]],
  ["10.01", ["Lunch"]],
])("matches the amount search %s regardless of separators or decimals", async (term, expected) => {
  const user = userEvent.setup();
  mount("/transactions");
  await screen.findByRole("table", { name: "Transactions" });
  await user.type(screen.getByRole("searchbox", { name: "Search transactions" }), term);
  await waitFor(() =>
    expect(descriptions(screen.getByRole("table", { name: "Transactions" }))).toEqual(expected),
  );
});

it("filters a parent category to its descendants, including split allocations", async () => {
  const user = userEvent.setup();
  const router = mount("/transactions");
  const table = await screen.findByRole("table", { name: "Transactions" });
  expect(descriptions(table)).toHaveLength(4);
  await user.click(screen.getByRole("button", { name: "Filter by category" }));
  await user.click(screen.getByRole("option", { name: "Daily expenses" }));
  await waitFor(() => expect(router.state.location.search.category).toBe("exp_daily"));
  expect(descriptions(screen.getByRole("table", { name: "Transactions" }))).toEqual([
    "Shared dinner",
    "Lunch",
  ]);
  await user.click(screen.getByRole("button", { name: "Filter by account or person" }));
  await user.click(screen.getByRole("option", { name: "Kotak" }));
  await waitFor(() => expect(router.state.location.search.accountId).toBe("acc_kotak"));
  expect(descriptions(screen.getByRole("table", { name: "Transactions" }))).toEqual(["Shared dinner"]);
});

it("filters by an inclusive date range", async () => {
  mount("/transactions?from=2026-09-26&to=2026-09-27");
  const table = await screen.findByRole("table", { name: "Transactions" });
  expect(descriptions(table)).toEqual(["Shared dinner", "Lunch"]);
});

it("offers Clear filters from the empty state on /transactions", async () => {
  const user = userEvent.setup();
  const router = mount("/transactions?q=nothing-matches&type=expense");
  expect(await screen.findByText("No transactions match these filters")).toBeInTheDocument();
  const clear = screen.getAllByRole("button", { name: "Clear filters" });
  expect(clear).toHaveLength(2);
  await user.click(clear[1]);
  const table = await screen.findByRole("table", { name: "Transactions" });
  expect(descriptions(table)).toHaveLength(4);
  expect(router.state.location.search.q).toBeUndefined();
  expect(router.state.location.search.type).toBeUndefined();
  expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
});

async function captureCsv(click: () => Promise<void>) {
  let blob: Blob | undefined;
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: vi.fn((value: Blob) => {
      blob = value;
      return "blob:csv";
    }),
    revokeObjectURL: vi.fn(),
  });
  const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  await click();
  expect(anchorClick).toHaveBeenCalledOnce();
  const download = anchorClick.mock.contexts[0] as HTMLAnchorElement;
  const text = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(blob!);
  });
  return { filename: download.download, lines: text.replace(/^\uFEFF/, "").split("\r\n") };
}

it("downloads the filtered transaction list as CSV", async () => {
  const user = userEvent.setup();
  mount("/transactions?type=expense");
  await screen.findByRole("table", { name: "Transactions" });
  const { filename, lines } = await captureCsv(() =>
    user.click(screen.getByRole("button", { name: "Download CSV" })),
  );
  expect(filename).toMatch(/^transactions-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(lines).toEqual([
    "Date,Type,Description,Category,Account / counterparty,Amount (INR),Note",
    "2026-09-26,Expense,Lunch,Daily expenses › Others,HDFC,10.01,",
    "",
  ]);
});

it("downloads a ledger CSV with signed amounts and running balances", async () => {
  const user = userEvent.setup();
  mount("/ledger?ledgerId=acc_hdfc&period=all");
  await screen.findByRole("table", { name: "Ledger" });
  const { filename, lines } = await captureCsv(() =>
    user.click(screen.getByRole("button", { name: "Download CSV" })),
  );
  expect(filename).toMatch(/^ledger-hdfc-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(lines[0]).toBe(
    "Date,Type,Description,Category,Account / counterparty,Amount (INR),Note,Running balance (INR)",
  );
  expect(lines.slice(1, -1)).toEqual([
    "2026-09-25,Income,Earnings,Earnings,Earnings,10000.00,,20000.00",
    "2026-09-26,Expense,Lunch,Daily expenses › Others,Daily expenses › Others,-10.01,,19989.99",
  ]);
});

it("links report categories to Transactions filtered by category and the selected month", async () => {
  const user = userEvent.setup();
  const router = mount("/reports?tab=categories&month=2026-09");
  await user.click(await screen.findByRole("link", { name: "View Daily expenses › Others transactions" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/transactions"));
  expect(router.state.location.search).toMatchObject({
    category: "exp_others",
    from: "2026-09-01",
    to: "2026-09-30",
  });
  const table = await screen.findByRole("table", { name: "Transactions" });
  expect(descriptions(table)).toEqual(["Shared dinner", "Lunch"]);
});
