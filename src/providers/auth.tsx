import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import type { AccessStatus } from "../../shared/auth";
import { safeReturnTo } from "../../shared/auth";
import { AuthContext } from "../auth-context";
import {
  AUTH_REQUIRED_EVENT,
  SIGNED_OUT_STORAGE_KEY,
  endSession,
  loadAccessStatus,
} from "../lib/auth-client";
import SignIn, { SignInFrame, RegisterPassword } from "../pages/SignIn";
import { Button } from "../components/ui/button";

const ClientPortal = lazy(() => import("../pages/ClientPortal"));
const ClientInvitation = lazy(() =>
  import("../pages/ClientPortal").then((module) => ({ default: module.ClientInvitation })),
);
const opening = (
  <SignInFrame>
    <p role="status">Opening your ledger…</p>
  </SignInFrame>
);

export function AuthBoundary({ children }: { children: ReactNode }) {
  const [invitation, setInvitation] = useState(() =>
    new URLSearchParams(window.location.hash.slice(1)).get("invite"),
  );
  const [status, setStatus] = useState<AccessStatus | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Clear invitation secrets immediately, including while the portal chunk loads.
  useEffect(() => {
    if (invitation) window.history.replaceState(null, "", "/portal");
  }, [invitation]);
  const retry = useCallback(() => {
    setStatus(null);
    setError(false);
    setAttempt((value) => value + 1);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void loadAccessStatus(controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setStatus(next);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    const required = () => setStatus({ mode: "cloud", configured: true, user: null });
    const storage = (event: StorageEvent) => {
      if (event.key === SIGNED_OUT_STORAGE_KEY) required();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) retry();
    };
    window.addEventListener(AUTH_REQUIRED_EVENT, required);
    window.addEventListener("storage", storage);
    window.addEventListener("pageshow", restored);
    return () => {
      window.removeEventListener(AUTH_REQUIRED_EVENT, required);
      window.removeEventListener("storage", storage);
      window.removeEventListener("pageshow", restored);
    };
  }, [retry]);
  useEffect(() => {
    if (!invitation && status?.mode === "cloud" && !status.user && window.location.pathname !== "/sign-in") {
      const destination = safeReturnTo(window.location.pathname + window.location.search);
      window.history.replaceState(null, "", `/sign-in?returnTo=${encodeURIComponent(destination)}`);
    } else if (
      status &&
      (status.mode === "local" || status.user) &&
      window.location.pathname === "/sign-in"
    ) {
      window.location.replace(safeReturnTo(new URLSearchParams(window.location.search).get("returnTo")));
    }
  }, [status, invitation]);
  const signOut = useCallback(async () => {
    await endSession();
    setStatus({ mode: "cloud", configured: true, user: null });
  }, []);

  if (invitation)
    return (
      <Suspense fallback={opening}>
        <ClientInvitation
          token={invitation}
          onComplete={() => {
            setInvitation(null);
            retry();
          }}
        />
      </Suspense>
    );

  if (error)
    return (
      <SignInFrame>
        <h1 className="text-xl font-semibold text-sand-12">Could not connect</h1>
        <p role="alert" className="mt-3 text-sm leading-6 text-sand-11">
          Check your connection and try again.
        </p>
        <Button className="mt-6" onClick={retry}>
          Try again
        </Button>
      </SignInFrame>
    );
  if (!status)
    return (
      <SignInFrame>
        <p role="status" className="text-sm text-sand-11">
          Checking your session…
        </p>
      </SignInFrame>
    );
  const returnTo = safeReturnTo(
    window.location.pathname === "/sign-in"
      ? new URLSearchParams(window.location.search).get("returnTo")
      : window.location.pathname + window.location.search,
  );
  if (status.mode === "cloud" && !status.user)
    return <SignIn configured={status.configured} returnTo={returnTo} onRetry={retry} />;
  if (status.mode === "cloud" && status.user && status.user.role !== "client" && !status.user.passwordSet)
    return (
      <RegisterPassword
        email={status.user.email}
        onComplete={() => setStatus({ ...status, user: { ...status.user!, passwordSet: true } })}
      />
    );
  if (window.location.pathname === "/sign-in") {
    return (
      <SignInFrame>
        <p role="status">Opening your ledger…</p>
      </SignInFrame>
    );
  }
  return (
    <AuthContext.Provider value={{ status, signOut }}>
      <Suspense fallback={opening}>
        {status.mode === "cloud" && status.user?.role === "client" ? <ClientPortal /> : children}
      </Suspense>
    </AuthContext.Provider>
  );
}
