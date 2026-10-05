import { AccountChip, PersonChip, CategoryChip } from "../../components/ui";
import { selectableCategories } from "../../../shared/categories";
import { categoryPath } from "../../lib/ledger";
import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { Field, Input } from "../../components/ui";
import { DatePicker } from "../../components/ui/date-picker";
import { TODAY, inr } from "../../lib/format";
import { nextId } from "../../state/store-model";
import { useLedgerStore } from "../../store";
import type { Transaction } from "../../types";
import type { InboxReview, ToastFn } from "./dialog-types";
import { parsePaise, splitSchema, type SplitFormValues } from "./split-schema";
import { AllocationSide } from "./split-allocation-side";

const emptyRow = () => ({ ledgerId: "", amount: "" });
export function SplitTransactionForm({
  review,
  transaction,
  onClose,
  toast,
  formId,
  onSavingChange,
}: {
  transaction?: Transaction;
  review?: InboxReview;
  onClose: () => void;
  toast: ToastFn;
  formId: string;
  onSavingChange: (saving: boolean) => void;
}) {
  const { state, addTransaction, updateTransaction, approveInbox } = useLedgerStore();
  const uid = useId();
  const options = useMemo(() => {
    const preservedIds = new Set(transaction?.lines.map((line) => line.ledgerId) ?? []);
    const common = [
      ...state.accounts
        .filter((record) => !record.archived || preservedIds.has(record.id))
        .map((a) => ({
          value: a.id,
          label: a.name,
          group: "Accounts",
          leading: <AccountChip kind={a.kind} account={a} className="size-5" />,
        })),
      ...state.people
        .filter((record) => !record.archived || preservedIds.has(record.id))
        .map((p) => ({
          value: p.id,
          label: p.name,
          group: "People",
          leading: <PersonChip name={p.name} className="size-5 text-[10px]" />,
        })),
    ];
    return {
      from: [
        ...common,
        ...selectableCategories(state.categories, "income", preservedIds).map((c) => ({
          value: c.id,
          label: categoryPath(c.id, state.categories),
          leading: <CategoryChip category={c} className="size-5 rounded" />,
          group: "Income categories",
        })),
      ],
      to: [
        ...common,
        ...selectableCategories(state.categories, "expense", preservedIds).map((c) => ({
          value: c.id,
          label: categoryPath(c.id, state.categories),
          leading: <CategoryChip category={c} className="size-5 rounded" />,
          group: "Expense categories",
        })),
      ],
    };
  }, [state.accounts, state.people, state.categories, transaction]);
  const schema = useMemo(
    () => splitSchema(new Set(options.from.map((o) => o.value)), new Set(options.to.map((o) => o.value))),
    [options],
  );
  const { control, setValue, handleSubmit, formState, setFocus } = useForm<SplitFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      date: transaction?.date ?? review?.item.date ?? TODAY,
      description: transaction?.description ?? "",
      note: transaction?.note ?? "",
      from: transaction
        ? transaction.lines
            .filter((line) => line.credit > 0)
            .map((line) => ({ ledgerId: line.ledgerId, amount: String(line.credit) }))
        : review?.item.direction === "credit"
          ? [emptyRow(), emptyRow()]
          : [
              {
                ledgerId:
                  review?.item.accountId ?? state.accounts.find((record) => !record.archived)?.id ?? "",
                amount: review ? String(review.item.amount) : "",
              },
            ],
      to: transaction
        ? transaction.lines
            .filter((line) => line.debit > 0)
            .map((line) => ({ ledgerId: line.ledgerId, amount: String(line.debit) }))
        : review?.item.direction === "credit"
          ? [{ ledgerId: review.item.accountId, amount: String(review.item.amount) }]
          : [emptyRow(), emptyRow()],
    },
  });
  const fromRows = useFieldArray({ control, name: "from" });
  const toRows = useFieldArray({ control, name: "to" });
  const values = useWatch({ control }) as SplitFormValues;
  const totals = {
    from: values.from.reduce((sum, row) => sum + (parsePaise(row.amount) ?? 0), 0),
    to: values.to.reduce((sum, row) => sum + (parsePaise(row.amount) ?? 0), 0),
  };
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
      async (data) => {
        setPosting(true);
        const input = {
          type: "split" as const,
          date: data.date,
          description: data.description,
          note: data.note,
          lines: [
            ...data.from.map((row) => ({
              ledgerId: row.ledgerId,
              credit: parsePaise(row.amount)! / 100,
              debit: 0,
            })),
            ...data.to.map((row) => ({
              ledgerId: row.ledgerId,
              debit: parsePaise(row.amount)! / 100,
              credit: 0,
            })),
          ],
        };
        if (transaction) await updateTransaction(transaction.id, input);
        else if (review) await approveInbox(review.item.id, input);
        else await addTransaction(input, newId);
        toast(
          `Split ${review ? "approved" : transaction ? "updated" : "added"} · ${data.description} · ${inr(totals.from / 100)}`,
          "success",
        );
        review?.onApproved();
        onClose();
      },
      (errors) => {
        if (errors.description) setFocus("description");
        else document.getElementById(formId)?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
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
  return (
    <form id={formId} onSubmit={submit} noValidate className="space-y-3">
      {saveError && (
        <p role="alert" className="text-sm text-red-11">
          {saveError}
        </p>
      )}
      <fieldset disabled={posting} className="space-y-3">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date" htmlFor={`${uid}-date`} error={formState.errors.date?.message}>
            <DatePicker
              id={`${uid}-date`}
              label="Date"
              value={values.date}
              max={TODAY}
              min={[...state.accounts, ...state.people]
                .filter((ledger) => [...values.from, ...values.to].some((row) => row.ledgerId === ledger.id))
                .map((ledger) => ledger.openedOn)
                .sort()
                .at(-1)}
              onChange={(date) => setValue("date", date)}
            />
          </Field>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <AllocationSide
            side="from"
            uid={uid}
            control={control}
            setValue={setValue}
            errors={formState.errors}
            rows={values.from}
            fields={fromRows.fields}
            append={() => fromRows.append(emptyRow())}
            remove={fromRows.remove}
            options={options.from}
            total={totals.from}
            otherTotal={totals.to}
          />
          <AllocationSide
            side="to"
            uid={uid}
            control={control}
            setValue={setValue}
            errors={formState.errors}
            rows={values.to}
            fields={toRows.fields}
            append={() => toRows.append(emptyRow())}
            remove={toRows.remove}
            options={options.to}
            total={totals.to}
            otherTotal={totals.from}
          />
        </div>
        {formState.errors.root?.message && (
          <p role="alert" className="text-sm text-red-11">
            {formState.errors.root.message}
          </p>
        )}
        <Field
          label="Description"
          htmlFor={`${uid}-description`}
          error={formState.errors.description?.message}
          hint={review ? "Reference only. Add your own description if needed." : "Optional."}
        >
          <Input
            id={`${uid}-description`}
            data-autofocus
            placeholder={review?.item.narrationHint || "e.g. Shared dinner or wallet top-up"}
            {...control.register("description")}
          />
        </Field>
      </fieldset>
    </form>
  );
}
