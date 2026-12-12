import { findInboxMatches } from "../../../shared/inbox-matches";
import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useRef, useState, useEffect, useImperativeHandle, type Ref, type FormEvent } from "react";
import { ArrowLeftRight } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { AccountSelect, CategorySelect } from "../../components/shared";
import { AmountInput, Button, Field, Input, Textarea, typeMeta } from "../../components/ui";
import { DatePicker } from "../../components/ui/date-picker";
import { fmtDate, inr, todayIST } from "../../lib/format";
import { nextId } from "../../state/store-model";
import { useLedgerStore } from "../../store";
import type { Transaction, TxType, SimpleTxType } from "../../types";
import { parseAmount, createTransactionSchema, type TransactionFormValues } from "./form-schemas";

import { SplitTransactionForm } from "./split-transaction-dialog";
import { TransactionDialogShell } from "./transaction-dialog-shell";
import { TransactionTypeMenu } from "./transaction-type-menu";
import type { InboxReview, ToastFn } from "./dialog-types";
import type { TransactionAccountDraft, TransactionAccountDraftHandle } from "./transaction-account-draft";

export function EditTransactionDialog({
  id,
  onClose,
  toast,
}: {
  id: string;
  onClose: () => void;
  toast: ToastFn;
}) {
  const { state } = useLedgerStore();
  const transaction = state.transactions.find((tx) => tx.id === id);
  return transaction ? (
    <AddTransactionDialog transaction={transaction} onClose={onClose} toast={toast} />
  ) : null;
}

