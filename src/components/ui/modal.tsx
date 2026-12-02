import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useContext, useRef, type ReactNode, type RefObject } from "react";
import { cn } from "../../utils/cn";
import { ModalFocusContext } from "./modal-focus-context";

export function Modal({
  title,
  description,
  onClose,
  children,
  footer,
  width = "max-w-xl",
  initialFocus,
  busy = false,
  scrollBody = false,
  className,
  onOpenAutoFocus,
}: {
  title: ReactNode;
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
  initialFocus?: RefObject<HTMLElement | null>;
  busy?: boolean;
  scrollBody?: boolean;
  className?: string;
  onOpenAutoFocus?: (event: Event) => void;
}) {
  const origin = useContext(ModalFocusContext);
  const ref = useRef<HTMLDivElement>(null);
  const previousFocus = useRef(document.activeElement as HTMLElement | null);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="anim-fade fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-sand-12/35 p-2 backdrop-blur-[2px] sm:items-start sm:p-8">
          <Dialog.Content
            ref={ref}
            aria-busy={busy || undefined}
            onOpenAutoFocus={(event) => {
              onOpenAutoFocus?.(event);
              if (event.defaultPrevented) return;
              const candidates = Array.from(
                ref.current?.querySelectorAll<HTMLElement>(
                  "[data-autofocus],input:not([type=hidden]),select,textarea",
                ) ?? [],
              ).filter(
                (element) =>
                  !element.closest("[hidden],[inert]") &&
                  !element.matches(":disabled,[aria-disabled='true']"),
              );
              const target =
                initialFocus?.current ??
                candidates.find((element) => element.hasAttribute("data-autofocus")) ??
                candidates[0];
              if (target) {
                event.preventDefault();
                target.focus({ preventScroll: true });
              }
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const previous = origin?.current ?? previousFocus.current;
              (previous?.isConnected ? previous : document.getElementById("main"))?.focus({
                preventScroll: true,
              });
            }}
            onEscapeKeyDown={(event) => {
              if (busy) event.preventDefault();
            }}
            onPointerDownOutside={(event) => {
              if (busy) event.preventDefault();
            }}
            {...(!description ? { "aria-describedby": undefined } : {})}
            className={cn(
              "glass-panel anim-pop relative mx-auto my-auto flex w-full flex-col rounded-2xl border border-sand-5 bg-surface shadow-pop outline-none",
              width,
              scrollBody && "max-h-[calc(100dvh-1rem)] overflow-hidden sm:max-h-[calc(100dvh-4rem)]",
              className,
            )}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-sand-5 px-4 py-3.5 sm:gap-4 sm:px-6 sm:py-4">
              <div className="min-w-0">
                <Dialog.Title className="text-base font-semibold tracking-tight text-sand-12 sm:text-lg">
                  {title}
                </Dialog.Title>
                {description && (
                  <Dialog.Description asChild>
                    <div className="mt-0.5 text-[13px] text-sand-11">{description}</div>
                  </Dialog.Description>
                )}
              </div>
              <Dialog.Close
                disabled={busy}
                aria-label="Close dialog"
                className="motion-interactive -mr-1 inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-sand-11 hover:bg-sand-4 hover:text-sand-12 disabled:opacity-55 sm:-mr-2 sm:size-8"
              >
                <X className="size-4" aria-hidden />
              </Dialog.Close>
            </div>
            <div
              data-modal-body
              className={cn(
                "px-4 py-4 sm:px-6 sm:py-5",
                scrollBody && "min-h-0 flex-1 overflow-y-auto scroll-thin",
              )}
            >
              {children}
            </div>
            {footer && (
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 rounded-b-2xl border-t border-sand-5 bg-sand-2 px-4 py-3 sm:px-6 sm:py-3.5">
                {footer}
              </div>
            )}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
