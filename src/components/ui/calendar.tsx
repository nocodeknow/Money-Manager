import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { addDays, fmtDate, monthEnd, monthLabel, parseDate, toISO, todayIST } from "../../lib/format";
import { cn } from "../../utils/cn";
import { Button } from "./button";

const weekdays = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const months = Array.from({ length: 12 }, (_, month) =>
  new Date(2024, month, 1).toLocaleDateString("en-IN", { month: "long" }),
);

export function Calendar({
  value,
  from,
  to,
  min = "0001-01-01",
  max: maxProp,
  onSelect,
}: {
  value?: string;
  from?: string;
  to?: string;
  min?: string;
  max?: string;
  onSelect: (date: string) => void;
}) {
  const today = todayIST();
  const max = maxProp ?? today;
  const initial = [value, from, today].find((date) => date && date >= min && date <= max) || max;
  const [month, setMonth] = useState(initial.slice(0, 7));
  const [focused, setFocused] = useState(initial);
  const [hovered, setHovered] = useState("");
  const grid = useRef<HTMLTableElement>(null);
  const headingId = useId();
  const scrollHintId = useId();
  const wheel = useRef({ delta: 0, lastEvent: 0, lastStep: -Infinity });
  const touchStart = useRef<number | null>(null);
  const start = `${month}-01`;
  const first = addDays(start, -((parseDate(start).getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, index) => addDays(first, index));
  const previewEnd = from && !to && hovered > from ? hovered : to;
  const explicitMinYear = min !== "0001-01-01" ? Number(min.slice(0, 4)) : 1970;
  const valueYear = value ? Number(value.slice(0, 4)) : explicitMinYear;
  const firstYear = Math.min(explicitMinYear, valueYear);
  const lastYear = Number(max.slice(0, 4));
  const selectedFocus =
    days.includes(focused) && focused >= start && focused <= monthEnd(month)
      ? focused
      : start < min
        ? min
        : start;
  const changeMonth = (next: string) => {
    const bounded =
      next < min.slice(0, 7) ? min.slice(0, 7) : next > max.slice(0, 7) ? max.slice(0, 7) : next;
    setMonth(bounded);
  };
  const moveFocus = (date: string) => {
    const next = date < min ? min : date > max ? max : date;
    setFocused(next);
    setMonth(next.slice(0, 7));
    requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLButtonElement>(`[data-date="${next}"]`)?.focus(),
    );
  };
  const adjacentMonth = (offset: number) => {
    const date = parseDate(start);
    date.setMonth(date.getMonth() + offset);
    return toISO(date).slice(0, 7);
  };
  useEffect(() => {
    const element = grid.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      // Leave browser zoom and horizontal page gestures alone.
      if (event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      event.stopPropagation();
      const now = performance.now();
      const gesture = wheel.current;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 280 : 1);
      if (now - gesture.lastEvent > 180 || Math.sign(delta) !== Math.sign(gesture.delta)) gesture.delta = 0;
      gesture.lastEvent = now;
      // Accumulate small trackpad movements and limit momentum-driven month jumps.
      if (now - gesture.lastStep < 220) return;
      gesture.delta += delta;
      if (Math.abs(gesture.delta) < 60) return;
      const date = parseDate(`${month}-01`);
      date.setMonth(date.getMonth() + Math.sign(gesture.delta));
      const nextMonth = toISO(date).slice(0, 7);
      gesture.delta = 0;
      gesture.lastStep = now;
      if (nextMonth < min.slice(0, 7) || nextMonth > max.slice(0, 7)) return;
      const restoreFocus = element.contains(document.activeElement);
      const nextDay = `${nextMonth}-01` < min ? min : `${nextMonth}-01`;
      setMonth(nextMonth);
      setHovered("");
      if (restoreFocus) {
        setFocused(nextDay);
        requestAnimationFrame(() =>
          element.querySelector<HTMLButtonElement>(`[data-date="${nextDay}"]`)?.focus(),
        );
      }
    };
    // React's delegated wheel listener is passive; this listener keeps scrolling inside the picker.
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [month, min, max]);
  return (
    <div className="w-[280px] max-w-full p-3">
      <div className="mb-3 flex items-center justify-between gap-1">
        <Button
          size="icon"
          variant="ghost"
          aria-label="Previous month"
          disabled={month <= min.slice(0, 7)}
          onClick={() => changeMonth(adjacentMonth(-1))}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        <span id={headingId} className="sr-only" aria-live="polite">
          {monthLabel(month)}
        </span>
        <div className="flex items-center gap-1">
          <select
            aria-label="Calendar month"
            value={Number(month.slice(5)) - 1}
            onChange={(event) =>
              changeMonth(`${month.slice(0, 4)}-${String(Number(event.target.value) + 1).padStart(2, "0")}`)
            }
            className="h-8 max-w-[112px] rounded-md bg-surface px-1 text-sm font-semibold text-sand-12 focus-visible:outline-2 focus-visible:outline-teal-9"
          >
            {months.map((name, index) => (
              <option
                key={name}
                value={index}
                disabled={
                  `${month.slice(0, 4)}-${String(index + 1).padStart(2, "0")}` < min.slice(0, 7) ||
                  `${month.slice(0, 4)}-${String(index + 1).padStart(2, "0")}` > max.slice(0, 7)
                }
              >
                {name}
              </option>
            ))}
          </select>
          <select
            aria-label="Calendar year"
            value={Number(month.slice(0, 4))}
            onChange={(event) => changeMonth(`${event.target.value.padStart(4, "0")}-${month.slice(5)}`)}
            className="h-8 rounded-md bg-surface px-1 text-sm font-semibold text-sand-12 focus-visible:outline-2 focus-visible:outline-teal-9"
          >
            {Array.from({ length: lastYear - firstYear + 1 }, (_, index) => lastYear - index).map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </div>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Next month"
          disabled={month >= max.slice(0, 7)}
          onClick={() => changeMonth(adjacentMonth(1))}
        >
          <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>
      <table
        ref={grid}
        role="grid"
        aria-labelledby={headingId}
        aria-describedby={scrollHintId}
        onTouchStart={(event) => {
          touchStart.current = event.touches.length === 1 ? event.touches[0].clientY : null;
        }}
        onTouchCancel={() => {
          touchStart.current = null;
        }}
        onTouchEnd={(event) => {
          const startY = touchStart.current;
          touchStart.current = null;
          if (startY === null || !event.changedTouches.length) return;
          const distance = startY - event.changedTouches[0].clientY;
          if (Math.abs(distance) < 45) return;
          changeMonth(adjacentMonth(distance > 0 ? 1 : -1));
          setHovered("");
        }}
        style={{ touchAction: "pan-x pinch-zoom" }}
        aria-multiselectable={from !== undefined || undefined}
        className="w-full table-fixed border-collapse text-center text-[13px]"
        onMouseLeave={() => setHovered("")}
      >
        <thead>
          <tr>
            {weekdays.map((day) => (
              <th key={day} scope="col" className="h-8 text-[11px] font-medium text-sand-11">
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: 6 }, (_, week) => (
            <tr key={week}>
              {days.slice(week * 7, week * 7 + 7).map((date) => {
                const outside = date.slice(0, 7) !== month;
                const disabled = date < min || date > max;
                const endpoint = date === value || date === from || date === to;
                const inside = !!(from && previewEnd && date > from && date < previewEnd);
                return (
                  <td
                    key={date}
                    role="gridcell"
                    aria-selected={endpoint || !!(from && to && date > from && date < to)}
                    className={cn(
                      "p-0 py-0.5",
                      inside && "bg-teal-3",
                      date === from && previewEnd && "rounded-l-lg bg-teal-3",
                      date === previewEnd && from && "rounded-r-lg bg-teal-3",
                    )}
                  >
                    <button
                      type="button"
                      data-date={date}
                      aria-label={fmtDate(date)}
                      aria-current={date === today ? "date" : undefined}
                      disabled={disabled}
                      tabIndex={date === selectedFocus ? 0 : -1}
                      onFocus={() => {
                        setFocused(date);
                        setHovered(date);
                      }}
                      onMouseEnter={() => setHovered(date)}
                      onClick={() => onSelect(date)}
                      onKeyDown={(event) => {
                        let next: string | undefined;
                        const weekday = (parseDate(date).getDay() + 6) % 7;
                        if (event.key === "ArrowLeft") next = addDays(date, -1);
                        if (event.key === "ArrowRight") next = addDays(date, 1);
                        if (event.key === "ArrowUp") next = addDays(date, -7);
                        if (event.key === "ArrowDown") next = addDays(date, 7);
                        if (event.key === "Home") next = addDays(date, -weekday);
                        if (event.key === "End") next = addDays(date, 6 - weekday);
                        if (event.key === "PageUp" || event.key === "PageDown") {
                          const shifted = parseDate(date);
                          shifted.setDate(1);
                          shifted.setMonth(shifted.getMonth() + (event.key === "PageUp" ? -1 : 1));
                          const key = toISO(shifted).slice(0, 7);
                          next = `${key}-${String(Math.min(Number(date.slice(8)), Number(monthEnd(key).slice(8)))).padStart(2, "0")}`;
                        }
                        if (next) {
                          event.preventDefault();
                          event.stopPropagation();
                          moveFocus(next);
                        }
                      }}
                      className={cn(
                        "motion-interactive relative mx-auto flex size-9 items-center justify-center rounded-lg focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-9 disabled:cursor-not-allowed disabled:opacity-30",
                        endpoint
                          ? "bg-primary font-semibold text-primary-foreground shadow-sm"
                          : "text-sand-12 hover:bg-teal-4",
                        outside && !endpoint && "text-sand-10",
                        date === today && !endpoint && "font-bold text-teal-11 ring-1 ring-inset ring-teal-7",
                      )}
                    >
                      {Number(date.slice(8))}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p id={scrollHintId} className="mt-2 text-center text-[10px] text-sand-11">
        Scroll or swipe to change month
      </p>
      <div className="mt-2 flex items-center justify-between border-t border-sand-5 pt-2">
        <span aria-live="polite" className="text-[11px] text-sand-11">
          {from !== undefined
            ? to
              ? "Range selected"
              : from
                ? "Choose an end date"
                : "Choose a start date"
            : "Choose a date"}
        </span>
        <Button
          size="sm"
          variant="ghost"
          disabled={today < min || today > max}
          onClick={() => moveFocus(today)}
        >
          Today
        </Button>
      </div>
    </div>
  );
}
