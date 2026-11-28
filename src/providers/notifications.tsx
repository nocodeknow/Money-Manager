import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ToastAction, ToastFn, ToastTone } from "../features/transactions/dialog-types";
import { canUseAppShortcut } from "../hooks/use-keyboard-shortcut";
import { cn } from "../utils/cn";
interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
}
const NotificationContext = createContext<ToastFn | null>(null);
export function NotificationProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counter = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const active = timers.current;
    return () => {
      active.forEach(clearTimeout);
      active.clear();
    };
  }, []);
  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((items) => items.filter((item) => item.id !== id));
  }, []);
  const latestActionToast = [...toasts].reverse().find((item) => item.action);
  useEffect(() => {
    if (!latestActionToast?.action) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.shiftKey ||
        event.altKey ||
        event.key.toLowerCase() !== "z" ||
        !canUseAppShortcut(event, { allowModifiers: true })
      ) {
        return;
      }
      event.preventDefault();
      dismiss(latestActionToast.id);
      void latestActionToast.action!.onClick();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [latestActionToast, dismiss]);
  const toast = useCallback<ToastFn>(
    (message, tone = "success", options) => {
      const id = ++counter.current;
      setToasts((items) => [...items.slice(-2), { id, message, tone, action: options?.action }]);
      const timer = setTimeout(() => {
        timers.current.delete(id);
        setToasts((items) => items.filter((item) => item.id !== id));
      }, 5000);
      timers.current.set(id, timer);
    },
    [],
  );
  return (
    <NotificationContext.Provider value={toast}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-0 bottom-0 left-0 z-[60] flex flex-col items-center gap-2 p-5"
      >
        {toasts.map((t) => {
          const Icon = t.tone === "success" ? CheckCircle2 : t.tone === "error" ? AlertCircle : Info;
          return (
            <div
              key={t.id}
              className={cn(
                "glass-panel anim-slide pointer-events-auto flex max-w-xl items-start gap-3 rounded-xl border bg-surface py-3 pr-2 pl-4 text-sm shadow-pop",
                t.tone === "success"
                  ? "border-jade-7"
                  : t.tone === "error"
                    ? "border-red-7"
                    : "border-sand-7",
              )}
            >
              <Icon
                className={cn(
                  "mt-0.5 size-4 shrink-0",
                  t.tone === "success" ? "text-jade-11" : t.tone === "error" ? "text-red-11" : "text-sand-11",
                )}
                aria-hidden
              />
              <p className="text-sand-12">{t.message}</p>
              {t.action && (
                <button
                  type="button"
                  onClick={() => {
                    dismiss(t.id);
                    void t.action?.onClick();
                  }}
                  className="motion-interactive -my-0.5 shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-teal-11 hover:bg-sand-4 focus-visible:outline-2 focus-visible:outline-teal-9"
                >
                  {t.action.label}
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismiss(t.id)}
                className="motion-interactive inline-flex size-6 shrink-0 items-center justify-center rounded-md text-sand-11 hover:bg-sand-4"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
    </NotificationContext.Provider>
  );
}
export function useNotifications() {
  const value = useContext(NotificationContext);
  if (!value) throw new Error("NotificationProvider is missing");
  return value;
}
