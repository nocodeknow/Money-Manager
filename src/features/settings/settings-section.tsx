import { type ReactNode } from "react";
import { cn } from "../../utils/cn";

export function SettingsSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-sand-5 px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-sand-12">{title}</h2>
          {description && <p className="mt-1 text-sm leading-5 text-sand-11">{description}</p>}
        </div>
        {action}
      </header>
      <div className="px-5 py-1">{children}</div>
    </section>
  );
}

export function SettingsGroup({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="py-4">
      <h3 className="text-base font-medium text-sand-12">{title}</h3>
      {description && <p className="mt-1 text-sm leading-5 text-sand-11">{description}</p>}
      <div className="mt-3">{children}</div>
    </div>
  );
}

export function SettingRow({
  label,
  description,
  htmlFor,
  children,
  className,
}: {
  label: string;
  description?: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center", className)}>
      <div className="min-w-0 sm:max-w-[55%]">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="text-[15px] font-medium text-sand-12">
            {label}
          </label>
        ) : (
          <p className="text-[15px] font-medium text-sand-12">{label}</p>
        )}
        {description && <p className="mt-1 text-sm leading-5 text-sand-11">{description}</p>}
      </div>
      <div className="w-full min-w-0 sm:w-auto sm:max-w-[45%]">{children}</div>
    </div>
  );
}
