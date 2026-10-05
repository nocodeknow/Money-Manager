import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { CategorySelect } from "../components/shared";

it("shows each flat category once and only leaf paths for optional subcategories", async () => {
  const user = userEvent.setup();
  render(
    <CategorySelect
      id="category"
      kind="income"
      value=""
      onChange={vi.fn()}
      categories={[
        { id: "inc_interest", name: "SB Interest", kind: "income", parentId: null },
        { id: "inc_discount", name: "Gift Card Discount", kind: "income", parentId: null },
        { id: "inc_work", name: "Work", kind: "income", parentId: null },
        { id: "inc_salary", name: "Salary", kind: "income", parentId: "inc_work" },
      ]}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Category" }));
  expect(screen.getAllByText("SB Interest", { exact: true })).toHaveLength(1);
  expect(screen.getAllByText("Gift Card Discount", { exact: true })).toHaveLength(1);
  expect(screen.getByRole("option", { name: "Work › Salary" })).toBeInTheDocument();
  expect(screen.queryByRole("option", { name: "Work" })).toBeNull();
  expect(screen.queryByText("Income", { exact: true })).toBeNull();
});
