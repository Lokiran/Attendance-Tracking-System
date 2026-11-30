import { clsx } from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Card, CardHeader } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { STATUS_META } from "@/components/ui/StatusBadge";
import { addDays, addMonths, endOfMonth, isoWeekday, minDate, monthLabel, startOfMonth, todayInOffice } from "@/lib/dates";
import { formatDate, formatMinutes, STATUS_LABEL } from "@/lib/format";
import { useEmployeeDays, useOrganisationHolidays } from "@/lib/queries";
import type { DayRecord } from "@/lib/types";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const CALENDAR_STATUS = {
  PRESENT: { ...STATUS_META.PRESENT, label: STATUS_LABEL.PRESENT },
  HOLIDAY: { ...STATUS_META.HOLIDAY, label: STATUS_LABEL.HOLIDAY },
  WEEKEND: { ...STATUS_META.WEEKEND, label: STATUS_LABEL.WEEKEND },
  NO_DATA: { ...STATUS_META.NO_TIMESHEET, label: "No data", color: STATUS_META.ABSENT.color },
};

export function AttendanceCalendar({ employeeId, month, onMonthChange, onSelectDay, holidaysOnly = false }: {
  employeeId: number;
  month: string; // any date in the month
  onMonthChange: (month: string) => void;
  onSelectDay: (date: string) => void;
  holidaysOnly?: boolean;
}) {
  const today = todayInOffice();
  const first = startOfMonth(month);
  const last = endOfMonth(month);
  const end = minDate(last, today);
  const future = first > today;
  const days = useEmployeeDays(future || holidaysOnly ? undefined : employeeId, { start: first, end, page_size: 31, order: "asc" });
  const holidays = useOrganisationHolidays(first, last);
  const holidayNames = new Map(holidays.data?.map((holiday) => [holiday.holiday_date, holiday.name]));
  const byDate = new Map<string, DayRecord>((future ? [] : days.data?.items ?? []).map((d) => [d.date, d]));

  const lead = isoWeekday(first) - 1;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; d <= last; d = addDays(d, 1)) cells.push(d);

  return (
    <Card>
      <CardHeader
        title="Attendance calendar"
        subtitle={holidaysOnly ? "Holidays · attendance appears after a timesheet is imported" : "From the imported timesheets · select a day for details"}
        actions={
          <div className="flex items-center gap-1">
            <button className="rounded-md p-1.5 text-ink-2 hover:bg-surface-2" onClick={() => onMonthChange(addMonths(first, -1))} aria-label="Previous month">
              <ChevronLeft className="size-4" />
            </button>
            <span className="min-w-32 text-center text-sm font-medium text-ink" aria-live="polite">
              {monthLabel(first)}
            </span>
            <button
              className="rounded-md p-1.5 text-ink-2 hover:bg-surface-2 disabled:opacity-40"
              onClick={() => onMonthChange(addMonths(first, 1))}
              aria-label="Next month"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        }
      />
      {days.isError ? (
        <ErrorState error={days.error} onRetry={() => days.refetch()} />
      ) : (
        <div className="p-3 sm:p-4">
          <div role="grid" aria-label={"Attendance for " + monthLabel(first)} className="grid grid-cols-7 gap-1">
            {WEEKDAYS.map((w, i) => (
              <div key={w} role="columnheader" className={clsx("rounded pb-1 text-center text-[11px] font-medium", i >= 5 ? "bg-surface-2 text-ink" : "text-ink-3")}>
                {w}
              </div>
            ))}
            {cells.map((d, i) => {
              if (!d) return <div key={"e" + i} />;
              const rec = byDate.get(d);
              const weekend = isoWeekday(d) >= 6;
              const holidayName = holidayNames.get(d) ?? rec?.holiday_name;
              if (holidaysOnly && !holidayName) return <div key={d} aria-hidden />;
              const status = holidayName || rec?.status === "HOLIDAY" ? "HOLIDAY"
                : rec?.status === "PRESENT" ? "PRESENT"
                : weekend ? "WEEKEND" : "NO_DATA";
              const { color, icon: Icon, label: statusLabel } = CALENDAR_STATUS[status];
              const isFuture = d > today;
              const hours = status === "PRESENT" && rec?.hours_known ? formatMinutes(rec.net_minutes) : null;
              const label = [
                formatDate(d),
                statusLabel,
                holidayName,
                weekend && status !== "WEEKEND" ? "Weekend" : null,
                hours,
              ].filter(Boolean).join(", ");
              // A soft tint of the status colour, so the month reads at a glance (the icon and label still carry it).
              const tint = status !== "WEEKEND" ? `color-mix(in srgb, ${color} var(--cal-tint), transparent)` : undefined;
              const ring = tint ? `color-mix(in srgb, ${color} var(--cal-ring), transparent)` : undefined;
              const flagged = status === "PRESENT" && rec?.exceptions.some((e) => e !== "ABSENT");
              return (
                <button
                  key={d}
                  role="gridcell"
                  type="button"
                  disabled={!holidayName && (isFuture || !rec)}
                  onClick={() => onSelectDay(d)}
                  aria-label={label}
                  title={holidayName ?? undefined}
                  style={tint ? { background: tint, borderColor: d === today ? undefined : ring } : undefined}
                  className={clsx(
                    "relative flex aspect-square min-h-11 flex-col items-start justify-between rounded-lg border p-1.5 text-left transition-colors sm:aspect-[4/3]",
                    d === today ? "border-brand" : tint ? "border-transparent" : "border-line",
                    status === "WEEKEND" && "bg-surface-2",
                    holidayName || (rec && !isFuture) ? "hover:brightness-95" : "cursor-default",
                  )}
                >
                  <span className="tabular text-xs font-medium text-ink">{Number(d.slice(8))}</span>
                  {days.isLoading && !isFuture && status === "NO_DATA" ? (
                    <Skeleton className="h-3 w-full" />
                  ) : (
                    <span className="flex w-full items-center gap-1">
                      <Icon className="size-3.5 shrink-0" style={{ color }} aria-hidden />
                      <span className="tabular hidden truncate text-[10px] text-ink-2 md:inline">
                        {holidayName ?? hours ?? statusLabel}
                      </span>
                    </span>
                  )}
                  {flagged && <span aria-hidden className="absolute right-1.5 top-1.5 size-1.5 rounded-full" style={{ background: "var(--serious)" }} />}
                </button>
              );
            })}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-2">
            {Object.entries(CALENDAR_STATUS).filter(([status]) => !holidaysOnly || status === "HOLIDAY").map(([status, { color, icon: Icon, label }]) => (
              <li key={status} className="inline-flex items-center gap-1">
                <Icon className="size-3" style={{ color }} aria-hidden /> {label}
              </li>
            ))}
            {!holidaysOnly && <li className="inline-flex items-center gap-1">
              <span aria-hidden className="size-1.5 rounded-full" style={{ background: "var(--serious)" }} /> Has exceptions
            </li>}
          </ul>
        </div>
      )}
    </Card>
  );
}
