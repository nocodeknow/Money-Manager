import { useEffect, useState } from "react";
import type { PortalStatement } from "../../shared/portal";
import { useAuth } from "../auth-context";
import { Button, Card, Field, Input, PageHeader, Th } from "../components/ui";
import { fmtDate, inr } from "../lib/format";
import { portalRequest } from "../lib/portal-client";
import { SignInFrame } from "./SignIn";

export function ClientInvitation({ token, onComplete }: { token: string; onComplete: () => void }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => {
    window.history.replaceState(null, "", "/portal");
  }, []);
  return (
    <SignInFrame>
      <h1 className="text-2xl font-semibold text-sand-12">
        {done ? "Your password is ready" : "Set your portal password"}
      </h1>
      <p className="my-4 text-sm leading-6 text-sand-11">
        {done
          ? "Sign in with the email address your admin invited and your new password."
          : "This private invitation sets or resets the password for the email address your admin assigned. Use 12–128 characters."}
      </p>
      {done ? (
        <Button variant="primary" onClick={onComplete}>
          Continue to sign in
        </Button>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (password !== confirmation) {
              setError("Passwords do not match.");
              return;
            }
            setBusy(true);
            setError("");
            void portalRequest("/api/portal/register", "POST", { token, password })
              .then(() => {
                setPassword("");
                setConfirmation("");
                setDone(true);
              })
              .catch((e: Error) => setError(e.message))
              .finally(() => setBusy(false));
          }}
        >
          <Field label="New password" htmlFor="portal-password">
            <Input
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              disabled={busy}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Field label="Confirm password" htmlFor="portal-confirmation">
            <Input
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              disabled={busy}
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-red-11">
              {error}
            </p>
          )}
          <Button variant="primary" type="submit" loading={busy}>
            Save password
          </Button>
        </form>
      )}
    </SignInFrame>
  );
}
export default function ClientPortal() {
  const auth = useAuth();
  const [statements, setStatements] = useState<PortalStatement[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void portalRequest<{ statements: PortalStatement[] }>("/api/portal/statements")
      .then((result) => {
        if (active) {
          setStatements(result.statements);
          setError("");
        }
      })
      .catch((e: Error) => {
        if (active) {
          setStatements(null);
          setError(e.message);
        }
      });
    // Refresh on returning to the tab; no background polling of financial data.
    const refresh = () => {
      if (document.visibilityState === "visible") {
        setStatements(null);
        setAttempt((v) => v + 1);
      }
    };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [attempt]);
  return (
    <main className="mx-auto min-w-[800px] max-w-6xl px-10 py-10">
      <div className="mb-8 flex items-start justify-between gap-6">
        <PageHeader
          title="Your ledger"
          subtitle={auth?.status.mode === "cloud" ? auth.status.user?.email : ""}
        />
        <div className="flex gap-2">
          <Button
            onClick={() => {
              setStatements(null);
              setAttempt((v) => v + 1);
            }}
          >
            Refresh
          </Button>
          <Button
            onClick={() =>
              void auth?.signOut().catch(() => setError("Could not sign out. Please try again."))
            }
          >
            Sign out
          </Button>
        </div>
      </div>
      <p className="mb-6 text-sm text-sand-11">
        Read-only statements shared by your admin. Contact them if an entry needs correcting.
      </p>
      {error && (
        <p role="alert" className="mb-6 text-sm text-red-11">
          {error}
        </p>
      )}
      {!statements && !error && (
        <p role="status" className="text-sm text-sand-11">
          Loading your statements…
        </p>
      )}
      {statements?.length === 0 && (
        <Card className="p-8">
          <h2 className="font-semibold">No ledgers assigned</h2>
          <p className="mt-2 text-sm text-sand-11">
            Ask your admin to assign your ledger to this email address.
          </p>
        </Card>
      )}
      <div className="space-y-6">
        {statements?.map((statement) => (
          <Card key={statement.id} className="overflow-hidden">
            <div className="border-b border-sand-5 p-5">
              <h2 className="text-lg font-semibold text-sand-12">{statement.name}</h2>
              <p className="mt-2 text-sm text-sand-11">
                {statement.closingBalance > 0
                  ? `You owe ${inr(statement.closingBalance)}.`
                  : statement.closingBalance < 0
                    ? `You are owed ${inr(-statement.closingBalance)}.`
                    : "Settled up."}
              </p>
              <p className="mt-2 text-xs text-sand-11">
                Opening balance on {fmtDate(statement.openedOn)}: {inr(statement.openingBalance)} ·{" "}
                {statement.entries.length} entries
              </p>
            </div>
            <table className="w-full text-sm">
              <caption className="sr-only">
                {statement.name} statement, oldest first. Positive balance: you owe. Negative balance: you are
                owed.
              </caption>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th align="right">Added to what you owe</Th>
                  <Th align="right">Reduced from what you owe</Th>
                  <Th align="right">Running balance</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand-4">
                {statement.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-4 py-3 text-sand-11">{fmtDate(entry.date)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {entry.debit ? inr(entry.debit) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {entry.credit ? inr(entry.credit) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{inr(entry.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!statement.entries.length && (
              <p className="p-5 text-sm text-sand-11">No entries yet. Your opening balance is shown above.</p>
            )}
          </Card>
        ))}
      </div>
    </main>
  );
}
