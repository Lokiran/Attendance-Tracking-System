import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const ReportingPeriodTarget = createContext<HTMLElement | null>(null);

/** Pages keep control of their reporting range and can place its controls in the shell. */
export function ReportingPeriod({ children }: { children: ReactNode }) {
  const target = useContext(ReportingPeriodTarget);
  return target ? createPortal(children, target) : children;
}
