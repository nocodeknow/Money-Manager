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
}: {
  label: string;
  value: string;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: "sand" | "jade" | "violet" | "teal" | "red";
  prominent?: boolean;
  className?: string;
  valueClassName?: string;
}) {
  const tones = {
    sand: { value: "text-sand-12", icon: "bg-sand-3 text-sand-11" },
    jade: { value: "text-jade-12", icon: "bg-jade-3 text-jade-11" },
    violet: { value: "text-violet-12", icon: "bg-violet-3 text-violet-11" },
    teal: { value: "text-teal-12", icon: "bg-teal-3 text-teal-11" },
    red: { value: "text-red-11", icon: "bg-red-3 text-red-11" },
  }[tone];
  return (
    <Card className={cn("flex h-full min-h-36 flex-col p-5", className)}>
      <div className="flex min-h-7 items-center gap-2">
        {Icon && (
          <span
            className={cn("inline-flex size-7 shrink-0 items-center justify-center rounded-lg", tones.icon)}
          >
            <Icon className="size-4" aria-hidden />
          </span>
        )}
        <p className="text-[13px] font-medium text-sand-11">{label}</p>
      </div>
      <p
        className={cn(
          "mt-2 break-words font-semibold tracking-tight tabular-nums",
          prominent ? "text-[32px] leading-none" : "text-2xl",
          tones.value,
          valueClassName,
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-1.5 text-xs text-sand-11">{hint}</p>}
    </Card>
  );
}
