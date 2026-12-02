import * as Popover from "@radix-ui/react-popover";
import { CalendarDays } from "lucide-react";
import { useId, useState } from "react";
import { fmtDate, todayIST } from "../../lib/format";
import { Button } from "./button";
import { Calendar } from "./calendar";
import { DatePicker } from "./date-picker";
import { Field } from "./controls";

export function DateRangePicker({
  from,
  to,
  onChange,
  max,
}: {
  from: string;
  to: string;
  onChange: (range: { from: string; to: string }) => void;
  max?: string;
}) {
  const today = todayIST();
  const lastDate = max && max < today ? max : today;
  const id = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ from: "", to: "" });
  const [revision, setRevision] = useState(0);
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDraft({ from, to });
          setRevision((value) => value + 1);
        }
        setOpen(next);
      }}
    >
      <Popover.Trigger asChild>
        <Button icon={CalendarDays} aria-label="Choose date range">
          {from || to
            ? `${from ? fmtDate(from) : "DD-MM-YYYY"} – ${to ? fmtDate(to) : "DD-MM-YYYY"}`
            : "Choose dates"}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          aria-label="Choose date range"
          className="glass-panel motion-popover z-[55] w-[304px] max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-24px)] overflow-auto rounded-xl border border-sand-6 bg-surface shadow-pop"
        >
          <div className="border-b border-sand-5 p-3">
            <p className="mb-3 text-sm font-semibold text-sand-12">Choose date range</p>
            <div className="grid grid-cols-2 gap-2">
              <Field label="From" htmlFor={`${id}-from`}>
                <DatePicker
                  id={`${id}-from`}
                  label="From"
                  value={draft.from}
                  max={draft.to || lastDate}
                  onChange={(value) => {
                    setDraft((range) => ({ ...range, from: value }));
                    setRevision((current) => current + 1);
                  }}
                />
              </Field>
              <Field label="To" htmlFor={`${id}-to`}>
                <DatePicker
                  id={`${id}-to`}
                  label="To"
                  value={draft.to}
                  min={draft.from || undefined}
                  max={lastDate}
                  onChange={(value) => {
                    setDraft((range) => ({ ...range, to: value }));
                    setRevision((current) => current + 1);
                  }}
                />
              </Field>
            </div>
          </div>
          <div className="flex justify-center">
            <Calendar
              key={revision}
              from={draft.from}
              to={draft.to}
              max={lastDate}
              onSelect={(date) => {
                setDraft((range) =>
                  !range.from || range.to || date < range.from
                    ? { from: date, to: "" }
                    : { from: range.from, to: date },
                );
              }}
            />
          </div>
          <div className="flex justify-between border-t border-sand-5 p-3">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDraft({ from: "", to: "" });
                onChange({ from: "", to: "" });
                setOpen(false);
              }}
            >
              Clear dates
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!draft.from || !draft.to || draft.from > draft.to || draft.to > lastDate}
              onClick={() => {
                onChange(draft);
                setOpen(false);
              }}
            >
              Apply
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
