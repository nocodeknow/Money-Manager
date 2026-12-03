import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";

// Up to ₹90 billion per allocation; 100 allocations still sum safely in JavaScript.
import { MAX_PAISE } from "../../shared/money";
export { MAX_PAISE } from "../../shared/money";
export const MAX_JOURNAL_LINES = 100;

export const ledgers = sqliteTable(
  "ledgers",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["asset", "person", "expense", "income"] }).notNull(),
    name: text("name").notNull(),
    accountKind: text("account_kind", {
      enum: ["bank", "cash", "wallet", "giftcard", "other"],
    }),
    detail: text("detail"),
    parentId: text("parent_id").references((): AnySQLiteColumn => ledgers.id, {
      onDelete: "restrict",
    }),
    openingBalancePaise: integer("opening_balance_paise").notNull().default(0),
    openedOn: text("opened_on"),
    archived: integer("archived", { mode: "boolean" }).notNull().default(false),
    sortOrder: integer("sort_order").notNull(),
  },
  (t) => [
    index("ledgers_kind_order_idx").on(t.kind, t.sortOrder),
    index("ledgers_parent_idx").on(t.parentId),
    check("ledger_kind", sql`${t.kind} IN ('asset', 'person', 'expense', 'income')`),
    check(
      "ledger_id",
      sql`length(${t.id}) BETWEEN 5 AND 120 AND (
        (${t.kind} = 'asset' AND substr(${t.id}, 1, 4) = 'acc_') OR
        (${t.kind} = 'person' AND substr(${t.id}, 1, 4) = 'per_') OR
        (${t.kind} = 'expense' AND substr(${t.id}, 1, 4) = 'exp_') OR
        (${t.kind} = 'income' AND substr(${t.id}, 1, 4) = 'inc_'))`,
    ),
    check("ledger_name", sql`length(trim(${t.name})) BETWEEN 1 AND 120`),
    check("ledger_detail", sql`${t.detail} IS NULL OR length(${t.detail}) <= 1000`),
    check("ledger_order", sql`typeof(${t.sortOrder}) = 'integer' AND ${t.sortOrder} >= 0`),
    check("ledger_archived", sql`${t.archived} IN (0, 1)`),
    check(
      "opening_money",
      sql`typeof(${t.openingBalancePaise}) = 'integer'
        AND ${t.openingBalancePaise} BETWEEN ${sql.raw(String(-MAX_PAISE))} AND ${sql.raw(String(MAX_PAISE))}`,
    ),
    check(
      "ledger_shape",
      sql`(${t.kind} = 'asset' AND ${t.accountKind} IS NOT NULL
          AND ${t.accountKind} IN ('bank','cash','wallet','giftcard','other') AND ${t.parentId} IS NULL) OR
        (${t.kind} = 'person' AND ${t.accountKind} IS NULL AND ${t.parentId} IS NULL) OR
        (${t.kind} IN ('expense','income') AND ${t.accountKind} IS NULL
          AND ${t.openingBalancePaise} = 0 AND ${t.openedOn} IS NULL)`,
    ),
    check(
      "opening_date",
      sql`${t.kind} IN ('expense','income') OR (${t.openedOn} IS NOT NULL
        AND ${t.openedOn} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
        AND ${t.openedOn} >= '0001-01-01' AND date(${t.openedOn}, '+0 days') IS ${t.openedOn})`,
    ),
  ],
);

export const transactions = sqliteTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    date: text("date").notNull(),
    type: text("type", { enum: ["expense", "income", "transfer", "split"] }).notNull(),
    description: text("description").notNull(),
    note: text("note"),
    source: text("source", { enum: ["manual", "import"] }).notNull(),
    // Display hints preserve existing imported rows. Money/category totals come from lines.
    accountId: text("account_id")
      .notNull()
      .references(() => ledgers.id, { onDelete: "restrict" }),
    toAccountId: text("to_account_id").references(() => ledgers.id, { onDelete: "restrict" }),
    // Internal metadata only; absent from transaction forms and public ledger snapshots.
    modifiedAt: text("modified_at").notNull().default(""),
    // Set only by the final statement of an atomic batch, after line validation.
    posted: integer("posted", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    index("transactions_date_idx").on(t.posted, t.date, t.id),
    index("transactions_type_date_idx").on(t.posted, t.type, t.date),
    check("transaction_id", sql`length(${t.id}) BETWEEN 1 AND 120`),
    check("transaction_type", sql`${t.type} IN ('expense','income','transfer','split')`),
    check("transaction_source", sql`${t.source} IN ('manual','import')`),
    check("transaction_description", sql`length(${t.description}) <= 500`),
    check("transaction_note", sql`${t.note} IS NULL OR length(${t.note}) <= 4000`),
    check("transaction_posted", sql`${t.posted} IN (0, 1)`),
    check(
      "transaction_date",
      sql`${t.date} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
        AND ${t.date} >= '0001-01-01' AND date(${t.date}, '+0 days') IS ${t.date}`,
    ),
  ],
);

