import { z } from "zod/v4";
import {
  classificationActivitySchema,
  classificationProviderTimeoutMs,
  classifierSettingsSchema,
  type ClassifierSettingsWrite,
  type ClassifierSettings,
  type ClassificationActivity,
} from "../../shared/live-classification";
import type { RawEventStatus } from "../../shared/raw-ingest";
import { measureStartupPhase } from "../lib/startup-performance";
import {
  agentSettingsSchema,
  agentCredentialCreatedSchema,
  type AgentSettings,
  type AgentCredentialCreated,
} from "../../shared/agent-import";
import { AUTH_REQUIRED_EVENT } from "../lib/auth-client";
import {
  checkpointPageSchema,
  checkpointWarningSchema,
  type CheckpointPage,
  type CheckpointWrite,
} from "../../shared/checkpoints";
import { confirmCheckpoint, CHECKPOINT_CHANGED_EVENT } from "../lib/checkpoint-confirmation";
import { historyPageSchema, type HistoryPage } from "../../shared/history";
import {
  inboxResponseSchema,
  type InboxItem,
} from "../../shared/inbox";
import {
  parseBackup,
  backupSnapshotSchema,
  restorePreviewSchema,
  restoreRequestSchema,
  type LedgerBackup,
  type RestorePreview,
  type RestoreRequest,
} from "../../shared/backup";
import {
  accountWriteSchema,
  categoryWriteSchema,
  ledgerCatalogSchema,
  type AccountWrite,
  type PersonWrite,
  type CategoryWrite,
  type LedgerCatalog,
  personWriteSchema,
  snapshotResponseSchema,
  transactionWriteSchema,
  transactionResponseSchema,
} from "../../shared/contracts";
import type { AppState } from "../state/store-model";
import type { Account, Person, Transaction } from "../types";

export interface FrontendRepository {
  /** Optional preloaded snapshot for tests or an explicitly provided initial render. */
  initialSnapshot?: AppState;
  loadCheckpoints: () => Promise<CheckpointPage>;
  createCheckpoint: (input: CheckpointWrite) => Promise<CheckpointPage>;
  loadSnapshot: () => Promise<AppState>;
  loadTransactionHistory: (cursor?: number) => Promise<HistoryPage>;
  undoTransactionChange: (id: number) => Promise<AppState>;
  loadInbox: () => Promise<InboxItem[]>;
  loadAgentSettings: () => Promise<AgentSettings>;
  setAgentEnabled: (enabled: boolean) => Promise<AgentSettings>;
  createAgentCredential: (name: string) => Promise<AgentCredentialCreated>;
  revokeAgentCredential: (id: string) => Promise<void>;
  approveInbox: (id: string, transaction: Transaction) => Promise<Transaction>;
  discardInbox: (id: string) => Promise<void>;
  clearInbox: (ids: string[]) => Promise<void>;
  exportBackup: () => Promise<LedgerBackup>;
  previewRestore: (backup: LedgerBackup) => Promise<RestorePreview>;
  restoreBackup: (request: RestoreRequest) => Promise<AppState>;
  createTransaction: (transaction: Transaction) => Promise<Transaction>;
  updateTransaction: (transaction: Transaction) => Promise<Transaction>;
  deleteTransaction: (id: string) => Promise<void>;
  createAccount: (account: Account) => Promise<Account>;
  createPerson: (person: Person) => Promise<Person>;
  updateAccount: (account: AccountWrite) => Promise<LedgerCatalog>;
  updatePerson: (person: PersonWrite) => Promise<LedgerCatalog>;
  saveCategory: (category: CategoryWrite, create: boolean) => Promise<LedgerCatalog>;
  deleteLedger: (id: string) => Promise<LedgerCatalog>;
  setLedgerArchived: (id: string, archived: boolean) => Promise<LedgerCatalog>;
}

