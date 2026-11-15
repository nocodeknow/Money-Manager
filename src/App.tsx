import AgentConsent from "./pages/AgentConsent";
import { RouterProvider } from "@tanstack/react-router";
import { AuthBoundary } from "./providers/auth";
import { router } from "./router";
export default function App() {
  return (
    <AuthBoundary>
      {window.location.pathname === "/api/agent/oauth/consent" ? (
        <AgentConsent />
      ) : (
        <RouterProvider router={router} />
      )}
    </AuthBoundary>
  );
}
