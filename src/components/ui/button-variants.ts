import { cn } from "../../utils/cn";

export type Variant = "primary" | "secondary" | "ghost" | "amber" | "danger";
export const variants: Record<Variant, string> = {
  primary: "bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active shadow-sm",
  secondary:
    "bg-surface text-sand-12 border border-sand-7 hover:bg-sand-3 hover:border-sand-8 active:bg-sand-4 shadow-sm",
  ghost: "text-sand-11 hover:bg-sand-3 hover:text-sand-12 active:bg-sand-4",
  danger:
    "bg-surface text-danger-action-foreground border border-sand-7 hover:bg-danger-action hover:border-red-7 active:bg-danger-action-hover shadow-sm [&>svg]:text-danger-action-foreground",
  amber: "bg-warning-action text-primary-foreground hover:bg-warning-action-hover shadow-sm",
};

export function buttonVariants({ variant = "secondary" }: { variant?: Variant } = {}) {
  return cn(
    "inline-flex items-center justify-center rounded-[var(--control-radius)] text-sm font-medium motion-interactive motion-button disabled:cursor-not-allowed disabled:opacity-55",
    variants[variant],
  );
}
