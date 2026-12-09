import { clsx } from "clsx";
import { ArrowUpRight, Building2, CalendarCheck2, CalendarX2, Clock3, Gauge, Home, Plane, PartyPopper } from "lucide-react";
import type { ReactNode } from "react";

import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { bandMessage, WfoBandPill, WfoTargetBar } from "@/components/wfo/WfoParts";
import { addDays, isoWeekday } from "@/lib/dates";
import { LOWER_OFFICE_HOURS_REFERENCE_MINUTES, OFFICE_HOURS_REFERENCE_MINUTES } from "@/lib/attendanceTargets";
import { formatMinutes, formatPercent } from "@/lib/format";
import { useOrganisationHolidays } from "@/lib/queries";
import type { DayStatus, Summary } from "@/lib/types";

const days = (n: number) => (n === 1 ? "1 day" : `${n} days`);

/** What a click on a panel opens. */
export type OverviewTarget = "wfo" | "hours" | "days";

/**
 * One KPI panel. Every panel has the same rows at the same heights - title, big figure, bar, two lines of context,
 * and a footer of small figures pinned to the bottom - so the three panels line up across the row. The top part is
 * one button (it opens the matching detail below); footer figures can be buttons of their own (filters).
 */
function Panel({ title, icon, badge, value, unit, bar, caption, footer, onOpen, active, openLabel, cols = 4 }: {
  title: string;
  icon: ReactNode;
  badge?: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  bar?: ReactNode;
  caption?: ReactNode;
  footer: ReactNode;
  onOpen?: () => void;
  active?: boolean;
  openLabel: string;
  cols?: 2 | 4;
}) {
  const top = (
    <>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium text-ink-2">
          <span className="text-ink-3" aria-hidden>{icon}</span>
          {title}
        </h2>
        <span className="flex items-center gap-2">
          {badge}
          {onOpen && (
            <ArrowUpRight aria-hidden className="size-4 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
          )}
        </span>
      </div>
      <div className="mt-2 flex min-h-10 flex-wrap items-baseline gap-x-2">
        <span className="tabular whitespace-nowrap text-4xl font-semibold tracking-tight text-ink">{value}</span>
        {unit && <span className="text-sm text-ink-2">{unit}</span>}
      </div>
      <div className="mt-2 h-2.5">{bar ?? <div className="h-2.5 rounded-full bg-surface-3" aria-hidden />}</div>
      <p className="mt-2 text-sm leading-5 text-ink-2">{caption}</p>
    </>
  );
  return (
    <Card className={clsx("flex flex-col transition-shadow lg:col-span-4", active && "ring-2 ring-brand")}>
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          aria-label={openLabel}
          aria-expanded={active}
          className="group rounded-t-panel px-4 py-3 text-left transition-colors duration-(--motion-ui) hover:bg-surface-2/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand sm:px-5 sm:py-4"
        >
          {top}
        </button>
      ) : (
        <div className="px-4 py-3 sm:px-5 sm:py-4">{top}</div>
      )}
      <div className={clsx("mt-auto grid gap-1 border-t border-line px-3 py-2", cols === 2 ? "grid-cols-2" : "grid-cols-4")}>{footer}</div>
    </Card>
  );
}

function Bar({ value, max, label, color = "var(--brand)" }: { value: number; max: number; label: string; color?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="h-2.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label={label}
      aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)}>
      <div className="h-full rounded-full transition-[width]" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

/** A small figure in a panel footer; a button when it filters the history. */
function Stat({ label, value, icon, color, onClick, pressed, title, span = 1 }: {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  color?: string;
  onClick?: () => void;
  pressed?: boolean;
  title?: string;
  span?: 1 | 2;
}) {
  const body = (
    <>
      <span className="tabular block truncate text-base font-semibold text-ink">{value}</span>
      <span className="flex items-center gap-1 whitespace-nowrap text-xs text-ink-3">
        {icon && <span style={{ color }} aria-hidden>{icon}</span>}
        {label}
      </span>
    </>
  );
  const cls = clsx("min-w-0 rounded-md px-2 py-1 text-left", span === 2 && "col-span-2");
  if (!onClick) return <div className={cls} title={title}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      title={title}
      className={clsx(cls, "transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
        pressed && "bg-brand-soft ring-1 ring-brand")}
    >
      {body}
    </button>
  );
}

