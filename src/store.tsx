import type { AgentSettings, AgentCredentialCreated } from "../shared/agent-import";
import type { InboxJson } from "../shared/inbox";
import type { CheckpointPage, CheckpointWrite } from "../shared/checkpoints";
import type { HistoryPage } from "../shared/history";
import type { ImportSettings, ImportPreferences, InboxItem, InboxSyncResult } from "../shared/inbox";
import type { LedgerBackup, RestorePreview, RestoreRequest } from "../shared/backup";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useReducer,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { AccountWrite, PersonWrite, CategoryWrite } from "../shared/contracts";
import { apiRepository, type FrontendRepository } from "./data/repository";
import { TODAY } from "./lib/format";
import {
  initial,
  makeTx,
  nextId,
  reducer,
  type AppState,
  type NewTransactionInput,
} from "./state/store-model";
import type { AccountKind, Transaction } from "./types";
export type { AppState, NewTransactionInput } from "./state/store-model";

interface StoreApi {
  loadCheckpoints: () => Promise<CheckpointPage>;
  createCheckpoint: (input: CheckpointWrite) => Promise<CheckpointPage>;
  state: AppState;
  loadTransactionHistory: (cursor?: number) => Promise<HistoryPage>;
  undoTransactionChange: (id: number) => Promise<void>;
  loadInbox: () => Promise<InboxItem[]>;
  syncInbox: (input?: InboxJson) => Promise<InboxSyncResult>;
  loadImportSettings: () => Promise<ImportSettings>;
  loadAgentSettings: () => Promise<AgentSettings>;
  setAgentEnabled: (enabled: boolean) => Promise<AgentSettings>;
  createAgentCredential: (name: string) => Promise<AgentCredentialCreated>;
  revokeAgentCredential: (id: string) => Promise<void>;
  saveImportSettings: (preferences: ImportPreferences) => Promise<ImportSettings>;
  approveInbox: (id: string, input: NewTransactionInput) => Promise<Transaction>;
  discardInbox: (id: string) => Promise<void>;
  clearInbox: () => Promise<void>;
  exportBackup: () => Promise<LedgerBackup>;
  previewRestore: (backup: LedgerBackup) => Promise<RestorePreview>;
  restoreBackup: (request: RestoreRequest) => Promise<void>;
  saveAccount: (account: AccountWrite, create: boolean) => Promise<void>;
  savePerson: (person: PersonWrite, create: boolean) => Promise<void>;
  saveCategory: (category: CategoryWrite, create: boolean) => Promise<void>;
  deleteLedger: (id: string) => Promise<void>;
  setLedgerArchived: (id: string, archived: boolean) => Promise<void>;
  addTransaction: (input: NewTransactionInput, id?: string) => Promise<Transaction>;
  updateTransaction: (id: string, input: NewTransactionInput) => Promise<Transaction>;
  addAccount: (
    name: string,
    kind: AccountKind,
    opening: number,
    detail?: string,
    id?: string,
  ) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;
  addPerson: (name: string, id?: string) => Promise<void>;
}
type StoreActions = Omit<StoreApi, "state">;
const ActionsContext = createContext<StoreActions | null>(null);
const LedgerContext = createContext<AppState | null>(null);

