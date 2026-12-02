import { PageLoadingState } from "./components/ui/loading-state";
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  type RouterHistory,
} from "@tanstack/react-router";
import AppLayout from "./app-layout";
import { Button } from "./components/ui";
import { searchSchema } from "./navigation";

const root = createRootRoute({
  component: AppLayout,
  validateSearch: (search) => searchSchema.parse(search),
  notFoundComponent: () => (
    <div className="py-12">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <a href="/" className="text-teal-11 underline">
        Return to overview
      </a>
    </div>
  ),
  errorComponent: ({ reset }) => (
    <div role="alert" className="py-12">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="my-3 text-sand-11">Try opening this page again.</p>
      <Button onClick={reset}>Try again</Button>
    </div>
  ),
});
const routes = [
  createRoute({
    getParentRoute: () => root,
    path: "/checkpoints",
    component: lazyRouteComponent(() => import("./pages/Checkpoints")),
  }),
  ...(import.meta.env.DEV
    ? [
        createRoute({
          getParentRoute: () => root,
          path: "/components",
          component: lazyRouteComponent(() => import("./pages/Components")),
        }),
      ]
    : []),
  createRoute({
    getParentRoute: () => root,
    path: "/",
    component: lazyRouteComponent(() => import("./pages/Overview")),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/inbox",
    component: lazyRouteComponent(() => import("./pages/Inbox")),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/transactions",
    component: lazyRouteComponent(() => import("./pages/Transactions")),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/ledger",
    component: lazyRouteComponent(() => import("./pages/Ledger")),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/reports",
    component: lazyRouteComponent(() => import("./pages/Reports")),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/accounts",
    component: lazyRouteComponent(() => import("./pages/Accounts")),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/settings",
    component: lazyRouteComponent(() => import("./pages/Settings")),
  }),
];
const routeTree = root.addChildren(routes);
export function createAppRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    history: history ?? (import.meta.env.MODE === "demo" ? createHashHistory() : undefined),
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPendingMs: 200,
    defaultPendingMinMs: 300,
    defaultPendingComponent: PageLoadingState,
  });
}
export const router = createAppRouter();
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
