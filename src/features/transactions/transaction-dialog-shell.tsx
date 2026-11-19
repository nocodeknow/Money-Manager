import { useEffect, useRef, type ReactNode } from "react";
import { Modal } from "../../components/ui";
import { FormKeyboardProvider } from "../../components/ui/form-keyboard";
import { focusFirstBlank } from "../../components/ui/form-keyboard-context";

/** Shared frame keeps every transaction mode the same size, including long split entries. */
export function TransactionDialogShell({
  title = "Add transaction",
  children,
  footer,
  onClose,
  busy,
  focusKey,
}: {
  title?: string;
  children: ReactNode;
  footer: ReactNode;
  onClose: () => void;
  busy: boolean;
  focusKey?: string;
}) {
  const scope = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => focusFirstBlank(scope.current), 0);
    return () => clearTimeout(timer);
  }, [focusKey]);
  return (
    <FormKeyboardProvider scope={scope}>
      <div
        onKeyDownCapture={(event) => {
          if (
            event.key === "Enter" &&
            (event.ctrlKey || event.metaKey) &&
            !event.altKey &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
            event.stopPropagation();
            if (!busy && !event.repeat) {
              const form = Array.from(scope.current?.querySelectorAll<HTMLFormElement>("form") ?? []).find(
                (candidate) => !candidate.closest("[hidden]"),
              );
              form?.requestSubmit();
            }
          }
        }}
      >
        <Modal
          title={title}
          width="max-w-2xl"
          className="h-[min(35.5rem,calc(100dvh-2rem))] sm:h-[min(35.5rem,calc(100dvh-4rem))]"
          scrollBody
          onClose={onClose}
          busy={busy}
          footer={footer}
          onOpenAutoFocus={(event) => {
            if (scope.current) {
              focusFirstBlank(scope.current);
              if (scope.current.contains(document.activeElement)) event.preventDefault();
            }
          }}
        >
          <div ref={scope}>{children}</div>
        </Modal>
      </div>
    </FormKeyboardProvider>
  );
}
