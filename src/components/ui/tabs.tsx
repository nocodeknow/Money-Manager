import { useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { cn } from "../../utils/cn";

export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
  label,
  idPrefix,
}: {
  value: T;
  onChange: (v: T) => void;
  tabs: { value: T; label: string }[];
  label: string;
  idPrefix: string;
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onKey = (e: ReactKeyboardEvent) => {
    const i = tabs.findIndex((t) => t.value === value);
    let n = -1;
    if (e.key === "ArrowRight") n = (i + 1) % tabs.length;
    if (e.key === "ArrowLeft") n = (i - 1 + tabs.length) % tabs.length;
    if (e.key === "Home") n = 0;
    if (e.key === "End") n = tabs.length - 1;
    if (n >= 0) {
      e.preventDefault();
      onChange(tabs[n].value);
      refs.current[tabs[n].value]?.focus();
    }
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKey}
      className="flex max-w-full gap-1 overflow-x-auto border-b border-sand-6 scroll-thin"
    >
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            type="button"
            key={t.value}
            ref={(el) => {
              refs.current[t.value] = el;
            }}
            role="tab"
            id={`${idPrefix}-tab-${t.value}`}
            aria-selected={active}
            aria-controls={`${idPrefix}-panel`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.value)}
            className={cn(
              "relative -mb-px h-10 shrink-0 whitespace-nowrap rounded-t-md px-4 text-sm font-medium motion-interactive",
              active
                ? "border-b-2 border-teal-11 text-teal-12"
                : "border-b-2 border-transparent text-sand-11 hover:text-sand-12",
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
