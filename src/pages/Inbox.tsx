import { Combobox } from "../components/ui/combobox";
import { Inbox, RefreshCw, Search, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { localInboxSchema, type LocalInbox, type ImportSettings, type InboxItem } from "../../shared/inbox";
import type { TxType } from "../types";
import {
  AccountChip,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  Modal,
  Th,
  PageHeader,
} from "../components/ui";
import { fmtDate, inr } from "../lib/format";
import { useDialogs } from "../providers/dialogs";
import { useNotifications } from "../providers/notifications";
import { useLedgerStore } from "../store";

export default function InboxPage() {
  const { state, loadInbox, syncInbox, discardInbox, clearInbox, loadImportSettings } = useLedgerStore();
  const { openReview } = useDialogs();
  const toast = useNotifications();
  const [importSettings, setImportSettings] = useState<ImportSettings | null>(null);
  const [settingsError, setSettingsError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const syncRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [accountId, setAccountId] = useState("");
  const [discarding, setDiscarding] = useState<InboxItem | null>(null);
  const [clearingAll, setClearingAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [discardError, setDiscardError] = useState("");
  const submitting = useRef(false);
  useEffect(() => {
    let active = true;
    void loadImportSettings()
      .then((settings) => {
        if (active) {
          setImportSettings(settings);
          setSettingsError("");
        }
      })
      .catch((failure: unknown) => {
        if (active) {
          setImportSettings(null);
          setSettingsError(failure instanceof Error ? failure.message : "Could not load import methods.");
        }
      });
    void loadInbox()
      .then((rows) => {
        if (active) {
          setItems(rows);
          setError("");
          setLoading(false);
        }
      })
      .catch((failure: unknown) => {
        if (active) {
          setError(failure instanceof Error ? failure.message : "Could not load Inbox.");
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [loadInbox, loadImportSettings, attempt]);
  const refresh = () => {
    setLoading(true);
    setAttempt((value) => value + 1);
  };
  const sync = async (input?: LocalInbox) => {
    if (syncRef.current || submitting.current) return;
    syncRef.current = true;
    setSyncing(true);
    try {
      const result = await syncInbox(input);
      toast(
        result.alreadyImported
          ? "All entries have already been imported"
          : result.imported
            ? `${result.imported} entries imported`
            : "No entries to import",
        "success",
      );
      refresh();
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : "Could not import entries.", "error");
    } finally {
      syncRef.current = false;
      setSyncing(false);
    }
  };
  const remove = async () => {
    if (!discarding || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setDiscardError("");
    try {
      await discardInbox(discarding.id);
      setItems((rows) => rows.filter((row) => row.id !== discarding.id));
      setDiscarding(null);
      toast("Inbox entry discarded", "success");
    } catch (failure) {
      setDiscardError(failure instanceof Error ? failure.message : "Could not discard this entry.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const removeAll = async () => {
    if (submitting.current || syncRef.current) return;
    submitting.current = true;
    setBusy(true);
    setDiscardError("");
    try {
      await clearInbox();
      setItems([]);
      setQuery("");
      setAccountId("");
      setClearingAll(false);
      toast("Inbox cleared.", "success");
      refresh();
    } catch (failure) {
      setDiscardError(failure instanceof Error ? failure.message : "Could not clear Inbox.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const visible = items.filter((item) => {
    const account = state.accounts.find((a) => a.id === item.accountId);
    return (
      (!accountId || item.accountId === accountId) &&
      `${item.narrationHint} ${account?.name ?? ""} ${fmtDate(item.date)} ${item.amount} ${item.direction}`
        .toLowerCase()
        .includes(query.toLowerCase().trim())
    );
  });
  return (
    <>
      <PageHeader
        title="Review inbox"
        subtitle="Review imported entries before they become transactions."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              loading={loading}
              disabled={syncing || busy || clearingAll}
              onClick={refresh}
            >
              Refresh
            </Button>
            <Button
              variant="danger"
              icon={Trash2}
              disabled={loading || syncing || busy}
              onClick={() => {
                setDiscardError("");
                setClearingAll(true);
              }}
            >
              <span className="text-danger-action-foreground">Clear all</span>
            </Button>
            <Button
              icon={RefreshCw}
              loading={syncing}
              disabled={busy || clearingAll || !importSettings?.enabledMethods.length}
              onClick={() => {
                if (importSettings?.localJsonUpload && importSettings.enabledMethods[0] === "local-json")
                  fileRef.current?.click();
                else void sync();
              }}
            >
              {importSettings?.enabledMethods[0] === "google-sheets"
                ? "Sync from Sheets"
                : importSettings?.localJsonUpload
                  ? "Choose JSON file"
                  : "Import local JSON"}
            </Button>
          </div>
        }
      />
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        aria-label="Choose Inbox JSON file"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file || syncRef.current || submitting.current) return;
          if (file.size > 65536) {
            toast("JSON exceeds the 64 KiB import limit.", "error");
            return;
          }
          void file
            .text()
            .then((text) => {
              let input: unknown;
              try {
                input = JSON.parse(text);
              } catch {
                throw new Error("Choose a valid JSON file. Nothing was imported.");
              }
              const parsed = localInboxSchema.safeParse(input);
              if (!parsed.success)
                throw new Error("Choose a supported Inbox JSON file. Nothing was imported.");
              return sync(parsed.data);
            })
            .catch((failure: unknown) =>
              toast(failure instanceof Error ? failure.message : "Could not read file.", "error"),
            );
        }}
      />
      {settingsError && (
        <p role="alert" className="mb-4 text-sm text-red-11">
          {settingsError}
        </p>
      )}
      {importSettings && !importSettings.enabledMethods.length && (
        <p className="mb-4 text-sm text-sand-11">
          Import methods are turned off. Enable one in Settings → Import methods.
        </p>
      )}
      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              Pending entries <Badge tone="amber">{items.length}</Badge>
            </span>
          }
          subtitle="Balances and reports change only after you approve an entry."
        />
        <div className="flex flex-wrap items-center gap-3 border-y border-sand-4 px-5 py-3">
          <div className="relative min-w-0 w-full sm:min-w-56 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-sand-10"
              aria-hidden
            />
            <Input
              aria-label="Search Inbox"
              placeholder="Search references, accounts or amounts…"
              className="pl-9"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <Combobox
            clearable={false}
            label="Filter Inbox by account"
            className="w-full sm:w-52"
            value={accountId}
            onChange={setAccountId}
            options={[
              { value: "", label: "All accounts" },
              ...state.accounts
                .filter((a) => items.some((item) => item.accountId === a.id))
                .map((a) => ({
                  value: a.id,
                  label: a.name,
                  leading: <AccountChip kind={a.kind} account={a} className="size-5" />,
                })),
            ]}
          />
        </div>
        {error ? (
          <div role="alert" className="space-y-3 px-5 py-8 text-center">
            <p className="text-sm text-red-11">{error}</p>
            <Button variant="secondary" onClick={refresh}>
              Retry
            </Button>
          </div>
        ) : loading ? (
          <p role="status" className="px-5 py-12 text-center text-sm text-sand-11">
            Loading Inbox…
          </p>
        ) : !items.length ? (
          <EmptyState
            icon={Inbox}
            title="Nothing to review"
            body="Imported entries will appear here, ready for you to classify and approve."
          />
        ) : !visible.length ? (
          <EmptyState icon={Search} title="No matching entries" body="Try another search or account." />
        ) : (
          <div className="relative max-w-full scroll-thin overflow-x-auto">
            <table className="w-full min-w-[740px] text-sm">
              <caption className="sr-only">Pending imported transactions</caption>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Account</Th>
                  <Th>Reference</Th>
                  <Th align="right">Amount</Th>
                  <Th align="right">Actions</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand-4">
                {visible.map((item) => {
                  const account = state.accounts.find((a) => a.id === item.accountId);
                  return (
                    <tr key={item.id} className="hover:bg-sand-2">
                      <td className="px-4 py-3 whitespace-nowrap text-sand-11">{fmtDate(item.date)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          {account && <AccountChip kind={account.kind} account={account} />}
                          <span className="font-medium text-sand-12">
                            {account?.name ?? "Unavailable account"}
                          </span>
                        </div>
                      </td>
                      <td className="max-w-72 px-4 py-3">
                        <p className="truncate text-sand-11" title={item.narrationHint}>
                          {item.narrationHint || "No reference"}
                        </p>
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-medium whitespace-nowrap tabular-nums ${item.direction === "credit" ? "text-jade-11" : "text-violet-11"}`}
                      >
                        <span className="sr-only">{item.direction === "credit" ? "Inflow" : "Outflow"} </span>
                        {item.direction === "credit" ? "+" : "−"}
                        {inr(item.amount)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-2">
                          {(
                            [
                              item.direction === "credit" ? "income" : "expense",
                              "transfer",
                              "split",
                            ] as TxType[]
                          ).map((type) => (
                            <Button
                              key={type}
                              size="sm"
                              variant="secondary"
                              aria-label={`${type.charAt(0).toUpperCase() + type.slice(1)} ${item.narrationHint || fmtDate(item.date)}`}
                              onClick={() =>
                                openReview(
                                  item,
                                  () => setItems((rows) => rows.filter((row) => row.id !== item.id)),
                                  type,
                                )
                              }
                            >
                              {type.charAt(0).toUpperCase() + type.slice(1)}
                            </Button>
                          ))}
                          <Button
                            size="sm"
                            variant="danger"
                            icon={Trash2}
                            aria-label={`Discard ${item.narrationHint || fmtDate(item.date)}`}
                            onClick={() => {
                              setDiscardError("");
                              setDiscarding(item);
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="border-t border-sand-4 px-5 py-3 text-xs text-sand-11">
              {visible.length} of {items.length} pending entries · Oldest first
            </p>
          </div>
        )}
      </Card>
      {clearingAll && (
        <Modal
          title="Clear all Inbox entries?"
          onClose={() => setClearingAll(false)}
          busy={busy}
          footer={
            <>
              <Button variant="ghost" disabled={busy} onClick={() => setClearingAll(false)}>
                Cancel
              </Button>
              <Button variant="danger" loading={busy} onClick={() => void removeAll()}>
                Clear Inbox
              </Button>
            </>
          }
        >
          <p className="text-sm text-sand-11">
            Remove all pending entries? Approved transactions stay in your ledger. Sheet import history is
            reset. Local JSON always imports every entry in the file; ask your agent to remove old entries
            after a successful import. This cannot be undone.
          </p>
          {discardError && (
            <p role="alert" className="mt-3 text-sm text-red-11">
              {discardError}
            </p>
          )}
        </Modal>
      )}
      {discarding && (
        <Modal
          title="Discard Inbox entry?"
          onClose={() => setDiscarding(null)}
          busy={busy}
          footer={
            <>
              <Button variant="ghost" disabled={busy} onClick={() => setDiscarding(null)}>
                Cancel
              </Button>
              <Button variant="danger" loading={busy} onClick={() => void remove()}>
                Discard entry
              </Button>
            </>
          }
        >
          <p className="text-sm text-sand-11">
            Remove the {inr(discarding.amount)} entry dated {fmtDate(discarding.date)} from Inbox? No
            transaction will be created. This cannot be undone.
          </p>
          {discardError && (
            <p role="alert" className="mt-3 text-sm text-red-11">
              {discardError}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}
