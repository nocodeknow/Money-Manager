import type { AgentSettings } from "../../../shared/agent-import";
import type { InboxItem } from "../../../shared/inbox";
import { backupCounts, createBackup } from "../../../shared/backup";
import { categoryIsWithin } from "../../../shared/categories";
import type { FrontendRepository } from "../../data/repository";
import { fixture } from "./ledger";

export function memoryRepository(pending: InboxItem[] = []): FrontendRepository {
  let importSettings: import("../../../shared/inbox").ImportSettings = {
    enabledMethods: ["local-json"],
    sheetsConfigured: true,
  };
  let agentSettings: AgentSettings = {
    enabled: true,
    credentials: [],
    lastCheckedAt: null,
    lastImportAt: null,
    lastError: null,
  };
  let inbox = structuredClone(pending);
  const snapshot = structuredClone(fixture);
  const catalog = () =>
    structuredClone({
      accounts: snapshot.accounts,
      people: snapshot.people,
      categories: snapshot.categories,
    });
  return {
    initialSnapshot: structuredClone(fixture),
    loadSnapshot: async () => structuredClone(snapshot),
    loadCheckpoints: async () => ({ checkpoints: [], revision: 0 }),
    createCheckpoint: async (input) => ({
      checkpoints: [
        {
          id: input.id,
          date: input.date,
          createdAt: new Date().toISOString(),
          invalidatedAt: null,
          invalidatedFrom: null,
        },
      ],
      revision: input.expectedRevision + 1,
    }),
    loadTransactionHistory: async () => ({
      entries: [],
      nextCursor: null,
      startedAt: "2026-10-17T00:00:00.000Z",
    }),
    undoTransactionChange: async () => structuredClone(snapshot),
    exportBackup: async () => createBackup(structuredClone(snapshot)),
    previewRestore: async (backup) => ({
      revision: 0,
      current: backupCounts(snapshot),
      incoming: backupCounts(backup.data),
    }),
    restoreBackup: async (input) => {
      inbox = [];
      Object.assign(snapshot, structuredClone(input.backup.data));
      return structuredClone(snapshot);
    },
    loadImportSettings: async () => structuredClone(importSettings),
    loadAgentSettings: async () => structuredClone(agentSettings),
    setAgentEnabled: async (enabled) => {
      agentSettings = { ...agentSettings, enabled };
      return structuredClone(agentSettings);
    },
    createAgentCredential: async (name) => {
      const credential = {
        id: crypto.randomUUID(),
        name,
        createdAt: new Date().toISOString(),
        lastUsedAt: null,
      };
      agentSettings.credentials.push(credential);
      return { credential, token: "synthetic-agent-token" };
    },
    revokeAgentCredential: async (id) => {
      agentSettings.credentials = agentSettings.credentials.filter((credential) => credential.id !== id);
    },
    saveImportSettings: async (preferences) => {
      importSettings = { ...importSettings, ...preferences };
      return structuredClone(importSettings);
    },
    syncInbox: async () => ({ imported: 0, alreadyImported: false }),
    loadInbox: async () => structuredClone(inbox),
    approveInbox: async (id, tx) => {
      if (!inbox.some((item) => item.id === id)) throw new Error("Inbox item no longer exists.");
      inbox = inbox.filter((item) => item.id !== id);
      snapshot.transactions.push(tx);
      return tx;
    },
    clearInbox: async () => {
      inbox = [];
    },
    discardInbox: async (id) => {
      inbox = inbox.filter((item) => item.id !== id);
    },
    createTransaction: async (tx) => {
      snapshot.transactions.push(tx);
      return tx;
    },
    updateTransaction: async (tx) => {
      snapshot.transactions = snapshot.transactions.map((original) =>
        original.id === tx.id ? tx : original,
      );
      return tx;
    },
    deleteTransaction: async (id) => {
      snapshot.transactions = snapshot.transactions.filter((tx) => tx.id !== id);
    },
    createAccount: async (account) => {
      snapshot.accounts.push(account);
      return account;
    },
    updateAccount: async (account) => {
      snapshot.accounts = snapshot.accounts.map((record) =>
        record.id === account.id ? { ...record, ...account } : record,
      );
      return catalog();
    },
    updatePerson: async (person) => {
      snapshot.people = snapshot.people.map((record) =>
        record.id === person.id ? { ...record, ...person } : record,
      );
      return catalog();
    },
    saveCategory: async (category, create) => {
      if (create) snapshot.categories.push(category);
      else
        snapshot.categories = snapshot.categories.map((record) =>
          record.id === category.id ? { ...record, ...category } : record,
        );
      return catalog();
    },
    deleteLedger: async (id) => {
      if (
        snapshot.transactions.some(
          (tx) =>
            tx.accountId === id || tx.toAccountId === id || tx.lines.some((line) => line.ledgerId === id),
        ) ||
        snapshot.categories.some((category) => category.parentId === id)
      )
        throw new Error("Only ledgers with no entries or child categories can be deleted.");
      snapshot.accounts = snapshot.accounts.filter((record) => record.id !== id);
      snapshot.people = snapshot.people.filter((record) => record.id !== id);
      snapshot.categories = snapshot.categories.filter((record) => record.id !== id);
      return catalog();
    },
    setLedgerArchived: async (id, archived) => {
      for (const record of [...snapshot.accounts, ...snapshot.people, ...snapshot.categories]) {
        if (
          record.id === id ||
          (archived &&
            snapshot.categories.some((c) => c.id === record.id) &&
            categoryIsWithin(record.id, id, snapshot.categories))
        )
          record.archived = archived;
      }
      return catalog();
    },
    createPerson: async (person) => {
      snapshot.people.push(person);
      return person;
    },
  };
}
