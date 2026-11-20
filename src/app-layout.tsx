import { canUseAppShortcut } from "./hooks/use-keyboard-shortcut";
import { KeyboardShortcuts } from "./components/keyboard-shortcuts";
import { scheduleLedgerReady } from "./lib/startup-performance";
import { useInbox } from "./inbox-context";
import { CheckpointProvider, CheckpointStatus } from "./features/checkpoints/checkpoints";
import { Link, Outlet } from "@tanstack/react-router";
import {
  ChartNoAxesCombined,
  Inbox,
  House,
  ArrowLeftRight,
  BookOpen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings2,
  WalletCards,
} from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import logo from "./assets/logo.svg";
import { Badge, Button } from "./components/ui";
import { pagePaths } from "./navigation";
import { StoreProvider } from "./store";
import { ThemeProvider } from "./providers/theme";
import type { Page } from "./types";
import { UIProvider, useUI } from "./ui-context";
import { cn } from "./utils/cn";

const NAV: { page: Page; label: string; icon: typeof Inbox }[] = [
  { page: "overview", label: "Overview", icon: House },
  { page: "inbox", label: "Review inbox", icon: Inbox },
  { page: "transactions", label: "Transactions", icon: ArrowLeftRight },
  { page: "ledger", label: "Ledger", icon: BookOpen },
  { page: "reports", label: "Reports", icon: ChartNoAxesCombined },
  { page: "accounts", label: "Accounts & people", icon: WalletCards },
  { page: "settings", label: "Settings", icon: Settings2 },
];

function Shell() {
  useEffect(scheduleLedgerReady, []);
  const { items: inboxItems, loading: inboxLoading, error: inboxError } = useInbox();
  const { route, navigate, openAdd } = useUI();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("money-manager.sidebar-collapsed") === "true";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("money-manager.sidebar-collapsed", String(collapsed));
    } catch {
      // Keep the toggle usable when browser storage is unavailable.
    }
  }, [collapsed]);

  useEffect(() => {
    const toggleSidebar = (event: KeyboardEvent) => {
      if (
        event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "b" &&
        canUseAppShortcut(event, { allowModifiers: true })
      ) {
        event.preventDefault();
        if (!event.repeat) setCollapsed((value) => !value);
      }
    };
    window.addEventListener("keydown", toggleSidebar);
    return () => window.removeEventListener("keydown", toggleSidebar);
  }, []);

  return (
    <KeyboardShortcuts>
      <div className="flex min-h-full">
        <a
          href="#main"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById("main")?.focus();
          }}
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow-pop"
        >
          Skip to content
        </a>

        <aside
          aria-label="Sidebar"
          className={cn(
            "glass-sidebar motion-sidebar sticky top-0 flex h-screen w-16 shrink-0 flex-col border-r border-sand-5 bg-sand-1 px-2 py-5 transition-[width,padding] duration-200 motion-reduce:transition-none",
            !collapsed && "lg:w-60 lg:px-4",
          )}
        >
          <div className={cn("mb-6 flex items-center gap-2 max-lg:justify-center", collapsed && "flex-col")}>
            <img src={logo} alt="" className="size-9 shrink-0 rounded-xl shadow-sm" />
            <div className={cn("min-w-0 flex-1 max-lg:hidden", collapsed && "hidden")}>
              <p className="text-[15px] leading-tight font-semibold tracking-tight text-sand-12">
                Money Manager
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCollapsed((value) => !value)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              aria-controls="main-navigation"
              aria-keyshortcuts="Control+b"
              title={`${collapsed ? "Expand sidebar" : "Collapse sidebar"} (Ctrl+B)`}
              className="hidden size-8 shrink-0 items-center justify-center rounded-lg text-sand-11 transition-colors hover:bg-sand-3 hover:text-sand-12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-9 lg:flex"
            >
              {collapsed ? (
                <PanelLeftOpen className="size-5" strokeWidth={1.75} aria-hidden />
              ) : (
                <PanelLeftClose className="size-5" strokeWidth={1.75} aria-hidden />
              )}
            </button>
          </div>

          <Button
            variant="primary"
            aria-keyshortcuts="n"
            className={cn("mb-5 w-full max-lg:px-0", collapsed && "justify-center px-0")}
            onClick={() => openAdd()}
            aria-label="Add transaction"
            title="Add transaction (N)"
          >
            <Plus className="size-5 shrink-0" strokeWidth={1.75} aria-hidden />
            <span className={cn("max-lg:hidden", collapsed && "hidden")}>Add transaction</span>
            <kbd
              className={cn(
                "ml-auto rounded bg-white/20 px-1.5 text-[11px] font-medium max-lg:hidden",
                collapsed && "hidden",
              )}
            >
              N
            </kbd>
          </Button>

          <nav id="main-navigation" aria-label="Main" className="flex flex-1 flex-col gap-0.5">
            {NAV.map((n) => {
              const active = route.page === n.page;
              const Icon = n.icon;
              return (
                <Fragment key={n.page}>
                  {n.page === "settings" && (
                    <div className="mt-auto mb-1">
                      <CheckpointStatus collapsed={collapsed} />
                    </div>
                  )}
                  <Link
                    to={pagePaths[n.page]}
                    search={{}}
                    aria-label={n.label}
                    aria-description={
                      n.page === "inbox"
                        ? inboxLoading
                          ? "Syncing pending entries"
                          : inboxError
                            ? "Inbox sync failed. Open Inbox to retry."
                            : `${inboxItems.length} pending entries`
                        : undefined
                    }
                    onClick={(event) => {
                      if (
                        event.button === 0 &&
                        !event.metaKey &&
                        !event.ctrlKey &&
                        !event.shiftKey &&
                        !event.altKey
                      ) {
                        event.preventDefault();
                        navigate(n.page);
                      }
                    }}
                    aria-current={active ? "page" : undefined}
                    title={
                      n.page === "inbox"
                        ? `${n.label}${inboxLoading ? " · Syncing" : inboxError ? " · Sync failed" : ` · ${inboxItems.length} pending`}`
                        : n.label
                    }
                    className={cn(
                      "group relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium motion-interactive max-lg:justify-center max-lg:px-0",
                      collapsed && "justify-center px-0",
                      active ? "bg-teal-3 text-teal-12" : "text-sand-11 hover:bg-sand-3 hover:text-sand-12",
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-5 shrink-0",
                        active ? "text-teal-11" : "text-sand-10 group-hover:text-sand-11",
                      )}
                      strokeWidth={1.75}
                      aria-hidden
                    />
                    <span className={cn("max-lg:hidden", collapsed && "hidden")}>{n.label}</span>
                    {n.page === "inbox" && !inboxLoading && !inboxError && inboxItems.length > 0 && (
                      <Badge tone="amber" className={cn("ml-auto", collapsed && "absolute -top-1 -right-1")}>
                        {inboxItems.length}
                      </Badge>
                    )}
                  </Link>
                </Fragment>
              );
            })}
          </nav>
        </aside>

        <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
          <div
            key={route.page}
            className="anim-page mx-auto w-full max-w-[1280px] px-3 py-6 sm:px-6 sm:py-8 lg:px-10"
          >
            <Outlet />
          </div>
        </main>
      </div>
    </KeyboardShortcuts>
  );
}

export default function AppLayout() {
  return (
    <ThemeProvider>
      <StoreProvider>
        <UIProvider>
          <CheckpointProvider>
            <Shell />
          </CheckpointProvider>
        </UIProvider>
      </StoreProvider>
    </ThemeProvider>
  );
}
