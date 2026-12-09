import { AlertTriangle, Inbox, Loader2 } from "lucide-react";
import type { ReactNode } from "react";

import { errorMessage } from "@/lib/api";

import { Button } from "./Button";

export function OperationFeedback({ pending, success, error, retryLabel, onRetry }: {
  pending?: string;
  success?: string;
  error?: unknown;
  retryLabel?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="min-w-0 text-xs">
      <div role="status" aria-atomic="true" className="text-ink-2">
        {pending && <Loader2 className="me-1 inline size-3.5 animate-spin" aria-hidden />}
        {pending ?? success}
      </div>
      {error != null && !pending && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p role="alert" className="wrap-anywhere text-critical-text">{typeof error === "string" ? error : errorMessage(error)}</p>
          {onRetry && <Button variant="ghost" size="sm" onClick={onRetry}>{retryLabel ?? "Try again"}</Button>}
        </div>
      )}
    </div>
  );
}

export function EmptyState({ title, description, icon, action }: {
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col items-center justify-center px-5 py-8 text-center sm:py-10">
      <div className="mb-3 rounded-panel border border-line bg-surface-2 p-3 text-ink-2" aria-hidden>
        {icon ?? <Inbox className="size-5" />}
      </div>
      <p className="text-sm font-semibold text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm leading-relaxed text-ink-3">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, title = "Could not load data" }: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}) {
  return (
    <div role="alert" className="flex min-w-0 flex-col items-center justify-center px-5 py-8 text-center sm:py-10">
      <div className="mb-3 rounded-panel border border-line bg-surface-2 p-3 text-critical" aria-hidden>
        <AlertTriangle className="size-5" />
      </div>
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mt-1 max-w-md wrap-anywhere text-sm text-ink-2">{errorMessage(error)}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
