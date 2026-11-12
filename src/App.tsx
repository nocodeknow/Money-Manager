import { RouterProvider } from "@tanstack/react-router";
import { AuthBoundary } from "./providers/auth";
import { router } from "./router";
export default function App() {
  return (
    <AuthBoundary>
      <RouterProvider router={router} />
    </AuthBoundary>
  );
}
