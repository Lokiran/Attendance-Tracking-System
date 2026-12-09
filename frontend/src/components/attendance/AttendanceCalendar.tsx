import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { Card, CardHeader } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { STATUS_META } from "@/components/ui/StatusBadge";
import { addDays, addMonths, endOfMonth, isoWeekday, minDate, monthLabel, startOfMonth, todayInOffice } from "@/lib/dates";
import { formatDate, formatMinutes, STATUS_LABEL } from "@/lib/format";
import { calendarHolidayName, optionalLeaveName } from "@/lib/calendarHolidays";
import { useEmployeeDays, useOrganisationHolidays } from "@/lib/queries";
import type { DayRecord } from "@/lib/types";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PREVIOUS = [
  { label: "Previous year", offset: -12, icon: ChevronsLeft },
  { label: "Previous month", offset: -1, icon: ChevronLeft },
];
const NEXT = [
  { label: "Next month", offset: 1, icon: ChevronRight },
  { label: "Next year", offset: 12, icon: ChevronsRight },
];
const CALENDAR_STATUS = {
  PRESENT: { ...STATUS_META.PRESENT, label: "WFO" },
  HOLIDAY: { ...STATUS_META.HOLIDAY, label: STATUS_LABEL.HOLIDAY },
  OPTIONAL_LEAVE: { ...STATUS_META.LEAVE, label: "Optional leave" },
  WEEKEND: { ...STATUS_META.WEEKEND, label: STATUS_LABEL.WEEKEND },
  NO_DATA: { ...STATUS_META.NO_TIMESHEET, label: "No data" },
};
type CalendarStatus = keyof typeof CALENDAR_STATUS;
const STATUS_KEYS = Object.keys(CALENDAR_STATUS) as CalendarStatus[];

function calendarStatus(date: string, rec?: DayRecord, holidayName?: string, optionalName?: string): CalendarStatus {
  const weekend = isoWeekday(date) >= 6;
  if (!weekend && rec?.status === "PRESENT") return "PRESENT";
  if (holidayName || rec?.status === "HOLIDAY") return "HOLIDAY";
  if (optionalName) return "OPTIONAL_LEAVE";
  return weekend ? "WEEKEND" : "NO_DATA";
}

export function AttendanceCalendar({ employeeId, month, onMonthChange, onSelectDay, attendancePending = false }: {
  employeeId: number;
  month: string; // any date in the month
  onMonthChange: (month: string) => void;
  onSelectDay: (date: string) => void;
  attendancePending?: boolean;
}) {
  const [highlight, setHighlight] = useState<CalendarStatus | null>(null);
  const today = todayInOffice();
  const first = startOfMonth(month);
  const last = endOfMonth(month);
  const end = minDate(last, today);
  const calendarOnly = attendancePending || first > today;
  const days = useEmployeeDays(calendarOnly ? undefined : employeeId, { start: first, end, page_size: 31, order: "asc" });
  const holidays = useOrganisationHolidays(first, last);
  const holidayNames = new Map(holidays.data?.map((holiday) => [holiday.holiday_date, holiday.name]));
  const byDate = new Map<string, DayRecord>((calendarOnly || days.isPlaceholderData ? [] : days.data?.items ?? []).map((d) => [d.date, d]));
  const loading = !calendarOnly && (days.isLoading || days.isPlaceholderData);
  const unavailable = !calendarOnly && days.isError && !days.data;

  const lead = isoWeekday(first) - 1;
  const cells = Array.from({ length: Number(last.slice(8)) }, (_, i) => {
    const date = addDays(first, i);
    const rec = byDate.get(date);
    const holidayName = holidayNames.get(date) ?? rec?.holiday_name ?? calendarHolidayName(date);
    const optionalName = optionalLeaveName(date);
    return { date, rec, holidayName, optionalName, status: calendarStatus(date, rec, holidayName, optionalName) };
  });
  const counts = new Map<CalendarStatus, number>();
  for (const { status, optionalName } of cells) {
    counts.set(status, (counts.get(status) ?? 0) + 1);
    if (optionalName && status !== "OPTIONAL_LEAVE") counts.set("OPTIONAL_LEAVE", (counts.get("OPTIONAL_LEAVE") ?? 0) + 1);
  }
  const monthIndex = (Number(first.slice(0, 4)) - 1) * 12 + Number(first.slice(5, 7)) - 1;
  const navigationButton = ({ label, offset, icon: Icon }: { label: string; offset: number; icon: LucideIcon }) => (
    <button key={label} type="button" aria-label={label} title={label}
      disabled={monthIndex + offset < 0 || monthIndex + offset >= 9999 * 12}
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-control text-ink-2 hover:bg-surface-2 disabled:opacity-40"
      onClick={() => onMonthChange(addMonths(first, offset))}>
      <Icon className="size-4" aria-hidden />
    </button>
  );

  return (
    <Card className="flex flex-1 flex-col">
      <CardHeader
        title="Attendance calendar"
        subtitle={calendarOnly ? "Attendance appears after a timesheet is imported" : "Select a day for details or a status to highlight matching days"}
        actions={
          <div className="flex items-center">
            {PREVIOUS.map(navigationButton)}
            <span className="min-w-28 px-1 text-center text-sm font-medium text-ink" aria-live="polite">
              {monthLabel(first)}
            </span>
            {NEXT.map(navigationButton)}
          </div>
        }
      />
      {!calendarOnly && days.isError && <ErrorState error={days.error} onRetry={() => days.refetch()} />}
      <div className="space-y-3 p-3 sm:p-4">
        <div role="group" aria-label="Highlight calendar days by status" className="flex flex-wrap gap-1.5">
          {STATUS_KEYS.filter((status) => status !== "OPTIONAL_LEAVE" || counts.has(status)).map((status) => {
            const { color, icon: Icon, label } = CALENDAR_STATUS[status];
            const count = counts.get(status) ?? 0;
            const pending = status !== "WEEKEND" && (loading || unavailable || holidays.isLoading);
            return <button key={status} type="button" aria-pressed={highlight === status && count > 0} disabled={pending || count === 0}
              onClick={() => setHighlight(highlight === status ? null : status)}
              className="inline-flex min-h-7 items-center gap-1.5 rounded-control border border-line px-2 text-xs text-ink-2 enabled:hover:bg-surface-2 aria-pressed:border-brand aria-pressed:bg-brand-soft">
              <Icon className="size-3.5" style={{ color }} aria-hidden /> {label} <span className="font-semibold tabular-nums">{pending ? "—" : count}</span>
            </button>;
          })}
        </div>
        <div role="grid" aria-label={"Attendance for " + monthLabel(first)} aria-busy={loading || holidays.isLoading} className="grid grid-cols-7 gap-1">
          {WEEKDAYS.map((w, i) => (
            <div key={w} role="columnheader" className={clsx("rounded pb-1 text-center text-caption font-medium", i >= 5 ? "bg-surface-2 text-ink" : "text-ink-3")}>
              {w}
            </div>
          ))}
          {Array.from({ length: lead }, (_, i) => <div key={i} aria-hidden />)}
          {cells.map(({ date, rec, holidayName, optionalName, status }) => (
            <CalendarDayCell key={date} d={date} today={today} rec={rec} holidayName={holidayName} optionalName={optionalName} status={status}
              highlighted={highlight === status || (highlight === "OPTIONAL_LEAVE" && !!optionalName)}
              loading={loading} unavailable={unavailable} onSelectDay={onSelectDay} />
          ))}
        </div>
        {cells.some((cell) => cell.rec?.exceptions.some((e) => e !== "ABSENT")) && (
          <p className="flex items-center gap-1 text-caption text-ink-2">
            <span aria-hidden className="size-1.5 rounded-full" style={{ background: "var(--serious)" }} /> Has exceptions
          </p>
        )}
      </div>
    </Card>
  );
}

