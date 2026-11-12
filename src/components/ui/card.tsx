import { type HTMLAttributes, type ReactNode } from "react";
import { cn } from "../../utils/cn";

export function Card({
  className,
  children,
  ...rest
}: { className?: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn("glass-panel min-w-0 rounded-xl border border-sand-5 bg-surface shadow-card", className)}
      {...rest}
    >
      {children}
    </section>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
  id,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  id?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
      <div className="min-w-0">
        <h2 id={id} className="text-[15px] font-semibold tracking-tight text-sand-12">
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 text-[13px] text-sand-11">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
