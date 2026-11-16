import { lazy, Suspense } from "react";
import { AuthBoundary } from "./providers/auth";
import { LoadingState } from "./components/ui/loading-state";

const AgentConsent = lazy(() => import("./pages/AgentConsent"));
const OwnerApp = lazy(() => import("./owner-app"));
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
