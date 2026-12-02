import { useEffect, useState } from "react";
import { Button } from "../components/ui";
import { SignInFrame } from "./SignIn";

export default function AgentConsent() {
  const [details, setDetails] = useState<{ name: string; callbackHost: string; scope: string | null } | null>(
    null,
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const query = window.location.search.slice(1);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/agent/oauth/details?query=${encodeURIComponent(query)}`, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok)
          throw new Error("This connection request expired or is invalid. Start again from Gemini.");
        return response.json();
      })
      .then((value) => {
        if (!controller.signal.aborted) setDetails(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(failure instanceof Error ? failure.message : "Could not load connection.");
      });
    return () => controller.abort();
  }, [query]);
  const decide = async (accept: boolean) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/oauth2/consent", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accept, oauth_query: query }),
      });
      if (!response.ok) throw new Error("Could not complete the connection. Start again from Gemini.");
      const result: { url?: string } = await response.json();
      if (!result.url) throw new Error("Missing connection redirect. Start again from Gemini.");
      let target: URL;
      try {
        target = new URL(result.url);
      } catch {
        throw new Error("Invalid connection redirect URL. Start again from Gemini.");
      }
      const allowedProtocol =
        target.protocol === "https:" || (import.meta.env.DEV && target.protocol === "http:");
      if (!allowedProtocol || (details?.callbackHost && target.hostname !== details.callbackHost)) {
        throw new Error("Unexpected connection redirect destination. Start again from Gemini.");
      }
      window.location.assign(target.href);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not connect.");
      setBusy(false);
    }
  };
  return (
    <SignInFrame>
      <h1 className="text-xl font-semibold text-sand-12">Connect to your Inbox</h1>
      {details ? (
        <>
          <p className="mt-3 text-sm text-sand-11">
            {details.name} is requesting permission to deliver transaction entries to your Inbox.
          </p>
          <p className="mt-3 text-sm text-sand-11">
            You will review each entry before it becomes a transaction. This connection can read ingestion
            instructions, the reconciliation checkpoint date and account names.{" "}
            {details.scope === null || details.scope.split(" ").includes("transactions:read")
              ? "It can also read ledger transactions and pending Inbox entries to check for duplicates. It cannot approve entries, edit transactions or change balances."
              : "It cannot read balances or transactions, approve entries or change balances."}
          </p>
          <p className="mt-3 text-xs text-sand-11">Return address: {details.callbackHost}</p>
          <div className="mt-6 flex gap-3">
            <Button loading={busy} onClick={() => void decide(true)}>
              Allow Inbox delivery
            </Button>
            <Button disabled={busy} variant="ghost" onClick={() => void decide(false)}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        !error && (
          <p role="status" className="mt-4 text-sm text-sand-11">
            Loading connection request…
          </p>
        )
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-red-11">
          {error}
        </p>
      )}
    </SignInFrame>
  );
}
