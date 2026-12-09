import { ArrowDown, ArrowUp } from "lucide-react";

import { formatAttendanceHours, formatMinutes, formatPercent } from "@/lib/format";
import type { DayStatus, TeamMember } from "@/lib/types";

type LogDay = {
  date: string;
  status: DayStatus;
  first_in: string | null;
  last_out: string | null;
  minutes: number | null;
  note: string | null;
  has_exception: boolean;
};

export type PersonAttendance = {
  member: TeamMember;
  wfo_days: number | null;
  working_days: number | null;
  average_net_minutes: number | null;
  present_days: number | null;
  absent_days: number;
  wfh_days: number;
  holiday_days: number;
  no_data_days: number;
  rows: LogDay[];
};

const STATUS: Record<DayStatus, [label: string, tone: string]> = {
  PRESENT: ["Office", "var(--st-present)"],
  WFH: ["WFH", "var(--st-wfh)"],
  ABSENT: ["Absent", "var(--st-absent)"],
  HOLIDAY: ["Holiday", "var(--st-holiday)"],
  WEEKEND: ["Weekend", "var(--st-off)"],
  LEAVE: ["Leave", "var(--st-leave)"],
  NO_TIMESHEET: ["No timesheet", "var(--st-pending)"],
  NOT_SCHEDULED: ["Not scheduled", "var(--st-off)"],
};

const OFFICE_TARGET = 12;
const OFFICE_NEAR_TARGET = 7;
const WEEKDAY = new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "UTC" });

export function AttendanceSummary({ data }: { data: PersonAttendance }) {
  const attendance = data.working_days && data.present_days !== null ? (data.present_days / data.working_days) * 100 : null;
  const stats = [
    ["Office days", `${data.wfo_days ?? "—"} / ${OFFICE_TARGET}`],
    ["Avg office hours / day", data.average_net_minutes == null
      ? data.wfo_days === null && data.no_data_days > 0 ? "No timesheet" : "Not recorded"
      : formatMinutes(data.average_net_minutes)],
    ["Attendance", data.working_days === null ? "—" : `${formatPercent(attendance)} (${data.present_days} / ${data.working_days})`],
    ["Absent", data.absent_days],
    ["WFH", data.wfh_days],
    ["Holiday", data.holiday_days],
    ["No timesheet", data.no_data_days],
  ];

  return (
    <dl aria-label="Attendance summary" className="flex flex-wrap items-center gap-y-3 border-t border-line bg-surface-2 px-1 py-3 sm:px-2">
      {stats.map(([label, value]) => (
        <div key={label} className="min-w-0 border-e border-line px-3 last:border-e-0 sm:px-4">
          <dt className="text-xs text-ink-3">{label}</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
      {!!data.working_days && data.wfo_days !== null && data.wfo_days < OFFICE_TARGET && (
        <div className="px-3 sm:px-4">
          <dt className="sr-only">Office target status</dt>
          <dd className="rounded-full border border-line-strong px-2 py-0.5 text-xs font-medium"
            style={{ color: data.wfo_days >= OFFICE_NEAR_TARGET ? "var(--warning)" : "var(--critical)" }}>
            {data.wfo_days >= OFFICE_NEAR_TARGET ? "Close to target" : "Below target"}
          </dd>
        </div>
      )}
    </dl>
  );
}

const CELL = "px-3 py-2 text-left";

export function AttendanceLog({ rows, order, onSort, showWeekends, onShowWeekends }: {
  rows?: LogDay[];
  order: "asc" | "desc";
  onSort: () => void;
  showWeekends: boolean;
  onShowWeekends: (show: boolean) => void;
}) {
  const SortIcon = order === "asc" ? ArrowUp : ArrowDown;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="person-daily-log" className="font-semibold">Daily log</h2>
        <label className="no-print inline-flex cursor-pointer items-center gap-2 text-xs text-ink-2">
          <input type="checkbox" checked={showWeekends} onChange={(event) => onShowWeekends(event.target.checked)} className="size-4 accent-brand" />
          Show weekends
        </label>
      </div>
      <div role="region" aria-labelledby="person-daily-log" tabIndex={0}
        className="max-h-(--table-height) overflow-auto rounded-control border border-line print:max-h-none print:overflow-visible">
        <table aria-busy={!rows} className="w-full border-separate border-spacing-0 text-label tabular-nums">
          <thead className="sticky top-0 z-10 bg-surface-2 text-xs text-ink-2 print:static">
            <tr>
              <th scope="col" aria-sort={order === "asc" ? "ascending" : "descending"} className={`${CELL} border-b border-line`}>
                <button type="button" onClick={onSort} className="inline-flex items-center gap-1 rounded-sm font-semibold hover:text-brand-text">
                  Date <SortIcon className="size-3" aria-hidden />
                </button>
              </th>
              {["Day", "Status", "In", "Out", "Hours", "Note"].map((column) => (
                <th scope="col" key={column} className={`${CELL} border-b border-line font-semibold`}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows?.map((row) => {
              const [label, tone] = STATUS[row.status];
              return (
                <tr key={row.date} className="[&>td]:border-t [&>td]:border-line hover:bg-surface-2 first:[&>td]:border-t-0">
                  <td className={`${CELL} whitespace-nowrap border-s-2`} style={{ borderInlineStartColor: row.has_exception ? "var(--serious)" : "transparent" }}>
                    <time dateTime={row.date}>{row.date}</time>
                  </td>
                  <td className={`${CELL} text-ink-3`}>{WEEKDAY.format(new Date(row.date))}</td>
                  <td className={CELL}><span className="whitespace-nowrap rounded-full border border-line px-2 py-0.5 text-xs font-medium" style={{ color: tone }}>{label}</span></td>
                  <td className={`${CELL} whitespace-nowrap`}>{row.first_in ?? "—"}</td>
                  <td className={`${CELL} whitespace-nowrap`}>{row.last_out ?? "—"}</td>
                  <td className={`${CELL} whitespace-nowrap`}>{formatAttendanceHours(row.status, row.minutes)}</td>
                  <td className={`${CELL} w-full min-w-32 text-ink-2 wrap-anywhere`}>{row.note ?? "—"}</td>
                </tr>
              );
            })}
            {rows?.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-ink-3">No days to show in this range.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