function CalendarDayCell({ d, today, rec, holidayName, optionalName, status, highlighted, loading, unavailable, onSelectDay }: {
  d: string;
  today: string;
  rec?: DayRecord;
  holidayName?: string;
  optionalName?: string;
  status: CalendarStatus;
  highlighted: boolean;
  loading: boolean;
  unavailable: boolean;
  onSelectDay: (date: string) => void;
}) {
  const { color, icon: Icon, label: calendarLabel } = CALENDAR_STATUS[status];
  const unknown = status === "NO_DATA";
  const statusLabel = unknown && unavailable ? "Attendance unavailable" : unknown && loading ? "Loading attendance" : calendarLabel;
  const hours = status === "PRESENT" && rec?.hours_known ? formatMinutes(rec.net_minutes) : null;
  const label = [
    formatDate(d),
    statusLabel,
    holidayName,
    optionalName && (status === "OPTIONAL_LEAVE" ? optionalName : `Optional leave: ${optionalName}`),
    status === "HOLIDAY" && isoWeekday(d) >= 6 ? STATUS_LABEL.WEEKEND : null,
    hours,
    status === "PRESENT" && !rec?.hours_known ? "Office hours not recorded" : null,
  ].filter(Boolean).join(", ");
  // A soft tint of the status colour, so the month reads at a glance (the icon and label still carry it).
  const tint = status !== "WEEKEND" ? `color-mix(in srgb, ${color} var(--cal-tint), transparent)` : undefined;
  const ring = tint ? `color-mix(in srgb, ${color} var(--cal-ring), transparent)` : undefined;
  const flagged = rec?.exceptions.some((e) => e !== "ABSENT");
  return (
    <button
      role="gridcell"
      type="button"
      disabled={unknown && (loading || unavailable)}
      onClick={() => onSelectDay(d)}
      aria-label={label}
      aria-selected={highlighted}
      aria-current={d === today ? "date" : undefined}
      title={holidayName ?? optionalName}
      style={tint ? { background: tint, borderColor: d === today ? undefined : ring } : undefined}
      className={clsx(
        "relative flex aspect-square min-h-11 flex-col items-start justify-between rounded-control border p-1.5 text-left transition-colors duration-(--motion-ui) sm:aspect-auto sm:min-h-14",
        d === today ? "border-brand" : tint ? "border-transparent" : "border-line",
        status === "WEEKEND" && "bg-surface-2",
        "hover:brightness-95",
        highlighted && "ring-2 ring-inset ring-brand",
      )}
    >
      <span className="tabular text-xs font-medium text-ink">{Number(d.slice(8))}</span>
      {loading && unknown ? (
        <Skeleton className="h-3 w-full" />
      ) : (
        <span className="flex w-full items-center gap-1">
          <Icon className="size-3.5 shrink-0" style={{ color }} aria-hidden />
          <span className={clsx("tabular truncate text-micro text-ink-2", status !== "OPTIONAL_LEAVE" && "hidden md:inline")}>
            {status === "HOLIDAY" ? holidayName ?? statusLabel : status === "OPTIONAL_LEAVE" ? optionalName : hours ?? statusLabel}
          </span>
        </span>
      )}
      {optionalName && status !== "OPTIONAL_LEAVE" && (
        <span className="w-full truncate text-caption text-ink-2" aria-hidden>{optionalName}</span>
      )}
      {flagged && <span aria-hidden className="absolute right-1.5 top-1.5 size-1.5 rounded-full" style={{ background: "var(--serious)" }} />}
    </button>
  );
}
