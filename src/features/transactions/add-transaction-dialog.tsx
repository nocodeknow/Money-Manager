import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useRef, useState, useEffect, type FormEvent } from "react";
import { useForm, useWatch } from "react-hook-form";
import { AccountSelect, CategorySelect } from "../../components/shared";
import { Button, Field, Input, typeMeta } from "../../components/ui";
import { DatePicker } from "../../components/ui/date-picker";
import { TODAY, inr } from "../../lib/format";
import { nextId } from "../../state/store-model";
import { useLedgerStore } from "../../store";
import type { Transaction, TxType, SimpleTxType } from "../../types";
import { parseAmount, createTransactionSchema, type TransactionFormValues } from "./form-schemas";

import { SplitTransactionForm } from "./split-transaction-dialog";
import { TransactionDialogShell } from "./transaction-dialog-shell";
import { TransactionTypeMenu } from "./transaction-type-menu";
import type { ToastFn } from "./dialog-types";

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
  transaction,
  initialType = transaction?.type ?? "expense",
  onClose,
  toast,
}: {
  transaction?: Transaction;
  initialType?: TxType;
  onClose: () => void;
  toast: ToastFn;
}) {
  const [mode, setMode] = useState<TxType>(initialType);
  const [simpleType, setSimpleType] = useState<SimpleTxType>(
    initialType === "split" ? "expense" : initialType,
  );
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleting = useRef(false);
  const { deleteTransaction } = useLedgerStore();
  const remove = async () => {
    if (!transaction || deleting.current) return;
    deleting.current = true;
    setSaving(true);
    setDeleteError("");
    try {
      await deleteTransaction(transaction.id);
      toast("Transaction deleted", "success");
      onClose();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete the transaction.");
    } finally {
      deleting.current = false;
      setSaving(false);
    }
  };
  const uid = useId();
  const simpleFormId = `${uid}-simple-form`;
  const splitFormId = `${uid}-split-form`;
  const changeMode = (type: TxType) => {
    if (saving) return;
    if (type !== "split") setSimpleType(type);
    setMode(type);
  };
  return (
    <TransactionDialogShell
      title={transaction ? "Edit transaction" : "Add transaction"}
      onClose={onClose}
      busy={saving}
      footer={
        <>
          {transaction && !confirmDelete && (
            <Button
              variant="ghost"
              className="mr-auto text-red-11"
              disabled={saving}
              onClick={() => setConfirmDelete(true)}
            >
              Delete transaction
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={confirmDelete ? () => setConfirmDelete(false) : onClose}
            disabled={saving}
          >
            Cancel
          </Button>
          {confirmDelete ? (
            <Button variant="primary" loading={saving} onClick={() => void remove()}>
              {saving ? "Deleting…" : "Delete permanently"}
            </Button>
          ) : (
            <Button
              variant="primary"
              type="submit"
              form={mode === "split" ? splitFormId : simpleFormId}
              loading={saving}
            >
              {saving
                ? "Saving…"
                : transaction
                  ? "Save changes"
                  : `Add ${typeMeta[mode].label.toLowerCase()}`}
            </Button>
          )}
        </>
      }
    >
      {confirmDelete && (
        <div className="space-y-3">
          <p className="text-sm text-sand-11">
            Delete “{transaction?.description}”? This permanently removes the entry and updates your balances
            and reports. It cannot be undone.
          </p>
          {deleteError && (
            <p role="alert" className="text-sm text-red-11">
              {deleteError}
            </p>
          )}
        </div>
      )}
      <div hidden={confirmDelete} className="space-y-4">
        <TransactionTypeMenu value={mode} onChange={changeMode} />
        <div hidden={mode === "split"}>
          <SimpleTransactionForm
            initialType={simpleType}
            formId={simpleFormId}
            onClose={onClose}
            toast={toast}
            transaction={transaction}
            onSavingChange={setSaving}
          />
        </div>
        <div hidden={mode !== "split"}>
          <SplitTransactionForm
            formId={splitFormId}
            onClose={onClose}
            toast={toast}
            transaction={transaction}
            onSavingChange={setSaving}
          />
        </div>
      </div>
    </TransactionDialogShell>
  );
}

function SimpleTransactionForm({
  transaction,
  initialType,
  formId,
  onClose,
  toast,
  onSavingChange,
}: {
  transaction?: Transaction;
  initialType: SimpleTxType;
  formId: string;
  onClose: () => void;
  toast: ToastFn;
  onSavingChange: (saving: boolean) => void;
}) {
  const { state, addTransaction, updateTransaction } = useLedgerStore();
  const { accounts, people, categories } = state;
  const preservedIds = new Set(transaction?.lines.map((line) => line.ledgerId) ?? []);
  const uid = useId();
  const f = (n: string) => `${uid}-${n}`;

  const { control, setValue, clearErrors, handleSubmit, formState } = useForm<TransactionFormValues>({
    resolver: zodResolver(createTransactionSchema(!!transaction)),
    defaultValues: {
      type: initialType,
      date: transaction?.date ?? TODAY,
      amount: transaction && transaction.type !== "split" ? String(transaction.amount) : "",
      description: transaction?.description ?? "",
      category: transaction?.type !== "split" ? (transaction?.categoryId ?? "") : "",
      account:
        transaction && transaction.type !== "split"
          ? transaction.accountId
          : (accounts.find((account) => !account.archived)?.id ?? ""),
      to: transaction?.toAccountId ?? "",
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
  } = useWatch({ control }) as TransactionFormValues;
  const setDate = (value: string) => setValue("date", value);
  const setAmount = (value: string) => setValue("amount", value);
  const setDescription = (value: string) => setValue("description", value);
  const setCategoryId = (value: string) =>
    setValue("category", value, { shouldValidate: formState.isSubmitted });
  const setAccountId = (value: string) => setValue("account", value);
  const setToAccountId = (value: string) => setValue("to", value);
  const errors = Object.fromEntries(
    Object.entries(formState.errors).map(([key, error]) => [key, error.message ?? ""]),
  );
  const submitting = useRef(false);
  const [newId] = useState(() => nextId("tx"));
  const [posting, setPosting] = useState(false);
  const [saveError, setSaveError] = useState("");
  const submit = (event: FormEvent) => {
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
          description: values.description.trim() || "Transfer",
          amount: parseAmount(values.amount),
          accountId: values.account,
          toAccountId: values.type === "transfer" ? values.to : undefined,
          categoryId: values.type === "transfer" ? undefined : values.category,
          note: values.note,
        };
        const tx = await (transaction
          ? updateTransaction(transaction.id, input)
          : addTransaction(input, newId));
        toast(
          `${typeMeta[values.type].label} ${transaction ? "updated" : "added"} · ${tx.description} · ${inr(tx.amount)}`,
          "success",
        );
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
    if (initialType !== "transfer" && accountId.startsWith("per_"))
      setValue("account", accounts.find((account) => !account.archived)?.id ?? "");
  }, [initialType, type, accountId, accounts, setValue, clearErrors]);

  const err = (k: string) => errors[k];
  const dby = (k: string) => (errors[k] ? `${f(k)}-err` : undefined);

  const amountField = (
    <Field label="Amount (INR)" htmlFor={f("amount")} error={err("amount")}>
      <div className="relative">
        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-sand-11">
          ₹
        </span>
        <Input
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

  return (
    <form id={formId} onSubmit={submit} noValidate className="space-y-4">
      {saveError && (
        <p role="alert" className="text-sm text-red-11">
          {saveError}
        </p>
      )}
      <fieldset disabled={posting} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Date" htmlFor={f("date")} error={err("date")}>
            <DatePicker
              id={f("date")}
              label="Date"
              max={TODAY}
              value={date}
              onChange={setDate}
              invalid={!!err("date")}
              describedBy={dby("date")}
            />
          </Field>
        </div>

        {type !== "transfer" ? (
          <>
            <div className="grid grid-cols-2 gap-4">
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
                  includePeople={!!transaction}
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
                placeholder={type === "expense" ? "e.g. Greenleaf Grocers" : "e.g. Northwind Studio – Salary"}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                aria-invalid={!!err("description") || undefined}
                aria-describedby={dby("description")}
              />
            </Field>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4">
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
            <Field label="Description (optional)" htmlFor={f("description")}>
              <Input
                id={f("description")}
                autoComplete="off"
                placeholder="e.g. Move to savings"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
          </>
        )}
      </fieldset>
    </form>
  );
}
