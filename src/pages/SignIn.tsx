import { useState, type ReactNode } from "react";
import logo from "../assets/logo.svg";
import google from "../assets/google-g.png";
import { Button } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { Input, Field } from "../components/ui/controls";
import { googleSignIn, passwordSignIn, registerAppPassword } from "../lib/auth-client";

export function SignInFrame({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-10 py-12">
      <Card className="w-[440px] p-8">
        <div className="mb-9 flex items-center gap-3">
          <img src={logo} alt="" className="size-10" />
          <span className="text-[15px] font-semibold tracking-tight text-sand-12">Money Manager</span>
        </div>
        {children}
      </Card>
    </main>
  );
}

export default function SignIn({
  configured,
  returnTo,
  onRetry,
  onSignedIn = onRetry,
}: {
  configured: boolean;
  returnTo: string;
  onRetry: () => void;
  onSignedIn?: () => void;
}) {
  const [registering, setRegistering] = useState(false);
  const [busy, setBusy] = useState<"google" | "password" | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const callbackError = new URLSearchParams(window.location.search).get("error");
  const [error, setError] = useState(
    callbackError ? "Sign-in could not be completed. Try your approved account." : "",
  );
  const signInGoogle = async () => {
    if (busy) return;
    setBusy("google");
    setError("");
    try {
      await googleSignIn(returnTo);
    } catch {
      setError("Could not connect to Google sign-in. Please try again.");
      setBusy(null);
    }
  };
  return (
    <SignInFrame>
      <h1 className="mb-7 text-2xl font-semibold tracking-tight text-sand-12">
        {registering ? "Register your account" : "Sign in to your ledger"}
      </h1>
      {!registering && (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || !configured) return;
            setBusy("password");
            setError("");
            void passwordSignIn(email.trim(), password)
              .then(() => {
                setPassword("");
                onSignedIn();
              })
              .catch(() => {
                setError("Could not sign in. Check your email and app password.");
                setBusy(null);
              });
          }}
        >
          <Field label="Email address" htmlFor="sign-in-email">
            <Input
              type="email"
              autoComplete="username"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={!!busy || !configured}
            />
          </Field>
          <Field label="App password" htmlFor="sign-in-password">
            <Input
              type="password"
              autoComplete="current-password"
              required
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={!!busy || !configured}
            />
          </Field>
          <Button
            type="submit"
            variant="primary"
            className="h-11 w-full"
            loading={busy === "password"}
            disabled={!!busy || !configured}
          >
            Sign in
          </Button>
        </form>
      )}
      {!registering && (
        <div className="my-5 flex items-center gap-3 text-xs text-sand-10">
          <span className="h-px flex-1 bg-sand-5" />
          <span>or</span>
          <span className="h-px flex-1 bg-sand-5" />
        </div>
      )}
      <Button
        variant="secondary"
        className="h-11 w-full gap-3"
        loading={busy === "google"}
        disabled={!!busy || !configured}
        onClick={() => void signInGoogle()}
      >
        {busy !== "google" && <img src={google} alt="" className="size-5 object-contain" />}
        {busy === "google"
          ? "Connecting to Google…"
          : registering
            ? "Register with Google"
            : "Continue with Google"}
      </Button>
      {registering && (
        <p className="mt-4 text-sm leading-6 text-sand-11">
          For email registration, use your admin’s invitation link.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm leading-6 text-red-11">
          {error}
        </p>
      )}
      {!configured && (
        <div className="mt-4 text-sm text-sand-11">
          <p role="status">Sign-in is unavailable.</p>
          <Button variant="ghost" className="mt-2" onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
      <div className="mt-5 text-center">
        <Button
          variant="ghost"
          disabled={!!busy}
          onClick={() => {
            setRegistering((value) => !value);
            setError("");
            setPassword("");
          }}
        >
          {registering ? "Back to sign in" : "Register"}
        </Button>
      </div>
    </SignInFrame>
  );
}

export function RegisterPassword({ email, onComplete }: { email: string; onComplete: () => void }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <SignInFrame>
      <h1 className="mb-7 text-2xl font-semibold tracking-tight text-sand-12">Create your app password</h1>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          if (password.length < 12 || password.length > 128) {
            setError("Use a password between 12 and 128 characters.");
            return;
          }
          if (password !== confirmation) {
            setError("Passwords do not match.");
            return;
          }
          setBusy(true);
          setError("");
          void registerAppPassword(password)
            .then(() => {
              setPassword("");
              setConfirmation("");
              onComplete();
            })
            .catch(() => {
              setError("Could not create your app password. Please try again.");
              setBusy(false);
            });
        }}
      >
        <Field label="Email address" htmlFor="register-email">
          <Input type="email" autoComplete="username" value={email} readOnly />
        </Field>
        <Field label="App password" htmlFor="register-password">
          <Input
            type="password"
            autoComplete="new-password"
            required
            maxLength={128}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={busy}
          />
        </Field>
        <Field label="Confirm password" htmlFor="register-confirm-password">
          <Input
            type="password"
            autoComplete="new-password"
            required
            maxLength={128}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            disabled={busy}
          />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-red-11">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" className="h-11 w-full" loading={busy}>
          Create password
        </Button>
      </form>
    </SignInFrame>
  );
}
