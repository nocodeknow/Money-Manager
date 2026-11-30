import { type LucideIcon } from "lucide-react";
import {
  useId,
  type ChangeEvent,
  type ComponentProps,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";
import {
  evaluateAmountExpression,
  formatEvaluatedAmount,
  hasArithmeticOperator,
  isAllowedAmountInput,
} from "../../lib/amount-expression";
import { cn } from "../../utils/cn";
import { FieldContext, useField } from "./field-context";

export const inputCls =
  "motion-field h-9 min-w-0 w-full rounded-[var(--control-radius)] border border-sand-7 bg-surface px-3 text-sm text-sand-12 placeholder:text-sand-10 hover:border-sand-8 focus:border-teal-9 focus:outline-2 focus:outline-teal-9/40 disabled:bg-sand-3 disabled:text-sand-10 disabled:cursor-not-allowed aria-[invalid=true]:border-red-9";

export function Input({ className, ...rest }: ComponentProps<"input">) {
  const field = useField();
  return (
    <input
      id={field?.id}
      aria-invalid={field?.invalid || undefined}
      aria-describedby={field?.describedBy}
      className={cn(inputCls, className)}
      {...rest}
    />
  );
}

/** Controlled money entry: allow decimal editing, formatted currency paste, and simple inline math. */
export function AmountInput({
  onChange,
  onBlur,
  onKeyDown,
  ...props
}: Omit<ComponentProps<"input">, "value" | "type"> & { value: string }) {
  const resolveExpression = (input: HTMLInputElement) => {
    if (!hasArithmeticOperator(input.value)) return false;
    const result = evaluateAmountExpression(input.value);
    if (!Number.isFinite(result)) return false;
    const formatted = formatEvaluatedAmount(result);
    if (formatted === input.value) return false;
    input.value = formatted;
    onChange?.({
      target: input,
      currentTarget: input,
    } as ChangeEvent<HTMLInputElement>);
    return true;
  };

  return (
    <Input
      {...props}
      type="text"
      inputMode="decimal"
      onChange={(event) => {
        if (isAllowedAmountInput(event.target.value)) onChange?.(event);
      }}
      onKeyDown={(event) => {
        if (event.key === "=") {
          event.preventDefault();
          resolveExpression(event.currentTarget);
          return;
        }
        if (event.key === "Enter" && resolveExpression(event.currentTarget)) {
          event.preventDefault();
          return;
        }
        onKeyDown?.(event);
      }}
      onBlur={(event) => {
        resolveExpression(event.currentTarget);
        onBlur?.(event);
      }}
    />
  );
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const field = useField();
  return (
    <textarea
      id={field?.id}
      aria-invalid={field?.invalid || undefined}
      aria-describedby={field?.describedBy}
      className={cn(inputCls, "h-auto min-h-[64px] py-2 resize-y", className)}
      {...rest}
    />
  );
}

export function Field({
  label,
  error,
  hint,
  htmlFor,
  children,
  className,
  hideLabel = false,
}: {
  label: string;
  hideLabel?: boolean;
  error?: string;
  hint?: string;
  htmlFor: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <FieldContext.Provider
      value={{
        id: htmlFor,
        label,
        invalid: !!error,
        describedBy: error ? `${htmlFor}-err` : hint ? `${htmlFor}-hint` : undefined,
      }}
    >
      <div className={cn("min-w-0", className)}>
        <label
          htmlFor={htmlFor}
          className={hideLabel ? "sr-only" : "mb-1.5 block text-[13px] font-medium text-sand-12"}
        >
          {label}
        </label>
        {children}
        {error ? (
          <p id={`${htmlFor}-err`} role="alert" className="mt-1.5 text-xs font-medium text-red-11">
            {error}
          </p>
        ) : hint ? (
          <p id={`${htmlFor}-hint`} className="mt-1.5 text-xs text-sand-11">
            {hint}
          </p>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  size = "md",
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon?: LucideIcon }[];
  label: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("inline-flex max-w-full flex-wrap rounded-lg bg-sand-4 p-0.5", className)}
    >
      {options.map((o) => {
        const Icon = o.icon;
        return (
          <label key={o.value} className="relative cursor-pointer">
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  onChange(o.value);
                }
              }}
              className="peer sr-only"
            />
            <span
              className={cn(
                "flex items-center gap-1.5 rounded-md font-medium text-sand-11 motion-interactive hover:text-sand-12 peer-checked:bg-surface peer-checked:text-sand-12 peer-checked:shadow-sm peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal-9",
                size === "sm" ? "h-7 px-2.5 text-[13px]" : "h-8 px-3 text-sm",
              )}
            >
              {Icon && <Icon className="size-3.5" aria-hidden />}
              {o.label}
            </span>
          </label>
        );
      })}
    </div>
  );
}

export function Switch({
  label,
  checked,
  onCheckedChange,
  disabled = false,
  id,
  status,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
  disabled?: boolean;
  id?: string;
  status?: string;
}) {
  return (
    <label
      className={cn(
        "flex items-center gap-2.5 text-sm text-sand-11",
        disabled ? "cursor-not-allowed" : "cursor-pointer",
      )}
    >
      <span className={status ? "sr-only" : undefined}>{label}</span>
      <button
        id={id}
        disabled={disabled}
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 disabled:cursor-not-allowed disabled:opacity-55 items-center rounded-full motion-interactive focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-9",
          checked ? "bg-teal-9" : "bg-sand-7",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "size-4 rounded-full bg-white shadow-sm motion-switch-thumb",
            checked ? "translate-x-4" : "translate-x-0.5",
          )}
        />
      </button>
      {status && <span>{status}</span>}
    </label>
  );
}
