import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthBoundary } from "../providers/auth";
import SignIn from "../pages/SignIn";
import { AccountSession } from "../components/account-session";
import { AUTH_REQUIRED_EVENT } from "../lib/auth-client";
import { safeReturnTo } from "../../shared/auth";

beforeEach(() => window.history.replaceState(null, "", "/accounts?selected=acc_hdfc"));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

it("keeps the ledger unmounted until an approved cloud session is confirmed", async () => {
  let resolve!: (value: Response) => void;
  const fetcher = vi.fn(
    () =>
      new Promise<Response>((done) => {
        resolve = done;
      }),
  );
  vi.stubGlobal("fetch", fetcher);
  render(
    <AuthBoundary>
      <p>Private ledger</p>
    </AuthBoundary>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("Checking your session");
  expect(screen.queryByText("Private ledger")).toBeNull();
  await act(async () => resolve(Response.json({ mode: "cloud", configured: true, user: null })));
  expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeEnabled();
  expect(screen.queryByText("Private ledger")).toBeNull();
  expect(window.location.pathname).toBe("/sign-in");
  expect(new URLSearchParams(window.location.search).get("returnTo")).toBe("/accounts?selected=acc_hdfc");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("opens the ledger for an approved session and removes it when an API requires sign-in", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({
        mode: "cloud",
        configured: true,
        user: { name: "Owner", email: "owner@example.test", passwordSet: true, role: "admin" },
      }),
    ),
  );
  render(
    <AuthBoundary>
      <p>Private ledger</p>
    </AuthBoundary>,
  );
  await screen.findByText("Private ledger");
  act(() => window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT)));
  expect(await screen.findByRole("heading", { name: "Sign in to your ledger" })).toBeInTheDocument();
  expect(screen.queryByText("Private ledger")).toBeNull();
});

it("preserves local use without Google sign-in", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ mode: "local" })));
  render(
    <AuthBoundary>
      <p>Local ledger</p>
      <AccountSession />
    </AuthBoundary>,
  );
  await screen.findByText("Local ledger");
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
});

it("shows setup and network states with a retry, without showing the ledger", async () => {
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(Response.json({ mode: "cloud", configured: false, user: null }));
  vi.stubGlobal("fetch", fetcher);
  render(
    <AuthBoundary>
      <p>Private ledger</p>
    </AuthBoundary>,
  );
  await screen.findByRole("alert");
  await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Sign-in is unavailable");
  expect(screen.queryByText("Private ledger")).toBeNull();
});

it("starts Google sign-in with a safe callback and permits retry after failure", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 503 }));
  vi.stubGlobal("fetch", fetcher);
  render(<SignIn configured returnTo="//evil.test" onRetry={vi.fn()} />);
  const user = userEvent.setup();
  screen.getByRole("button", { name: "Continue with Google" }).focus();
  expect(screen.getByRole("button", { name: "Continue with Google" })).toHaveFocus();
  await user.keyboard("{Enter}");
  await screen.findByRole("alert");
  expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  expect(fetcher).toHaveBeenCalledWith(
    "/api/auth/sign-in/social",
    expect.objectContaining({
      body: JSON.stringify({ provider: "google", callbackURL: "/", errorCallbackURL: "/sign-in" }),
      credentials: "same-origin",
    }),
  );
});

it("signs out through the settings control and clears the ledger", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        mode: "cloud",
        configured: true,
        user: { name: "Owner", email: "owner@example.test", passwordSet: true, role: "admin" },
      }),
    )
    .mockResolvedValue(Response.json({ success: true }));
  vi.stubGlobal("fetch", fetcher);
  render(
    <AuthBoundary>
      <p>Private ledger</p>
      <AccountSession />
    </AuthBoundary>,
  );
  await screen.findByText("Private ledger");
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(screen.queryByText("Private ledger")).toBeNull());
  expect(fetcher).toHaveBeenLastCalledWith(
    "/api/auth/sign-out",
    expect.objectContaining({ method: "POST", credentials: "same-origin" }),
  );
});

it.each(["https://evil.test", "//evil.test", "/\\evil.test", "/api/backup", "/sign-in", "/%2f%2fevil.test"])(
  "rejects unsafe return path %s",
  (value) => expect(safeReturnTo(value)).toBe("/"),
);

