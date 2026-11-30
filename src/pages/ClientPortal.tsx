import { ArrowDownLeft, ArrowUpRight, Check, LogOut, Monitor, Moon, Sun } from "lucide-react";
import { ThemeProvider } from "../providers/theme";
import { useTheme } from "../theme-context";
import { inr } from "../lib/format";
import { ClientLedgerStatement } from "../components/client-ledger-statement";
import { useEffect, useState } from "react";
import type { PortalStatement } from "../../shared/portal";
import { useAuth } from "../auth-context";
import { Button, Card, Field, Input, MetricCard, PageHeader, PersonChip } from "../components/ui";
import { personAvatarSource } from "../lib/person-avatars";
import { clientAccess } from "../lib/portal-client";
import { InstallApp } from "../components/install-app";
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
        {done ? "Sign in with your invited email address and new password." : "Use 12–128 characters."}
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
            void clientAccess
              .register(token, password)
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
  return (
    <ThemeProvider>
      <ClientPortalContent />
    </ThemeProvider>
  );
}

function ClientPortalContent() {
  const { preference, setPreference } = useTheme();
  const theme = preference === "glass" ? "system" : preference;
  const nextTheme = theme === "system" ? "dark" : theme === "dark" ? "light" : "system";
  const ThemeIcon = theme === "system" ? Monitor : theme === "dark" ? Moon : Sun;
  const auth = useAuth();
  const [statements, setStatements] = useState<PortalStatement[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void clientAccess
      .loadStatements()
      .then((result) => {
        if (active) {
          setStatements(result);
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
  const partyNames = statements?.map((statement) => statement.name).join(", ");
  return (
    <main className="client-portal mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 [&_h1]:text-base [&_h1]:wrap-anywhere [&>div]:mb-0 sm:gap-3 sm:[&_h1]:text-2xl">
          {statements?.map((statement) => (
            <PersonChip
              key={statement.id}
              name={statement.name}
              avatarSrc={personAvatarSource(statement.id)}
              className="size-9 text-sm sm:size-12 sm:text-lg"
            />
          ))}
          <PageHeader title={partyNames || "Client Statement"} subtitle={partyNames && "Client Statement"} />
        </div>
        <div className="flex shrink-0 gap-2">
          <InstallApp />
          <Button
            size="icon"
            icon={ThemeIcon}
            className="size-11"
            aria-label={`Theme: ${theme}. Switch to ${nextTheme}`}
            title={`Theme: ${theme}. Switch to ${nextTheme}`}
            onClick={() => setPreference(nextTheme)}
          />
          <Button
            size="icon"
            icon={LogOut}
            className="size-11"
            aria-label="Sign out"
            title="Sign out"
            onClick={() =>
              void auth?.signOut().catch(() => setError("Could not sign out. Please try again."))
            }
          />
        </div>
      </div>
      {error && (
        <p role="alert" className="mb-6 text-sm text-red-11">
          {error}
        </p>
      )}
      {!statements && !error && (
        <p role="status" className="text-sm text-sand-11">
          Loading your ledger…
        </p>
      )}
      {statements?.length === 0 && (
        <Card className="p-8">
          <h2 className="font-semibold">No ledger assigned</h2>
          <p className="mt-2 text-sm text-sand-11">
            Ask your admin to assign your ledger to this email address.
          </p>
        </Card>
      )}
      <div className="space-y-6">
        {statements?.map((statement) => (
          <section key={statement.id} className="space-y-4" aria-label="Client statement">
            <MetricCard
              label={
                statement.closingBalance > 0
                  ? "You owe"
                  : statement.closingBalance < 0
                    ? "You are owed"
                    : "Settled up"
              }
              value={inr(Math.abs(statement.closingBalance), { paise: false })}
              variant="balance"
              icon={
                statement.closingBalance > 0
                  ? ArrowUpRight
                  : statement.closingBalance < 0
                    ? ArrowDownLeft
                    : Check
              }
              tone={statement.closingBalance > 0 ? "red" : statement.closingBalance < 0 ? "jade" : "sand"}
              prominent
              className="w-full sm:max-w-md"
            />
            <ClientLedgerStatement statement={statement} />
          </section>
        ))}
      </div>
    </main>
  );
}
