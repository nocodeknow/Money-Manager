import type { AccountKind } from "../types";
import { accountKindLabel } from "./ui/badges";
import { Field, Input } from "./ui/controls";
import { DatePicker } from "./ui/date-picker";
import { Select } from "./ui/select";

/** Shared identity fields for quick creation and the full ledger editor. */
export function LedgerIdentityFields({
  id,
  name,
  onNameChange,
  account,
  error,
  placeholder,
}: {
  id: string;
  name: string;
  onNameChange: (value: string) => void;
  account?: { kind: AccountKind; onKindChange: (value: AccountKind) => void };
  error?: string;
  placeholder?: string;
}) {
  return (
    <>
      <Field label="Name" htmlFor={`${id}-name`} error={error}>
        <Input
          id={`${id}-name`}
          data-autofocus
          autoComplete="off"
          maxLength={120}
          value={name}
          placeholder={placeholder}
          onChange={(event) => onNameChange(event.target.value)}
        />
      </Field>
      {account && (
        <Field label="Account type" htmlFor={`${id}-kind`}>
          <Select
            id={`${id}-kind`}
            value={account.kind}
            onValueChange={(value) => account.onKindChange(value as AccountKind)}
          >
            {(Object.keys(accountKindLabel) as AccountKind[]).map((kind) => (
              <option key={kind} value={kind}>
                {accountKindLabel[kind]}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </>
  );
}

/** A single balance field expands into a responsive pair in the full editor. */
export function OpeningBalanceFields({
  id,
  value,
  onChange,
  error,
  date,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  date?: { value: string; onChange: (value: string) => void };
}) {
  return (
    <div className={date ? "grid gap-4 sm:grid-cols-2" : undefined}>
      <Field label="Opening balance (₹)" htmlFor={`${id}-opening`} error={error}>
        <Input
          id={`${id}-opening`}
          inputMode="decimal"
          className="tabular-nums"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </Field>
      {date && (
        <Field label="Opening date" htmlFor={`${id}-date`}>
          <DatePicker id={`${id}-date`} label="Opening date" value={date.value} onChange={date.onChange} />
        </Field>
      )}
    </div>
  );
}
