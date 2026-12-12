import { useIsCompactViewport } from "../hooks/use-media-query";
import { useInbox } from "../inbox-context";
import {
  createInboxMatchIndex,
  POSSIBLE_DUPLICATE_WINDOW_DAYS,
  type InboxMatches,
} from "../../shared/inbox-matches";
import { Combobox } from "../components/ui/combobox";
import { Clock, Inbox, Search, Trash2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { InboxItem } from "../../shared/inbox";
import type { RawIngestEventItem } from "../../shared/raw-ingest";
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
  const { state, discardInbox, clearInbox, loadPendingRawEvents } = useLedgerStore();
  const { openReview } = useDialogs();
  const toast = useNotifications();
  const { items, loading, error, refresh: refreshInbox } = useInbox();
  const isCompact = useIsCompactViewport();
  const [query, setQuery] = useState("");
  const [accountId, setAccountId] = useState("");
  const [discarding, setDiscarding] = useState<InboxItem | null>(null);
  const [clearingAll, setClearingAll] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [discardError, setDiscardError] = useState("");
  const [pendingRawOpen, setPendingRawOpen] = useState(false);
  const [pendingRawLoading, setPendingRawLoading] = useState(false);
  const [pendingRawError, setPendingRawError] = useState("");
  const [pendingRawEvents, setPendingRawEvents] = useState<RawIngestEventItem[]>([]);
  const [pendingRawCursor, setPendingRawCursor] = useState<string | null>(null);
  const submitting = useRef(false);
  const refresh = () => {
    void refreshInbox().catch(() => {});
  };
  const openPendingRaw = async () => {
    setPendingRawOpen(true);
    setPendingRawLoading(true);
    setPendingRawError("");
    try {
      const page = await loadPendingRawEvents();
      setPendingRawEvents(page.events);
      setPendingRawCursor(page.nextCursor);
    } catch (failure) {
      setPendingRawError(failure instanceof Error ? failure.message : "Could not load pending alerts.");
    } finally {
      setPendingRawLoading(false);
    }
  };
  const loadMorePendingRaw = async () => {
    if (!pendingRawCursor) return;
    setPendingRawLoading(true);
    setPendingRawError("");
    try {
      const page = await loadPendingRawEvents(pendingRawCursor);
      setPendingRawEvents((current) => [...current, ...page.events]);
      setPendingRawCursor(page.nextCursor);
    } catch (failure) {
      setPendingRawError(failure instanceof Error ? failure.message : "Could not load more pending alerts.");
    } finally {
      setPendingRawLoading(false);
    }
  };
  const remove = async () => {
    if (!discarding || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setDiscardError("");
    try {
      await discardInbox(discarding.id);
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
    if (!clearingAll || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setDiscardError("");
    try {
      await clearInbox(clearingAll);
      setQuery("");
      setAccountId("");
      setClearingAll(null);
      toast("Confirmed Inbox entries cleared.", "success");
    } catch (failure) {
      setDiscardError(failure instanceof Error ? failure.message : "Could not clear Inbox.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const getMatches = useMemo(
    () => createInboxMatchIndex(state.transactions, items),
    [state.transactions, items],
  );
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
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              loading={loading}
              disabled={busy || clearingAll !== null}
              onClick={refresh}
            >
              Refresh
            </Button>
            <Button variant="secondary" icon={Clock} disabled={busy} onClick={() => void openPendingRaw()}>
              Pending classification
            </Button>
            <Button
              variant="danger"
              icon={Trash2}
              disabled={loading || busy}
              onClick={() => {
                setDiscardError("");
                setClearingAll(items.map((item) => item.id));
              }}
            >
              <span className="text-danger-action-foreground">Clear all</span>
            </Button>
          </div>
        }
      />
      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              Pending entries {items.length > 0 && <Badge tone="amber">{items.length}</Badge>}
            </span>
          }
        />
        <div className="flex flex-wrap items-center gap-3 border-y border-sand-4 px-5 py-3">
          <div className="relative min-w-0 w-full sm:min-w-56 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-sand-10"
              aria-hidden
            />
            <Input
              aria-label="Search Inbox"
              aria-keyshortcuts="/"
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
          <EmptyState icon={Inbox} title="Nothing to review" />
        ) : !visible.length ? (
          <EmptyState icon={Search} title="No matching entries" />
        ) : isCompact ? (
          <div>
            <ul aria-label="Pending imported transactions" className="divide-y divide-sand-4">
              {visible.map((item) => {
                const account = state.accounts.find((a) => a.id === item.accountId);
                const matches = getMatches(item);
                const primaryType: TxType = item.direction === "credit" ? "income" : "expense";
                return (
                  <li key={item.id} className="space-y-2.5 px-4 py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {account && <AccountChip kind={account.kind} account={account} />}
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-sand-12">
                            {account?.name ?? "Unavailable account"}
                          </p>
                          <p className="text-xs text-sand-11">{fmtDate(item.date)}</p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 text-right text-sm font-semibold whitespace-nowrap tabular-nums ${item.direction === "credit" ? "text-jade-11" : "text-violet-11"}`}
                      >
                        <span className="sr-only">{item.direction === "credit" ? "Inflow" : "Outflow"} </span>
                        {item.direction === "credit" ? "+" : "−"}
                        {inr(item.amount)}
                      </span>
                    </div>
                    <p className="break-words text-[13px] leading-snug text-sand-11">
                      {item.narrationHint || "No reference"}
                    </p>
                    {item.reconciledThrough && (
                      <p className="text-xs text-amber-11">
                        Within reconciled books through {fmtDate(item.reconciledThrough)}. Review earlier
                        history.
                      </p>
                    )}
                    <MatchNotes matches={matches} />
                    <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 pt-0.5">
                      {([primaryType, "transfer", "split"] as TxType[]).map((type) => (
                        <Button
                          key={type}
                          size="sm"
                          variant="secondary"
                          className="h-9 px-2"
                          aria-label={`${type.charAt(0).toUpperCase() + type.slice(1)} ${item.narrationHint || fmtDate(item.date)}`}
                          onClick={() => openReview(item, () => {}, type)}
                        >
                          {type.charAt(0).toUpperCase() + type.slice(1)}
                        </Button>
                      ))}
                      <Button
                        size="sm"
                        variant="danger"
                        icon={Trash2}
                        className="h-9 w-9 px-0"
                        aria-label={`Discard ${item.narrationHint || fmtDate(item.date)}`}
                        onClick={() => {
                          setDiscardError("");
                          setDiscarding(item);
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="border-t border-sand-4 px-4 py-3 text-xs text-sand-11">
              {visible.length} of {items.length} pending entries · Oldest first
            </p>
          </div>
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
                  const matches = getMatches(item);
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
                        {item.reconciledThrough && (
                          <p className="mt-1 text-xs text-amber-11">
                            Within reconciled books through {fmtDate(item.reconciledThrough)}. Review earlier
                            history.
                          </p>
                        )}
                        <MatchNotes matches={matches} className="mt-1" />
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
                              onClick={() => openReview(item, () => {}, type)}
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
          title={`Clear ${clearingAll.length} Inbox ${clearingAll.length === 1 ? "entry" : "entries"}?`}
          onClose={() => setClearingAll(null)}
          busy={busy}
          footer={
            <>
              <Button variant="ghost" disabled={busy} onClick={() => setClearingAll(null)}>
                Cancel
              </Button>
              <Button variant="danger" loading={busy} onClick={() => void removeAll()}>
                Clear Inbox
              </Button>
            </>
          }
        >
          <p className="text-sm text-sand-11">
            Remove {clearingAll.length} pending {clearingAll.length === 1 ? "entry" : "entries"} from the
            loaded Inbox, including filtered entries? Entries arriving after this list was loaded will stay.
            Approved transactions stay in your ledger. This cannot be undone.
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
            Remove the {inr(discarding.amount)} entry dated {fmtDate(discarding.date)} from Inbox? This cannot
            be undone.
          </p>
          {discardError && (
            <p role="alert" className="mt-3 text-sm text-red-11">
              {discardError}
            </p>
          )}
        </Modal>
      )}
      {pendingRawOpen && (
        <Modal
          title="Pending classification"
          onClose={() => setPendingRawOpen(false)}
          footer={
            <Button variant="ghost" onClick={() => setPendingRawOpen(false)}>
              Close
            </Button>
          }
        >
          <p className="text-sm text-sand-11">Alerts waiting for Hermes or the daily recovery check.</p>
          {pendingRawLoading && pendingRawEvents.length === 0 ? (
            <p className="mt-4 text-sm text-sand-11">Loading pending alerts…</p>
          ) : pendingRawError && pendingRawEvents.length === 0 ? (
            <p role="alert" className="mt-4 text-sm text-red-11">
              {pendingRawError}
            </p>
          ) : pendingRawEvents.length === 0 ? (
            <p className="mt-4 text-sm text-sand-11">No alerts waiting for classification.</p>
          ) : (
            <ul className="mt-3 max-h-80 divide-y divide-sand-5 overflow-y-auto">
              {pendingRawEvents.map((event) => (
                <li key={event.id} className="py-2.5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="sand">{event.source}</Badge>
                    <span className="text-xs text-sand-11">
                      {new Date(event.occurredAt ?? event.receivedAt).toLocaleString("en-IN", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </span>
                  </div>
                  {(event.subject || event.sender) && (
                    <p className="mt-1 truncate font-medium text-sand-12">{event.subject ?? event.sender}</p>
                  )}
                  <p className="mt-0.5 line-clamp-2 text-xs text-sand-11">{event.bodyText}</p>
                </li>
              ))}
            </ul>
          )}
          {pendingRawEvents.length > 0 && pendingRawError && (
            <p role="alert" className="mt-3 text-sm text-red-11">
              {pendingRawError}
            </p>
          )}
          {pendingRawEvents.length > 0 && pendingRawCursor && (
            <div className="mt-3 flex items-center justify-between gap-3 text-xs text-sand-11">
              <span>Showing the oldest {pendingRawEvents.length} alerts.</span>
              <Button
                variant="secondary"
                size="sm"
                disabled={pendingRawLoading}
                onClick={() => void loadMorePendingRaw()}
              >
                {pendingRawLoading ? "Loading…" : "Load more"}
              </Button>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

function matchCounts(ledger: number, inbox: number) {
  const count = (n: number, noun: string) => (n ? `${n} ${noun} ${n === 1 ? "entry" : "entries"}` : "");
  return [count(ledger, "ledger"), count(inbox, "Inbox")].filter(Boolean).join(" and ");
}

/** Exact matches (same date) and nearby same-amount movements are worded differently; neither is proof. */
function MatchNotes({ matches, className }: { matches: InboxMatches; className?: string }) {
  const exact = matchCounts(matches.transactions.length, matches.inbox.length);
  const near = matchCounts(matches.nearTransactions.length, matches.nearInbox.length);
  if (!exact && !near) return null;
  return (
    <div className={className}>
      {exact && (
        <p className="text-xs text-amber-11" role="note">
          Exact match · {exact} with the same date, account and amount. Review before approving.
        </p>
      )}
      {near && (
        <p className="text-xs text-amber-11" role="note">
          Possible duplicate · {near} with the same account and amount within {POSSIBLE_DUPLICATE_WINDOW_DAYS}{" "}
          days.
        </p>
      )}
    </div>
  );
}
