import { canUseAppShortcut } from "./hooks/use-keyboard-shortcut";
import { useIsMobileShell } from "./hooks/use-media-query";
import { KeyboardShortcuts } from "./components/keyboard-shortcuts";
import { scheduleLedgerReady } from "./lib/startup-performance";
import { useInbox } from "./inbox-context";
import { CheckpointProvider, CheckpointStatus } from "./features/checkpoints/checkpoints";
import { Link, Outlet } from "@tanstack/react-router";
import {
  ChartNoAxesCombined,
  Ellipsis,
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
import { Badge, Button, Modal } from "./components/ui";
import { pagePaths } from "./navigation";
import { StoreProvider } from "./store";
import { ThemeProvider } from "./providers/theme";
import type { Page } from "./types";
import { UIProvider, useUI } from "./ui-context";
import { cn } from "./utils/cn";

const NAV: { page: Page; label: string; shortLabel: string; icon: typeof Inbox }[] = [
  { page: "overview", label: "Overview", shortLabel: "Overview", icon: House },
  { page: "inbox", label: "Review inbox", shortLabel: "Inbox", icon: Inbox },
  { page: "transactions", label: "Transactions", shortLabel: "Activity", icon: ArrowLeftRight },
  { page: "ledger", label: "Ledger", shortLabel: "Ledger", icon: BookOpen },
  { page: "reports", label: "Reports", shortLabel: "Reports", icon: ChartNoAxesCombined },
  { page: "accounts", label: "Accounts & people", shortLabel: "Accounts", icon: WalletCards },
  { page: "settings", label: "Settings", shortLabel: "Settings", icon: Settings2 },
];

const MOBILE_PRIMARY_PAGES: Page[] = ["overview", "inbox", "transactions", "accounts"];
const MOBILE_MORE_PAGES: Page[] = ["ledger", "reports", "settings"];

function Shell() {
  useEffect(scheduleLedgerReady, []);
  const isMobileShell = useIsMobileShell();
  const { items: inboxItems, loading: inboxLoading, error: inboxError } = useInbox();
  const { route, navigate, openAdd } = useUI();
  const [moreOpen, setMoreOpen] = useState(false);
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

  const isMoreActive =
    route.page === "ledger" ||
    route.page === "reports" ||
    route.page === "checkpoints" ||
    route.page === "settings";

  const go = (page: Page) => {
    setMoreOpen(false);
    navigate(page);
  };

  if (isMobileShell) {
    const primaryNav = MOBILE_PRIMARY_PAGES.map((page) => NAV.find((item) => item.page === page)!);
    const moreNav = MOBILE_MORE_PAGES.map((page) => NAV.find((item) => item.page === page)!);

    return (
      <KeyboardShortcuts>
        <div className="flex min-h-dvh flex-col">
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

          <header className="glass-sidebar sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-sand-5 bg-sand-1/95 px-3 backdrop-blur-md">
            <Link
              to={pagePaths.overview}
              search={{}}
              onClick={(event) => {
                if (
                  event.button === 0 &&
                  !event.metaKey &&
                  !event.ctrlKey &&
                  !event.shiftKey &&
                  !event.altKey
                ) {
                  event.preventDefault();
                  go("overview");
                }
              }}
              className="flex min-w-0 items-center gap-2.5 rounded-lg py-1"
            >
              <img src={logo} alt="" className="size-8 shrink-0 rounded-xl shadow-sm" />
              <span className="truncate text-[15px] font-semibold tracking-tight text-sand-12">
                Money Manager
              </span>
            </Link>

            <Button
              variant="primary"
              size="sm"
              className="h-9 px-3"
              onClick={() => openAdd()}
              aria-label="Add transaction"
            >
              <Plus className="size-4 shrink-0" strokeWidth={2} aria-hidden />
              <span>Add</span>
            </Button>
          </header>

          <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
            <div
              key={route.page}
              className="anim-page mx-auto w-full max-w-[1280px] px-3 pt-4 pb-24 sm:px-6 sm:pt-6"
            >
              <Outlet />
            </div>
          </main>

          <nav
            id="main-navigation"
            aria-label="Main"
            className="fixed inset-x-0 bottom-0 z-40 border-t border-sand-5 bg-surface/95 px-1 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] backdrop-blur-md"
          >
            <div className="mx-auto grid max-w-lg grid-cols-5 gap-0.5">
              {primaryNav.map((n) => {
                const active = route.page === n.page;
                const Icon = n.icon;
                return (
                  <Link
                    key={n.page}
                    to={pagePaths[n.page]}
                    search={{}}
                    aria-label={n.label}
                    aria-current={active ? "page" : undefined}
                    onClick={(event) => {
                      if (
                        event.button === 0 &&
                        !event.metaKey &&
                        !event.ctrlKey &&
                        !event.shiftKey &&
                        !event.altKey
                      ) {
                        event.preventDefault();
                        go(n.page);
                      }
                    }}
                    className={cn(
                      "relative flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[11px] font-medium transition-colors",
                      active ? "bg-teal-3 text-teal-12" : "text-sand-11 active:bg-sand-3",
                    )}
                  >
                    <span className="relative inline-flex">
                      <Icon
                        className={cn("size-5", active ? "text-teal-11" : "text-sand-10")}
                        strokeWidth={1.85}
                        aria-hidden
                      />
                      {n.page === "inbox" && !inboxLoading && !inboxError && inboxItems.length > 0 && (
                        <span className="absolute -top-1.5 -right-2.5 inline-flex min-w-4 items-center justify-center rounded-full bg-amber-9 px-1 text-[10px] leading-4 font-semibold text-[#21201c] tabular-nums">
                          {inboxItems.length > 99 ? "99+" : inboxItems.length}
                        </span>
                      )}
                    </span>
                    <span className="max-w-full truncate leading-none">{n.shortLabel}</span>
                  </Link>
                );
              })}

              <button
                type="button"
                aria-label="More sections"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen(true)}
                className={cn(
                  "flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[11px] font-medium transition-colors",
                  isMoreActive || moreOpen ? "bg-teal-3 text-teal-12" : "text-sand-11 active:bg-sand-3",
                )}
              >
                <Ellipsis
                  className={cn("size-5", isMoreActive || moreOpen ? "text-teal-11" : "text-sand-10")}
                  strokeWidth={1.85}
                  aria-hidden
                />
                <span className="leading-none">More</span>
              </button>
            </div>
          </nav>

          {moreOpen && (
            <Modal title="More" onClose={() => setMoreOpen(false)} width="max-w-sm">
              <div className="space-y-1.5">
                {moreNav.map((n) => {
                  const active = route.page === n.page;
                  const Icon = n.icon;
                  return (
                    <Link
                      key={n.page}
                      to={pagePaths[n.page]}
                      search={{}}
                      aria-current={active ? "page" : undefined}
                      onClick={(event) => {
                        if (
                          event.button === 0 &&
                          !event.metaKey &&
                          !event.ctrlKey &&
                          !event.shiftKey &&
                          !event.altKey
                        ) {
                          event.preventDefault();
                          go(n.page);
                        }
                      }}
                      className={cn(
                        "flex min-h-12 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors",
                        active ? "bg-teal-3 text-teal-12" : "text-sand-12 hover:bg-sand-3",
                      )}
                    >
                      <Icon
                        className={cn("size-5 shrink-0", active ? "text-teal-11" : "text-sand-10")}
                        strokeWidth={1.75}
                        aria-hidden
                      />
                      <span>{n.label}</span>
                    </Link>
                  );
                })}
                <div className="border-t border-sand-4 pt-2" onClick={() => setMoreOpen(false)}>
                  <CheckpointStatus showLabels />
                </div>
              </div>
            </Modal>
          )}
        </div>
      </KeyboardShortcuts>
    );
  }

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
