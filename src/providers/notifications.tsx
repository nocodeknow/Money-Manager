import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ToastFn, ToastTone } from "../features/transactions/dialog-types";
import { cn } from "../utils/cn";
interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}
const NotificationContext = createContext<ToastFn | null>(null);
export function NotificationProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counter = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const active = timers.current;
    return () => {
      active.forEach(clearTimeout);
      active.clear();
    };
  }, []);
  const toast = useCallback<ToastFn>((message, tone = "success") => {
    const id = ++counter.current;
    setToasts((items) => [...items.slice(-2), { id, message, tone }]);
    const timer = setTimeout(() => {
      setToasts((items) => items.filter((item) => item.id !== id));
      timers.current.delete(timer);
    }, 5000);
    timers.current.add(timer);
  }, []);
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
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}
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