interface ClassificationRepository {
  classification: {
    loadSettings: () => Promise<ClassifierSettings>;
    saveSettings: (input: ClassifierSettingsWrite) => Promise<ClassifierSettings>;
    testConnection: (input: ClassifierSettingsWrite) => Promise<{ ok: true }>;
    loadActivity: (status: RawEventStatus, cursor?: string) => Promise<ClassificationActivity>;
    run: (cursor?: string) => Promise<{ nextCursor: string | null }>;
  };
}

export function createApiRepository(
  fetcher: typeof fetch = (...args) => fetch(...args),
): FrontendRepository & ClassificationRepository {
  async function request<T>(
    path: string,
    method = "GET",
    body?: unknown,
    timeout = 15_000,
    checkpointToken?: string,
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetcher(`/api${path}`, {
        method,
        cache: "no-store",
        credentials: "same-origin",
        signal: AbortSignal.timeout(timeout),
        headers: {
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(checkpointToken ? { "X-Checkpoint-Confirmation": checkpointToken } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new Error("Could not reach your ledger. Check the connection and retry.");
    }
    if (response.status === 401) window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT));
    if (!response.ok) {
      let message = "The ledger request failed. Please retry.";
      let result: unknown;
      try {
        result = await response.json();
        if (
          typeof result === "object" &&
          result !== null &&
          "error" in result &&
          typeof result.error === "string"
        )
          message = result.error;
      } catch {
        /* A proxy or unavailable local API may return HTML. */
      }
      if (response.status === 409 && typeof result === "object" && result && "checkpointWarning" in result) {
        const warning = checkpointWarningSchema.safeParse(result.checkpointWarning);
        if (warning.success) {
          if (checkpointToken)
            throw new Error(
              "Your books changed during confirmation. Try again to review the current checkpoint warning.",
            );
          if (!(await confirmCheckpoint(warning.data)))
            throw new Error("Change cancelled. Your checkpoint and books are unchanged.");
          return request<T>(path, method, body, timeout, warning.data.token);
        }
      }
      throw new Error(message);
    }
    if (!["GET", "HEAD"].includes(method)) window.dispatchEvent(new Event(CHECKPOINT_CHANGED_EVENT));
    if (response.status === 204) return undefined as T;
    try {
      return (await response.json()) as T;
    } catch {
      throw new Error("The ledger returned an invalid response. Please retry.");
    }
  }
  const draft = (tx: Transaction) =>
    transactionWriteSchema.parse({
      id: tx.id,
      date: tx.date,
      type: tx.type,
      description: tx.description,
      note: tx.note,
      accountId: tx.accountId,
      toAccountId: tx.toAccountId,
      lines: tx.lines,
    });
  return {
    loadCheckpoints: async () => checkpointPageSchema.parse(await request("/checkpoints")),
    createCheckpoint: async (input) =>
      checkpointPageSchema.parse(await request("/checkpoints", "POST", input)),
    loadTransactionHistory: async (cursor) =>
      historyPageSchema.parse(await request(`/transaction-history${cursor ? `?cursor=${cursor}` : ""}`)),
    undoTransactionChange: async (id) =>
      snapshotResponseSchema.parse(await request(`/transaction-history/${id}/undo`, "POST", {})),
    exportBackup: async () => parseBackup(await request("/backup", "GET", undefined, 45_000)),
    previewRestore: async (backup) =>
      restorePreviewSchema.parse(await request("/backup/preview", "POST", backup, 45_000)),
    restoreBackup: async (input) =>
      backupSnapshotSchema.parse(
        await request("/backup/restore", "POST", restoreRequestSchema.parse(input), 45_000),
      ),
    loadSnapshot: async () => {
      const snapshot: unknown = await measureStartupPhase("snapshot-download", () => request("/snapshot"));
      return measureStartupPhase("snapshot-validation", async () => {
        const parsed = snapshotResponseSchema.safeParse(snapshot);
        if (!parsed.success) throw new Error("The ledger returned an invalid snapshot. Please retry.");
        return parsed.data;
      });
    },
    classification: {
      loadSettings: async () => classifierSettingsSchema.parse(await request("/agent-import/classifier/settings")),
      saveSettings: async (input: ClassifierSettingsWrite) =>
        classifierSettingsSchema.parse(await request("/agent-import/classifier/settings", "PUT", input)),
      testConnection: async (input: ClassifierSettingsWrite) =>
        z.object({ ok: z.literal(true) }).parse(await request("/agent-import/classifier/test", "POST", input)),
      loadActivity: async (status: RawEventStatus, cursor?: string) => {
        const query = new URLSearchParams({ status, ...(cursor ? { cursor } : {}) });
        return classificationActivitySchema.parse(await request(`/agent-import/classifier/activity?${query}`));
      },
      run: async (cursor?: string) =>
        z.object({ nextCursor: z.string().nullable() }).parse(
          await request("/agent-import/classifier/run", "POST", { cursor }, classificationProviderTimeoutMs + 15_000),
        ),
    },
    loadAgentSettings: async () => agentSettingsSchema.parse(await request("/agent-import/settings")),
    setAgentEnabled: async (enabled) =>
      agentSettingsSchema.parse(await request("/agent-import/settings", "PUT", { enabled })),
    createAgentCredential: async (name) =>
      agentCredentialCreatedSchema.parse(await request("/agent-import/credentials", "POST", { name })),
    revokeAgentCredential: async (id) =>
      request<void>(`/agent-import/credentials/${encodeURIComponent(id)}`, "DELETE"),
    loadInbox: async () => inboxResponseSchema.parse(await request("/inbox")),
    approveInbox: async (id, tx) =>
      transactionResponseSchema.parse(
        await request(`/inbox/${encodeURIComponent(id)}/approve`, "POST", draft(tx)),
      ),
    clearInbox: async (ids) => {
      // Keep large inboxes within the server's body and batch-size limits.
      for (let offset = 0; offset < ids.length; offset += 1000)
        await request<void>("/inbox", "DELETE", { ids: ids.slice(offset, offset + 1000) });
    },
    discardInbox: (id) => request<void>(`/inbox/${encodeURIComponent(id)}`, "DELETE"),
    createTransaction: async (tx) =>
      transactionResponseSchema.parse(await request("/transactions", "POST", draft(tx))),
    updateTransaction: async (tx) =>
      transactionResponseSchema.parse(
        await request(`/transactions/${encodeURIComponent(tx.id)}`, "PUT", draft(tx)),
      ),
    deleteTransaction: (id) => request<void>(`/transactions/${encodeURIComponent(id)}`, "DELETE"),
    createAccount: async (account) =>
      accountWriteSchema.parse(await request("/accounts", "POST", accountWriteSchema.parse(account))),
    updateAccount: async (account) =>
      ledgerCatalogSchema.parse(
        await request(
          `/accounts/${encodeURIComponent(account.id)}`,
          "PUT",
          accountWriteSchema.parse(account),
        ),
      ),
    updatePerson: async (person) =>
      ledgerCatalogSchema.parse(
        await request(`/people/${encodeURIComponent(person.id)}`, "PUT", personWriteSchema.parse(person)),
      ),
    saveCategory: async (category, create) =>
      ledgerCatalogSchema.parse(
        await request(
          create ? "/categories" : `/categories/${encodeURIComponent(category.id)}`,
          create ? "POST" : "PUT",
          categoryWriteSchema.parse(category),
        ),
      ),
    deleteLedger: async (id) =>
      ledgerCatalogSchema.parse(await request(`/ledgers/${encodeURIComponent(id)}`, "DELETE")),
    setLedgerArchived: async (id, archived) =>
      ledgerCatalogSchema.parse(
        await request(`/ledgers/${encodeURIComponent(id)}/archive`, "PUT", { archived }),
      ),
    createPerson: async (person) =>
      personWriteSchema.parse(await request("/people", "POST", personWriteSchema.parse(person))),
  };
}
export const apiRepository = createApiRepository();
