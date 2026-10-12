import { Plus, Trash2 } from "lucide-react";
import type { Control, FieldErrors, UseFormSetValue } from "react-hook-form";
import { Button, Field, Input } from "../../components/ui";
import { Combobox, type ComboboxOption } from "../../components/ui/combobox";
import { inr } from "../../lib/format";
import { parsePaise, type SplitFormValues } from "./split-schema";

export function AllocationSide({
  side,
  uid,
  control,
  setValue,
  errors,
  rows,
  fields,
  append,
  remove,
  options,
  total,
  otherTotal,
  onAmountChange,
  readOnlyAmount,
  rowLabels,
  filterOptions,
}: {
  side: "from" | "to";
  uid: string;
  control: Control<SplitFormValues>;
  setValue: UseFormSetValue<SplitFormValues>;
  errors: FieldErrors<SplitFormValues>;
  rows: SplitFormValues["from"];
  fields: { id: string }[];
  append: () => void;
  remove: (index: number) => void;
  options: ComboboxOption[];
  total: number;
  otherTotal: number;
  onAmountChange?: (index: number, amount: string) => void;
  readOnlyAmount?: (index: number) => boolean;
  rowLabels?: string[];
  filterOptions?: (index: number, option: ComboboxOption) => boolean;
}) {
  const title = side === "from" ? "From" : "To";
  return (
    <section aria-label={`${title} allocations`} className="min-w-0">
      <h3 className="mb-1.5 text-sm font-semibold text-sand-12">{title}</h3>
      <div className="space-y-2">
        {fields.map((field, index) => {
          const error = errors[side]?.[index];
          // Field-array rows can render before useWatch publishes the new row.
          const allocation = rows[index] ?? { ledgerId: "", amount: "" };
          const remainder = otherTotal - (total - (parsePaise(allocation.amount) ?? 0));
          return (
            <div key={field.id} className="space-y-2">
              {rowLabels?.[index] && <p className="text-xs text-sand-11">{rowLabels[index]}</p>}
              <div className="grid grid-cols-[minmax(0,1fr)_6rem_2rem] items-start gap-2">
                <Field
                  hideLabel
                  label={`${title} ${index + 1}`}
                  className="min-w-0"
                  htmlFor={`${uid}-${side}-${index}`}
                  error={error?.ledgerId?.message}
                >
                  <Combobox
                    id={`${uid}-${side}-${index}`}
                    label={`${title} ${index + 1}`}
                    options={
                      filterOptions ? options.filter((option) => filterOptions(index, option)) : options
                    }
                    value={allocation.ledgerId}
                    onChange={(value) =>
                      setValue(`${side}.${index}.ledgerId`, value, { shouldValidate: !!errors[side] })
                    }
                    placeholder="Choose account, person or category…"
                  />
                </Field>

                <Field
                  hideLabel
                  label="Amount (INR)"
                  htmlFor={`${uid}-${side}-${index}-amount`}
                  error={error?.amount?.message}
                >
                  <Input
                    id={`${uid}-${side}-${index}-amount`}
                    aria-label={`${title} ${index + 1} amount (INR)`}
                    inputMode="decimal"
                    placeholder="0.00"
                    className="tabular-nums"
                    {...control.register(`${side}.${index}.amount`)}
                    readOnly={readOnlyAmount?.(index)}
                    onChange={(event) => {
                      setValue(`${side}.${index}.amount`, event.target.value, { shouldDirty: true });
                      onAmountChange?.(index, event.target.value);
                    }}
                  />
                </Field>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-0.5 px-1"
                  icon={Trash2}
                  aria-label={`Remove ${title.toLowerCase()} ${index + 1}`}
                  disabled={fields.length === 1}
                  onClick={() => remove(index)}
                />
              </div>
              {!readOnlyAmount?.(index) && remainder > 0 && remainder !== parsePaise(allocation.amount) && (
                <button
                  type="button"
                  onClick={() => {
                    setValue(`${side}.${index}.amount`, (remainder / 100).toFixed(2), {
                      shouldValidate: true,
                    });
                    onAmountChange?.(index, (remainder / 100).toFixed(2));
                  }}
                  className="text-xs font-medium text-teal-11 hover:underline"
                >
                  Use remaining {inr(remainder / 100)}
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-sand-5 pt-3">
        <Button size="sm" variant="ghost" icon={Plus} onClick={append}>
          Add {side === "from" ? "source" : "allocation"}
        </Button>
        <span className="text-sm font-semibold text-sand-12 tabular-nums">{inr(total / 100)}</span>
      </div>
    </section>
  );
}
