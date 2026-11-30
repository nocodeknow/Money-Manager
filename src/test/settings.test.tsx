import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import type { LedgerCatalog } from "../../shared/contracts";
import { selectableCategories } from "../../shared/categories";
import { AccountSelect, CategorySelect } from "../components/shared";
import { LedgerManagement } from "../features/settings/ledger-management";
import { categoryPath, categoryReport } from "../lib/ledger";
import { StoreProvider, useLedgerStore } from "../store";
import { fixture } from "./fixtures/ledger";
import { memoryRepository } from "./fixtures/repository";

function Snapshot() {
  const { state } = useLedgerStore();
  return <output aria-label="Saved snapshot">{JSON.stringify(state)}</output>;
}
const saved = () => JSON.parse(screen.getByLabelText("Saved snapshot").textContent!) as typeof fixture;

it("retains failed settings edits and waits for confirmation before changing the ledger", async () => {
  const repository = memoryRepository();
  let confirm!: (value: LedgerCatalog) => void;
  repository.updateAccount = vi
    .fn()
    .mockRejectedValueOnce(new Error("Save unavailable"))
    .mockImplementationOnce(
      () =>
        new Promise<LedgerCatalog>((resolve) => {
          confirm = resolve;
        }),
    );
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <Snapshot />
      <LedgerManagement mode="account" />
    </StoreProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Edit HDFC" }));
  await user.click(screen.getByRole("button", { name: "Account type" }));
  await user.click(screen.getByRole("option", { name: "Wallet" }));
  const name = screen.getByLabelText("Name");
  await user.clear(name);
  await user.type(name, "Savings");
  const opening = screen.getByLabelText("Opening balance (₹)");
  await user.clear(opening);
  await user.type(opening, "-12.34");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Save unavailable");
  expect(name).toHaveValue("Savings");
  expect(saved()).toEqual(fixture);
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(repository.updateAccount).toHaveBeenCalledTimes(2));
  expect(name).toBeDisabled();
  await user.keyboard("{Escape}");
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(saved()).toEqual(fixture);
  const updated = {
    ...fixture.accounts[0],
    name: "Savings",
    kind: "wallet" as const,
    openingBalance: -12.34,
  };
  await act(async () =>
    confirm({
      accounts: [updated, ...fixture.accounts.slice(1)],
      people: fixture.people,
      categories: fixture.categories,
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(saved().accounts[0]).toEqual(updated);
  expect(saved().transactions).toEqual(fixture.transactions);
});
it("only enables account archiving for a zero balance after saved transactions", () => {
  render(
    <StoreProvider repository={memoryRepository()}>
      <LedgerManagement mode="account" />
    </StoreProvider>,
  );
  expect(screen.getByRole("button", { name: "Archive HDFC" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Archive Kotak" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Archive IDFC" })).toBeEnabled();
});
it("shows person artwork by ledger ID in settings and falls back to initials", () => {
  const snapshot = {
    ...fixture,
    people: [...fixture.people, { id: "per_joe", name: "Joseph", openingBalance: 0, openedOn: "2026-04-01" }],
  };
  const repository = { ...memoryRepository(), initialSnapshot: snapshot, loadSnapshot: async () => snapshot };
  render(
    <StoreProvider repository={repository}>
      <LedgerManagement mode="person" />
    </StoreProvider>,
  );

  const joseph = screen.getByRole("rowheader", { name: "Joseph" });
  expect(within(joseph).getByAltText("")).toHaveAttribute("src", expect.stringContaining("joe-avatar.webp"));
  const alex = screen.getByRole("rowheader", { name: "Alex" });
  expect(within(alex).getByText("A")).toHaveAttribute("aria-hidden", "true");
});
it("keeps failed archive operations unchanged and restores archived accounts", async () => {
  const repository = memoryRepository();
  const archive = repository.setLedgerArchived;
  repository.setLedgerArchived = vi
    .fn()
    .mockRejectedValueOnce(new Error("Archive unavailable"))
    .mockImplementation(archive);
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <Snapshot />
      <LedgerManagement mode="account" />
    </StoreProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Archive Kotak" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Archive unavailable");
  expect(saved()).toEqual(fixture);
  await user.click(screen.getByRole("button", { name: "Archive Kotak" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Edit Kotak" })).not.toBeInTheDocument());
  await user.click(screen.getByLabelText("Show archived"));
  await user.click(screen.getByRole("button", { name: "Restore Kotak" }));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Restore Kotak" })).not.toBeInTheDocument(),
  );
  await user.click(screen.getByRole("switch", { name: "Show archived" }));
  expect(await screen.findByRole("button", { name: "Archive Kotak" })).toBeInTheDocument();
  expect(saved().accounts[1].archived).toBe(false);
  expect(saved().transactions).toEqual(fixture.transactions);
});
it("creates a nested category with a stable ID after a failed save and excludes descendants from parent choices", async () => {
  const repository = memoryRepository();
  const create = repository.saveCategory;
  repository.saveCategory = vi
    .fn()
    .mockRejectedValueOnce(new Error("Category unavailable"))
    .mockImplementation(create);
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <Snapshot />
      <LedgerManagement mode="category" />
    </StoreProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Add category" }));
  await user.type(screen.getByLabelText("Name"), "Meals");
  await user.click(screen.getByRole("button", { name: "Parent category" }));
  await user.click(screen.getByRole("option", { name: "Daily expenses" }));
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Category unavailable");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const save = vi.mocked(repository.saveCategory);
  expect(save.mock.calls[0][0].id).toBe(save.mock.calls[1][0].id);
  expect(saved().categories.at(-1)).toMatchObject({ name: "Meals", parentId: "exp_daily", kind: "expense" });
  await user.click(screen.getByRole("button", { name: "Edit Daily expenses" }));
  expect(screen.getByLabelText("Type")).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Parent category" }));
  expect(
    within(screen.getByRole("listbox", { name: "Parent category" })).getAllByRole("option"),
  ).toHaveLength(1);
});
it("accepts signed person opening corrections and rejects sub-paise amounts before saving", async () => {
  const repository = memoryRepository();
  repository.updatePerson = vi.fn(repository.updatePerson);
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <Snapshot />
      <LedgerManagement mode="person" />
    </StoreProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Edit Friends" }));
  const opening = screen.getByLabelText("Opening balance (₹)");
  await user.clear(opening);
  await user.type(opening, "1.001");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(repository.updatePerson).not.toHaveBeenCalled();
  await user.clear(opening);
  await user.type(opening, "-2.01");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(saved().people[0].openingBalance).toBe(-2.01);
});
it("hides archived ledgers from new choices and keeps original references available for historical editing", async () => {
  const user = userEvent.setup();
  const accounts = fixture.accounts.map((record) => ({ ...record, archived: record.id === "acc_hdfc" }));
  const categories = fixture.categories.map((record) => ({ ...record, archived: record.id === "exp_daily" }));
  const props = { id: "choice", accounts, people: fixture.people, value: "", onChange: vi.fn() };
  const mount = render(<AccountSelect {...props} />);
  await user.click(screen.getByRole("button", { name: "Account" }));
  expect(screen.queryByRole("option", { name: "HDFC" })).not.toBeInTheDocument();
  await user.keyboard("{Escape}");
  mount.rerender(<AccountSelect {...props} preservedIds={new Set(["acc_hdfc"])} />);
  await user.click(screen.getByRole("button", { name: "Account" }));
  expect(screen.getByRole("option", { name: "HDFC" })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  mount.rerender(
    <CategorySelect id="category" kind="expense" categories={categories} value="" onChange={vi.fn()} />,
  );
  await user.click(screen.getByRole("button", { name: "Category" }));
  expect(screen.queryByRole("option", { name: /Others/ })).not.toBeInTheDocument();
  await user.keyboard("{Escape}");
  mount.rerender(
    <CategorySelect
      id="category"
      kind="expense"
      categories={categories}
      value="exp_others"
      onChange={vi.fn()}
      preservedIds={new Set(["exp_others"])}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Category" }));
  expect(screen.getByRole("option", { name: /Others/ })).toBeInTheDocument();
});
it("counts direct parent, nested and archived category allocations exactly once", () => {
  const categories = [
    ...fixture.categories,
    { id: "exp_meals", name: "Meals", kind: "expense" as const, parentId: "exp_others", archived: true },
  ];
  const report = categoryReport(
    categories,
    "expense",
    new Map([
      ["exp_daily", 1.01],
      ["exp_others", 2.02],
      ["exp_meals", 3.03],
    ]),
  );
  expect(report.total).toBe(6.06);
  expect(report.parents[0].kids).toHaveLength(3);
  expect(categoryPath("exp_meals", categories)).toBe("Daily expenses › Others › Meals");
  expect(selectableCategories(categories, "expense")).toHaveLength(0);
  expect(selectableCategories(categories, "income").map((category) => category.id)).toEqual(["inc_earnings"]);
});

it("requires a settled person balance and allows restoration without changing transactions", async () => {
  const repository = memoryRepository();
  repository.initialSnapshot!.people[1].openingBalance = 100;
  repository.initialSnapshot!.people[0].archived = true;
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <Snapshot />
      <LedgerManagement mode="person" />
    </StoreProvider>,
  );
  expect(screen.getByRole("button", { name: "Archive Alex" })).toBeEnabled();
  await user.click(screen.getByLabelText("Show archived"));
  expect(screen.getByRole("button", { name: "Restore Friends" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Restore Friends" }));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Restore Friends" })).not.toBeInTheDocument(),
  );
  await user.click(screen.getByRole("switch", { name: "Show archived" }));
  expect(await screen.findByRole("button", { name: "Archive Friends" })).toBeDisabled();
  expect(saved().transactions).toEqual(fixture.transactions);
});

it.each(["account", "person"] as const)(
  "shows only archived %s records when the switch is on",
  async (mode) => {
    const repository = memoryRepository();
    const records =
      mode === "account" ? repository.initialSnapshot!.accounts : repository.initialSnapshot!.people;
    records[0].archived = true;
    const user = userEvent.setup();
    render(
      <StoreProvider repository={repository}>
        <LedgerManagement mode={mode} />
      </StoreProvider>,
    );
    expect(screen.queryByRole("columnheader", { name: "Status" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `Edit ${records[0].name}` })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Edit ${records[1].name}` })).toBeInTheDocument();
    const toggle = screen.getByRole("switch", { name: "Show archived" });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: `Restore ${records[0].name}` })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `Edit ${records[1].name}` })).not.toBeInTheDocument();
    await user.click(toggle);
    expect(screen.getByRole("button", { name: `Edit ${records[1].name}` })).toBeInTheDocument();
  },
);

it("groups category names under Expense and Income without repeating type labels or paths", () => {
  render(
    <StoreProvider repository={memoryRepository()}>
      <LedgerManagement mode="category" />
    </StoreProvider>,
  );
  const expense = screen.getByRole("region", { name: "Expense" });
  const income = screen.getByRole("region", { name: "Income" });
  expect(within(expense).getByText("Daily expenses")).toBeInTheDocument();
  expect(within(expense).getByText("Others", { exact: true })).toBeInTheDocument();
  expect(within(expense).queryByText("Earnings")).not.toBeInTheDocument();
  expect(within(income).getByText("Earnings")).toBeInTheDocument();
  expect(within(income).queryByText("Others")).not.toBeInTheDocument();
  expect(screen.getAllByText("Expense", { exact: true })).toHaveLength(1);
  expect(screen.getAllByText("Income", { exact: true })).toHaveLength(1);
  expect(screen.queryByText("Daily expenses › Others", { exact: true })).not.toBeInTheDocument();
});

it("shows the actual category hierarchy without hiding specially named parents", () => {
  const categories = [
    { id: "exp_root", name: "Expenses", kind: "expense" as const, parentId: null },
    { id: "exp_fuel", name: "Fuel", kind: "expense" as const, parentId: "exp_root" },
    { id: "exp_travel", name: "Travel", kind: "expense" as const, parentId: "exp_root" },
    { id: "exp_taxi", name: "Taxi", kind: "expense" as const, parentId: "exp_travel" },
    { id: "inc_root", name: "Income", kind: "income" as const, parentId: null },
    { id: "inc_salary", name: "Salary", kind: "income" as const, parentId: "inc_root" },
  ];
  const before = structuredClone(categories);
  expect(categoryPath("exp_fuel", categories)).toBe("Expenses › Fuel");
  expect(categoryPath("inc_salary", categories)).toBe("Income › Salary");
  expect(categoryPath("exp_taxi", categories)).toBe("Expenses › Travel › Taxi");
  expect(categoryPath("exp_root", categories)).toBe("Expenses");
  expect(categoryPath("exp_fuel", [{ ...categories[0], name: "Expense" }, ...categories.slice(1)])).toBe(
    "Expense › Fuel",
  );
  expect(categories).toEqual(before);
});

it("offers delete only inside edit and removes an unused account after confirmation", async () => {
  const repository = memoryRepository();
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <Snapshot />
      <LedgerManagement mode="account" />
    </StoreProvider>,
  );
  expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Edit IDFC" }));
  await user.click(screen.getByRole("button", { name: "Delete" }));
  expect(saved().accounts.some((account) => account.id === "acc_idfc")).toBe(true);
  await user.click(screen.getByRole("button", { name: "Confirm delete" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(saved().accounts.some((account) => account.id === "acc_idfc")).toBe(false);
  expect(saved().transactions).toEqual(fixture.transactions);
});

it.each([
  ["account", "HDFC"],
  ["person", "Friends"],
  ["category", "Daily expenses › Others"],
  ["category", "Daily expenses"],
] as const)("blocks deletion of a used %s or parent in edit", async (mode, name) => {
  const user = userEvent.setup();
  render(
    <StoreProvider repository={memoryRepository()}>
      <LedgerManagement mode={mode} />
    </StoreProvider>,
  );
  await user.click(screen.getByRole("button", { name: `Edit ${name}` }));
  expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
});
