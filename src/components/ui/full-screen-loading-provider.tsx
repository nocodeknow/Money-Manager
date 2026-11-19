import { useCallback, useState, type ReactNode } from "react";
import { FullScreenLoadingContext } from "./full-screen-loading-context";
import { LoadingState } from "./loading-state";

/** Keep the animated DOM alive as auth, lazy chunks and ledger loading hand off. */
export function FullScreenLoadingProvider({ children }: { children: ReactNode }) {
  const [requests, setRequests] = useState<Map<symbol, string>>(() => new Map());
  const register = useCallback((label: string) => {
    const id = Symbol();
    setRequests((current) => new Map(current).set(id, label));
    return () => {
      setRequests((current) => {
        const next = new Map(current);
        next.delete(id);
        return next;
      });
    };
  }, []);
  const labels = [...requests.values()];
  return (
    <>
      <FullScreenLoadingContext.Provider value={register}>{children}</FullScreenLoadingContext.Provider>
      {labels.length > 0 && (
        <div className="fixed inset-0 z-[100] overflow-auto">
          <LoadingState fullScreen label={labels[labels.length - 1]} />
        </div>
      )}
    </>
  );
}
