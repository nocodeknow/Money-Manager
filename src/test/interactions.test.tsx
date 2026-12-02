import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button, Modal } from "../components/ui";
import { Combobox } from "../components/ui/combobox";
import { AddTransactionDialog } from "../features/transactions/add-transaction-dialog";
import { StoreProvider } from "../store";

it.each(["expense", "income", "transfer", "split"] as const)(
  "accepts decimal money and rejects non-numeric paste in %s entries",
  async (initialType) => {
    const user = userEvent.setup();
    render(
      <StoreProvider>
        <AddTransactionDialog initialType={initialType} onClose={vi.fn()} toast={vi.fn()} />
      </StoreProvider>,
    );
    const amount = screen.getByRole("textbox", {
      name: initialType === "split" ? "From 1 amount (INR)" : "Amount (INR)",
    });
    await user.click(amount);
    await user.type(amount, "abc");
    expect(amount).toHaveValue("");
    await user.paste("1e3");
    expect(amount).toHaveValue("");
    await user.paste("0x10");
    expect(amount).toHaveValue("");
    await user.paste("₹1,234.50");
    expect(amount).toHaveValue("₹1,234.50");
    await user.clear(amount);
    await user.type(amount, "0.123");
    expect(amount).toHaveValue("0.12");
  },
);

function ModalExample({ busy = false }: { busy?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open dialog</Button>
      {open && (
        <Modal
          title="Test dialog"
          description="Dialog test"
          busy={busy}
          onClose={() => setOpen(false)}
          footer={<Button onClick={() => setOpen(false)}>Done</Button>}
        >
          <input aria-label="Name" />
        </Modal>
      )}
    </>
  );
}

describe("dialog interactions", () => {
  it("focuses content, traps Tab and restores the trigger after Escape", async () => {
    const user = userEvent.setup();
    render(<ModalExample />);
    const trigger = screen.getByRole("button", { name: "Open dialog" });
    await user.click(trigger);
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(trigger).toHaveFocus());
    await user.click(trigger);
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Close dialog" })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Done" })).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
  it("blocks Escape and close while busy", async () => {
    const user = userEvent.setup();
    render(<ModalExample busy />);
    await user.click(screen.getByRole("button", { name: "Open dialog" }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close dialog" })).toBeDisabled();
  });
});

describe("searchable dropdown preview", () => {
  it("filters options, selects by keyboard and restores focus", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Combobox
        label="Account"
        value=""
        onChange={onChange}
        options={[
          { value: "hdfc", label: "HDFC Savings" },
          { value: "cash", label: "Cash in hand" },
        ]}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Account" });
    await user.click(trigger);
    await user.type(screen.getByRole("combobox"), "Cash");
    expect(screen.queryByRole("option", { name: "HDFC Savings" })).not.toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledWith("cash");
    await waitFor(() => expect(trigger).toHaveFocus());
  });
  it("shows empty feedback and Escape closes without selection", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Combobox label="Account" value="" onChange={onChange} options={[{ value: "cash", label: "Cash" }]} />,
    );
    await user.click(screen.getByRole("button", { name: "Account" }));
    await user.type(screen.getByRole("combobox"), "missing");
    expect(screen.getByRole("status")).toHaveTextContent("No matches found");
    await user.keyboard("{Escape}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
  it.each([
    { isComposing: true, keyCode: 13 },
    { isComposing: false, keyCode: 229 },
  ])("keeps IME confirmation from selecting an option (%j)", async (composition) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Combobox label="Account" value="" onChange={onChange} options={[{ value: "cash", label: "Cash" }]} />,
    );
    await user.click(screen.getByRole("button", { name: "Account" }));
    const search = screen.getByRole("combobox");
    fireEvent.keyDown(search, { key: "Enter", ...composition });
    expect(onChange).not.toHaveBeenCalled();
    expect(search).toHaveFocus();
    expect(screen.getByRole("option", { name: "Cash" })).toBeInTheDocument();
    fireEvent.keyDown(search, { key: "Enter", isComposing: false, keyCode: 13 });
    expect(onChange).toHaveBeenCalledExactlyOnceWith("cash");
    await waitFor(() => expect(screen.getByRole("button", { name: "Account" })).toHaveFocus());
  });
});

