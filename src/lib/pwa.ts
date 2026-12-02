export interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let snapshot: { prompt: InstallPrompt | null; installed: boolean } = { prompt: null, installed: false };
const listeners = new Set<() => void>();
function update(next: typeof snapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}
export const getInstallState = () => snapshot;
export function subscribeInstall(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function clearInstallPrompt() {
  update({ ...snapshot, prompt: null });
}

export function initializePwa() {
  const display = window.matchMedia?.("(display-mode: standalone)");
  const standalone = () =>
    !!display?.matches || !!(navigator as Navigator & { standalone?: boolean }).standalone;
  update({ prompt: null, installed: standalone() });
  const beforeInstall = (event: Event) => {
    event.preventDefault();
    update({ ...snapshot, prompt: event as InstallPrompt });
  };
  const installed = () => update({ prompt: null, installed: true });
  const displayChanged = () => update({ ...snapshot, installed: standalone() });
  window.addEventListener("beforeinstallprompt", beforeInstall);
  window.addEventListener("appinstalled", installed);
  display?.addEventListener("change", displayChanged);
  let disposed = false;
  let registration: ServiceWorkerRegistration | undefined;
  const checkUpdate = () => {
    if (document.visibilityState === "visible") void registration?.update().catch(() => {});
  };
  if (import.meta.env.PROD && window.isSecureContext && "serviceWorker" in navigator) {
    void navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        if (disposed) return;
        registration = reg;
        document.addEventListener("visibilitychange", checkUpdate);
      })
      .catch(() => {
        // The online app remains usable if service worker registration is unavailable.
      });
  }
  return () => {
    disposed = true;
    window.removeEventListener("beforeinstallprompt", beforeInstall);
    window.removeEventListener("appinstalled", installed);
    display?.removeEventListener("change", displayChanged);
    document.removeEventListener("visibilitychange", checkUpdate);
  };
}
