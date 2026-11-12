import { Loader2, type LucideIcon } from "lucide-react";
import { type ComponentProps } from "react";
import { cn } from "../../utils/cn";

import { variants, type Variant } from "./button-variants";

export function Button({
  variant = "secondary",
  size = "md",
  loading,
  icon: Icon,
  className,
  children,
  disabled,
  ...rest
}: ComponentProps<"button"> & {
  variant?: Variant;
  size?: "sm" | "md" | "icon";
  loading?: boolean;
  icon?: LucideIcon;
}) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[var(--control-radius)] font-medium motion-interactive motion-button disabled:cursor-not-allowed disabled:opacity-55",
        size === "icon"
          ? "size-8 p-0 text-sm"
          : size === "sm"
            ? "h-8 px-3 text-[13px]"
            : "h-9 px-3.5 text-sm",
        variants[variant],
        className,
      )}
      {...rest}
    >
      {loading ? (
        <Loader2 className="size-4 animate-spin" aria-hidden />
      ) : Icon ? (
        <Icon className="size-4" aria-hidden />
      ) : null}
      {children}
    </button>
  );
}
