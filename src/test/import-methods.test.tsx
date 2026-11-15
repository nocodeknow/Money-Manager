import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ImportMethodsCard } from "../features/settings/import-methods";
import { StoreProvider } from "../store";
it("shows agent setup as the only import method", async () => {
  render(
    <StoreProvider>
      <ImportMethodsCard />
    </StoreProvider>,
  );
  expect(await screen.findByRole("switch", { name: "Agent import" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Agent imports" })).toBeInTheDocument();
  expect(screen.getByLabelText("MCP server URL")).toHaveValue(`${window.location.origin}/api/agent/mcp`);
  expect(screen.queryByText("JSON upload")).toBeNull();
  expect(screen.queryByText("Google Sheets")).toBeNull();
});
