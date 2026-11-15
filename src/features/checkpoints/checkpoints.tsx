import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { cn } from "../../utils/cn";
import { Link } from "@tanstack/react-router";
import type { CheckpointPage } from "../../../shared/checkpoints";
import { Button, Modal } from "../../components/ui";
import { DatePicker } from "../../components/ui/date-picker";
import { SettingsSection } from "../settings/settings-section";
import { CheckpointBalanceChecklist } from "./checkpoint-balance-checklist";
import { useLedgerStore, type AppState } from "../../store";
import { fmtDate } from "../../lib/format";
import {
  CHECKPOINT_CHANGED_EVENT,
  CHECKPOINT_CONFIRM_EVENT,
  type CheckpointConfirmationRequest,
} from "../../lib/checkpoint-confirmation";

const Context = createContext<{
  page: CheckpointPage | null;
  error: string;
  refresh: () => Promise<void>;
} | null>(null);

export function CheckpointProvider({ children }: { children: ReactNode }) {
  const { loadCheckpoints } = useLedgerStore();
  const [page, setPage] = useState<CheckpointPage | null>(null);
  const [error, setError] = useState("");
  const sequence = useRef({ value: 0 });
  const refresh = useCallback(async () => {
    const request = ++sequence.current.value;
    try {
      const value = await loadCheckpoints();
      if (request === sequence.current.value) {
        setPage(value);
        setError("");
      }
    } catch (failure) {
      if (request === sequence.current.value)
        setError(failure instanceof Error ? failure.message : "Could not load checkpoints.");
    }
  }, [loadCheckpoints]);
  useEffect(() => {
    const requests = sequence.current;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return refresh();
    });
    const reload = () => {
      void refresh();
    };
    window.addEventListener(CHECKPOINT_CHANGED_EVENT, reload);
    window.addEventListener("focus", reload);
    return () => {
      active = false;
      requests.value++;
      window.removeEventListener(CHECKPOINT_CHANGED_EVENT, reload);
      window.removeEventListener("focus", reload);
    };
  }, [refresh]);
  return (
    <Context.Provider value={{ page, error, refresh }}>
      {children}
      <CheckpointConfirmationDialog />
    </Context.Provider>
  );
}
function useCheckpoints() {
  const value = useContext(Context);
  if (!value) throw new Error("CheckpointProvider is missing.");
  return value;
}
export function CheckpointStatus({ collapsed = false }: { collapsed?: boolean }) {
  const { page, error, refresh } = useCheckpoints();
  const current = page?.checkpoints.find((c) => !c.invalidatedAt);
  const status = error
    ? "Unavailable · Retry"
    : !page
      ? "Loading…"
      : current
        ? `Through ${fmtDate(current.date)}`
        : "Not reconciled";
  const className = cn(
    "group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-sand-11 hover:bg-sand-3 hover:text-sand-12 motion-interactive max-lg:justify-center max-lg:px-0",
    collapsed && "justify-center px-0",
  );
  const content = (
    <>
      <ShieldCheck
        className="size-5 shrink-0 text-sand-10 group-hover:text-sand-11"
        strokeWidth={1.75}
        aria-hidden
      />
      <span className={cn("min-w-0 max-lg:hidden", collapsed && "hidden")}>
        <span className="block">Checkpoints</span>
        <span className="block truncate text-[11px] font-normal text-sand-11">{status}</span>
      </span>
    </>
  );
  return error ? (
    <button
      type="button"
      className={className}
      onClick={() => void refresh()}
      aria-label="Retry checkpoints"
      title="Checkpoints unavailable · Retry"
    >
      {content}
    </button>
  ) : (
    <Link
      to="/checkpoints"
      className={className}
      aria-label={`Checkpoints: ${status}`}
      title={current ? `Reconciled through ${fmtDate(current.date)}` : "Checkpoints · Set checkpoint"}
    >
      {content}
    </Link>
  );
}
export function CheckpointsCard() {
  const { page, error: loadError, refresh } = useCheckpoints();
  const { createCheckpoint, state } = useLedgerStore();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const [date, setDate] = useState(today);
  const [acknowledgement, setAcknowledgement] = useState<{ snapshot: AppState; revision: number } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showRollbacks, setShowRollbacks] = useState(false);
  const [reviewReset, setReviewReset] = useState(0);
  const requestId = useRef(crypto.randomUUID());
  const validCheckpoints = page?.checkpoints.filter((c) => !c.invalidatedAt) ?? [];
  const rolledBackCheckpoints = page?.checkpoints.filter((c) => c.invalidatedAt) ?? [];
  const current = validCheckpoints[0];
  const acknowledged = acknowledgement?.snapshot === state && acknowledgement.revision === page?.revision;
  const save = async () => {
    if (!page || busy || !acknowledged) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await createCheckpoint({ id: requestId.current, date, expectedRevision: page.revision });
      requestId.current = crypto.randomUUID();
      setAcknowledgement(null);
      setReviewReset((value) => value + 1);
      await refresh();
      setNotice(`Books reconciled through ${fmtDate(date)}.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not mark checkpoint.");
      setAcknowledgement(null);
      setReviewReset((value) => value + 1);
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <SettingsSection title="Checkpoints">
      <div className="space-y-4 py-4">
        <p className="font-medium text-sand-12">
          {!page
            ? "Loading checkpoints…"
            : current
              ? `Reconciled through ${fmtDate(current.date)}`
              : "Your books have no active checkpoint."}
        </p>
        {(error || loadError) && (
          <p role="alert" className="text-sm text-red-11">
            {error || loadError}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-jade-11">
            {notice}
          </p>
        )}
        <div className="max-w-xs space-y-2">
          <label htmlFor="checkpoint-date" className="text-sm font-medium">
            Reconciled through
          </label>
          <DatePicker
            id="checkpoint-date"
            label="Reconciled through"
            value={date}
            max={today}
            disabled={busy}
            onChange={(value) => {
              setDate(value);
              setAcknowledgement(null);
              setNotice("");
              requestId.current = crypto.randomUUID();
            }}
          />
        </div>
        {date && date <= today && (
          <CheckpointBalanceChecklist
            key={`${date}:${page?.revision}:${reviewReset}`}
            date={date}
            disabled={busy || !page || !!loadError}
            onChange={() => {
              setAcknowledgement(null);
              setNotice("");
            }}
          />
        )}
        <label className="flex items-start gap-2 text-sm text-sand-12">
          <input
            type="checkbox"
            checked={acknowledged}
            disabled={busy || !page || !!loadError}
            onChange={(e) =>
              setAcknowledgement(
                e.target.checked && page ? { snapshot: state, revision: page.revision } : null,
              )
            }
            className="mt-1 accent-teal-9"
          />
          I have reviewed the books and reconciled all entries through this date.
        </label>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            disabled={
              !page ||
              !!loadError ||
              !acknowledged ||
              !date ||
              date > today ||
              (!!current && date <= current.date)
            }
            loading={busy}
            onClick={() => void save()}
          >
            Mark checkpoint
          </Button>
          <Button
            disabled={busy}
            onClick={() => {
              setAcknowledgement(null);
              setReviewReset((value) => value + 1);
              void refresh();
            }}
          >
            Refresh checkpoints
          </Button>
        </div>
        <div className="border-t border-sand-5 pt-4">
          <div className="mb-2 flex items-center justify-between gap-4">
            <h3 className="text-sm font-medium">Checkpoint history</h3>
            <Button
              size="sm"
              disabled={!page || !rolledBackCheckpoints.length}
              aria-haspopup="dialog"
              aria-expanded={showRollbacks}
              onClick={() => setShowRollbacks((shown) => !shown)}
            >
              Show rolled-back checkpoints
            </Button>
          </div>
          <CheckpointHistory
            checkpoints={validCheckpoints}
            currentId={current?.id}
            emptyMessage={page?.checkpoints.length ? "No valid checkpoints." : "No checkpoints yet."}
          />
        </div>
      </div>
      {showRollbacks && (
        <Modal
          title="Rolled-back checkpoints"
          width="max-w-3xl"
          scrollBody
          onClose={() => setShowRollbacks(false)}
          footer={<Button onClick={() => setShowRollbacks(false)}>Hide rolled-back checkpoints</Button>}
        >
          <CheckpointHistory checkpoints={rolledBackCheckpoints} emptyMessage="No rolled-back checkpoints." />
        </Modal>
      )}
    </SettingsSection>
  );
}

function CheckpointHistory({
  checkpoints,
  currentId,
  emptyMessage,
}: {
  checkpoints: CheckpointPage["checkpoints"];
  currentId?: string;
  emptyMessage: string;
}) {
  if (!checkpoints.length) return <p className="text-sm text-sand-11">{emptyMessage}</p>;
  return (
    <ul className="divide-y divide-sand-4">
      {checkpoints.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
          <span className={c.invalidatedAt ? "text-sand-11" : "font-medium text-sand-12"}>
            {fmtDate(c.date)}
          </span>
          <span className={c.invalidatedAt ? "text-amber-11" : "text-jade-11"}>
            {c.invalidatedAt
              ? `Invalidated by a change affecting ${fmtDate(c.invalidatedFrom!)}`
              : currentId === c.id
                ? "Current checkpoint"
                : "Valid checkpoint"}
          </span>
        </li>
      ))}
    </ul>
  );
}

function CheckpointConfirmationDialog() {
  const [request, setRequest] = useState<CheckpointConfirmationRequest | null>(null);
  const pending = useRef<CheckpointConfirmationRequest | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const receive = (event: Event) => {
      event.preventDefault();
      const next = (event as CustomEvent<CheckpointConfirmationRequest>).detail;
      if (pending.current) {
        next.resolve(false);
        return;
      }
      pending.current = next;
      setRequest(next);
    };
    window.addEventListener(CHECKPOINT_CONFIRM_EVENT, receive);
    return () => {
      window.removeEventListener(CHECKPOINT_CONFIRM_EVENT, receive);
      pending.current?.resolve(false);
      pending.current = null;
    };
  }, []);
  if (!request) return null;
  const close = (confirmed: boolean) => {
    pending.current = null;
    setRequest(null);
    request.resolve(confirmed);
  };
  const warning = request.warning;
  return (
    <Modal
      title="Change reconciled books?"
      description={`Your books are reconciled through ${fmtDate(warning.currentDate)}.`}
      onClose={() => close(false)}
      initialFocus={cancelRef}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button ref={cancelRef} onClick={() => close(false)}>
            Cancel change
          </Button>
          <Button variant="danger" onClick={() => close(true)}>
            Proceed and roll back checkpoint
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-sm text-sand-12">
        <p>
          This change affects {fmtDate(warning.affectedDate)} and invalidates {warning.invalidatedCount}{" "}
          checkpoint{warning.invalidatedCount === 1 ? "" : "s"}.
        </p>
        <p>
          {warning.rollbackDate
            ? `The active checkpoint will move back to ${fmtDate(warning.rollbackDate)}.`
            : "No earlier checkpoint remains. Your books will become unreconciled."}
        </p>
      </div>
    </Modal>
  );
}