/**
 * The three panels at the top of an employee's dashboard: WFO target, office hours, attendance.
 * Clicking a panel opens its detail (`onOpen`); the day counts filter the history (`onFilter`).
 */
export function AttendanceOverview({ s, onOpen, active, onFilter, filter }: {
  s?: Summary;
  onOpen?: (target: OverviewTarget) => void;
  active?: OverviewTarget | null;
  onFilter?: (f: { status?: DayStatus | ""; exceptions?: boolean }) => void;
  filter?: { status: DayStatus | ""; exceptions: boolean };
}) {
  const needsCalendarCount = !!s?.wfo && s.wfo.calendar_working_days === undefined;
  const holidays = useOrganisationHolidays(needsCalendarCount ? s.start : "", needsCalendarCount ? s.end : "");
  if (!s) {
    return (
      <div className="grid gap-4 lg:grid-cols-12">
        {[0, 1, 2].map((i) => <Card key={i} className="p-5 lg:col-span-4"><Skeleton className="h-40" /></Card>)}
      </div>
    );
  }
  const w = s.wfo;
  let workingDays = w?.calendar_working_days;
  if (needsCalendarCount && holidays.data) {
    const holidayDates = new Set(holidays.data.map((holiday) => holiday.holiday_date));
    workingDays = 0;
    for (let date = s.start; date <= s.end; date = addDays(date, 1)) {
      if (isoWeekday(date) <= 5 && !holidayDates.has(date)) workingDays++;
    }
  }
  const attendanceRate = w && workingDays ? (w.wfo_days / workingDays) * 100 : null;
  const shiftPerDay = s.expected_days ? Math.round(s.required_minutes / s.expected_days) : null;
  const avg = s.hours_days > 0 ? s.average_net_minutes : null;
  const noTimesheet = s.no_timesheet_days > 0 && !(s.present_days || s.absent_days || s.wfh_days || s.leave_days);
  const aboveUpperReference = s.net_minutes >= OFFICE_HOURS_REFERENCE_MINUTES * s.hours_days;
  const aboveLowerReference = s.net_minutes >= LOWER_OFFICE_HOURS_REFERENCE_MINUTES * s.hours_days;
  const averageColor = aboveUpperReference ? "var(--good)" : aboveLowerReference ? "var(--warning)" : "var(--critical)";
  const toggle = (status: DayStatus) => onFilter?.({ status: filter?.status === status ? "" : status, exceptions: false });
  const filterProps = (status: DayStatus) => onFilter ? { onClick: () => toggle(status), pressed: filter?.status === status } : {};

  return (
    <div className="grid gap-3 lg:grid-cols-12 xl:gap-4">
      {w ? (
        <Panel
          title="Work from office"
          icon={<Building2 className="size-4" />}
          badge={<WfoBandPill band={w.wfo_band} />}
          value={w.wfo_days}
          unit={w.required_days > 0 ? `of ${days(w.required_days)} required` : "office days"}
          bar={w.required_days > 0 && <WfoTargetBar wfo={w.wfo_days} required={w.required_days} band={w.wfo_band}
            label={`WFO days: ${w.wfo_days} of ${w.required_days} required`} />}
          caption={w.required_days === 0 ? "No office days required for this period."
            : w.shortfall_days > 0 ? `${days(w.shortfall_days)} of office attendance still needed`
              : bandMessage(w.wfo_days, w.required_days)}
          onOpen={onOpen && (() => onOpen("wfo"))}
          active={active === "wfo"}
          openLabel="Work from office: show week by week"
          cols={2}
          footer={<>
            <Stat label="Working days" value={workingDays ?? "—"}
              title={needsCalendarCount ? "Monday through Friday, excluding organisation holidays" : "Monday through Friday, excluding applicable holidays"} />
            <Stat label={w.shortfall_days > 0 ? "Short by" : "Required"} value={w.shortfall_days > 0 ? days(w.shortfall_days) : w.required_days} />
          </>}
        />
      ) : (
        <Panel title="Work from office" icon={<Building2 className="size-4" />} value="—" caption="No WFO figures for this period."
          openLabel="Work from office" footer={<Stat label="Office days" value={s.present_days} />} />
      )}

      <Panel
        title="Average office hours"
        icon={<Clock3 className="size-4" />}
        badge={avg !== null && (
          <span className="whitespace-nowrap rounded-full border border-line px-2 py-0.5 text-xs font-medium" style={{ color: averageColor }}>
            {aboveUpperReference ? "7h or more" : aboveLowerReference ? "4h to under 7h" : "Under 4h"}
          </span>
        )}
        value={avg !== null ? formatMinutes(avg) : <span className="text-2xl font-medium text-ink-2">{noTimesheet ? "No timesheet" : "Not recorded"}</span>}
        unit={avg !== null ? (shiftPerDay ? `per day · shift ${formatMinutes(shiftPerDay)}` : "per day") : undefined}
        bar={avg !== null ? <Bar value={avg} max={OFFICE_HOURS_REFERENCE_MINUTES} label="Average office hours against a 7-hour reference" color={averageColor} /> : undefined}
        caption={avg !== null
          ? <>7h reference · {formatMinutes(s.net_minutes)} recorded across {days(s.hours_days)}</>
          : <span className="text-ink-3">Office hours appear when the timesheet includes hours or arrival and leaving times.</span>}
        onOpen={onOpen && avg !== null ? () => onOpen("hours") : undefined}
        active={active === "hours"}
        openLabel="Average office hours: show hours per day"
        cols={2}
        footer={<>
          <Stat label="Required this period" value="4h" title="Minimum average office hours per day" />
          <Stat label={s.variance_minutes < 0 ? "Below shift" : "Above shift"} value={avg !== null ? formatMinutes(Math.abs(s.variance_minutes)) : "—"}
            title="Recorded office time against the shift hours of the same days" />
        </>}
      />

      <Panel
        title="Attendance"
        icon={<Gauge className="size-4" />}
        value={formatPercent(attendanceRate)}
        unit={w && workingDays !== undefined ? `${w.wfo_days} of ${workingDays} working days` : undefined}
        bar={<Bar value={attendanceRate ?? 0} max={100} label="Attendance rate" />}
        caption={s.no_timesheet_days
          ? <span className="text-ink-3">{days(s.no_timesheet_days)} not in a timesheet yet</span>
          : <span className="text-ink-3">Click a count below to list those days</span>}
        onOpen={onOpen && (() => onOpen("days"))}
        active={active === "days"}
        openLabel="Attendance: show the attendance history"
        footer={<>
          <Stat label="Office" value={s.present_days} color="var(--st-present)" icon={<CalendarCheck2 className="size-3.5" />} {...filterProps("PRESENT")} />
          <Stat label="Absent" value={s.absent_days} color="var(--st-absent)" icon={<CalendarX2 className="size-3.5" />} {...filterProps("ABSENT")} />
          <Stat label="Holiday" value={s.holiday_days} color="var(--st-holiday)" icon={<PartyPopper className="size-3.5" />} {...filterProps("HOLIDAY")} />
          {/* Leave only comes from imported files: shown when there is any, WFH otherwise. */}
          {s.leave_days > 0 && !s.wfh_days
            ? <Stat label="Leave" value={s.leave_days} color="var(--st-leave)" icon={<Plane className="size-3.5" />} {...filterProps("LEAVE")} />
            : <Stat label="WFH" value={s.wfh_days} color="var(--st-wfh)" icon={<Home className="size-3.5" />} {...filterProps("WFH")} />}
        </>}
      />
    </div>
  );
}
