import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, Search } from "lucide-react";
import { useId, useImperativeHandle, useMemo, useRef, useState, type Ref, type ReactNode } from "react";
import { cn } from "../../utils/cn";
import { inputCls } from "./controls";
import { useField } from "./field-context";
import { useFormKeyboard } from "./form-keyboard-context";
export interface ComboboxOption {
  value: string;
  label: string;
  group?: string;
  disabled?: boolean;
  leading?: ReactNode;
}
export function Combobox({
  id,
  label,
  options,
  value,
  onChange,
  placeholder = "Select…",
  invalid,
  describedBy,
  triggerRef,
  clearable = true,
  disabled,
  className,
}: {
  id?: string;
  label: string;
  options: ComboboxOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  triggerRef?: Ref<HTMLButtonElement>;
  clearable?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const field = useField();
  const uid = useId();
  const listId = `${uid}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  useImperativeHandle(triggerRef, () => buttonRef.current!, []);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const tabTarget = useRef<HTMLElement | null>(null);
  const advance = useFormKeyboard();
  const selectedWithEnter = useRef(false);
  const selected = options.find((option) => option.value === value);
  const filtered = useMemo(
    () =>
      options.filter((option) =>
        `${option.group ?? ""} ${option.label}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [options, query],
  );
  const index =
    filtered[active] && !filtered[active].disabled
      ? active
      : filtered.findIndex((option) => !option.disabled);
  const openOptions = (text = "", last = false) => {
    setQuery(text);
    const enabled = options.flatMap((option, i) => (option.disabled ? [] : [i]));
    const selectedIndex = options.findIndex((option) => option.value === value && !option.disabled);
    setActive(text ? 0 : selectedIndex >= 0 ? selectedIndex : ((last ? enabled.at(-1) : enabled[0]) ?? 0));
    setOpen(true);
  };
  const choose = (value: string) => {
    if (options.find((option) => option.value === value)?.disabled) return;
    onChange(value);
    setOpen(false);
  };
  return (
    <Popover.Root
      open={open}
      onOpenChange={(value) => {
        if (value) openOptions();
        else setOpen(false);
      }}
    >
      <Popover.Trigger asChild>
        <button
          id={id ?? field?.id}
          ref={buttonRef}
          type="button"
          disabled={disabled}
          aria-label={label}
          data-field-value={value}
          aria-invalid={(invalid ?? field?.invalid) || undefined}
          aria-describedby={describedBy ?? field?.describedBy}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              openOptions("", event.key === "ArrowUp");
            } else if (
              event.key.length === 1 &&
              event.key !== " " &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.altKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              openOptions(event.key);
            }
          }}
          className={cn(inputCls, "flex items-center justify-between gap-2 text-left", className)}
        >
          <span className={cn("flex min-w-0 items-center gap-2", !selected && "text-sand-10")}>
            {selected?.leading}
            <span className="truncate">{selected?.label ?? placeholder}</span>
          </span>
          <ChevronDown className="motion-chevron size-4 shrink-0 text-sand-10" aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          data-combobox-popup
          aria-label={`${label} options`}
          align="start"
          sideOffset={5}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            searchRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            if (selectedWithEnter.current && advance && buttonRef.current) {
              event.preventDefault();
              buttonRef.current.focus();
              advance(buttonRef.current);
              selectedWithEnter.current = false;
            } else if (tabTarget.current) {
              event.preventDefault();
              tabTarget.current.focus();
              tabTarget.current = null;
            }
          }}
          className="glass-panel motion-popover z-[55] w-[var(--radix-popover-trigger-width)] min-w-64 max-w-[calc(100vw-24px)] rounded-xl border border-sand-6 bg-surface p-1 shadow-pop"
        >
          <div className="relative border-b border-sand-5 p-2">
            <Search className="absolute top-1/2 left-4 size-4 -translate-y-1/2 text-sand-10" aria-hidden />
            <input
              ref={searchRef}
              role="combobox"
              aria-label={`Search ${label.toLowerCase()}`}
              aria-expanded="true"
              aria-autocomplete="list"
              aria-controls={listId}
              aria-activedescendant={index >= 0 ? `${uid}-option-${index}` : undefined}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              placeholder="Search…"
              className={cn(inputCls, "pl-8")}
              onKeyDown={(event) => {
                if (event.key === "Tab") {
                  const trigger = buttonRef.current;
                  const scope = trigger?.closest('[role="dialog"]') ?? document.body;
                  const controls = Array.from(
                    scope.querySelectorAll<HTMLElement>("button,input,textarea,select,a[href],[tabindex]"),
                  ).filter(
                    (element) =>
                      element.tabIndex >= 0 &&
                      !element.matches(":disabled") &&
                      !element.closest('[hidden],[inert],[aria-hidden="true"]') &&
                      !element.closest("[data-combobox-popup]") &&
                      !(element instanceof HTMLInputElement && element.type === "radio" && !element.checked),
                  );
                  const position = controls.indexOf(trigger!);
                  tabTarget.current =
                    controls[position + (event.shiftKey ? -1 : 1)] ??
                    (scope === document.body ? null : event.shiftKey ? controls.at(-1) : controls[0]) ??
                    null;
                  if (tabTarget.current) event.preventDefault();
                  setOpen(false);
                }
                if (event.key === "Home" || event.key === "End") {
                  event.preventDefault();
                  const enabled = filtered.flatMap((option, i) => (option.disabled ? [] : [i]));
                  const next = (event.key === "Home" ? enabled[0] : enabled.at(-1)) ?? 0;
                  setActive(next);
                  document.getElementById(`${uid}-option-${next}`)?.scrollIntoView({ block: "nearest" });
                }
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const enabled = filtered.flatMap((option, i) => (option.disabled ? [] : [i]));
                  const position = enabled.indexOf(index);
                  const next = enabled.length
                    ? enabled[
                        (position + (event.key === "ArrowDown" ? 1 : -1) + enabled.length) % enabled.length
                      ]
                    : 0;
                  setActive(next);
                  document.getElementById(`${uid}-option-${next}`)?.scrollIntoView({ block: "nearest" });
                }
                if (event.key === "Enter") {
                  event.preventDefault();
                  // Enter confirms an IME candidate before it selects an option.
                  // Safari can clear isComposing before this keydown arrives.
                  if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                  if (filtered[index] && !filtered[index].disabled) {
                    selectedWithEnter.current = !!advance;
                    choose(filtered[index].value);
                  }
                }
              }}
            />
          </div>
          <div id={listId} role="listbox" aria-label={label} className="max-h-64 overflow-y-auto p-1">
            {filtered.map((option, i) => (
              <div key={option.value}>
                {option.group && option.group !== filtered[i - 1]?.group && (
                  <div className="px-2 pt-3 pb-1 text-xs font-medium text-sand-11">{option.group}</div>
                )}
                <button
                  id={`${uid}-option-${i}`}
                  role="option"
                  aria-selected={value === option.value}
                  type="button"
                  disabled={option.disabled}
                  tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => setActive(i)}
                  onClick={() => choose(option.value)}
                  className={cn(
                    "motion-interactive flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm text-sand-12",
                    index === i && !option.disabled && "bg-teal-3",
                    "disabled:cursor-not-allowed disabled:opacity-50",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {option.leading}
                    <span className="truncate">{option.label}</span>
                  </span>
                  {value === option.value && <Check className="size-4 shrink-0 text-teal-11" aria-hidden />}
                </button>
              </div>
            ))}
            {!filtered.length && (
              <p role="status" className="px-2 py-5 text-center text-sm text-sand-11">
                No matches found.
              </p>
            )}
          </div>
          {clearable && value && (
            <button
              type="button"
              className="motion-interactive w-full border-t border-sand-5 px-3 py-2 text-left text-xs text-sand-11 hover:bg-sand-3 hover:text-sand-12"
              onClick={() => choose("")}
            >
              Clear selection
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
