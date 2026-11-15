import AgentConsent from "./pages/AgentConsent";
import { RouterProvider } from "@tanstack/react-router";
import { AuthBoundary } from "./providers/auth";
import { router } from "./router";
export default function App() {
  return (
    <AuthBoundary>
      {["/connect/agent", "/api/agent/oauth/consent"].includes(window.location.pathname) ? (
        <AgentConsent />
      ) : (
        <RouterProvider router={router} />
      )}
    </AuthBoundary>
  );
}
