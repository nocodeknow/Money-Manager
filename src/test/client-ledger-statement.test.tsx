import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ClientLedgerStatement } from "../components/client-ledger-statement";
import { inr, statementDate, todayIST } from "../lib/format";

describe("Client person ledger", () => {
  it("formats statement dates with ordinal suffixes", () => {
    for (const [day, label] of [
      [1, "1st"],
      [2, "2nd"],
      [3, "3rd"],
      [11, "11th"],
      [12, "12th"],
      [13, "13th"],
      [16, "16th"],
      [21, "21st"],
      [22, "22nd"],
      [23, "23rd"],
      [31, "31st"],
    ] as const) {
      expect(statementDate(`2026-10-${String(day).padStart(2, "0")}`)).toBe(`${label} Oct 2026`);
    }
  });
  it("rounds displayed rupees without changing the default financial format", () => {
    expect(inr(11113.41, { paise: false })).toBe("₹11,113");
    expect(inr(-353.7, { paise: false })).toBe("−₹354");
    expect(inr(353.7)).toBe("₹353.70");
  });
  it("keeps signed person balances and preserves unsigned colored amounts", async () => {
    render(
      <ClientLedgerStatement
        statement={{
          id: "person",
          name: "Client",
          openedOn: "2020-01-01",
          openingBalance: -20,
          closingBalance: 5,
          entries: [
            {
              id: "a",
              date: "2020-01-02",
              description: "Credit remaining",
              debit: 15,
              credit: 0,
              balance: -5,
            },
            { id: "b", date: "2020-01-03", description: "Amount owed", debit: 10, credit: 0, balance: 5 },
          ],
        }}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "All" }));
    const creditRow = screen.getByText("Credit remaining").closest("tr")!;
    const owedRow = screen.getByText("Amount owed").closest("tr")!;
    expect(within(creditRow).getByTitle("You are owed")).toHaveTextContent("₹5");
    expect(within(creditRow).getByTitle("You are owed")).not.toHaveClass("text-red-11");
    expect(within(owedRow).getByTitle("You owe")).toHaveTextContent("−₹5");
    expect(within(owedRow).getByTitle("You owe")).not.toHaveClass("text-red-11");
    expect(screen.getByLabelText("Ledger opening balance")).toHaveTextContent("₹20");
    expect(within(owedRow).getByTitle("Reduces your balance")).toHaveTextContent("₹10");
    expect(within(owedRow).getByTitle("Reduces your balance")).toHaveClass("text-red-11");
  });
  it("uses person balances and searches descriptions without recalculating running balances", async () => {
    const user = userEvent.setup();
    render(
      <ClientLedgerStatement
        statement={{
          id: "person",
          name: "Client",
          openedOn: "2020-01-01",
          openingBalance: 100,
          closingBalance: 125,
          entries: [
            { id: "a", date: "2020-01-02", description: "Lunch", debit: 50, credit: 0, balance: 150 },
            { id: "b", date: "2020-01-02", description: "Repayment", debit: 0, credit: 25, balance: 125 },
          ],
        }}
      />,
    );
    expect(screen.queryByRole("button", { name: "7 Days" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "15 Days" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "30 Days" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "30 Days" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Lunch")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getByLabelText("Ledger opening balance")).toHaveTextContent(inr(-100, { paise: false }));
    expect(screen.getByLabelText("Ledger opening balance")).toHaveTextContent("Opening balance");
    expect(screen.getByLabelText("Ledger opening balance").previousElementSibling).toHaveTextContent(
      "1st Jan 2020",
    );
    expect(screen.queryByText("Client")).not.toBeInTheDocument();
    expect(screen.getByText(inr(-150, { paise: false }))).toHaveClass("text-sand-12");
    expect(screen.getAllByText("2nd Jan 2020")).toHaveLength(1);
    expect(screen.getAllByRole("columnheader")).toHaveLength(3);
    await user.type(screen.getByRole("searchbox"), "Repayment");
    expect(screen.queryByText("Lunch")).not.toBeInTheDocument();
    expect(screen.getByText(inr(-125, { paise: false }))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /View entry|Add transaction/ })).not.toBeInTheDocument();
    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "missing");
    expect(screen.getByText("No transactions match these filters")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
    await user.clear(screen.getByRole("searchbox"));
    await user.click(screen.getByRole("button", { name: "30 Days" }));
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getByText("Lunch")).toBeInTheDocument();
  });
});

it("filters from a single native start date through today", async () => {
  const user = userEvent.setup();
  render(
    <ClientLedgerStatement
      statement={{
        id: "person",
        name: "Client",
        openedOn: "2020-01-01",
        openingBalance: 100,
        closingBalance: 150,
        entries: [
          { id: "a", date: "2020-01-02", description: "Earlier entry", debit: 25, credit: 0, balance: 125 },
          {
            id: "b",
            date: "2020-01-03",
            description: "Start date entry",
            debit: 25,
            credit: 0,
            balance: 150,
          },
          { id: "c", date: todayIST(), description: "Today entry", debit: 0, credit: 0, balance: 150 },
          { id: "d", date: "2099-01-01", description: "Future entry", debit: 0, credit: 0, balance: 150 },
        ],
      }}
    />,
  );
  const date = screen.getByLabelText("Start date");
  expect(date).toHaveAttribute("type", "date");
  expect(date).toHaveAttribute("inputmode", "none");
  expect(date).toHaveAttribute("max", todayIST());
  fireEvent.change(date, { target: { value: "2020-01-03" } });
  expect(screen.queryByText("Earlier entry")).not.toBeInTheDocument();
  expect(screen.getByText("Start date entry")).toBeInTheDocument();
  expect(screen.getByText("Today entry")).toBeInTheDocument();
  expect(screen.queryByText("Future entry")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Ledger opening balance")).toHaveTextContent(inr(-125, { paise: false }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.change(date, { target: { value: "2099-01-01" } });
  expect(screen.getByText("Start date entry")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "All" }));
  expect(screen.getByText("Earlier entry")).toBeInTheDocument();
});