export function AddTransactionDialog({
  review,
  transaction,
  initialType = transaction?.type ?? "expense",
  onClose,
  toast,
}: {
  transaction?: Transaction;
  review?: InboxReview;
  initialType?: TxType;
  onClose: () => void;
  toast: ToastFn;
}) {
  const [mode, setMode] = useState<TxType>(initialType);
  const [focusRequest, setFocusRequest] = useState(0);
  const [simpleType, setSimpleType] = useState<SimpleTxType>(
    initialType === "split" ? "expense" : initialType,
  );
  const [saving, setSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const simpleDraft = useRef<TransactionAccountDraftHandle>(null);
  const splitDraft = useRef<TransactionAccountDraftHandle>(null);
  const rememberedTransfer = useRef<TransactionAccountDraft>({ from: "", to: "" });
  const [deleteError, setDeleteError] = useState("");
  const deleting = useRef(false);
  const { state, deleteTransaction, restoreTransaction, loadTransactionHistory, undoTransactionChange } =
    useLedgerStore();
  const busy = saving || isDeleting;
  const matchingTransactions = review
    ? findInboxMatches(review.item, state.transactions, []).transactions
    : [];
  const remove = async () => {
    if (!transaction || deleting.current || saving) return;
    const deleted = transaction;
    deleting.current = true;
    setIsDeleting(true);
    setDeleteError("");
    try {
      await deleteTransaction(deleted.id);
      toast("Transaction deleted", "success", {
        action: {
          label: "Undo",
          onClick: async () => {
            try {
              // Undo the logged delete so the original source and history stay intact; fall back to
              // re-creating it only when the edit log has no undoable entry for this delete.
              const history = await loadTransactionHistory().catch(() => null);
              const latest = history?.entries.find((entry) => entry.transactionId === deleted.id);
              if (latest?.action === "delete" && latest.canUndo && !latest.after)
                await undoTransactionChange(latest.id);
              else await restoreTransaction(deleted);
              toast("Transaction restored", "success");
            } catch (error) {
              toast(error instanceof Error ? error.message : "Could not restore the transaction.", "error");
            }
          },
        },
      });
      onClose();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete the transaction.");
    } finally {
      deleting.current = false;
      setIsDeleting(false);
    }
  };
  const uid = useId();
  const simpleFormId = `${uid}-simple-form`;
  const splitFormId = `${uid}-split-form`;
  const changeMode = (type: TxType) => {
    if (busy) return;
    if (type !== mode) {
      const draft = (mode === "split" ? splitDraft : simpleDraft).current?.read();
      if (draft) {
        if (mode === "transfer") rememberedTransfer.current = draft;
        if (type === "split") splitDraft.current?.write(draft, simpleType);
        else {
          simpleDraft.current?.write(
            type === "transfer"
              ? {
                  from: draft.from || rememberedTransfer.current.from,
                  to: draft.to || rememberedTransfer.current.to,
                }
              : draft,
            type,
          );
        }
      }
    }
    if (type !== "split") setSimpleType(type);
    setMode(type);
    setFocusRequest((request) => request + 1);
  };
  return (
    <TransactionDialogShell
      title={review ? "Review transaction" : transaction ? "Edit transaction" : "Add transaction"}
      onClose={onClose}
      busy={busy}
      focusKey={`${mode}-${focusRequest}`}
      footer={
        <>
          {transaction && (
            <Button
              variant="danger"
              className="mr-auto"
              loading={isDeleting}
              disabled={saving}
              onClick={() => void remove()}
            >
              {isDeleting ? "Deleting…" : "Delete transaction"}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            form={mode === "split" ? splitFormId : simpleFormId}
            loading={saving}
            disabled={isDeleting}
          >
            {saving
              ? "Saving…"
              : review
                ? "Approve transaction"
                : transaction
                  ? "Save changes"
                  : `Add ${typeMeta[mode].label.toLowerCase()}`}
          </Button>
        </>
      }
    >
      {review?.item.reconciledThrough && (
        <p role="note" className="mb-4 rounded-lg border border-amber-6 bg-amber-2 p-3 text-sm text-sand-12">
          This alert falls within reconciled books through {fmtDate(review.item.reconciledThrough)}. Check
          earlier transactions before approving; changes may require checkpoint rollback.
        </p>
      )}
      {review && matchingTransactions.length > 0 && (
        <div
          className="mb-4 rounded-lg border border-amber-6 bg-amber-2 p-3 text-sm text-sand-12"
          role="note"
        >
          <p className="font-medium">Check possible duplicates before approving</p>
          <p className="mt-1 text-sand-11">
            These transactions have the same date, account and money movement. Cancel and discard this Inbox
            entry if it is already accounted for.
          </p>
          <ul className="mt-2 list-inside list-disc">
            {matchingTransactions.slice(0, 5).map((tx) => (
              <li key={tx.id}>
                {tx.description || "No description"} · {fmtDate(tx.date)} · {inr(review.item.amount)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {deleteError && (
        <p role="alert" className="mb-4 text-sm text-red-11">
          {deleteError}
        </p>
      )}
      <div className="space-y-4">
        <TransactionTypeMenu
          value={mode}
          onChange={changeMode}
          types={
            review
              ? [review.item.direction === "debit" ? "expense" : "income", "transfer", "split"]
              : undefined
          }
        />
        <div hidden={mode === "split"}>
          <SimpleTransactionForm
            draftRef={simpleDraft}
            initialType={simpleType}
            formId={simpleFormId}
            onClose={onClose}
            toast={toast}
            transaction={transaction}
            review={review}
            onSavingChange={setSaving}
          />
        </div>
        <div hidden={mode !== "split"}>
          <SplitTransactionForm
            draftRef={splitDraft}
            formId={splitFormId}
            onClose={onClose}
            toast={toast}
            transaction={transaction}
            review={review}
            onSavingChange={setSaving}
          />
        </div>
      </div>
    </TransactionDialogShell>
  );
}

function SimpleTransactionForm({
  draftRef,
  review,
  transaction,
  initialType,
  formId,
  onClose,
  toast,
  onSavingChange,
}: {
  draftRef: Ref<TransactionAccountDraftHandle>;
  transaction?: Transaction;
  review?: InboxReview;
  initialType: SimpleTxType;
  formId: string;
  onClose: () => void;
  toast: ToastFn;
  onSavingChange: (saving: boolean) => void;
}) {
  const { state, addTransaction, updateTransaction, approveInbox } = useLedgerStore();
  const { accounts, people, categories } = state;
  const preservedIds = new Set(transaction?.lines.map((line) => line.ledgerId) ?? []);
  const uid = useId();
  const f = (n: string) => `${uid}-${n}`;

  const { control, setValue, getValues, clearErrors, handleSubmit, formState } =
    useForm<TransactionFormValues>({
      resolver: zodResolver(createTransactionSchema()),
      defaultValues: {
        type: initialType,
        date: transaction?.date ?? review?.item.date ?? todayIST(),
        amount:
          transaction && transaction.type !== "split"
            ? String(transaction.amount)
            : review
              ? String(review.item.amount)
              : "",
        // Inbox approvals start from the bank narration so approving without typing keeps context.
        description: transaction?.description ?? review?.item.narrationHint.trim() ?? "",
        category: transaction?.type !== "split" ? (transaction?.categoryId ?? "") : "",
        account:
          transaction && transaction.type !== "split"
            ? transaction.accountId
            : review?.item.direction === "credit" && initialType === "transfer"
              ? ""
              : (review?.item.accountId ?? accounts.find((account) => !account.archived)?.id ?? ""),
        to:
          transaction?.toAccountId ??
          (review?.item.direction === "credit" && initialType === "transfer" ? review.item.accountId : ""),
        note: transaction?.note ?? "",
      },
    });
  const {
    type,
    date,
    amount,
    description,
    category: categoryId,
    account: accountId,
    to: toAccountId,
    note,
  } = useWatch({ control }) as TransactionFormValues;
  const setDate = (value: string) => setValue("date", value, { shouldValidate: formState.isSubmitted });
  const setAmount = (value: string) => setValue("amount", value, { shouldValidate: formState.isSubmitted });
  const setDescription = (value: string) =>
    setValue("description", value, { shouldValidate: formState.isSubmitted });
  const setCategoryId = (value: string) =>
    setValue("category", value, { shouldValidate: formState.isSubmitted });
  const setAccountId = (value: string) =>
    setValue("account", value, { shouldValidate: formState.isSubmitted });
  const setToAccountId = (value: string) => setValue("to", value, { shouldValidate: formState.isSubmitted });
  const setNote = (value: string) => setValue("note", value, { shouldValidate: formState.isSubmitted });
  useImperativeHandle(draftRef, () => ({
    read: () => {
      const draft = getValues();
      return {
        from: draft.type === "income" ? "" : draft.account,
        to: draft.type === "income" ? draft.account : draft.type === "transfer" ? draft.to : "",
      };
    },
    write: (draft, nextType) => {
      setValue(
        "account",
        nextType === "income"
          ? draft.to || draft.from
          : draft.from || (nextType === "expense" ? draft.to : ""),
      );
      if (nextType === "transfer") setValue("to", draft.to);
    },
  }));
  const swapAccounts = () => {
    const from = getValues("account");
    setValue("account", getValues("to"), { shouldDirty: true });
    setValue("to", from, { shouldDirty: true });
    clearErrors(["account", "to"]);
  };
  const errors = Object.fromEntries(
    Object.entries(formState.errors).map(([key, error]) => [key, error.message ?? ""]),
  );
  const submitting = useRef(false);
  const [newId] = useState(() => nextId("tx"));
  const [posting, setPosting] = useState(false);
  const [saveError, setSaveError] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    onSavingChange(true);
    setSaveError("");
    void handleSubmit(
      async (values) => {
        setPosting(true);
        const input = {
          type: values.type,
          date: values.date,
          description: values.description.trim(),
          amount: parseAmount(values.amount),
          accountId: values.account,
          toAccountId: values.type === "transfer" ? values.to : undefined,
          categoryId: values.type === "transfer" ? undefined : values.category,
          note: values.note,
        };
        const tx = await (transaction
          ? updateTransaction(transaction.id, input)
          : review
            ? approveInbox(review.item.id, input)
            : addTransaction(input, newId));
        toast(
          [
            `${typeMeta[values.type].label} ${review ? "approved" : transaction ? "updated" : "added"}`,
            tx.description.trim(),
            inr(tx.amount),
          ]
            .filter(Boolean)
            .join(" · "),
          "success",
        );
        review?.onApproved();
        onClose();
      },
      (invalid) => {
        const first = Object.keys(invalid)[0];
        document.getElementById(f(first))?.focus();
      },
    )(event)
      .catch((error: unknown) => {
        setSaveError(error instanceof Error ? error.message : "Could not save the transaction.");
      })
      .finally(() => {
        setPosting(false);
        submitting.current = false;
        onSavingChange(false);
      });
  };

  useEffect(() => {
    if (initialType === type) return;
    setValue("type", initialType);
    clearErrors();
    setValue("category", "");
  }, [initialType, type, setValue, clearErrors]);

  const err = (k: string) => errors[k];
  const dby = (k: string) => (errors[k] ? `${f(k)}-err` : undefined);

  const amountField = (
    <Field label="Amount (INR)" htmlFor={f("amount")} error={err("amount")}>
      <div className="relative">
        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-sand-11">
          ₹
        </span>
        <AmountInput
          id={f("amount")}
          data-autofocus
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          className="pl-7 tabular-nums"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-invalid={!!err("amount") || undefined}
          aria-describedby={dby("amount")}
        />
      </div>
    </Field>
  );

  const noteField = (
    <Field label="Notes (optional)" htmlFor={f("note")} error={err("note")}>
      <Textarea
        id={f("note")}
        data-keyboard-skip
        rows={2}
        maxLength={4000}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        aria-invalid={!!err("note") || undefined}
        aria-describedby={dby("note")}
      />
    </Field>
  );

  return (
    <form id={formId} onSubmit={submit} noValidate className="space-y-4">
      {saveError && (
        <p role="alert" className="text-sm text-red-11">
          {saveError}
        </p>
      )}
      <fieldset disabled={posting} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Date" htmlFor={f("date")} error={err("date")}>
            <DatePicker
              id={f("date")}
              label="Date"
              max={todayIST()}
              min={[...accounts, ...people]
                .filter(
                  (ledger) => ledger.id === accountId || (type === "transfer" && ledger.id === toAccountId),
                )
                .map((ledger) => ledger.openedOn)
                .sort()
                .at(-1)}
              value={date}
              onChange={setDate}
              invalid={!!err("date")}
              describedBy={dby("date")}
            />
          </Field>
          {type === "transfer" && (
            <div className="flex items-end justify-end">
              <Button
                size="sm"
                variant="ghost"
                icon={ArrowLeftRight}
                onClick={swapAccounts}
                disabled={posting || (!accountId && !toAccountId)}
              >
                Swap From / To
              </Button>
            </div>
          )}
        </div>

        {type !== "transfer" ? (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Category" htmlFor={f("category")} error={err("category")}>
                <CategorySelect
                  id={f("category")}
                  kind={type}
                  categories={categories}
                  preservedIds={preservedIds}
                  value={categoryId}
                  onChange={setCategoryId}
                  invalid={!!err("category")}
                  describedBy={dby("category")}
                />
              </Field>
              <Field
                label={type === "expense" ? "Paid from" : "Received into"}
                htmlFor={f("account")}
                error={err("account")}
              >
                <AccountSelect
                  label={type === "expense" ? "Paid from" : "Received into"}
                  id={f("account")}
                  accounts={accounts}
                  preservedIds={preservedIds}
                  people={people}
                  includePeople
                  value={accountId}
                  onChange={setAccountId}
                  invalid={!!err("account")}
                  describedBy={dby("account")}
                />
              </Field>
            </div>
            {amountField}
            <Field
              label={type === "expense" ? "Merchant / description" : "Received from / description"}
              htmlFor={f("description")}
              error={err("description")}
            >
              <Input
                id={f("description")}
                autoComplete="off"
                placeholder={review?.item.narrationHint}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                aria-invalid={!!err("description") || undefined}
                aria-describedby={dby("description")}
              />
            </Field>
            {noteField}
          </>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="From" htmlFor={f("account")} error={err("account")}>
                <AccountSelect
                  label="From"
                  id={f("account")}
                  accounts={accounts}
                  preservedIds={preservedIds}
                  people={people}
                  includePeople
                  value={accountId}
                  onChange={setAccountId}
                  invalid={!!err("account")}
                  describedBy={dby("account")}
                />
              </Field>
              <Field label="To" htmlFor={f("to")} error={err("to")}>
                <AccountSelect
                  label="To"
                  id={f("to")}
                  accounts={accounts}
                  preservedIds={preservedIds}
                  people={people}
                  includePeople
                  value={toAccountId}
                  onChange={setToAccountId}
                  placeholder="Select destination…"
                  invalid={!!err("to")}
                  describedBy={dby("to")}
                />
              </Field>
            </div>
            {amountField}
            <Field label="Description (optional)" htmlFor={f("description")} error={err("description")}>
              <Input
                id={f("description")}
                autoComplete="off"
                placeholder={review?.item.narrationHint}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
            {noteField}
          </>
        )}
      </fieldset>
    </form>
  );
}
