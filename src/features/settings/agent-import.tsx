import { useRouter } from "@tanstack/react-router";
import { useEffect, useState, useRef } from "react";
import type { AgentSettings } from "../../../shared/agent-import";
import { Button, Input, Modal, Switch } from "../../components/ui";
import { useStoreActions } from "../../store";
import { SettingsGroup, SettingRow } from "./settings-section";

const dateTime = (value: string | null) =>
  value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "Not yet";

export function AgentImportControls() {
  const router = useRouter({ warn: false });
  const { loadAgentSettings, setAgentEnabled, createAgentCredential, revokeAgentCredential } =
    useStoreActions();
  const [settings, setSettings] = useState<AgentSettings | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState("Import agent");
  const [token, setToken] = useState<string | null>(null);
  const [tokenCredentialId, setTokenCredentialId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [endpointCopied, setEndpointCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [revoking, setRevoking] = useState<AgentSettings["credentials"][number] | null>(null);
  useEffect(() => {
    let active = true;
    void loadAgentSettings()
      .then((value) => {
        if (active) {
          setSettings(value);
          setError("");
        }
      })
      .catch((failure: unknown) => {
        if (active) setError(failure instanceof Error ? failure.message : "Could not load agent imports.");
      });
    return () => {
      active = false;
    };
  }, [loadAgentSettings, attempt]);
  useEffect(() => {
    if (!token || acknowledged) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    const unblock = router?.history.block({ blockerFn: () => true, enableBeforeUnload: false });
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      unblock?.();
    };
  }, [token, acknowledged, router]);
  const run = async (action: () => Promise<void>) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update agent imports.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="divide-y divide-sand-5">
      {error && (
        <div role="alert" className="py-3 text-sm text-red-11">
          {error}{" "}
          <Button size="sm" variant="ghost" onClick={() => setAttempt((value) => value + 1)}>
            Retry
          </Button>
        </div>
      )}
      {!settings ? (
        <p className="py-4 text-sm text-sand-11">Loading agent imports…</p>
      ) : (
        <>
          <SettingRow
            label="Agent import"
            description="Allow connected agents to deliver entries to your review inbox."
          >
            <Switch
              label="Agent import"
              checked={settings.enabled}
              disabled={busy}
              status={settings.enabled ? "Enabled" : "Paused"}
              onCheckedChange={(enabled) => void run(async () => setSettings(await setAgentEnabled(enabled)))}
            />
          </SettingRow>
          {settings.lastError && (
            <p role="alert" className="py-3 text-sm text-red-11">
              Last delivery failed: {settings.lastError}
            </p>
          )}
          <SettingsGroup
            title="Connect your agent"
            description="Add this MCP server address in your agent app."
          >
            <label htmlFor="agent-endpoint" className="text-sm font-medium text-sand-12">
              MCP server URL
            </label>
            <div className="mt-2 flex items-center gap-3">
              <Input
                id="agent-endpoint"
                readOnly
                value={`${window.location.origin}/api/agent/mcp`}
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button
                onClick={() =>
                  void Promise.resolve()
                    .then(() => navigator.clipboard.writeText(`${window.location.origin}/api/agent/mcp`))
                    .then(() => setEndpointCopied(true))
                    .catch(() => setError("Select the address and copy it manually."))
                }
              >
                {endpointCopied ? "Address copied" : "Copy address"}
              </Button>
            </div>
            <p className="mt-3 text-sm leading-6 text-sand-11">
              For Gemini, leave Client ID and secret blank, then sign in with your Money Manager account. No
              token needed.
            </p>
          </SettingsGroup>
          <dl className="flex flex-wrap gap-x-8 gap-y-3 py-4 text-sm text-sand-11">
            <div>
              <dt className="inline">Last check: </dt>
              <dd className="inline">{dateTime(settings.lastCheckedAt)}</dd>
            </div>
            <div>
              <dt className="inline">Last import: </dt>
              <dd className="inline">{dateTime(settings.lastImportAt)}</dd>
            </div>
          </dl>
          <details className="py-4">
            <summary className="cursor-pointer text-sm font-medium text-sand-12">
              Advanced · Token credentials
            </summary>
            <SettingsGroup
              title="Token credentials"
              description="Optional tokens for clients that use token headers. Gemini connects through sign-in."
            >
              <div className="flex max-w-2xl items-end gap-3">
                <div className="min-w-0 flex-1">
                  <label htmlFor="agent-name" className="text-sm font-medium text-sand-12">
                    Agent name
                  </label>
                  <Input
                    id="agent-name"
                    value={name}
                    maxLength={80}
                    onChange={(event) => setName(event.target.value)}
                    className="mt-2"
                  />
                </div>
                <Button
                  disabled={busy || !name.trim() || token !== null || settings.credentials.length >= 10}
                  onClick={() =>
                    void run(async () => {
                      const result = await createAgentCredential(name.trim());
                      setToken(result.token);
                      setTokenCredentialId(result.credential.id);
                      setCopied(false);
                      setAcknowledged(false);
                      setSettings((previous) =>
                        previous
                          ? { ...previous, credentials: [...previous.credentials, result.credential] }
                          : previous,
                      );
                    })
                  }
                >
                  Create credential
                </Button>
              </div>
              {settings.credentials.length >= 10 && (
                <p className="mt-2 text-sm text-sand-11">
                  Revoke an unused credential to create another. Up to 10 can be active.
                </p>
              )}
              {!settings.credentials.length && (
                <p className="mt-4 text-sm text-sand-11">No token credentials yet.</p>
              )}
              {settings.credentials.length > 0 && (
                <ul className="mt-4 divide-y divide-sand-5" aria-label="Agent credentials">
                  {settings.credentials.map((credential) => (
                    <li key={credential.id} className="flex items-center justify-between gap-4 py-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium text-sand-12">{credential.name}</p>
                        <p className="mt-1 text-xs text-sand-11">
                          Last delivery: {dateTime(credential.lastUsedAt)}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        aria-label={`Revoke ${credential.name}`}
                        onClick={() => setRevoking(credential)}
                      >
                        Revoke
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </SettingsGroup>
          </details>
        </>
      )}
      {token && (
        <Modal
          title="Save your agent token"
          onClose={() => {
            if (acknowledged) setToken(null);
          }}
        >
          <label htmlFor="agent-token" className="text-sm font-medium text-sand-12">
            Save your agent token
          </label>
          <p className="mt-1 text-sm text-sand-11">
            Shown once. Store securely. Allows Inbox delivery and access to instructions, checkpoint date and
            account names. Cannot approve entries or read balances or transactions.
          </p>
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-11">
              {error}
            </p>
          )}
          <Input
            id="agent-token"
            readOnly
            value={token}
            className="mt-3 font-mono text-xs"
            onFocus={(event) => event.currentTarget.select()}
          />
          <label className="mt-4 flex items-center gap-2 text-sm text-sand-12">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
            />
            I have stored this token securely
          </label>
          <p className="mt-2 text-xs text-sand-11">
            Confirm you have saved it before closing. This token cannot be shown again.
          </p>
          <div className="mt-3 flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                void Promise.resolve()
                  .then(() => navigator.clipboard.writeText(token))
                  .then(() => setCopied(true))
                  .catch(() => setError("Select the token and copy it manually."));
              }}
            >
              {copied ? "Copied" : "Copy token"}
            </Button>
            <Button size="sm" variant="primary" disabled={!acknowledged} onClick={() => setToken(null)}>
              I’ve saved it
            </Button>
          </div>
        </Modal>
      )}

      {revoking && (
        <Modal
          busy={busy}
          onClose={() => {
            if (!busy) setRevoking(null);
          }}
          title="Revoke agent credential?"
          footer={
            <>
              <Button disabled={busy} onClick={() => setRevoking(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={busy}
                onClick={() => {
                  if (revoking)
                    void run(async () => {
                      await revokeAgentCredential(revoking.id);
                      setSettings((previous) =>
                        previous
                          ? {
                              ...previous,
                              credentials: previous.credentials.filter(
                                (credential) => credential.id !== revoking.id,
                              ),
                            }
                          : previous,
                      );
                      if (revoking.id === tokenCredentialId) setToken(null);
                      setRevoking(null);
                    });
                }}
              >
                Revoke credential
              </Button>
            </>
          }
        >
          <p className="text-sm text-sand-11">
            {revoking?.name} will no longer be able to deliver entries using this credential. Pending entries
            stay in Inbox.
          </p>
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-11">
              {error}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
