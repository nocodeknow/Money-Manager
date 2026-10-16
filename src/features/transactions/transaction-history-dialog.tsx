import { ChevronDown, ChevronRight, History, RefreshCw, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  HISTORY_MAX_ENTRIES,
  HISTORY_RETENTION_DAYS,
  type HistoryEntry,
  type HistoryPage,
} from "../../../shared/history";
import { Button, Modal, TypeBadge } from "../../components/ui";
import { fmtDate, inr } from "../../lib/format";
import { useLedgerStore } from "../../store";
import type { Transaction } from "../../types";

const actionLabels: Record<HistoryEntry["action"], string> = {
  create: "Added",
  update: "Edited",
  delete: "Deleted",
  undo: "Undo",
};
function timestamp(value: string) {
  return `${new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value))} IST`;
}

export function TransactionHistoryDialog({ onClose }: { onClose: () => void }) {
  const { loadTransactionHistory, undoTransactionChange } = useLedgerStore();
  const [page, setPage] = useState<HistoryPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef(0);
  const submitting = useRef(false);
  const load = useCallback(
    async (cursor?: number) => {
      const token = ++request.current;
      setLoading(true);
      setError("");
      try {
        const next = await loadTransactionHistory(cursor);
        if (token !== request.current) return;
        setPage((previous) => ({
          ...next,
          entries: cursor ? [...(previous?.entries ?? []), ...next.entries] : next.entries,
        }));
      } catch (failure) {
        if (token === request.current)
          setError(failure instanceof Error ? failure.message : "Could not load the edit log.");
      } finally {
        if (token === request.current) setLoading(false);
      }
    },
    [loadTransactionHistory],
  );
  useEffect(() => {
    const tracker = request;
    const token = ++tracker.current;
    void loadTransactionHistory()
      .then((next) => {
        if (token === tracker.current) setPage(next);
      })
      .catch((failure: unknown) => {
        if (token === tracker.current)
          setError(failure instanceof Error ? failure.message : "Could not load the edit log.");
      })
      .finally(() => {
        if (token === tracker.current) setLoading(false);
      });
    return () => {
      tracker.current++;
    };
  }, [loadTransactionHistory]);
  async function undo(id: number) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await undoTransactionChange(id);
      setConfirming(null);
      setSelected(null);
      setNotice("Change undone. Your balances and reports are updated. The undo is recorded below.");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not undo this change.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Transaction edit log"
      description="Additions, edits, deletions and undo history. Times are in India time."
      width="max-w-5xl"
      scrollBody
      busy={busy}
      onClose={onClose}
      footer={
        <Button variant="ghost" disabled={busy} onClick={onClose}>
          Close
        </Button>
      }
    >
      <p className="mb-3 text-sm text-sand-11">
        Keeps the last {HISTORY_RETENTION_DAYS} days, up to {HISTORY_MAX_ENTRIES.toLocaleString("en-IN")}{" "}
        changes. Older history and its undo option expire automatically. Your transactions stay unchanged.
      </p>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-sand-11">
          {page
            ? `History starts ${timestamp(page.startedAt)}. Earlier changes are unavailable.`
            : "Loading history…"}
        </p>
        <Button
          size="sm"
          icon={RefreshCw}
          disabled={loading || busy}
          onClick={() => {
            setConfirming(null);
            void load();
          }}
        >
          Refresh log
        </Button>
      </div>
      {error && (
        <div role="alert" className="mb-4 rounded-lg border border-red-6 bg-red-2 p-3 text-sm text-red-11">
          {error}
        </div>
      )}
      {notice && (
        <p role="status" className="mb-4 rounded-lg bg-jade-3 p-3 text-sm text-jade-12">
          {notice}
        </p>
      )}
      {loading && !page && (
        <p role="status" className="py-8 text-center text-sand-11">
          Loading edit log…
        </p>
      )}
      {page?.entries.length === 0 && (
        <div className="py-10 text-center text-sand-11">
          <History className="mx-auto mb-3 size-8" aria-hidden />
          <p>No changes recorded yet.</p>
          <p className="mt-1 text-sm">Your next transaction addition, edit or deletion will appear here.</p>
        </div>
      )}
      <ul className="divide-y divide-sand-5">
        {page?.entries.map((entry) => {
          const tx = entry.after ?? entry.before!;
          const expanded = selected === entry.id;
          const undoDescription = !entry.before
            ? "This removes the added transaction."
            : !entry.after
              ? "This restores the deleted transaction."
              : "This restores the transaction's before values.";
          return (
            <li key={entry.id} className="py-3">
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-sand-2"
                aria-expanded={expanded}
                disabled={busy}
                onClick={() => {
                  setSelected(expanded ? null : entry.id);
                  setConfirming(null);
                }}
              >
                {expanded ? (
                  <ChevronDown className="size-4 shrink-0" aria-hidden />
                ) : (
                  <ChevronRight className="size-4 shrink-0" aria-hidden />
                )}
                <span className="w-16 shrink-0 text-sm font-semibold text-sand-12">
                  {actionLabels[entry.action]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-sand-12">
                    {tx.description || "No description"}
                  </span>
                  <time dateTime={entry.occurredAt} className="text-xs text-sand-11">
                    {timestamp(entry.occurredAt)}
                  </time>
                </span>
                <span className="text-sm font-medium tabular-nums text-sand-12">{inr(tx.amount)}</span>
              </button>
              {expanded && (
                <div className="mt-3 space-y-4 rounded-xl border border-sand-5 bg-sand-1 p-4">
                  {entry.undoOf && <p className="text-xs text-sand-11">Undo of change #{entry.undoOf}.</p>}
                  <div className="grid gap-4 md:grid-cols-2">
                    <HistorySnapshot title="Before" tx={entry.before} names={entry.ledgerNames} />
                    <HistorySnapshot title="After" tx={entry.after} names={entry.ledgerNames} />
                  </div>
                  {confirming === entry.id ? (
                    <div className="rounded-lg border border-amber-6 bg-amber-2 p-4">
                      <p className="text-sm text-sand-12">
                        {undoDescription} Balances and reports will change. The original log entry will
                        remain.
                      </p>
                      <div className="mt-3 flex justify-end gap-2">
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(null)}>
                          Cancel undo
                        </Button>
                        <Button size="sm" variant="danger" loading={busy} onClick={() => void undo(entry.id)}>
                          Confirm undo
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-sand-11">
                        {entry.undoReason ?? "Only the latest change to a transaction can be undone."}
                      </p>
                      <Button
                        size="sm"
                        icon={Undo2}
                        disabled={!entry.canUndo || busy || loading}
                        onClick={() => {
                          setConfirming(entry.id);
                          setError("");
                        }}
                      >
                        Undo change
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {page?.nextCursor && (
        <div className="mt-4 flex justify-center">
          <Button loading={loading} disabled={busy} onClick={() => void load(page.nextCursor!)}>
            Load older changes
          </Button>
        </div>
      )}
    </Modal>
  );
}

function HistorySnapshot({
  title,
  tx,
  names,
}: {
  title: string;
  tx: Transaction | null;
  names: Record<string, string>;
}) {
  return (
    <section aria-label={title} className="min-w-0 rounded-lg border border-sand-5 bg-surface p-4">
      <h3 className="mb-3 text-sm font-semibold text-sand-12">{title}</h3>
      {!tx ? (
        <p className="text-sm text-sand-11">No transaction</p>
      ) : (
        <>
          <div className="mb-3 flex items-center justify-between gap-3">
            <TypeBadge type={tx.type} />
            <span className="font-semibold tabular-nums text-sand-12">{inr(tx.amount)}</span>
          </div>
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-xs text-sand-11">Date</dt>
              <dd>{fmtDate(tx.date)}</dd>
            </div>
            <div>
              <dt className="text-xs text-sand-11">Description</dt>
              <dd className="whitespace-pre-wrap break-words">{tx.description || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-sand-11">Note</dt>
              <dd className="whitespace-pre-wrap break-words">{tx.note || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-sand-11">Source</dt>
              <dd>{tx.source === "import" ? "Imported" : "Manual"}</dd>
            </div>
          </dl>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-xs">
              <caption className="mb-2 text-left font-medium text-sand-11">Allocations</caption>
              <thead>
                <tr className="text-sand-11">
                  <th className="py-1 text-left font-medium">Account / category</th>
                  <th className="px-2 py-1 text-right font-medium">Debit</th>
                  <th className="py-1 text-right font-medium">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand-4">
                {tx.lines.map((line) => (
                  <tr key={line.ledgerId}>
                    <td className="py-2 pr-2">{names[line.ledgerId] ?? line.ledgerId}</td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {line.debit ? inr(line.debit) : "—"}
                    </td>
                    <td className="py-2 text-right tabular-nums">{line.credit ? inr(line.credit) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