export const journalLines = sqliteTable(
  "journal_lines",
  {
    transactionId: text("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    ledgerId: text("ledger_id")
      .notNull()
      .references(() => ledgers.id, { onDelete: "restrict" }),
    debitPaise: integer("debit_paise").notNull(),
    creditPaise: integer("credit_paise").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.transactionId, t.position] }),
    uniqueIndex("journal_transaction_ledger_idx").on(t.transactionId, t.ledgerId, sql`(${t.debitPaise} > 0)`),
    index("journal_ledger_idx").on(t.ledgerId, t.transactionId),
    check("line_position", sql`typeof(${t.position}) = 'integer' AND ${t.position} BETWEEN 0 AND 99`),
    check(
      "line_money",
      sql`typeof(${t.debitPaise}) = 'integer' AND typeof(${t.creditPaise}) = 'integer'
        AND ${t.debitPaise} BETWEEN 0 AND ${sql.raw(String(MAX_PAISE))}
        AND ${t.creditPaise} BETWEEN 0 AND ${sql.raw(String(MAX_PAISE))}
        AND ((${t.debitPaise} > 0 AND ${t.creditPaise} = 0)
          OR (${t.creditPaise} > 0 AND ${t.debitPaise} = 0))`,
    ),
  ],
);

// An installation is one ledger. No users, tenants or authentication data in backups.
export const bootstrap = sqliteTable(
  "bootstrap",
  {
    id: integer("id").primaryKey(),
    fingerprint: text("fingerprint").notNull(),
    appliedAt: text("applied_at").notNull(),
  },
  (t) => [check("bootstrap_singleton", sql`${t.id} = 1`)],
);

export type LedgerRow = typeof ledgers.$inferSelect;
export type TransactionRow = typeof transactions.$inferSelect;
export type JournalLineRow = typeof journalLines.$inferSelect;

// Revision guards full-ledger replacement. Restore receipts make uncertain retries safe.
export const ledgerState = sqliteTable(
  "ledger_state",
  {
    id: integer("id").primaryKey(),
    revision: integer("revision").notNull().default(0),
    lastRestoreId: text("last_restore_id"),
    lastRestoreHash: text("last_restore_hash"),
    lastRestoreRevision: integer("last_restore_revision"),
  },
  (t) => [
    check("ledger_state_singleton", sql`${t.id} = 1`),
    check(
      "ledger_revision",
      sql`typeof(${t.revision}) = 'integer' AND ${t.revision} BETWEEN 0 AND 9007199254740991`,
    ),
  ],
);

// Staged source information never contributes to the posted ledger.
export const inboxEntries = sqliteTable(
  "inbox_entries",
  {
    id: text("id").primaryKey(),
    date: text("date").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    accountId: text("account_id")
      .notNull()
      .references(() => ledgers.id, { onDelete: "restrict" }),
    direction: text("direction", { enum: ["debit", "credit"] }).notNull(),
    narrationHint: text("narration_hint").notNull(),
    bankReference: text("bank_reference"),
    receivedAt: text("received_at").notNull(),
  },
  (t) => [
    index("inbox_date_idx").on(t.date, t.receivedAt),
    check(
      "inbox_money",
      sql`typeof(${t.amountPaise}) = 'integer' AND ${t.amountPaise} > 0 AND ${t.amountPaise} <= ${sql.raw(String(MAX_PAISE))}`,
    ),
    check("inbox_direction", sql`${t.direction} IN ('debit', 'credit')`),
    check("inbox_hint", sql`length(${t.narrationHint}) <= 500`),
    check(
      "inbox_date",
      sql`${t.date} >= '0001-01-01' AND ${t.date} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(${t.date}, '+0 days') IS ${t.date}`,
    ),
  ],
);

// History survives transaction/ledger deletion and full-ledger restores.
export const transactionHistory = sqliteTable(
  "transaction_history",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    transactionId: text("transaction_id").notNull(),
    action: text("action", { enum: ["create", "update", "delete", "undo"] }).notNull(),
    occurredAt: text("occurred_at").notNull(),
    beforeJson: text("before_json"),
    afterJson: text("after_json"),
    ledgerNamesJson: text("ledger_names_json").notNull(),
    // The referenced entry may expire before this undo entry. Keep its ID for display/retry checks.
    undoOf: integer("undo_of"),
    epoch: integer("epoch").notNull(),
  },
  (t) => [
    index("history_transaction_idx").on(t.transactionId, t.id),
    index("history_time_idx").on(t.occurredAt, t.id),
    uniqueIndex("history_undo_idx").on(t.undoOf),
    check("history_action", sql`${t.action} IN ('create', 'update', 'delete', 'undo')`),
    check("history_has_snapshot", sql`${t.beforeJson} IS NOT NULL OR ${t.afterJson} IS NOT NULL`),
    check("history_epoch", sql`${t.epoch} >= 0`),
  ],
);
export const transactionHistoryState = sqliteTable(
  "transaction_history_state",
  {
    id: integer("id").primaryKey(),
    epoch: integer("epoch").notNull().default(0),
    startedAt: text("started_at").notNull(),
  },
  (t) => [check("history_state_singleton", sql`${t.id} = 1`)],
);