it("validates a transaction form and submits a valid entry once", async () => {
  const user = userEvent.setup();
  const toast = vi.fn();
  const onClose = vi.fn();
  render(
    <StoreProvider>
      <AddTransactionDialog onClose={onClose} toast={toast} />
    </StoreProvider>,
  );
  expect(screen.queryByText("Enter an amount.")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Add expense" }));
  expect(await screen.findByText("Enter an amount.")).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Amount (INR)" })).toHaveFocus();
  await user.type(screen.getByRole("textbox", { name: "Amount (INR)" }), "100");
  await waitFor(() => expect(screen.queryByText("Enter an amount.")).not.toBeInTheDocument());
  expect(screen.getByRole("textbox", { name: "Amount (INR)" })).not.toHaveAttribute("aria-invalid");
  await user.type(screen.getByLabelText("Merchant / description"), "Test merchant");
  await user.click(screen.getByRole("button", { name: "Category" }));
  await user.type(screen.getByRole("combobox"), "Others");
  await user.keyboard("{Enter}");
  await user.click(screen.getByRole("button", { name: "Add expense" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(toast).toHaveBeenCalledTimes(1);
});

it("closes a dropdown before its parent dialog when Escape is pressed", async () => {
  const user = userEvent.setup();
  render(
    <Modal title="Nested controls" description="Keyboard test" onClose={vi.fn()}>
      <Combobox label="Category" value="" onChange={vi.fn()} options={[{ value: "food", label: "Food" }]} />
    </Modal>,
  );
  await user.click(screen.getByRole("button", { name: "Category" }));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.getByRole("dialog", { name: "Nested controls" })).toBeInTheDocument();
});

it("accepts displayed dates and rejects dates outside its bounds", async () => {
  const { DatePicker } = await import("../components/ui/date-picker");
  function Example() {
    const [value, setValue] = useState("2024-02-28");
    return (
      <>
        <DatePicker label="Date" value={value} onChange={setValue} min="2024-02-01" max="2024-03-01" />
        <output aria-label="Stored date">{value}</output>
      </>
    );
  }
  render(<Example />);
  const input = screen.getByLabelText("Date");
  expect(input).toHaveAttribute("placeholder", "DD-MM-YYYY");
  fireEvent.change(input, { target: { value: "29-02-2024" } });
  expect(screen.getByLabelText("Stored date")).toHaveTextContent("2024-02-29");
  fireEvent.change(input, { target: { value: "02-03-2024" } });
  expect(input).not.toHaveAttribute("aria-invalid");
  fireEvent.blur(input);
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(input).toHaveAccessibleDescription("Enter a date on or before 01-03-2024.");
  expect(screen.getByLabelText("Stored date")).toBeEmptyDOMElement();
});

it("applies and clears a range using displayed dates", async () => {
  const { DateRangePicker } = await import("../components/ui/date-range-picker");
  function Example() {
    const [range, setRange] = useState({ from: "", to: "" });
    return (
      <>
        <DateRangePicker {...range} onChange={setRange} max="2026-06-18" />
        <output aria-label="Stored range">
          {range.from}/{range.to}
        </output>
      </>
    );
  }
  const user = userEvent.setup();
  render(<Example />);
  const trigger = screen.getByRole("button", { name: "Choose date range" });
  await user.click(trigger);
  expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-05-18" } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: "17-05-2026" } });
  expect(screen.getByLabelText("To")).not.toHaveAttribute("aria-invalid");
  fireEvent.blur(screen.getByLabelText("To"));
  expect(screen.getByLabelText("To")).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-06-17" } });
  expect(screen.getByLabelText("Stored range")).toHaveTextContent("/");
  await user.click(screen.getByRole("button", { name: "Apply" }));
  expect(screen.getByLabelText("Stored range")).toHaveTextContent("2026-05-18/2026-06-17");
  expect(trigger).toHaveTextContent("18-05-2026 – 17-06-2026");
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.click(trigger);
  await user.click(screen.getByRole("button", { name: "Clear dates" }));
  expect(trigger).toHaveTextContent("Choose dates");
});

it("rejects future dates even without a max", async () => {
  const { DatePicker } = await import("../components/ui/date-picker");
  const { todayIST, addDays } = await import("../lib/format");
  const onChange = vi.fn();
  render(<DatePicker label="Date" value="" onChange={onChange} />);
  const input = screen.getByLabelText("Date");
  expect(input).toHaveAttribute("placeholder", "DD-MM-YYYY");
  fireEvent.change(input, { target: { value: addDays(todayIST(), 1) } });
  fireEvent.blur(input);
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(onChange).toHaveBeenLastCalledWith("");
});

it("opens dropdowns by typing and moves between modal fields with Tab", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(
    <Modal title="Keyboard form" onClose={vi.fn()}>
      <input aria-label="Before" />
      <Combobox
        label="Account"
        value=""
        onChange={onChange}
        options={[
          { value: "blocked", label: "Blocked", disabled: true },
          { value: "cash", label: "Cash" },
          { value: "hdfc", label: "HDFC" },
        ]}
      />
      <input aria-label="After" />
    </Modal>,
  );
  await user.tab();
  expect(screen.getByRole("button", { name: "Account" })).toHaveFocus();
  await user.keyboard("h");
  expect(screen.getByRole("combobox")).toHaveFocus();
  expect(screen.getByRole("combobox")).toHaveValue("h");
  await user.keyboard("{End}{Enter}");
  expect(onChange).toHaveBeenLastCalledWith("hdfc");
  await waitFor(() => expect(screen.getByRole("button", { name: "Account" })).toHaveFocus());
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("combobox")).toHaveFocus();
  await user.tab();
  await waitFor(() => expect(screen.getByRole("textbox", { name: "After" })).toHaveFocus());
  expect(screen.queryByRole("combobox")).toBeNull();
  await user.tab({ shift: true });
  await user.keyboard("{Enter}");
  await user.tab({ shift: true });
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Before" })).toHaveFocus());
});

it("skips disabled dropdown options with Home, End, arrows and Enter", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(
    <Combobox
      label="Account"
      value=""
      onChange={onChange}
      options={[
        { value: "blocked", label: "Blocked", disabled: true },
        { value: "cash", label: "Cash" },
        { value: "hdfc", label: "HDFC" },
      ]}
    />,
  );
  await user.tab();
  await user.keyboard("{ArrowUp}{Home}{Enter}");
  expect(onChange).toHaveBeenLastCalledWith("cash");
  await waitFor(() => expect(screen.getByRole("button", { name: "Account" })).toHaveFocus());
  await user.keyboard("{ArrowDown}{End}{ArrowDown}{Enter}");
  expect(onChange).toHaveBeenLastCalledWith("cash");
});

