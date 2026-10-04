import { useState } from "react";
import { TODAY } from "../../lib/format";
import { Input } from "./controls";
export function DatePicker({
  id,
  label,
  value,
  onChange,
  min,
  max,
  invalid,
  describedBy,
  className,
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}) {
  const lastDate = max && max < TODAY ? max : TODAY;
  const [draft, setDraft] = useState<{ source: string; value: string } | null>(null);
  const date = draft?.source === value ? draft.value : value;
  const inputInvalid = !!date && (!!(min && date < min) || date > lastDate);
  return (
    <Input
      id={id}
      type="date"
      aria-label={label}
      value={date}
      min={min}
      max={lastDate}
      onChange={(event) => {
        const next = event.target.value;
        const nextValue = next && (!min || next >= min) && next <= lastDate ? next : "";
        setDraft({ source: nextValue, value: next });
        onChange(nextValue);
      }}
      aria-invalid={invalid || inputInvalid || undefined}
      aria-describedby={describedBy}
      className={className}
    />
  );
}
