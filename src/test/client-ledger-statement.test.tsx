import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ClientLedgerStatement } from "../components/client-ledger-statement";
import { inr, statementDate } from "../lib/format";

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
  it("keeps signed person balances and preserves unsigned colored amounts", () => {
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
    expect(screen.getByRole("button", { name: "All time" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Ledger opening balance")).toHaveTextContent(inr(-100, { paise: false }));
    expect(screen.getByLabelText("Ledger opening balance")).toHaveTextContent("Opening balance");
    expect(screen.getByLabelText("Ledger opening balance").children).toHaveLength(3);
    expect(screen.getByLabelText("Ledger opening balance").previousElementSibling).toHaveTextContent(
      "1st Jan 2020",
    );
    expect(screen.queryByText("Client")).not.toBeInTheDocument();
    expect(screen.getByText(inr(-150, { paise: false }))).toHaveClass("text-sand-12");
    expect(screen.getAllByText("2nd Jan 2020")).toHaveLength(1);
    expect(screen.getByText("2nd Jan 2020").tagName).toBe("TIME");
    expect(screen.getAllByRole("columnheader")).toHaveLength(3);
    await user.type(screen.getByRole("searchbox"), "Repayment");
    expect(screen.queryByText("Lunch")).not.toBeInTheDocument();
    expect(screen.getByText(inr(-125, { paise: false }))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /View entry|Add transaction/ })).not.toBeInTheDocument();
    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "missing");
    expect(screen.getByText("No transactions match these filters")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Clear filters" })[0]);
    expect(screen.getByText("Lunch")).toBeInTheDocument();
  });
});
