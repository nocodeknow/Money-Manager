import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AgentImportControls } from "../features/settings/agent-import";
import { StoreProvider } from "../store";
import { memoryRepository } from "./fixtures/repository";

function setup(repository = memoryRepository()) {
  const view = render(
    <StoreProvider repository={repository}>
      <AgentImportControls />
    </StoreProvider>,
  );
  return { ...view, repository, user: userEvent.setup() };
}
it("enables agent imports by default and allows pausing", async () => {
  const { user } = setup();
  const toggle = await screen.findByRole("switch", { name: "Agent import" });
  expect(toggle).toHaveAttribute("aria-checked", "true");
  expect(screen.getByText("Advanced · Token credentials").closest("details")).not.toHaveAttribute("open");
  expect(screen.getByRole("button", { name: "Copy address" })).toBeVisible();
  expect(screen.getByLabelText("MCP server URL")).toHaveValue(`${window.location.origin}/api/agent/mcp`);
  await user.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
});
it("shows the created token once and requires confirmation to revoke a named credential", async () => {
  const { repository, user } = setup();
  const pending = await repository.loadInbox();
  await screen.findByRole("switch", { name: "Agent import" });
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(await screen.findByText("Advanced · Token credentials"));
  await user.click(screen.getByRole("button", { name: "Create credential" }));
  const token = await screen.findByRole("textbox", { name: "Save your agent token" });
  expect(token).toHaveValue("synthetic-agent-token");
  expect(screen.getByRole("button", { name: "I’ve saved it" })).toBeDisabled();
  await user.keyboard("{Escape}");
  expect(screen.getByRole("textbox", { name: "Save your agent token" })).toBeVisible();
  await user.click(screen.getByRole("checkbox", { name: "I have stored this token securely" }));
  await user.click(screen.getByRole("button", { name: "I’ve saved it" }));
  expect(screen.queryByRole("textbox", { name: "Save your agent token" })).toBeNull();
  const list = screen.getByRole("list", { name: "Agent credentials" });
  await user.click(within(list).getByRole("button", { name: "Revoke Import agent" }));
  expect((await repository.loadAgentSettings()).credentials).toHaveLength(1);
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  expect((await repository.loadAgentSettings()).credentials).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Revoke Import agent" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Revoke credential" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect((await repository.loadAgentSettings()).credentials).toHaveLength(0);
  expect(await repository.loadInbox()).toEqual(pending);
});
it("keeps the current setting when a save fails and permits retry", async () => {
  const repository = memoryRepository();
  vi.spyOn(repository, "setAgentEnabled").mockRejectedValueOnce(new Error("Connection lost"));
  const { user } = setup(repository);
  const toggle = await screen.findByRole("switch", { name: "Agent import" });
  await user.click(toggle);
  expect(await screen.findByRole("alert")).toHaveTextContent("Connection lost");
  expect(toggle).toHaveAttribute("aria-checked", "true");
  await user.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
});
it("prevents duplicate credential creation while a request is in flight", async () => {
  const repository = memoryRepository();
  let finish!: (value: Awaited<ReturnType<typeof repository.createAgentCredential>>) => void;
  const create = vi.spyOn(repository, "createAgentCredential").mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  setup(repository);
  fireEvent.click(await screen.findByText("Advanced · Token credentials"));
  const button = await screen.findByRole("button", { name: "Create credential" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(create).toHaveBeenCalledTimes(1);
  finish({
    token: "synthetic-token",
    credential: {
      id: crypto.randomUUID(),
      name: "Gemini agent",
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    },
  });
  await screen.findByRole("textbox", { name: "Save your agent token" });
});

it("keeps the replacement credential when revoking an older credential", async () => {
  const repository = memoryRepository();
  await repository.createAgentCredential("Old agent");
  const { user } = setup(repository);
  await user.click(await screen.findByText("Advanced · Token credentials"));
  await screen.findByRole("button", { name: "Create credential" });
  await user.click(screen.getByRole("button", { name: "Create credential" }));
  await screen.findByRole("textbox", { name: "Save your agent token" });
  await user.click(screen.getByRole("checkbox", { name: "I have stored this token securely" }));
  await user.click(screen.getByRole("button", { name: "I’ve saved it" }));
  await user.click(screen.getByRole("button", { name: "Revoke Old agent" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Revoke credential" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByRole("textbox", { name: "Save your agent token" })).toBeNull();
  expect((await repository.loadAgentSettings()).credentials.map((credential) => credential.name)).toEqual([
    "Import agent",
  ]);
});

it("keeps the one-time token and manual-copy recovery visible after clipboard failure", async () => {
  const { user } = setup();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockRejectedValue(new Error("Denied")) },
  });
  await user.click(await screen.findByText("Advanced · Token credentials"));
  await user.click(screen.getByRole("button", { name: "Create credential" }));
  await screen.findByRole("dialog", { name: "Save your agent token" });
  await user.click(screen.getByRole("button", { name: "Copy token" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("copy it manually");
  expect(screen.getByRole("textbox", { name: "Save your agent token" })).toHaveValue("synthetic-agent-token");
  expect(screen.getByRole("button", { name: "I’ve saved it" })).toBeDisabled();
});
