import { useEffect, useState } from "react";
import type { ClientSettings, ClientWrite, PortalClient } from "../../../shared/portal";
import { useAuth } from "../../auth-context";
import { Button, Field, Input, Select } from "../../components/ui";
import { portalRequest } from "../../lib/portal-client";

const blank: ClientWrite = {
  name: "",
  email: "",
  enabled: true,
  googleEnabled: true,
  passwordEnabled: true,
  ledgerIds: [],
};
export function ClientAccessCard() {
  const auth = useAuth();
  const cloud = auth?.status.mode === "cloud";
  const [data, setData] = useState<ClientSettings | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ClientWrite>(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [invite, setInvite] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!cloud) return;
    let active = true;
    void portalRequest<ClientSettings>("/api/clients")
      .then((next) => {
        if (active) {
          setData(next);
          setError("");
        }
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [cloud, attempt]);
  const perform = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setMessage("");
    setInvite("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save client access.");
    } finally {
      setBusy(false);
    }
  };
  const select = (client: PortalClient) => {
    setEditId(client.id);
    setDraft({
      name: client.name,
      email: client.email,
      enabled: client.enabled,
      googleEnabled: client.googleEnabled,
      passwordEnabled: client.passwordEnabled,
      ledgerIds: client.ledgerIds,
    });
    setInvite("");
    setMessage("");
    setError("");
  };
  return (
    <section className="p-6">
      <h2 className="text-lg font-semibold text-sand-12">Client access</h2>
      <p className="mt-2 text-sm leading-6 text-sand-11">Clients can view only their assigned ledger.</p>
      {!cloud ? (
        <p className="mt-6 text-sm text-sand-11">Client access is available on the signed-in cloud app.</p>
      ) : (
        <>
          {error && (
            <div role="alert" className="mt-4 text-sm text-red-11">
              {error}{" "}
              {!data && (
                <Button variant="ghost" onClick={() => setAttempt((v) => v + 1)}>
                  Try again
                </Button>
              )}
            </div>
          )}
          {message && (
            <p role="status" className="mt-4 text-sm text-teal-11">
              {message}
            </p>
          )}
          {!data && !error && (
            <p role="status" className="mt-6 text-sm text-sand-11">
              Loading client access…
            </p>
          )}
          {data && (
            <div className="mt-6 grid grid-cols-[240px_minmax(0,1fr)] gap-6">
              <div className="space-y-2 border-r border-sand-5 pr-5">
                <Button
                  disabled={busy}
                  onClick={() => {
                    setDraft(blank);
                    setEditId(null);
                    setInvite("");
                    setError("");
                    setMessage("");
                  }}
                >
                  Add client
                </Button>
                {!data.clients.length && (
                  <p className="py-3 text-sm text-sand-11">No clients have access yet.</p>
                )}
                {data.clients.map((client) => (
                  <button
                    key={client.id}
                    disabled={busy}
                    onClick={() => select(client)}
                    aria-pressed={editId === client.id}
                    className="block w-full rounded-lg border border-sand-5 p-3 text-left hover:bg-sand-2 aria-pressed:border-teal-7 aria-pressed:bg-teal-2 focus-visible:outline-2 focus-visible:outline-teal-9"
                  >
                    <span className="block truncate text-sm font-medium text-sand-12">{client.name}</span>
                    <span className="block truncate text-xs text-sand-11">{client.email}</span>
                    <span className="mt-1 block text-xs text-sand-11">
                      {!client.enabled
                        ? "Suspended"
                        : client.registered
                          ? "Registered"
                          : "Awaiting registration"}{" "}
                      ·{" "}
                      {client.ledgerIds.length === 1
                        ? (data.ledgers.find((ledger) => ledger.id === client.ledgerIds[0])?.name ??
                          "Ledger unavailable")
                        : client.ledgerIds.length === 0
                          ? "No ledger assigned"
                          : "Choose one ledger"}
                    </span>
                  </button>
                ))}
              </div>
              <form
                className="min-w-0 space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draft.ledgerIds.length !== 1) {
                    setError("Choose one person ledger for this client.");
                    return;
                  }
                  void perform(async () => {
                    const next = await portalRequest<ClientSettings>(
                      editId ? `/api/clients/${editId}` : "/api/clients",
                      editId ? "PUT" : "POST",
                      draft,
                    );
                    setData(next);
                    const saved = next.clients.find((v) => v.email === draft.email.trim().toLowerCase());
                    if (saved) select(saved);
                    setMessage("Access saved. Existing sessions and invitation links were revoked.");
                  });
                }}
              >
                <h3 className="font-semibold text-sand-12">{editId ? "Manage client" : "New client"}</h3>
                <fieldset disabled={busy} className="space-y-4">
                  <Field label="Client name" htmlFor="client-name">
                    <Input
                      value={draft.name}
                      required
                      maxLength={120}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    />
                  </Field>
                  <Field
                    label="Email address"
                    htmlFor="client-email"
                    hint={
                      editId
                        ? "To change the email, add a new client."
                        : draft.googleEnabled
                          ? "Use the client’s verified Google email."
                          : undefined
                    }
                  >
                    <Input
                      type="email"
                      required
                      maxLength={254}
                      readOnly={!!editId}
                      value={draft.email}
                      onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                    />
                  </Field>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={draft.enabled}
                      onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                    />
                    Access enabled
                  </label>
                  <fieldset className="space-y-2">
                    <legend className="mb-2 text-sm font-medium">Allowed sign-in methods</legend>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={draft.googleEnabled}
                        onChange={(e) => setDraft({ ...draft, googleEnabled: e.target.checked })}
                      />
                      Google
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={draft.passwordEnabled}
                        onChange={(e) => setDraft({ ...draft, passwordEnabled: e.target.checked })}
                      />
                      Email and password
                    </label>
                  </fieldset>
                  <Field
                    label="Assigned ledger"
                    htmlFor="client-ledger"
                    hint={
                      draft.ledgerIds.length > 1
                        ? "Choose one ledger to replace this client's existing assignments."
                        : undefined
                    }
                  >
                    <Select
                      value={draft.ledgerIds.length === 1 ? draft.ledgerIds[0] : ""}
                      onValueChange={(id) => setDraft({ ...draft, ledgerIds: id ? [id] : [] })}
                      disabled={busy || data.ledgers.length === 0}
                    >
                      <option value="" disabled>
                        Choose a person ledger
                      </option>
                      {data.ledgers.map((ledger) => (
                        <option key={ledger.id} value={ledger.id}>
                          {ledger.name}
                        </option>
                      ))}
                    </Select>
                    {!data.ledgers.length && (
                      <p className="mt-2 text-sm text-sand-11">Add a person ledger first.</p>
                    )}
                  </Field>
                  {editId && (
                    <p className="text-xs leading-5 text-sand-11">
                      Saving revokes existing sessions and invitation links.
                    </p>
                  )}
                  <Button variant="primary" type="submit" loading={busy}>
                    Save access
                  </Button>
                </fieldset>
                {editId && (
                  <div className="space-y-3 border-t border-sand-5 pt-4">
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void perform(async () => {
                            const result = await portalRequest<{ url: string }>(
                              `/api/clients/${editId}/invite`,
                              "POST",
                              {},
                            );
                            setInvite(result.url);
                            setMessage("New link created. Previous links no longer work.");
                          })
                        }
                      >
                        Create registration / reset link
                      </Button>
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void perform(async () => {
                            await portalRequest(`/api/clients/${editId}/sign-out`, "POST", {});
                            setMessage("Client signed out on all devices.");
                          })
                        }
                      >
                        Sign out all devices
                      </Button>
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void perform(async () => {
                            await portalRequest(`/api/clients/${editId}`, "DELETE");
                            setData(await portalRequest<ClientSettings>("/api/clients"));
                            setDraft(blank);
                            setEditId(null);
                            setMessage("Client access removed. Ledger entries are preserved.");
                          })
                        }
                      >
                        Remove access
                      </Button>
                    </div>
                    {invite && (
                      <Field
                        label="Private registration link"
                        htmlFor="client-invite"
                        hint="Share privately. Expires in 24 hours; one use. Also resets an existing password."
                      >
                        <Input readOnly value={invite} onFocus={(e) => e.target.select()} />
                        <Button
                          className="mt-2"
                          onClick={() =>
                            void navigator.clipboard
                              .writeText(invite)
                              .then(() => setMessage("Link copied."))
                              .catch(() => setError("Select and copy the link manually."))
                          }
                        >
                          Copy link
                        </Button>
                      </Field>
                    )}
                  </div>
                )}
              </form>
            </div>
          )}
        </>
      )}
    </section>
  );
}
