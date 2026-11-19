/** Local User Timing entries only: fixed names, no account, route, or ledger data. */
export type StartupPhase = "session" | "route" | "snapshot-download" | "snapshot-validation";
export async function measureStartupPhase<T>(phase: StartupPhase, work: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await work();
  } finally {
    record(`money-manager:${phase}`, start);
  }
}
function record(name: string, start: number) {
  try {
    performance.measure(name, { start, end: performance.now() });
  } catch {
    // Diagnostics must never affect sign-in or financial operations.
  }
}
let ready = false;
/** Two frames allow the committed owner shell a paint opportunity before recording readiness. */
export function scheduleLedgerReady() {
  let first = 0;
  let second = 0;
  if (!ready) {
    first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (ready) return;
        ready = true;
        record("money-manager:ledger-ready", 0);
      });
    });
  }
  return () => {
    cancelAnimationFrame(first);
    cancelAnimationFrame(second);
  };
}
