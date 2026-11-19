import { useState } from "react";
import { Keyboard } from "lucide-react";
import { Button, Modal } from "./ui";
import { useKeyboardShortcut } from "../hooks/use-keyboard-shortcut";

const shortcuts = [
  ["← / →", "Previous / next month in Overview and Reports"],
  ["/", "Focus the current page’s search field"],
  ["N", "New transaction"],
  ["Ctrl / Cmd + Enter", "Save the transaction being edited"],
  ["Ctrl + B", "Collapse or expand the sidebar"],
  ["?", "Show keyboard shortcuts"],
  ["Esc", "Close a menu or dialog"],
];
export function KeyboardShortcuts({ collapsed }: { collapsed: boolean }) {
  const [open, setOpen] = useState(false);
  useKeyboardShortcut("?", () => setOpen(true));
  useKeyboardShortcut("/", () => {
    const fields = document.querySelectorAll<HTMLInputElement>(
      '#main input[type="search"], #main input[aria-label^="Search"]',
    );
    const field = [...fields].find(
      (input) => !input.disabled && !input.closest('[hidden], [inert], [aria-hidden="true"]'),
    );
    if (!field) return false;
    field.focus();
    field.select();
  });
  return (
    <>
      <Button
        variant="ghost"
        icon={Keyboard}
        aria-label="Keyboard shortcuts"
        aria-keyshortcuts="Shift+/"
        title="Keyboard shortcuts (?)"
        onClick={() => setOpen(true)}
        className="mt-2 w-full"
      >
        {!collapsed && <span className="max-lg:hidden">Shortcuts</span>}
      </Button>
      {open && (
        <Modal title="Keyboard shortcuts" onClose={() => setOpen(false)}>
          <dl className="space-y-4">
            {shortcuts.map(([keys, description]) => (
              <div key={keys} className="flex items-center justify-between gap-6">
                <dt className="text-sm text-sand-11">{description}</dt>
                <dd className="shrink-0 rounded border border-sand-5 bg-sand-2 px-2 py-1 font-mono text-xs text-sand-12">
                  {keys}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 text-sm text-sand-11">
            Page shortcuts pause while typing or using a menu or dialog. In Reports, an arrow from All time
            selects the latest month.
          </p>
        </Modal>
      )}
    </>
  );
}