export function StoreProvider({
  children,
  repository = apiRepository,
}: {
  children: ReactNode;
  repository?: FrontendRepository;
}) {
  const [state, dispatch] = useReducer(reducer, undefined, () =>
    structuredClone(repository.initialSnapshot ?? initial),
  );
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    repository.initialSnapshot ? "ready" : "loading",
  );
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (repository.initialSnapshot && attempt === 0) return;
    let active = true;
    void repository
      .loadSnapshot()
      .then((snapshot) => {
        if (!active) return;
        dispatch({ type: "replace", state: snapshot });
        setStatus("ready");
      })
      .catch((failure: unknown) => {
        if (!active) return;
        setError(failure instanceof Error ? failure.message : "Could not load your ledger.");
        setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [repository, attempt]);
  const loadCheckpoints = useCallback(() => repository.loadCheckpoints(), [repository]);
  const createCheckpoint = useCallback(
    (input: CheckpointWrite) => repository.createCheckpoint(input),
    [repository],
  );
  const addTransaction = useCallback(
    async (input: NewTransactionInput, id = nextId("tx")) => {
      const tx = await repository.createTransaction(makeTx(input, id));
      dispatch({ type: "add_tx", tx });
      return tx;
    },
    [repository],
  );
  const loadTransactionHistory = useCallback(
    (cursor?: number) => repository.loadTransactionHistory(cursor),
    [repository],
  );
  const undoTransactionChange = useCallback(
    async (id: number) => {
      const snapshot = await repository.undoTransactionChange(id);
      dispatch({ type: "replace", state: snapshot });
    },
    [repository],
  );
  const clearInbox = useCallback(() => repository.clearInbox(), [repository]);
  const loadImportSettings = useCallback(() => repository.loadImportSettings(), [repository]);
  const loadAgentSettings = useCallback(() => repository.loadAgentSettings(), [repository]);
  const setAgentEnabled = useCallback(
    (enabled: boolean) => repository.setAgentEnabled(enabled),
    [repository],
  );
  const createAgentCredential = useCallback(
    (name: string) => repository.createAgentCredential(name),
    [repository],
  );
  const revokeAgentCredential = useCallback(
    (id: string) => repository.revokeAgentCredential(id),
    [repository],
  );
  const saveImportSettings = useCallback(
    (preferences: ImportPreferences) => repository.saveImportSettings(preferences),
    [repository],
  );
  const syncInbox = useCallback((input?: InboxJson) => repository.syncInbox(input), [repository]);
  const loadInbox = useCallback(() => repository.loadInbox(), [repository]);
  const discardInbox = useCallback((id: string) => repository.discardInbox(id), [repository]);
  const approveInbox = useCallback(
    async (id: string, input: NewTransactionInput) => {
      const tx = await repository.approveInbox(id, makeTx({ ...input, source: "import" }, `tx_${id}`));
      // An uncertain approval response can be retried with the same transaction ID.
      dispatch({ type: "delete_tx", id: tx.id });
      dispatch({ type: "add_tx", tx });
      return tx;
    },
    [repository],
  );
  const updateTransaction = useCallback(
    async (id: string, input: NewTransactionInput) => {
      const original = state.transactions.find((tx) => tx.id === id);
      if (!original) throw new Error("Transaction no longer exists.");
      const tx = await repository.updateTransaction(makeTx({ ...input, source: original.source }, id));
      dispatch({ type: "update_tx", tx });
      return tx;
    },
    [state.transactions, repository],
  );
  const deleteTransaction = useCallback(
    async (id: string) => {
      await repository.deleteTransaction(id);
      dispatch({ type: "delete_tx", id });
    },
    [repository],
  );
  const addAccount = useCallback(
    async (name: string, kind: AccountKind, opening: number, detail?: string, id = nextId("acc")) => {
      const account = await repository.createAccount({
        id,
        name: name.trim(),
        kind,
        openingBalance: opening,
        openedOn: TODAY,
        detail,
      });
      dispatch({ type: "add_account", account });
    },
    [repository],
  );
  const addPerson = useCallback(
    async (name: string, id = nextId("per")) => {
      const person = await repository.createPerson({
        id,
        name: name.trim(),
        openingBalance: 0,
        openedOn: TODAY,
      });
      dispatch({ type: "add_person", person });
    },
    [repository],
  );
  const saveAccount = useCallback(
    async (account: AccountWrite, create: boolean) => {
      if (create) dispatch({ type: "add_account", account: await repository.createAccount(account) });
      else dispatch({ type: "replace_catalog", catalog: await repository.updateAccount(account) });
    },
    [repository],
  );
  const savePerson = useCallback(
    async (person: PersonWrite, create: boolean) => {
      if (create) dispatch({ type: "add_person", person: await repository.createPerson(person) });
      else dispatch({ type: "replace_catalog", catalog: await repository.updatePerson(person) });
    },
    [repository],
  );
  const saveCategory = useCallback(
    async (category: CategoryWrite, create: boolean) => {
      dispatch({ type: "replace_catalog", catalog: await repository.saveCategory(category, create) });
    },
    [repository],
  );
  const deleteLedger = useCallback(
    async (id: string) => {
      dispatch({ type: "replace_catalog", catalog: await repository.deleteLedger(id) });
    },
    [repository],
  );
  const setLedgerArchived = useCallback(
    async (id: string, archived: boolean) => {
      dispatch({ type: "replace_catalog", catalog: await repository.setLedgerArchived(id, archived) });
    },
    [repository],
  );
  const exportBackup = useCallback(() => repository.exportBackup(), [repository]);
  const previewRestore = useCallback(
    (backup: LedgerBackup) => repository.previewRestore(backup),
    [repository],
  );
  const restoreBackup = useCallback(
    async (input: RestoreRequest) => {
      const snapshot = await repository.restoreBackup(input);
      dispatch({ type: "replace", state: snapshot });
    },
    [repository],
  );
  const actions = useMemo(
    () => ({
      loadCheckpoints,
      createCheckpoint,
      loadTransactionHistory,
      undoTransactionChange,
      loadInbox,
      syncInbox,
      loadImportSettings,
      loadAgentSettings,
      setAgentEnabled,
      createAgentCredential,
      revokeAgentCredential,
      saveImportSettings,
      approveInbox,
      discardInbox,
      clearInbox,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      addAccount,
      addPerson,
      saveAccount,
      savePerson,
      saveCategory,
      setLedgerArchived,
      deleteLedger,
      exportBackup,
      previewRestore,
      restoreBackup,
    }),
    [
      loadCheckpoints,
      createCheckpoint,
      loadTransactionHistory,
      undoTransactionChange,
      loadInbox,
      syncInbox,
      loadImportSettings,
      loadAgentSettings,
      setAgentEnabled,
      createAgentCredential,
      revokeAgentCredential,
      saveImportSettings,
      approveInbox,
      discardInbox,
      clearInbox,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      addAccount,
      addPerson,
      saveAccount,
      savePerson,
      saveCategory,
      setLedgerArchived,
      deleteLedger,
      exportBackup,
      previewRestore,
      restoreBackup,
    ],
  );
  if (status !== "ready")
    return (
      <main className="flex min-h-screen items-center justify-center bg-sand-1 p-6 text-sand-12">
        <div className="max-w-md text-center" role={status === "error" ? "alert" : "status"}>
          <h1 className="text-lg font-semibold">
            {status === "loading" ? "Loading your ledger…" : "Could not load your ledger"}
          </h1>
          {status === "error" && (
            <>
              <p className="mt-2 text-sm text-sand-11">{error}</p>
              <button
                className="mt-4 rounded-lg bg-sand-12 px-4 py-2 text-sm text-sand-1"
                onClick={() => {
                  setStatus("loading");
                  setAttempt((value) => value + 1);
                }}
              >
                Retry
              </button>
            </>
          )}
        </div>
      </main>
    );
  return (
    <ActionsContext.Provider value={actions}>
      <LedgerContext.Provider value={state}>{children}</LedgerContext.Provider>
    </ActionsContext.Provider>
  );
}

export function useStoreActions(): StoreActions {
  const value = useContext(ActionsContext);
  if (!value) throw new Error("StoreProvider is missing");
  return value;
}
export function useLedgerStore(): StoreApi {
  const state = useContext(LedgerContext);
  const actions = useStoreActions();
  if (!state) throw new Error("StoreProvider is missing");
  return { state, ...actions };
}
export const useStore = useLedgerStore;
