import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { Card } from "./Card";

export function Disclosure({ title, children, initiallyOpen = true, onOpenChange }: {
  title: string;
  children: ReactNode;
  initiallyOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Card className="overflow-hidden">
      <details className="group" open={initiallyOpen} onToggle={(event) => onOpenChange?.(event.currentTarget.open)}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-panel px-4 py-3 text-sm font-semibold text-ink hover:bg-surface-2 focus-visible:outline-offset-[-3px] sm:px-5 [&::-webkit-details-marker]:hidden">
          {title}
          <ChevronDown aria-hidden className="size-4 text-ink-3 transition-transform duration-(--motion-ui) group-open:rotate-180" />
        </summary>
        <div className="space-y-4 border-t border-line bg-bg p-3 sm:p-4">{children}</div>
      </details>
    </Card>
  );
}