it("selects a transaction type with Enter without submitting", async () => {
  const { Segmented } = await import("../components/ui/controls");
  const user = userEvent.setup();
  const onChange = vi.fn();
  const onSubmit = vi.fn((event) => event.preventDefault());
  render(
    <form onSubmit={onSubmit}>
      <Segmented
        label="Type"
        value="expense"
        onChange={onChange}
        options={[
          { value: "expense", label: "Expense" },
          { value: "income", label: "Income" },
        ]}
      />
    </form>,
  );
  await user.tab();
  await user.keyboard("{Enter}");
  expect(onChange).toHaveBeenCalledWith("expense");
  expect(onSubmit).not.toHaveBeenCalled();
  await user.keyboard("{ArrowRight}");
  expect(onChange).toHaveBeenLastCalledWith("income");
});

it("evaluates inline calculations in AmountInput on =, Enter, and blur", async () => {
  const { AmountInput } = await import("../components/ui");
  function Harness() {
    const [value, setValue] = useState("");
    return <AmountInput aria-label="Amount" value={value} onChange={(e) => setValue(e.target.value)} />;
  }
  const user = userEvent.setup();
  render(<Harness />);
  const input = screen.getByLabelText("Amount");

  await user.type(input, "120+30=");
  expect(input).toHaveValue("150");

  await user.clear(input);
  await user.type(input, "200/4{Enter}");
  expect(input).toHaveValue("50");

  await user.clear(input);
  await user.type(input, "(15+5)*3");
  await user.tab();
  expect(input).toHaveValue("60");
});
