import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { DatePicker } from "../components/ui/date-picker";
import { DateRangePicker } from "../components/ui/date-range-picker";
import { Field } from "../components/ui/controls";
import { Modal } from "../components/ui/modal";

it("selects a leap day with the keyboard and restores input focus", async () => {
  const user = userEvent.setup();
  function Example() {
    const [value, setValue] = useState("2024-02-28");
    return <DatePicker label="Date" value={value} onChange={setValue} min="2024-02-01" max="2024-03-01" />;
  }
  render(<Example />);
  await user.click(screen.getByRole("button", { name: "Open date calendar" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "28-02-2024" })).toHaveFocus());
  expect(screen.getByRole("button", { name: "31-01-2024" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "02-03-2024" })).toBeDisabled();
  await user.keyboard("{ArrowRight}");
  await waitFor(() => expect(screen.getByRole("button", { name: "29-02-2024" })).toHaveFocus());
  await user.keyboard("{Enter}");
  expect(screen.getByLabelText("Date")).toHaveValue("29-02-2024");
  await waitFor(() => expect(screen.getByLabelText("Date")).toHaveFocus());
  expect(screen.queryByRole("grid")).not.toBeInTheDocument();
});

it("opens with ArrowDown, crosses month boundaries, and clamps month jumps", async () => {
  const user = userEvent.setup();
  render(<DatePicker label="Date" value="2024-03-31" onChange={vi.fn()} max="2024-04-01" />);
  screen.getByLabelText("Date").focus();
  await user.keyboard("{ArrowDown}");
  await waitFor(() => expect(screen.getByRole("button", { name: "31-03-2024" })).toHaveFocus());
  await user.keyboard("{PageUp}");
  await waitFor(() => expect(screen.getByRole("button", { name: "29-02-2024" })).toHaveFocus());
  await user.keyboard("{ArrowRight}");
  await waitFor(() => expect(screen.getByRole("button", { name: "01-03-2024" })).toHaveFocus());
  expect(screen.getByRole("combobox", { name: "Calendar month" })).toHaveValue("2");
});

it("keeps field validation and disabled states accessible", async () => {
  render(
    <Field label="Opened on" htmlFor="opened" error="Choose a date.">
      <DatePicker label="Opened on" value="" onChange={vi.fn()} disabled />
    </Field>,
  );
  expect(screen.getByLabelText("Opened on")).toHaveAttribute("aria-describedby", "opened-err");
  expect(screen.getByLabelText("Opened on")).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByLabelText("Opened on")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Open opened on calendar" })).toBeDisabled();
});

it("closes only the calendar on Escape inside a modal", async () => {
  const user = userEvent.setup();
  const close = vi.fn();
  render(
    <Modal title="Transaction" onClose={close}>
      <DatePicker label="Date" value="2024-02-28" onChange={vi.fn()} />
    </Modal>,
  );
  await user.click(screen.getByRole("button", { name: "Open date calendar" }));
  await screen.findByRole("grid");
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog", { name: "Transaction" })).toBeInTheDocument();
});

it("picks and applies a cross-month range, and discards cancelled drafts", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(<DateRangePicker from="2024-02-20" to="2024-02-22" max="2024-03-10" onChange={change} />);
  const trigger = screen.getByRole("button", { name: "Choose date range" });
  await user.click(trigger);
  await user.click(screen.getByRole("button", { name: "28-02-2024" }));
  expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Next month" }));
  await user.click(screen.getByRole("button", { name: "02-03-2024" }));
  expect(change).not.toHaveBeenCalled();
  expect(within(screen.getByRole("grid")).getAllByRole("gridcell", { selected: true })).toHaveLength(4);
  await user.click(screen.getByRole("button", { name: "Apply" }));
  expect(change).toHaveBeenLastCalledWith({ from: "2024-02-28", to: "2024-03-02" });
  await user.click(trigger);
  await user.click(screen.getByRole("button", { name: "10-02-2024" }));
  await user.keyboard("{Escape}");
  await user.click(trigger);
  expect(screen.getByLabelText("From")).toHaveValue("20-02-2024");
  expect(screen.getByLabelText("To")).toHaveValue("22-02-2024");
});

it("restarts a range on an earlier day and supports same-day ranges", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(<DateRangePicker from="" to="" max="2024-02-29" onChange={change} />);
  await user.click(screen.getByRole("button", { name: "Choose date range" }));
  await user.click(screen.getByRole("button", { name: "20-02-2024" }));
  await user.click(screen.getByRole("button", { name: "10-02-2024" }));
  expect(screen.getByLabelText("From")).toHaveValue("10-02-2024");
  expect(screen.getByLabelText("To")).toHaveValue("");
  await user.click(screen.getByRole("button", { name: "10-02-2024" }));
  await user.click(screen.getByRole("button", { name: "Apply" }));
  expect(change).toHaveBeenLastCalledWith({ from: "2024-02-10", to: "2024-02-10" });
});