it("supports manual app-password sign-in and keeps the login free of helper copy", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ success: true }));
  vi.stubGlobal("fetch", fetcher);
  const complete = vi.fn();
  render(<SignIn configured returnTo="/accounts" onRetry={vi.fn()} onSignedIn={complete} />);
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox", { name: "Email address" }), "owner@example.test");
  await user.type(screen.getByLabelText("App password"), "My app password 2026!");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await waitFor(() => expect(complete).toHaveBeenCalledOnce());
  expect(fetcher).toHaveBeenCalledWith(
    "/api/auth/sign-in/email",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ email: "owner@example.test", password: "My app password 2026!" }),
    }),
  );
  expect(screen.queryByText(/Only approved accounts|Use your approved Google/)).toBeNull();
});

it("starts registration through Google", async () => {
  render(<SignIn configured returnTo="/" onRetry={vi.fn()} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Register" }));
  expect(screen.getByRole("heading", { name: "Register your account" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Register with Google" })).toBeEnabled();
  expect(screen.queryByLabelText("App password")).toBeNull();
});

it("requires a separate app password after Google registration before mounting the ledger", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        mode: "cloud",
        configured: true,
        user: { name: "Owner", email: "owner@example.test", passwordSet: false, role: "admin" },
      }),
    )
    .mockResolvedValue(Response.json({ success: true }));
  vi.stubGlobal("fetch", fetcher);
  render(
    <AuthBoundary>
      <p>Private ledger</p>
    </AuthBoundary>,
  );
  await screen.findByRole("heading", { name: "Create your app password" });
  expect(screen.queryByText("Private ledger")).toBeNull();
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("App password"), "My app password 2026!");
  await user.type(screen.getByLabelText("Confirm password"), "Different password");
  await user.click(screen.getByRole("button", { name: "Create password" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Passwords do not match");
  expect(fetcher).toHaveBeenCalledTimes(1);
  await user.clear(screen.getByLabelText("Confirm password"));
  await user.type(screen.getByLabelText("Confirm password"), "My app password 2026!");
  await user.click(screen.getByRole("button", { name: "Create password" }));
  await screen.findByText("Private ledger");
  expect(fetcher).toHaveBeenLastCalledWith(
    "/api/auth/set-password",
    expect.objectContaining({ body: JSON.stringify({ newPassword: "My app password 2026!" }) }),
  );
});

it("renders only the client portal for a client session, even at an admin URL", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        mode: "cloud",
        configured: true,
        user: { name: "Alex", email: "alex@example.test", passwordSet: false, role: "client" },
      }),
    )
    .mockResolvedValue(Response.json({ statements: [] }));
  vi.stubGlobal("fetch", fetcher);
  render(
    <AuthBoundary>
      <p>Admin ledger data</p>
    </AuthBoundary>,
  );
  expect(await screen.findByRole("heading", { name: "No ledger assigned" })).toBeInTheDocument();
  expect(screen.queryByText("Admin ledger data")).toBeNull();
  expect(screen.queryByText("Create your app password")).toBeNull();
  expect(fetcher.mock.calls.map((call) => call[0])).toEqual(["/api/session", "/api/portal/statements"]);
});

it("enrolls invitation passwords using a POST and removes the token from the address", async () => {
  const token = "a".repeat(64);
  window.history.replaceState(null, "", `/portal#invite=${token}`);
  const fetcher = vi
    .fn()
    .mockImplementation((path: string) =>
      Promise.resolve(
        Response.json(
          path === "/api/session" ? { mode: "cloud", configured: true, user: null } : { success: true },
        ),
      ),
    );
  vi.stubGlobal("fetch", fetcher);
  render(
    <AuthBoundary>
      <p>Admin ledger data</p>
    </AuthBoundary>,
  );
  expect(window.location.hash).toBe("");
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("New password"), "client-password-12345");
  await user.type(screen.getByLabelText("Confirm password"), "client-password-12345");
  await user.click(screen.getByRole("button", { name: "Save password" }));
  expect(await screen.findByRole("heading", { name: "Your password is ready" })).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledWith(
    "/api/portal/register",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ token, password: "client-password-12345" }),
    }),
  );
  expect(screen.queryByText("Admin ledger data")).toBeNull();
});
