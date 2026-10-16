import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { TODAY, monthLabel } from "../lib/format";
import { createAppRouter } from "../router";

it.each([
  ["/", "Month"],
  ["/reports", "Report period"],
])("defaults %s to the current calendar month even without recent entries", async (path, label) => {
  render(<RouterProvider router={createAppRouter(createMemoryHistory({ initialEntries: [path] }))} />);
  expect(await screen.findByRole("button", { name: label })).toHaveTextContent(monthLabel(TODAY.slice(0, 7)));
});

it("retains an explicit All time report period across tabs", async () => {
  render(
    <RouterProvider
      router={createAppRouter(createMemoryHistory({ initialEntries: ["/reports?range=all"] }))}
    />,
  );
  expect(await screen.findByRole("button", { name: "Report period" })).toHaveTextContent("All time");
  await userEvent.setup().click(screen.getByRole("tab", { name: "Categories" }));
  expect(screen.getByRole("button", { name: "Report period" })).toHaveTextContent("All time");
});