export const reconciliationCheckpoints = sqliteTable(
  "reconciliation_checkpoints",
  {
    id: text("id").primaryKey(),
    date: text("date").notNull(),
    createdAt: text("created_at").notNull(),
    invalidatedAt: text("invalidated_at"),
    invalidatedFrom: text("invalidated_from"),
  },
  (t) => [
    check("checkpoint_date", sql`${t.date} >= '0001-01-01' AND date(${t.date}, '+0 days') IS ${t.date}`),
    check("checkpoint_invalidation", sql`(${t.invalidatedAt} IS NULL) = (${t.invalidatedFrom} IS NULL)`),
    uniqueIndex("checkpoints_valid_date")
      .on(t.date)
      .where(sql`${t.invalidatedAt} IS NULL`),
  ],
);

// Agent credentials and durable delivery identities survive Inbox clearing and ledger restore.
export const agentImportState = sqliteTable(
  "agent_import_state",
  {
    id: integer("id").primaryKey(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    lastCheckedAt: text("last_checked_at"),
    lastImportAt: text("last_import_at"),
    lastError: text("last_error"),
  },
  (t) => [check("agent_import_state_singleton", sql`${t.id} = 1`)],
);
export const agentImportCredentials = sqliteTable(
  "agent_import_credentials",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    ownerEmail: text("owner_email").notNull(),
    createdAt: text("created_at").notNull(),
    lastUsedAt: text("last_used_at"),
    revokedAt: text("revoked_at"),
    rateWindow: integer("rate_window").notNull().default(0),
    rateCount: integer("rate_count").notNull().default(0),
  },
  (t) => [uniqueIndex("agent_credentials_token_hash_idx").on(t.tokenHash)],
);
export const agentInboxReceipts = sqliteTable(
  "agent_inbox_receipts",
  {
    source: text("source").notNull(),
    sourceId: text("source_id").notNull(),
    fingerprint: text("fingerprint").notNull(),
    eventKey: text("event_key"),
    eventFingerprint: text("event_fingerprint"),
    bankReference: text("bank_reference"),
    inboxId: text("inbox_id").notNull(),
    owner: text("owner").notNull(),
    receivedAt: text("received_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.source, t.sourceId] }),
    index("agent_receipt_inbox_idx").on(t.inboxId),
    uniqueIndex("agent_receipt_event_idx").on(t.eventKey),
  ],
);

export const inboxReadState = sqliteTable(
  "inbox_read_state",
  {
    id: integer("id").primaryKey(),
    revision: integer("revision").notNull().default(0),
  },
  (t) => [check("inbox_read_singleton", sql`${t.id}=1`), check("inbox_read_revision", sql`${t.revision}>=0`)],
);

// Temporary staging queue for raw webhook/email/SMS alerts awaiting agent classification.
export const rawIngestEvents = sqliteTable(
  "raw_ingest_events",
  {
    id: text("id").primaryKey(),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    receivedAt: text("received_at").notNull(),
    occurredAt: text("occurred_at"),
    sender: text("sender"),
    subject: text("subject"),
    bodyText: text("body_text").notNull(),
    metadataJson: text("metadata_json"),
    status: text("status", { enum: ["pending", "processed", "ignored"] })
      .notNull()
      .default("pending"),
    processedAt: text("processed_at"),
    inboxIdsJson: text("inbox_ids_json"),
    classifierAttemptedAt: text("classifier_attempted_at"),
    classifierLease: text("classifier_lease"),
  },
  (t) => [
    uniqueIndex("raw_ingest_source_ext_idx").on(t.source, t.externalId),
    index("raw_ingest_status_time_idx").on(t.status, t.receivedAt, t.id),
    check("raw_ingest_status", sql`${t.status} IN ('pending', 'processed', 'ignored')`),
  ],
);

// Singleton state for Gmail API users.watch() cursor and 7-day watch renewal.
export const gmailWatchState = sqliteTable(
  "gmail_watch_state",
  {
    id: integer("id").primaryKey(),
    emailAddress: text("email_address"),
    historyId: text("history_id"),
    expiration: text("expiration"),
    lastSyncedAt: text("last_synced_at"),
    lastRenewedAt: text("last_renewed_at"),
    lastError: text("last_error"),
  },
  (t) => [check("gmail_watch_singleton", sql`${t.id} = 1`)],
);

export const liveClassificationSettings = sqliteTable(
  "live_classification_settings",
  {
    id: integer("id").primaryKey(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
    baseUrl: text("base_url").notNull().default(""),
    model: text("model").notNull().default(""),
    encryptedKey: text("encrypted_key"),
    keySuffix: text("key_suffix"),
    version: integer("version").notNull().default(0),
    lastStatus: text("last_status", { enum: ["processed", "ignored", "pending", "error"] }),
    lastError: text("last_error"),
    lastFinishedAt: text("last_finished_at"),
  },
  (t) => [
    check("live_classification_singleton", sql`${t.id} = 1`),
    check("live_classification_enabled", sql`${t.enabled} IN (0, 1)`),
    check("live_classification_status", sql`${t.lastStatus} IN ('processed', 'ignored', 'pending', 'error')`),
  ],
);