it("rejects invalid calendar dates and supports clearing typed dates", () => {
  const change = vi.fn();
  render(<DatePicker label="Date" value="" onChange={change} />);
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "31-02-2024" } });
  expect(screen.getByLabelText("Date")).not.toHaveAttribute("aria-invalid");
  fireEvent.blur(screen.getByLabelText("Date"));
  expect(screen.getByLabelText("Date")).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByLabelText("Date")).toHaveAccessibleDescription(
    "Enter a valid date in DD-MM-YYYY format.",
  );
  expect(change).toHaveBeenLastCalledWith("");
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "" } });
  expect(screen.getByLabelText("Date")).not.toHaveAttribute("aria-invalid");
});

it("waits until blur to flag a date and clears feedback as soon as it is corrected", async () => {
  const user = userEvent.setup();
  function Example() {
    const [value, setValue] = useState("");
    return (
      <Field label="Date" htmlFor="date" hint="Date of the transaction.">
        <DatePicker label="Date" value={value} onChange={setValue} />
      </Field>
    );
  }
  render(<Example />);
  const input = screen.getByLabelText("Date");
  await user.type(input, "29-02");
  expect(input).not.toHaveAttribute("aria-invalid");
  expect(input).toHaveAccessibleDescription("Date of the transaction.");
  await user.tab();
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(input).toHaveAccessibleDescription(
    "Date of the transaction. Enter a valid date in DD-MM-YYYY format.",
  );
  await user.type(input, "-2024");
  expect(input).toHaveValue("29-02-2024");
  expect(input).not.toHaveAttribute("aria-invalid");
  expect(input).toHaveAccessibleDescription("Date of the transaction.");
  expect(screen.queryByText("Enter a valid date in DD-MM-YYYY format.")).not.toBeInTheDocument();
});

it("scrolls months with a wheel, contains page scrolling, and respects date limits", async () => {
  const user = userEvent.setup();
  render(<DatePicker label="Date" value="2024-02-20" min="2024-01-15" max="2024-03-10" onChange={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "Open date calendar" }));
  const grid = screen.getByRole("grid");
  const clock = vi.spyOn(performance, "now");
  try {
    clock.mockReturnValue(1000);
    expect(fireEvent.wheel(grid, { deltaY: 100 })).toBe(false);
    expect(screen.getByRole("combobox", { name: "Calendar month" })).toHaveValue("2");
    // Trackpad momentum cannot race through months.
    clock.mockReturnValue(1050);
    fireEvent.wheel(grid, { deltaY: -100 });
    expect(screen.getByRole("combobox", { name: "Calendar month" })).toHaveValue("2");
    clock.mockReturnValue(1300);
    fireEvent.wheel(grid, { deltaY: 100 });
    expect(screen.getByRole("combobox", { name: "Calendar month" })).toHaveValue("2");
    clock.mockReturnValue(1600);
    fireEvent.wheel(grid, { deltaY: -100 });
    expect(screen.getByRole("combobox", { name: "Calendar month" })).toHaveValue("1");
    clock.mockReturnValue(1900);
    fireEvent.wheel(grid, { deltaY: -100 });
    expect(screen.getByRole("combobox", { name: "Calendar month" })).toHaveValue("0");
    clock.mockReturnValue(2200);
    fireEvent.wheel(grid, { deltaY: -100 });
    expect(screen.getByRole("combobox", { name: "Calendar month" })).toHaveValue("0");
  } finally {
    clock.mockRestore();
  }
});

it("accumulates gentle trackpad scrolling and leaves pinch zoom available", async () => {
  const user = userEvent.setup();
  render(<DatePicker label="Date" value="2024-02-20" max="2024-03-10" onChange={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "Open date calendar" }));
  const grid = screen.getByRole("grid");
  expect(fireEvent.wheel(grid, { deltaY: 100, ctrlKey: true })).toBe(true);
  expect(fireEvent.wheel(grid, { deltaX: 100, deltaY: 10 })).toBe(true);
  fireEvent.wheel(grid, { deltaY: -20 });
  fireEvent.wheel(grid, { deltaY: -20 });
  expect(screen.getByRole("combobox", { name: "Calendar month" })).toHaveValue("1");
  fireEvent.wheel(grid, { deltaY: -20 });
  expect(screen.getByRole("combobox", { name: "Calendar month" })).toHaveValue("0");
});

it("swipes across months while choosing a range", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(<DateRangePicker from="2024-02-20" to="" max="2024-03-10" onChange={change} />);
  await user.click(screen.getByRole("button", { name: "Choose date range" }));
  const grid = screen.getByRole("grid");
  fireEvent.touchStart(grid, { touches: [{ clientY: 200 }] });
  fireEvent.touchEnd(grid, { changedTouches: [{ clientY: 100 }] });
  expect(screen.getByRole("combobox", { name: "Calendar month" })).toHaveValue("2");
  await user.click(screen.getByRole("button", { name: "02-03-2024" }));
  await user.click(screen.getByRole("button", { name: "Apply" }));
  expect(change).toHaveBeenCalledWith({ from: "2024-02-20", to: "2024-03-02" });
});
