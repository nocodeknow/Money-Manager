import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Keyboard } from "lucide-react";
import { AccountSelect } from "./shared";
import { Button, Modal } from "./ui";
import { useKeyboardShortcut } from "../hooks/use-keyboard-shortcut";
import { useNavigation } from "../navigation";
import { useLedgerStore } from "../store";

const shortcuts = [
  ["← / →", "Previous / next month in Overview and Reports"],
  ["/", "Focus the current page’s search field"],
  ["N", "New transaction"],
  ["Ctrl / Cmd + Enter", "Save the transaction being edited"],
  ["Ctrl + B", "Collapse or expand the sidebar"],
  ["Ctrl + K", "Find and open a ledger"],
  ["?", "Show keyboard shortcuts"],
  ["Esc", "Close a menu or dialog"],
];
const ShortcutsContext = createContext<(() => void) | null>(null);

export function KeyboardShortcutsButton() {
  const open = useContext(ShortcutsContext);
  if (!open) return null;
  return (
    <Button
      variant="secondary"
      icon={Keyboard}
      aria-keyshortcuts="Shift+/"
      title="Keyboard shortcuts (?)"
      onClick={open}
    >
      Keyboard shortcuts
    </Button>
  );
}

export function KeyboardShortcuts({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [ledgerSearchOpen, setLedgerSearchOpen] = useState(false);
  const { navigate } = useNavigation();
  useEffect(() => {
    const openLedgerSearch = (event: KeyboardEvent) => {
      if (
        !event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== "k" ||
        event.defaultPrevented ||
        event.isComposing
      )
        return;
      event.preventDefault();
      if (
        !event.repeat &&
        !document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')
      ) {
        setLedgerSearchOpen(true);
      }
    };
    window.addEventListener("keydown", openLedgerSearch);
    return () => window.removeEventListener("keydown", openLedgerSearch);
  }, []);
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
      <ShortcutsContext.Provider value={() => setOpen(true)}>{children}</ShortcutsContext.Provider>
      {ledgerSearchOpen && (
        <LedgerSearch
          onClose={() => setLedgerSearchOpen(false)}
          onSelect={(ledgerId) => {
            setLedgerSearchOpen(false);
            navigate("ledger", { ledgerId });
          }}
        />
      )}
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
            Page shortcuts pause in menus and dialogs. Ctrl + K also works while typing in a page field. In
            Reports, an arrow from All time selects the latest month.
          </p>
        </Modal>
      )}
    </>
  );
}

function LedgerSearch({ onClose, onSelect }: { onClose: () => void; onSelect: (ledgerId: string) => void }) {
  const {
    state: { accounts, people },
  } = useLedgerStore();
  return (
    <Modal title="Find a ledger" onClose={onClose}>
      <AccountSelect
        id="quick-ledger-search"
        label="Ledgers"
        accounts={accounts}
        people={people}
        includePeople
        inline
        value=""
        onChange={onSelect}
      />
    </Modal>
  );
}
