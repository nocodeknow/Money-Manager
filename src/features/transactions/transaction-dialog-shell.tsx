import type { ReactNode } from "react";
import { Modal } from "../../components/ui";

/** Shared frame keeps every transaction mode the same size, including long split entries. */
export function TransactionDialogShell({
  title = "Add transaction",
  children,
  footer,
  onClose,
  busy,
}: {
  title?: string;
  children: ReactNode;
  footer: ReactNode;
  onClose: () => void;
  busy: boolean;
}) {
  return (
    <Modal
      title={title}
      width="max-w-2xl"
      className="h-[min(35.5rem,calc(100dvh-2rem))] sm:h-[min(35.5rem,calc(100dvh-4rem))]"
      scrollBody
      onClose={onClose}
      busy={busy}
      footer={footer}
    >
      {children}
    </Modal>
  );
}
