import { lazy, Suspense } from "react";
import { AuthBoundary } from "./providers/auth";
import { SignInFrame } from "./pages/SignIn";

const AgentConsent = lazy(() => import("./pages/AgentConsent"));
const OwnerApp = lazy(() => import("./owner-app"));
export default function App() {
  return (
    <AuthBoundary>
      <Suspense
        fallback={
          <SignInFrame>
            <p role="status">Opening your ledger…</p>
          </SignInFrame>
        }
      >
        {["/connect/agent", "/api/agent/oauth/consent"].includes(window.location.pathname) ? (
          <AgentConsent />
        ) : (
          <OwnerApp />
        )}
      </Suspense>
    </AuthBoundary>
  );
}
