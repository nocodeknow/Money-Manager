import { measureStartupPhase } from "./lib/startup-performance";
import { lazy, Suspense } from "react";
import { AuthBoundary } from "./providers/auth";
import { LoadingState } from "./components/ui/loading-state";

const AgentConsent = lazy(() => import("./pages/AgentConsent"));
const OwnerApp = lazy(() =>
  measureStartupPhase("route", async () => {
    const [ownerApp, { router }] = await Promise.all([import("./owner-app"), import("./router")]);
    // Keep the startup fallback mounted until the initial route is ready to render.
    await router.load();
    return ownerApp;
  }),
);
export default function App() {
  return (
    <AuthBoundary>
      <Suspense fallback={<LoadingState fullScreen label="Opening your ledger…" />}>
        {["/connect/agent", "/api/agent/oauth/consent"].includes(window.location.pathname) ? (
          <AgentConsent />
        ) : (
          <OwnerApp />
        )}
      </Suspense>
    </AuthBoundary>
  );
}
