import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../utils/cn";
import { Card } from "./card";

export function MetricGrid({ children }: { children: ReactNode }) {
  return <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}

/** One spacing rhythm for dashboard, account and report summaries. */
export function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "sand",
  prominent = false,
  className,
  valueClassName,
  variant = "default",
}: {
  label: string;
  value: string;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: "sand" | "jade" | "violet" | "teal" | "red";
  prominent?: boolean;
  className?: string;
  valueClassName?: string;
  variant?: "default" | "balance";
}) {
  const tones = {
    sand: { value: "text-sand-12", icon: "bg-sand-3 text-sand-11" },
    jade: { value: "text-jade-12", icon: "bg-jade-3 text-jade-11" },
    violet: { value: "text-violet-12", icon: "bg-violet-3 text-violet-11" },
    teal: { value: "text-teal-12", icon: "bg-teal-3 text-teal-11" },
    red: { value: "text-red-11", icon: "bg-red-3 text-red-11" },
  }[tone];
  const balance = variant === "balance";
  const surface =
    tone === "red"
      ? "border-red-6 bg-red-2"
      : tone === "jade"
        ? "border-jade-6 bg-jade-2"
        : "border-sand-6 bg-sand-2";
  return (
    <Card
      className={cn(
        "flex h-full min-h-36 flex-col p-5",
        balance &&
          "grid h-auto min-h-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-2xl px-5 py-4 shadow-none",
        balance && surface,
        className,
      )}
    >
      <div className={cn("flex min-h-7 items-center gap-2", balance && "min-w-0")}>
        {balance && <span className="sr-only">Current balance</span>}
        {Icon && (
          <span
            className={cn(
              "inline-flex size-7 shrink-0 items-center justify-center rounded-lg",
              tones.icon,
              balance && "size-8 rounded-full",
            )}
          >
            <Icon className="size-4" aria-hidden />
          </span>
        )}
        <p
          className={cn(
            "text-[13px] font-medium text-sand-11",
            balance && "text-sm font-semibold text-sand-12",
          )}
        >
          {label}
        </p>
      </div>
      <p
        className={cn(
          "mt-2 break-words font-semibold tracking-tight tabular-nums",
          prominent ? "text-[32px] leading-none" : "text-2xl",
          tones.value,
          balance && "mt-0 text-right text-[32px] font-bold leading-tight tracking-[-0.04em]",
          valueClassName,
        )}
      >
        {value}
      </p>
      {hint && <p className={cn("mt-1.5 text-xs text-sand-11", balance && "col-span-2 mt-2")}>{hint}</p>}
    </Card>
  );
}
