import { useEffect, useRef } from "react";

/** Page shortcuts yield to text entry, composite controls, overlays and handled keys. */
export function canUseAppShortcut(event: KeyboardEvent, options: { allowModifiers?: boolean } = {}) {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    (!options.allowModifiers && (event.ctrlKey || event.metaKey || event.altKey))
  )
    return false;
  const target = event.target instanceof Element ? event.target : document.activeElement;
  if (
    target?.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [aria-haspopup], audio, video',
    )
  )
    return false;
  if (
    event.key.startsWith("Arrow") &&
    target?.closest('[role="tab"], [role="slider"], [role="spinbutton"], [role="radio"], [role="radiogroup"]')
  )
    return false;
  return !document.querySelector('[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]');
}
export function useKeyboardShortcut(key: string, action: () => boolean | void) {
  const actionRef = useRef(action);
  useEffect(() => {
    actionRef.current = action;
  }, [action]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== key || (event.shiftKey && key !== "?") || !canUseAppShortcut(event)) return;
      if (actionRef.current() !== false) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [key]);
}

export function useMonthShortcuts(months: string[], selected: string, onChange: (month: string) => void) {
  const move = (direction: number) => {
    const index = months.indexOf(selected);
    const next = index < 0 ? months.length - 1 : index + direction;
    if (next < 0 || next >= months.length) return false;
    onChange(months[next]);
  };
  useKeyboardShortcut("ArrowLeft", () => move(-1));
  useKeyboardShortcut("ArrowRight", () => move(1));
}
