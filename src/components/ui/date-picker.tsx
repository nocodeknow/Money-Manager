import * as Popover from "@radix-ui/react-popover";
import { CalendarDays } from "lucide-react";
import { useId, useRef, useState } from "react";
import { dateFromDisplay, fmtDate, parseDate, toISO, todayIST } from "../../lib/format";
import { cn } from "../../utils/cn";
import { Calendar } from "./calendar";
import { Input } from "./controls";
import { useField } from "./field-context";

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
  disabled,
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
  disabled?: boolean;
}) {
  const field = useField();
  const errorId = useId();
  const content = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const today = todayIST();
  const lastDate = max && max < today ? max : today;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ source: string; value: string; validated: boolean } | null>(null);
  const date = draft?.source === value ? draft.value : value ? fmtDate(value) : "";
  const parsed = dateFromDisplay(date);
  const inputInvalid = !!date && (!parsed || !!(min && parsed < min) || parsed > lastDate);
  const localInvalid = draft?.source === value && draft.validated && inputInvalid;
  const error =
    localInvalid && !invalid && !field?.invalid
      ? !parsed
        ? "Enter a valid date in DD-MM-YYYY format."
        : min && parsed < min
          ? `Enter a date on or after ${fmtDate(min)}.`
          : `Enter a date on or before ${fmtDate(lastDate)}.`
      : undefined;
  const description =
    [describedBy ?? field?.describedBy, error ? errorId : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <div className={cn("relative", className)}>
          <Input
            ref={input}
            id={id ?? field?.id}
            type="text"
            inputMode="numeric"
            placeholder="DD-MM-YYYY"
            aria-label={label}
            value={date}
            disabled={disabled}
            onChange={(event) => {
              const text = event.target.value;
              // Accept ISO dates on paste as well as the app's displayed date format.
              const iso =
                /^\d{4}-\d{2}-\d{2}$/.test(text) && toISO(parseDate(text)) === text
                  ? text
                  : dateFromDisplay(text);
              const nextValue = iso && (!min || iso >= min) && iso <= lastDate ? iso : "";
              setDraft({
                source: nextValue,
                value: iso ? fmtDate(iso) : text,
                validated: nextValue || !text ? false : (draft?.validated ?? false),
              });
              onChange(nextValue);
            }}
            onBlur={() => {
              setDraft((current) => (current?.source === value ? { ...current, validated: true } : current));
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                event.stopPropagation();
                setOpen(true);
              }
            }}
            aria-invalid={invalid || field?.invalid || localInvalid || undefined}
            aria-describedby={description}
            className="pr-10 tabular-nums"
          />
          <Popover.Trigger asChild>
            <button
              type="button"
              disabled={disabled}
              aria-label={`Open ${label.toLowerCase()} calendar`}
              className="motion-interactive absolute inset-y-1 right-1 flex w-8 items-center justify-center rounded-md text-sand-11 hover:bg-sand-4 hover:text-teal-11 focus-visible:outline-2 focus-visible:outline-teal-9 disabled:opacity-40"
            >
              <CalendarDays className="size-4" aria-hidden />
            </button>
          </Popover.Trigger>
        </div>
      </Popover.Anchor>
      {error && (
        <p id={errorId} className="mt-1.5 text-xs font-medium text-red-11">
          {error}
        </p>
      )}
      <Popover.Portal>
        <Popover.Content
          ref={content}
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          aria-label={`${label} calendar`}
          className="glass-panel motion-popover z-[55] max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-24px)] overflow-auto rounded-xl border border-sand-6 bg-surface shadow-pop"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            input.current?.focus();
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            requestAnimationFrame(() =>
              content.current?.querySelector<HTMLButtonElement>('button[data-date][tabindex="0"]')?.focus(),
            );
          }}
        >
          <div>
            <Calendar
              value={value}
              min={min}
              max={lastDate}
              onSelect={(next) => {
                setDraft(null);
                onChange(next);
                setOpen(false);
              }}
            />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
