import { AccountChip, PersonChip, CategoryChip, Button } from "../../components/ui";
import { selectableCategories } from "../../../shared/categories";
import { categoryPath } from "../../lib/ledger";
import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useMemo, useRef, useState, useImperativeHandle, type Ref, type FormEvent } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { Field, Input, Textarea } from "../../components/ui";
import { DatePicker } from "../../components/ui/date-picker";
import { inr, todayIST } from "../../lib/format";
import { nextId } from "../../state/store-model";
import { useLedgerStore } from "../../store";
import type { Transaction } from "../../types";
import type { InboxReview, ToastFn } from "./dialog-types";
import { parsePaise, splitSchema, type SplitFormValues } from "./split-schema";
import { AllocationSide } from "./split-allocation-side";
import { focusFirstBlank } from "../../components/ui/form-keyboard-context";
import type { TransactionAccountDraftHandle } from "./transaction-account-draft";

const emptyRow = () => ({ ledgerId: "", amount: "" });
export function SplitTransactionForm({
  draftRef,
  review,
  transaction,
  onClose,
  toast,
  formId,
  onSavingChange,
}: {
  draftRef?: Ref<TransactionAccountDraftHandle>;
  transaction?: Transaction;
  review?: InboxReview;
  onClose: () => void;
  toast: ToastFn;
  formId: string;
  onSavingChange: (saving: boolean) => void;
}) {
  const { state, addTransaction, updateTransaction, approveInbox } = useLedgerStore();
  const uid = useId();
  const [preset, setPreset] = useState<"gift" | "expense" | null>(null);
  const [giftWithoutDiscount, setGiftWithoutDiscount] = useState(false);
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
          leading: <PersonChip person={p} className="size-5 text-[10px]" />,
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
    () =>
      splitSchema(
        new Set(options.from.map((o) => o.value)),
        new Set(options.to.map((o) => o.value)),
        giftWithoutDiscount,
      ),
    [options, giftWithoutDiscount],
  );
  const { control, setValue, handleSubmit, formState, setFocus, getValues, clearErrors } =
    useForm<SplitFormValues>({
      resolver: zodResolver(schema),
      defaultValues: {
        date: transaction?.date ?? review?.item.date ?? todayIST(),
        description: transaction?.description ?? review?.item.narrationHint.trim() ?? "",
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
            : [emptyRow()],
      },
    });
  const fromRows = useFieldArray({ control, name: "from" });
  const toRows = useFieldArray({ control, name: "to" });
  const values = useWatch({ control }) as SplitFormValues;
  const accountDraftUsed = useRef(false);
  useImperativeHandle(draftRef, () => {
    const isAccount = (id: string) => [...state.accounts, ...state.people].some((ledger) => ledger.id === id);
    return {
      read: () => {
        accountDraftUsed.current = true;
        return {
          from: getValues("from").find((row) => isAccount(row.ledgerId))?.ledgerId ?? "",
          to: getValues("to").find((row) => isAccount(row.ledgerId))?.ledgerId ?? "",
        };
      },
      write: (draft, type) => {
        if (!accountDraftUsed.current && type === "income" && !draft.from) setValue("from.0.ledgerId", "");
        accountDraftUsed.current = true;
        for (const side of ["from", "to"] as const) {
          if (!draft[side]) continue;
          const rows = getValues(side);
          const index = rows.findIndex((row) => isAccount(row.ledgerId));
          const blankIndex = rows.findIndex((row) => !row.ledgerId);
          if (index >= 0 || blankIndex >= 0)
            setValue(`${side}.${index >= 0 ? index : blankIndex}.ledgerId`, draft[side]);
          else
            (side === "from" ? fromRows : toRows).append(
              { ledgerId: draft[side], amount: "" },
              { shouldFocus: false },
            );
        }
        clearErrors();
      },
    };
  });
  const discountCategory = state.categories.find(
    (category) =>
      category.kind === "income" &&
      category.name === "Gift Card Discount" &&
      options.from.some((option) => option.value === category.id),
  );
  const money = (paise: number) => (paise / 100).toFixed(2);
  const updateGift = (amount: string) => {
    const paid = parsePaise(amount);
    const credit = paid === null ? null : Math.ceil(paid / 10000) * 10000;
    const discount = paid !== null && credit !== null ? credit - paid : null;
    setValue("to.0.amount", credit === null ? "" : money(credit));
    const income = getValues("from.1");
    const noDiscount = discount === 0;
    setGiftWithoutDiscount(noDiscount);
    if (noDiscount) {
      if (getValues("from").length > 1) fromRows.remove(1);
    } else if (getValues("from").length === 1) {
      fromRows.append(
        {
          ledgerId: discountCategory?.id ?? "",
          amount: discount === null ? "" : money(discount),
        },
        { shouldFocus: false },
      );
    } else {
      setValue("from.1.amount", discount === null ? "" : money(discount));
      if (!income?.ledgerId && discountCategory) setValue("from.1.ledgerId", discountCategory.id);
    }
  };
  const updateExpense = (paidAmount: string, ownAmount: string) => {
    const paid = parsePaise(paidAmount);
    const own = parsePaise(ownAmount);
    setValue("to.1.amount", paid !== null && own !== null && own < paid ? money(paid - own) : "");
  };
  const applyPreset = (next: "gift" | "expense") => {
    clearErrors();
    setPreset(next);
    setGiftWithoutDiscount(false);
    const currentSource = getValues("from.0") ?? emptyRow();
    const source = {
      ...currentSource,
      ledgerId: state.accounts.some((account) => account.id === currentSource.ledgerId)
        ? currentSource.ledgerId
        : "",
    };
    fromRows.replace([source]);
    if (next === "gift") {
      toRows.replace([emptyRow()]);
      updateGift(source.amount);
    } else {
      toRows.replace([emptyRow(), emptyRow()]);
    }
    setTimeout(() => focusFirstBlank(document.getElementById(formId)), 0);
  };
  const clearPreset = () => {
    setPreset(null);
    setGiftWithoutDiscount(false);
  };
  const totals = {
    from: values.from.reduce((sum, row) => sum + (parsePaise(row.amount) ?? 0), 0),
    to: values.to.reduce((sum, row) => sum + (parsePaise(row.amount) ?? 0), 0),
  };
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
      async (data) => {
        setPosting(true);
        const splitInput = {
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
        const input = giftWithoutDiscount
          ? {
              type: "transfer" as const,
              date: data.date,
              description: data.description,
              note: data.note,
              accountId: data.from[0].ledgerId,
              toAccountId: data.to[0].ledgerId,
              amount: parsePaise(data.from[0].amount)! / 100,
            }
          : splitInput;
        if (transaction) await updateTransaction(transaction.id, input);
        else if (review) await approveInbox(review.item.id, input);
        else await addTransaction(input, newId);
        toast(
          [
            `${giftWithoutDiscount ? "Transfer" : "Split"} ${review ? "approved" : transaction ? "updated" : "added"}`,
            data.description.trim(),
            inr(totals.from / 100),
          ]
            .filter(Boolean)
            .join(" · "),
          "success",
        );
        review?.onApproved();
        onClose();
      },
      (errors) => {
        if (errors.description) setFocus("description");
        else if (errors.note) setFocus("note");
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
              max={todayIST()}
              min={[...state.accounts, ...state.people]
                .filter((ledger) => [...values.from, ...values.to].some((row) => row.ledgerId === ledger.id))
                .map((ledger) => ledger.openedOn)
                .sort()
                .at(-1)}
              onChange={(date) => setValue("date", date)}
            />
          </Field>
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-sand-12">Prefill split</p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                aria-pressed={preset === "gift"}
                variant={preset === "gift" ? "primary" : "secondary"}
                onClick={() => applyPreset("gift")}
              >
                Gift Card
              </Button>
              <Button
                size="sm"
                aria-pressed={preset === "expense"}
                variant={preset === "expense" ? "primary" : "secondary"}
                onClick={() => applyPreset("expense")}
              >
                Expense Split
              </Button>
            </div>
          </div>
        </div>
        {preset && (
          <p className="text-xs text-sand-11">
            {preset === "gift"
              ? giftWithoutDiscount
                ? "No discount: this entry will be saved as a transfer."
                : "Wallet credit rounds up to the nearest ₹100. The difference is discount income."
              : "The group share is calculated automatically."}
          </p>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <AllocationSide
            side="from"
            uid={uid}
            control={control}
            setValue={setValue}
            errors={formState.errors}
            rows={values.from}
            fields={fromRows.fields}
            append={() => {
              clearPreset();
              fromRows.append(emptyRow());
            }}
            remove={(index) => {
              clearPreset();
              fromRows.remove(index);
            }}
            options={options.from}
            total={totals.from}
            otherTotal={totals.to}
            onAmountChange={(index, amount) => {
              if (index !== 0) return;
              if (preset === "gift") updateGift(amount);
              else if (preset === "expense") updateExpense(amount, getValues("to.0.amount"));
            }}
            readOnlyAmount={(index) => preset === "gift" && index === 1}
            rowLabels={preset === "gift" ? ["Payment", "Gift card discount income"] : undefined}
            filterOptions={
              preset
                ? (index, option) =>
                    preset === "gift" && index === 1
                      ? state.categories.some(
                          (category) => category.id === option.value && category.kind === "income",
                        )
                      : state.accounts.some((account) => account.id === option.value)
                : undefined
            }
          />
          <AllocationSide
            side="to"
            uid={uid}
            control={control}
            setValue={setValue}
            errors={formState.errors}
            rows={values.to}
            fields={toRows.fields}
            append={() => {
              clearPreset();
              toRows.append(emptyRow());
            }}
            remove={(index) => {
              clearPreset();
              toRows.remove(index);
            }}
            options={options.to}
            total={totals.to}
            otherTotal={totals.from}
            onAmountChange={(index, amount) => {
              if (preset === "expense" && index === 0) updateExpense(getValues("from.0.amount"), amount);
            }}
            readOnlyAmount={(index) => preset === "gift" || (preset === "expense" && index === 1)}
            rowLabels={
              preset === "gift"
                ? ["Wallet credit"]
                : preset === "expense"
                  ? ["Your expense", "Group share"]
                  : undefined
            }
            filterOptions={
              preset
                ? (index, option) =>
                    preset === "expense" && index === 0
                      ? state.categories.some(
                          (category) => category.id === option.value && category.kind === "expense",
                        )
                      : [...state.accounts, ...(preset === "expense" ? state.people : [])].some(
                          (ledger) => ledger.id === option.value,
                        )
                : undefined
            }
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
        >
          <Input
            id={`${uid}-description`}
            data-autofocus
            placeholder={review?.item.narrationHint}
            {...control.register("description")}
          />
        </Field>
        <Field label="Notes (optional)" htmlFor={`${uid}-note`} error={formState.errors.note?.message}>
          <Textarea
            id={`${uid}-note`}
            data-keyboard-skip
            rows={2}
            maxLength={4000}
            {...control.register("note")}
          />
        </Field>
      </fieldset>
    </form>
  );
}
