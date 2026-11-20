import { useRouter } from "@tanstack/react-router";
import { useEffect, useState, useRef } from "react";
import type { ClientSettings, ClientWrite, PortalClient } from "../../../shared/portal";
import { useAuth } from "../../auth-context";
import { Button, Field, Input, Select, Modal } from "../../components/ui";
import { SettingsSection } from "./settings-section";
import { clientAccess } from "../../lib/portal-client";

const blank: ClientWrite = {
  name: "",
  email: "",
  enabled: true,
  googleEnabled: true,
  passwordEnabled: true,
  ledgerIds: [],
};
export function ClientAccessCard() {
  const router = useRouter({ warn: false });
  const navigationDecision = useRef<((block: boolean) => void) | null>(null);
  const auth = useAuth();
  const cloud = auth?.status.mode === "cloud";
  const [data, setData] = useState<ClientSettings | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ClientWrite>(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [invite, setInvite] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [baseline, setBaseline] = useState(JSON.stringify(blank));
  const [discarding, setDiscarding] = useState(false);
  const [confirmation, setConfirmation] = useState<"remove" | "signOut" | null>(null);
  const submitting = useRef(false);
  const dirty = JSON.stringify(draft) !== baseline;
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!cloud) return;
    let active = true;
    void clientAccess
      .loadSettings()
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
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    setInvite("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save client access.");
    } finally {
      submitting.current = false;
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
    setBaseline(
      JSON.stringify({
        name: client.name,
        email: client.email,
        enabled: client.enabled,
        googleEnabled: client.googleEnabled,
        passwordEnabled: client.passwordEnabled,
        ledgerIds: client.ledgerIds,
      }),
    );
    setEditorOpen(true);
    setInvite("");
    setMessage("");
    setError("");
  };

  useEffect(() => {
    if (!editorOpen || !dirty) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [editorOpen, dirty]);
  useEffect(() => {
    if (!router || !editorOpen || !dirty) return;
    const unblock = router.history.block({
      blockerFn: () =>
        new Promise<boolean>((resolve) => {
          if (busy || navigationDecision.current) {
            resolve(true);
            return;
          }
          navigationDecision.current = resolve;
          setDiscarding(true);
        }),
      enableBeforeUnload: false,
    });
    return () => {
      unblock();
      navigationDecision.current?.(true);
      navigationDecision.current = null;
    };
  }, [router, editorOpen, dirty, busy]);
  const keepEditing = () => {
    navigationDecision.current?.(true);
    navigationDecision.current = null;
    setDiscarding(false);
  };
  const closeEditor = () => {
    if (busy) return;
    if (dirty) setDiscarding(true);
    else {
      setEditorOpen(false);
      setInvite("");
      setError("");
    }
  };
  const selected = data?.clients.find((client) => client.id === editId);
  const feedback = (
    <>
      {error && (
        <p role="alert" className="text-sm text-red-11">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-teal-11">
          {message}
        </p>
      )}
    </>
  );
  return (
    <SettingsSection
      title="Client access"
      description="Clients can view only their assigned ledger."
      action={
        cloud &&
        data && (
          <Button
            variant="primary"
            onClick={() => {
              setDraft(blank);
              setBaseline(JSON.stringify(blank));
              setEditId(null);
              setEditorOpen(true);
              setError("");
              setMessage("");
              setInvite("");
            }}
          >
            Add client
          </Button>
        )
      }
    >
      {!cloud ? (
        <p className="py-5 text-sm text-sand-11">Client access is available on the signed-in cloud app.</p>
      ) : (
        <>
          {!editorOpen && (error || message) && (
            <div className="space-y-3 py-4">
              {feedback}
              {!data && error && <Button onClick={() => setAttempt((v) => v + 1)}>Try again</Button>}
            </div>
          )}
          {!data && !error && (
            <p role="status" className="pb-5 text-sm text-sand-11">
              Loading client access…
            </p>
          )}
          {data &&
            (data.clients.length ? (
              <table className="w-full table-fixed text-left text-sm" aria-label="Clients">
                <colgroup>
                  <col className="w-[18%]" />
                  <col className="w-[28%]" />
                  <col className="w-[20%]" />
                  <col className="w-[24%]" />
                  <col className="w-[10%]" />
                </colgroup>
                <thead>
                  <tr className="border-b border-sand-5 text-xs font-medium text-sand-11">
                    <th scope="col" className="py-3 pr-3 font-medium">
                      Client
                    </th>
                    <th scope="col" className="py-3 pr-3 font-medium">
                      Email
                    </th>
                    <th scope="col" className="py-3 pr-3 font-medium">
                      Assigned ledger
                    </th>
                    <th scope="col" className="py-3 pr-3 font-medium">
                      Status
                    </th>
                    <th scope="col" className="py-3 font-medium">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand-5">
                  {data.clients.map((client) => {
                    const ledger =
                      client.ledgerIds.length === 1
                        ? (data.ledgers.find((ledger) => ledger.id === client.ledgerIds[0])?.name ??
                          "Ledger unavailable")
                        : "No ledger assigned";
                    const status = !client.enabled
                      ? "Suspended"
                      : client.registered
                        ? "Registered"
                        : "Awaiting registration";
                    return (
                      <tr key={client.id}>
                        <th scope="row" className="py-3 pr-3 text-left font-medium text-sand-12">
                          <span className="block truncate" title={client.name}>
                            {client.name}
                          </span>
                        </th>
                        <td className="py-3 pr-3 text-sand-11">
                          <span className="block truncate" title={client.email}>
                            {client.email}
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-sand-12">
                          <span className="block truncate" title={ledger}>
                            {ledger}
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-sand-11">
                          <span className="block truncate" title={status}>
                            {status}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Edit ${client.name} (${client.email})`}
                            onClick={() => select(client)}
                          >
                            Edit
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="py-8 text-sm text-sand-11">
                No clients have access yet. Add a client to share a person ledger.
              </p>
            ))}
        </>
      )}
      {editorOpen && data && (
        <Modal
          title={editId ? "Edit client access" : "Add client"}
          onClose={closeEditor}
          busy={busy}
          scrollBody
          footer={
            <>
              <Button disabled={busy} onClick={closeEditor}>
                Cancel
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="client-access-form"
                loading={busy}
                disabled={!!editId && !dirty}
              >
                Save access
              </Button>
            </>
          }
        >
          {(error || message) && <div className="mb-4 space-y-3">{feedback}</div>}
          <form
            id="client-access-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (draft.ledgerIds.length !== 1) {
                setError("Choose one person ledger for this client.");
                return;
              }
              void perform(async () => {
                const next = await clientAccess.save(draft, editId);
                setData(next);
                const saved = next.clients.find(
                  (client) => client.email === draft.email.trim().toLowerCase(),
                );
                if (saved) select(saved);
                setMessage("Access saved. Existing sessions and invitation links were revoked.");
              });
            }}
          >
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
            </fieldset>
            {editId && (
              <p className="mt-4 text-xs leading-5 text-sand-11">
                Saving changes signs this client out and revokes existing invitation links.
              </p>
            )}
          </form>
          {selected && (
            <div className="mt-6 space-y-4 border-t border-sand-5 pt-5">
              <div>
                <h3 className="text-sm font-medium text-sand-12">
                  {selected.registered ? "Password recovery" : "Invitation"}
                </h3>
                <p className="mt-1 text-sm text-sand-11">
                  {selected.registered
                    ? "Create a private link to reset this client’s password."
                    : "Create a private link so this client can register."}
                </p>
                <Button
                  className="mt-3"
                  disabled={busy || dirty}
                  onClick={() =>
                    void perform(async () => {
                      setInvite(await clientAccess.createInvitation(selected.id));
                      setMessage("New link created. Previous links no longer work.");
                    })
                  }
                >
                  {selected.registered ? "Reset password" : "Create invitation"}
                </Button>
              </div>
              {invite && (
                <Field
                  label="Private registration link"
                  htmlFor="client-invite"
                  hint="Share privately. Expires in 24 hours; one use. Also resets an existing password."
                >
                  <Input readOnly value={invite} onFocus={(event) => event.target.select()} />
                  <Button
                    className="mt-2"
                    onClick={() =>
                      void Promise.resolve()
                        .then(() => navigator.clipboard.writeText(invite))
                        .then(() => setMessage("Link copied."))
                        .catch(() => setError("Select and copy the link manually."))
                    }
                  >
                    Copy link
                  </Button>
                </Field>
              )}
              <details className="border-t border-sand-5 pt-4">
                <summary className="cursor-pointer text-sm font-medium text-sand-11">
                  Access management
                </summary>
                <p className="mt-3 text-sm text-sand-11">
                  These actions affect this client’s access. Ledger entries are preserved.
                </p>
                <div className="mt-3 flex gap-2">
                  <Button disabled={busy || dirty} onClick={() => setConfirmation("signOut")}>
                    Sign out all devices
                  </Button>
                  <Button variant="danger" disabled={busy || dirty} onClick={() => setConfirmation("remove")}>
                    Remove access
                  </Button>
                </div>
              </details>
              {dirty && (
                <p className="text-xs text-sand-11">
                  Save or discard your edits before managing invitations or access.
                </p>
              )}
            </div>
          )}
        </Modal>
      )}
      {discarding && (
        <Modal
          title="Discard unsaved changes?"
          onClose={keepEditing}
          footer={
            <>
              <Button onClick={keepEditing}>Keep editing</Button>
              <Button
                variant="danger"
                onClick={() => {
                  navigationDecision.current?.(false);
                  navigationDecision.current = null;
                  setDiscarding(false);
                  setEditorOpen(false);
                  setInvite("");
                  setError("");
                }}
              >
                Discard changes
              </Button>
            </>
          }
        >
          <p className="text-sm text-sand-11">
            Your edits have not been saved. Existing client access is unchanged.
          </p>
        </Modal>
      )}
      {confirmation && selected && (
        <Modal
          title={confirmation === "remove" ? "Remove client access?" : "Sign out this client?"}
          onClose={() => {
            if (!busy) setConfirmation(null);
          }}
          busy={busy}
          footer={
            <>
              <Button disabled={busy} onClick={() => setConfirmation(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={busy}
                onClick={() =>
                  void perform(async () => {
                    if (confirmation === "remove") {
                      setData(await clientAccess.remove(selected.id));
                      setEditorOpen(false);
                      setInvite("");
                      setMessage("Client access removed. Ledger entries are preserved.");
                    } else {
                      await clientAccess.signOut(selected.id);
                      setMessage("Client signed out on all devices.");
                    }
                    setConfirmation(null);
                  })
                }
              >
                Confirm {confirmation === "remove" ? "removal" : "sign out"}
              </Button>
            </>
          }
        >
          <p className="text-sm text-sand-11">
            {confirmation === "remove"
              ? `${selected.name} will lose access and need a new invitation to return. Their ledger entries will be preserved.`
              : `${selected.name} will be signed out on every device. Their access settings and ledger entries will be preserved.`}
          </p>
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-11">
              {error}
            </p>
          )}
        </Modal>
      )}
    </SettingsSection>
  );
}
