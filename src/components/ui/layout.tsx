import { type LucideIcon } from "lucide-react";
import { type ReactNode } from "react";
import { cn } from "../../utils/cn";

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  density = "default",
}: {
  icon?: LucideIcon;
  density?: "compact" | "default";
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div
      className={cn("flex flex-col items-center px-5 text-center", density === "compact" ? "py-6" : "py-12")}
    >
      {Icon && (
        <span className="mb-3 inline-flex size-11 items-center justify-center rounded-full bg-sand-3 text-sand-10">
          <Icon className="size-5" aria-hidden />
        </span>
      )}
      <p className="text-sm font-semibold text-sand-12">{title}</p>
      {body && <p className="mt-1 max-w-sm text-[13px] text-sand-11">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-sand-12">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-sand-11">{subtitle}</p>}
      </div>
      {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Th({
  children,
  align = "left",
  className,
  sort,
}: {
  children?: ReactNode;
  align?: "left" | "right";
  className?: string;
  sort?: "ascending" | "descending" | "none";
}) {
  return (
    <th
      scope="col"
      aria-sort={sort}
      className={cn(
        "bg-sand-2 px-4 py-2.5 text-xs font-medium tracking-wide text-sand-11 uppercase",
        align === "right" ? "text-right" : "text-left",
        className,
        sort,
      )}
    >
      {children}
    </th>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-sand-4", className)} aria-hidden />;
}
