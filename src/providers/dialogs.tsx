import type { InboxItem } from "../../shared/inbox";
import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Modal } from "../components/ui";
import { ModalFocusContext } from "../components/ui/modal-focus-context";
import type { TxType } from "../types";
import { useNotifications } from "./notifications";
const AddLedgerDialog = lazy(() =>
  import("../features/transactions/add-ledger-dialog").then((module) => ({
    default: module.AddLedgerDialog,
  })),
);
const AddTransactionDialog = lazy(() =>
  import("../features/transactions/add-transaction-dialog").then((module) => ({
    default: module.AddTransactionDialog,
  })),
);

const EditTransactionDialog = lazy(() =>
  import("../features/transactions/add-transaction-dialog").then((module) => ({
    default: module.EditTransactionDialog,
  })),
);

type Dialog =
  | { kind: "tx"; id: string }
  | { kind: "inbox"; item: InboxItem; onApproved: () => void; type: TxType }
  | { kind: "add"; type: TxType }
  | { kind: "ledger"; mode: "account" | "person" }
  | null;

interface DialogApi {
  openTx: (id: string) => void;
  openReview: (item: InboxItem, onApproved: () => void, type?: TxType) => void;
  openAdd: (type?: TxType) => void;
  openAddLedger: (mode: "account" | "person") => void;
}
const DialogContext = createContext<DialogApi | null>(null);
export function DialogProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const origin = useRef<HTMLElement | null>(null);
  const open = useCallback((dialog: NonNullable<Dialog>) => {
    origin.current = document.activeElement as HTMLElement | null;
    setDialog(dialog);
  }, []);
  const toast = useNotifications();
  const closeDialog = useCallback(() => setDialog(null), []);
  const api = useMemo<DialogApi>(
    () => ({
      openTx: (id) => open({ kind: "tx", id }),
      openReview: (item, onApproved, type = item.direction === "debit" ? "expense" : "income") =>
        open({ kind: "inbox", item, onApproved, type }),
      openAdd: (type = "expense") => open({ kind: "add", type }),
      openAddLedger: (mode) => open({ kind: "ledger", mode }),
    }),
    [open],
  );
  // Global shortcut: "n" opens the add-transaction dialog when nothing is focused
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (
        e.key.toLowerCase() !== "n" ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.repeat ||
        e.isComposing ||
        e.defaultPrevented
      )
        return;
      if (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable) return;
      if (!dialog) {
        e.preventDefault();
        open({ kind: "add", type: "expense" });
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [dialog, open]);

  return (
    <DialogContext.Provider value={api}>
      {children}
      <ModalFocusContext.Provider value={origin}>
        <Suspense
          fallback={
            <Modal title="Loading…" description="Preparing this dialog." onClose={closeDialog}>
              <p role="status">Loading…</p>
            </Modal>
          }
        >
          {dialog?.kind === "tx" && (
            <EditTransactionDialog key={dialog.id} id={dialog.id} onClose={closeDialog} toast={toast} />
          )}
          {dialog?.kind === "inbox" && (
            <AddTransactionDialog
              key={dialog.item.id}
              review={{ item: dialog.item, onApproved: dialog.onApproved }}
              initialType={dialog.type}
              onClose={closeDialog}
              toast={toast}
            />
          )}
          {dialog?.kind === "add" && (
            <AddTransactionDialog initialType={dialog.type} onClose={closeDialog} toast={toast} />
          )}

          {dialog?.kind === "ledger" && (
            <AddLedgerDialog mode={dialog.mode} onClose={closeDialog} toast={toast} />
          )}
        </Suspense>
      </ModalFocusContext.Provider>
    </DialogContext.Provider>
  );
}
export function useDialogs() {
  const value = useContext(DialogContext);
  if (!value) throw new Error("DialogProvider is missing");
  return value;
}
