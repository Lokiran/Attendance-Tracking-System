import { clsx } from "clsx";
import type { HTMLAttributes, ReactNode } from "react";

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={clsx("min-w-0 rounded-panel border border-line bg-surface shadow-card", className)} />;
}

export function CardHeader({ title, subtitle, actions, className }: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx("flex min-w-0 flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-4 sm:px-5", className)}>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold tracking-tight text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-ink-3">{subtitle}</p>}
      </div>
      {actions && <div className="min-w-0 flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
