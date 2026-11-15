import { useEffect, useState, useRef } from "react";
import type { AgentSettings } from "../../../shared/agent-import";
import { Badge, Button, Input, Modal } from "../../components/ui";
import { useStoreActions } from "../../store";
import { SettingRow } from "./settings-section";

const dateTime = (value: string | null) =>
  value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "Not yet";

export function AgentImportControls() {
  const { loadAgentSettings, setAgentEnabled, createAgentCredential, revokeAgentCredential } =
    useStoreActions();
  const [settings, setSettings] = useState<AgentSettings | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState("Gemini agent");
  const [token, setToken] = useState<string | null>(null);
  const [tokenCredentialId, setTokenCredentialId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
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
    <div className="border-b border-sand-5 pb-4">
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
            description="The default way to receive transactions. Your scheduled agent sends entries directly to Inbox for your review."
          >
            <div className="flex items-center gap-3">
              <Badge tone="teal">Default</Badge>
              <Button
                role="switch"
                aria-label="Agent import"
                aria-checked={settings.enabled}
                disabled={busy}
                onClick={() => void run(async () => setSettings(await setAgentEnabled(!settings.enabled)))}
              >
                {settings.enabled ? "On" : "Off"}
              </Button>
            </div>
          </SettingRow>
          <p className="text-sm text-sand-11">
            {!settings.enabled
              ? "Agent delivery is paused. Existing entries are ready for review."
              : settings.credentials.length
                ? "Ready to receive entries. Set the schedule in your agent service."
                : "Add this MCP URL in Gemini. Leave Client ID and Client secret blank, then sign in and approve Inbox delivery."}
          </p>
          <dl className="my-4 grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-sand-11">Last successful check</dt>
              <dd className="mt-1 text-sand-12">{dateTime(settings.lastCheckedAt)}</dd>
            </div>
            <div>
              <dt className="text-sand-11">Last new entries</dt>
              <dd className="mt-1 text-sand-12">{dateTime(settings.lastImportAt)}</dd>
            </div>
          </dl>
          {settings.lastError && (
            <p role="alert" className="mb-4 text-sm text-red-11">
              Last delivery failed: {settings.lastError}
            </p>
          )}
          <label htmlFor="agent-endpoint" className="text-sm font-medium text-sand-12">
            MCP server URL
          </label>
          <Input
            id="agent-endpoint"
            readOnly
            value={`${window.location.origin}/api/agent/mcp`}
            className="mt-2"
            onFocus={(event) => event.currentTarget.select()}
          />
          <p className="mt-4 text-sm font-medium text-sand-12">Manual agent tokens (optional)</p>
          <p className="mt-1 text-sm text-sand-11">
            For clients that accept a token header. Gemini connects through sign-in instead.
          </p>
          <div className="mt-4 flex items-end gap-3">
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
          {token && (
            <div className="mt-4 rounded-lg border border-teal-6 bg-teal-2 p-4">
              <label htmlFor="agent-token" className="text-sm font-medium text-sand-12">
                Save your agent token
              </label>
              <p className="mt-1 text-sm text-sand-11">
                Shown once. Store it as a secret in your agent service. It can submit Inbox entries, but can
                read instructions, the reconciliation checkpoint date and account names. It cannot approve
                entries or read balances or transactions.
              </p>
              <Input
                id="agent-token"
                readOnly
                value={token}
                className="mt-3 font-mono text-xs"
                onFocus={(event) => event.currentTarget.select()}
              />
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
                <Button size="sm" variant="ghost" onClick={() => setToken(null)}>
                  Done
                </Button>
              </div>
            </div>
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
        </>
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
