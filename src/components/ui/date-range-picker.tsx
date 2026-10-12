import * as Popover from "@radix-ui/react-popover";
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { TODAY, fmtDate } from "../../lib/format";
import { Button } from "./button";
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
  const lastDate = max && max < TODAY ? max : TODAY;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ from: "", to: "" });
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft({ from, to });
        setOpen(next);
      }}
    >
      <Popover.Trigger asChild>
        <Button icon={CalendarDays} aria-label="Choose date range">
          {from ? `${fmtDate(from)} – ${to ? fmtDate(to) : "DD-MM-YYYY"}` : "Choose dates"}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={5}
          aria-label="Choose date range"
          className="glass-panel motion-popover z-[55] rounded-md bg-surface p-3 shadow-pop"
        >
          <div className="grid gap-3">
            <Field label="From" htmlFor="range-from">
              <DatePicker
                id="range-from"
                label="From"
                value={draft.from}
                max={draft.to || lastDate}
                onChange={(value) => setDraft((range) => ({ ...range, from: value }))}
              />
            </Field>
            <Field label="To" htmlFor="range-to">
              <DatePicker
                id="range-to"
                label="To"
                value={draft.to}
                min={draft.from || undefined}
                max={lastDate}
                onChange={(value) => setDraft((range) => ({ ...range, to: value }))}
              />
            </Field>
          </div>
          <div className="mt-3 flex justify-between pt-3">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDraft({ from: "", to: "" });
                onChange({ from: "", to: "" });
              }}
            >
              Clear dates
            </Button>
            <Button
              size="sm"
              disabled={!draft.from || !draft.to || draft.from > draft.to}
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
