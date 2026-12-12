import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { z } from "zod/v4";
import { todayIST } from "./lib/format";
import { settingsSectionIds } from "./features/settings/section-ids";
import type { Page } from "./types";

const optionalString = z.string().max(200).optional().catch(undefined);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v)
  .optional()
  .catch(undefined);
export const searchSchema = z.object({
  section: z.enum(settingsSectionIds).optional().catch(undefined),
  accountId: optionalString,
  ledgerId: optionalString,
  selected: optionalString,
  type: z.enum(["all", "expense", "income", "transfer", "split"]).optional().catch(undefined),
  period: z.coerce
    .string()
    .pipe(z.enum(["all", "this", "last", "90", "custom", "7", "15", "30", "3"]))
    .optional()
    .catch(undefined),
  q: optionalString,
  from: date,
  to: date,
  category: optionalString,
  sort: z.enum(["date", "amount", "newest", "oldest"]).optional().catch(undefined),
  dir: z.enum(["all", "expense", "incoming"]).optional().catch(undefined),
  order: z.enum(["asc", "desc"]).optional().catch(undefined),
  tab: z.enum(["cashflow", "categories", "accounts"]).optional().catch(undefined),
  range: z.enum(["3", "6", "all"]).optional().catch(undefined),
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .refine((v) => v >= "0001-01" && v <= todayIST().slice(0, 7))
    .optional()
    .catch(undefined),
  /** Indian financial year (`2025-26`) or one of its quarters (`2025-26-Q1`) for Reports. */
  fy: z
    .string()
    .regex(/^\d{4}-\d{2}(-Q[1-4])?$/)
    .optional()
    .catch(undefined),
  asOf: date,
});
export type RouteParams = z.infer<typeof searchSchema>;
export const pagePaths = {
  overview: "/",
  inbox: "/inbox",
  transactions: "/transactions",
  ledger: "/ledger",
  reports: "/reports",
  accounts: "/accounts",
  checkpoints: "/checkpoints",
  settings: "/settings",
} as const;

function useNavigationController() {
  const navigateTo = useNavigate();
  const location = useRouterState({ select: (s) => s.location });
  const params = useMemo(() => searchSchema.parse(location.search), [location.search]);
  const page =
    (Object.keys(pagePaths) as Page[]).find((p) => pagePaths[p] === location.pathname) ?? "overview";
  useEffect(() => {
    const names: Record<Page, string> = {
      overview: "Overview",
      inbox: "Review inbox",
      transactions: "Transactions",
      ledger: "Ledger",
      reports: "Reports",
      accounts: "Accounts & people",
      checkpoints: "Checkpoints",
      settings: "Settings",
    };
    document.title = `${location.pathname === "/components" ? "Component preview" : names[page]} · Money Manager`;
  }, [page, location.pathname]);
  const saved = useRef<Partial<Record<Page, RouteParams>>>({});
  useEffect(() => {
    saved.current[page] = params;
  }, [page, params]);
  const navigate = useCallback(
    (target: Page, overrides?: RouteParams) => {
      void navigateTo({ to: pagePaths[target], search: overrides ?? saved.current[target] ?? {} });
    },
    [navigateTo],
  );
  const route = useMemo(() => ({ page, params }), [page, params]);
  return useMemo(() => ({ route, navigate }), [route, navigate]);
}

/** Update multiple filters atomically; URL state survives Back, Forward and reload. */
export function usePageSearch() {
  const navigate = useNavigate();
  const search = useRouterState({ select: (s) => s.location.search });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const params = useMemo(() => searchSchema.parse(search), [search]);
  const patch = useCallback(
    (values: Partial<RouteParams>) => {
      void navigate({
        to: pathname as (typeof pagePaths)[Page],
        search: (previous) => ({ ...previous, ...values }),
        replace: true,
        resetScroll: false,
      });
    },
    [navigate, pathname],
  );
  return useMemo(() => ({ params, patch }), [params, patch]);
}

const NavigationContext = createContext<ReturnType<typeof useNavigationController> | null>(null);
export function NavigationProvider({ children }: { children: ReactNode }) {
  const navigation = useNavigationController();
  return createElement(NavigationContext.Provider, { value: navigation }, children);
}
export function useNavigation() {
  const value = useContext(NavigationContext);
  if (!value) throw new Error("NavigationProvider is missing");
  return value;
}
