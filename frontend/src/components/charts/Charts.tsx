/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { clockTime, formatAttendanceHours, formatDate, formatMinutes, minutesOfDay, signedMinutes, STATUS_LABEL } from "@/lib/format";
import type { DayRecord, DayStatus, MonthSummary, TrendBucket, WfoBand } from "@/lib/types";

import { STATUS_META } from "../ui/StatusBadge";

const axis = { stroke: "var(--chart-axis)", fontSize: 11, tickLine: false, axisLine: false } as const;
const grid = <CartesianGrid stroke="var(--chart-grid)" vertical={false} />;
const cursor = { fill: "var(--surface-2)" };

/** Shared tooltip: values in text ink, a colour chip carries series identity. */
function Tip({ active, payload, label, title, rows }: {
  active?: boolean;
  payload?: any[];
  label?: any;
  title?: (label: any, payload: any[]) => ReactNode;
  rows?: (payload: any[]) => { label: string; value: string; color?: string }[];
}) {
  if (!active || !payload?.length) return null;
  const items = rows
    ? rows(payload)
    : payload.map((p) => ({ label: String(p.name), value: String(p.value), color: p.color ?? p.fill }));
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-medium text-ink">{title ? title(label, payload) : label}</div>
      {items.map((r) => (
        <div key={r.label} className="flex items-center gap-2 text-ink-2">
          {r.color && <span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: r.color }} />}
          <span>{r.label}</span>
          <span className="tabular ml-auto pl-3 font-medium text-ink">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

const shortDate = (d: string) => formatDate(d, { year: undefined });

const BAND_COLOR: Record<WfoBand, string> = { MET: "var(--good)", NEAR: "var(--warning)", BELOW: "var(--critical)" };
const BAND_TEXT: Record<WfoBand, string> = { MET: "On target", NEAR: "Close", BELOW: "Below target" };

export function MonthlyAttendanceLine({ months, metric, referenceHours, selected, onSelect }: {
  months: MonthSummary[];
  selected: string;
  onSelect: (month: MonthSummary) => void;
} & ({ metric: "days"; referenceHours?: never } | { metric: "hours"; referenceHours: number })) {
  const isHours = metric === "hours";
  const label = isHours ? "Average office hours" : "WFO days";
  const color = isHours ? "var(--series-3)" : "var(--series-1)";
  const data = months.map((month) => ({
    ...month,
    value: !month.covered ? null : isHours ? (month.average_net_minutes === null ? null : month.average_net_minutes / 60) : month.office_days,
    target: !isHours && month.covered ? month.required_days : null,
  }));
  const max = Math.max(referenceHours ?? 0, ...data.map((point) => Math.max(point.value ?? 0, point.target ?? 0)));
  return (
    <ResponsiveContainer>
      <LineChart data={data} margin={{ top: 9, right: 12, bottom: 0, left: 0 }} onClick={(state) => {
        const month = typeof state.activeLabel === "string" ? data.find((point) => point.label === state.activeLabel) : undefined;
        if (month?.covered) onSelect(month);
      }}>
        {grid}
        <XAxis dataKey="label" {...axis} minTickGap={12} tickFormatter={(month: string) => month.split(" ")[0]} />
        <YAxis {...axis} width={32} allowDecimals={false} domain={[0, Math.ceil((max + 1) / 4) * 4]}
          tickFormatter={(value: number) => isHours ? `${value}h` : String(value)} />
        <Tooltip content={<Tip rows={(items) => {
          const month = items[0].payload as MonthSummary;
          return isHours ? [{ label, color, value: formatMinutes(month.average_net_minutes) }] : [
            { label, color, value: `${month.office_days} / ${month.required_days} days` },
            { label: "Status", color: BAND_COLOR[month.wfo_band], value: BAND_TEXT[month.wfo_band] },
          ];
        }} />} />
        {isHours ? <ReferenceLine y={referenceHours} stroke="var(--text-3)" strokeDasharray="4 4" /> : (
          <Line name="Required days" dataKey="target" stroke="var(--text-3)" strokeDasharray="4 4"
            dot={{ r: 2 }} isAnimationActive={false} connectNulls={false} />
        )}
        {data.some((point) => point.label === selected) && <ReferenceLine x={selected} stroke="var(--border-strong)" />}
        <Line name={label} dataKey="value" stroke={color} strokeWidth={2} dot={{ r: 3, fill: color }}
          activeDot={{ r: 6, cursor: "pointer" }} isAnimationActive={false} connectNulls={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Office (WFO) days per month, each bar in its status colour, with the days required as a dashed line.
 *  Months without a timesheet for this person show no bar. */
export function OfficeDaysByMonthChart({ months, onSelect }: { months: MonthSummary[]; onSelect?: (m: MonthSummary) => void }) {
  const data = months.map((m) => ({ ...m, value: m.covered ? m.office_days : 0, month: m.label.split(" ")[0] }));
  const required = Math.max(0, ...months.filter((m) => m.covered && !m.partial).map((m) => m.required_days));
  const top = Math.max(required, ...data.map((d) => d.value), 1);
  return (
    <ResponsiveContainer>
      <BarChart
        data={data}
        margin={{ top: 18, right: 12, bottom: 0, left: -20 }}
        onClick={(s: any) => {
          const idx = s?.activeTooltipIndex ?? s?.activeIndex;
          if (onSelect && idx !== undefined && idx !== null && data[Number(idx)]?.covered) onSelect(data[Number(idx)]);
        }}
      >
        {grid}
        <XAxis dataKey="month" {...axis} />
        <YAxis {...axis} allowDecimals={false} domain={[0, Math.ceil((top + 2) / 4) * 4]} />
        <Tooltip
          cursor={cursor}
          content={
            <Tip
              title={(_l, p) => (p[0].payload as MonthSummary).label}
              rows={(p) => {
                const m = p[0].payload as MonthSummary;
                if (!m.covered) return [{ label: "No timesheet for this month", value: "" }];
                return [
                  { label: "Office days", value: `${m.office_days} of ${m.required_days} required`, color: BAND_COLOR[m.wfo_band] },
                  { label: "Status", value: BAND_TEXT[m.wfo_band] },
                  { label: "Attendance", value: m.attendance_percentage === null ? "—" : m.attendance_percentage + "%" },
                  { label: "Average office hours", value: m.average_net_minutes === null ? "Not recorded" : formatMinutes(m.average_net_minutes) },
                ];
              }}
            />
          }
        />
        {required > 0 && (
          <ReferenceLine y={required} stroke="var(--text-2)" strokeDasharray="5 4" />
        )}
        <Bar isAnimationActive={false} dataKey="value" name="Office days" radius={[4, 4, 0, 0]} maxBarSize={44} cursor={onSelect ? "pointer" : undefined}>
          {data.map((d) => <Cell key={d.label} fill={BAND_COLOR[d.wfo_band]} />)}
          <LabelList dataKey="value" position="top" fontSize={11} fill="var(--text)"
            formatter={(v: any) => (Number(v) > 0 ? v : "")} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Net hours per day (single series) with the required hours as a dashed reference. */
export function DailyHoursChart({ days, onSelectDay, averageMinutes }: { days: DayRecord[]; onSelectDay?: (date: string) => void; averageMinutes?: number | null }) {
  // Working days (and any day with hours): weekends without hours would only add empty slots.
  const data = days.filter((d) => d.scheduled_workday || d.hours_known)
    .map((d) => ({ ...d, hours: d.hours_known ? d.net_minutes / 60 : null }));
  const required = Math.max(0, ...days.map((d) => d.required_minutes)) / 60;
  const avg = averageMinutes == null ? null : averageMinutes / 60;
  return (
    <ResponsiveContainer>
      <BarChart data={data} margin={{ top: 12, right: 20, bottom: 8, left: 4 }}>
        {grid}
        <XAxis dataKey="date" tickFormatter={shortDate} {...axis} interval="preserveStartEnd" minTickGap={12} tickMargin={8} />
        <YAxis {...axis} unit="h" width={38} allowDecimals={false} />
        <Tooltip filterNull={false}
          cursor={cursor}
          content={
            <Tip
              title={(l) => formatDate(l, { weekday: "short" })}
              rows={(p) => {
                const d = p[0].payload as DayRecord;
                return [
                  { label: "Net time", value: formatAttendanceHours(d.status, d.hours_known ? d.net_minutes : null), color: "var(--series-1)" },
                  { label: "Required", value: formatMinutes(d.required_minutes) },
                  { label: "Status", value: STATUS_LABEL[d.status] },
                ];
              }}
            />
          }
        />
        {required > 0 && (
          <ReferenceLine y={required} stroke="var(--text-3)" strokeDasharray="4 4" label={{ value: "Shift", position: "insideTopRight", fill: "var(--text-3)", fontSize: 11 }} />
        )}
        {avg !== null && Math.abs(avg - required) > 0.75 && ( /* closer than that, the two labels would collide */
          <ReferenceLine y={avg} stroke="var(--series-1)" strokeDasharray="2 3" label={{ value: "Your avg", position: "insideTopRight", fill: "var(--text-2)", fontSize: 11 }} />
        )}
        <Bar isAnimationActive={false}
          dataKey="hours"
          name="Net hours"
          fill="var(--series-1)"
          radius={[4, 4, 0, 0]}
          maxBarSize={22}
          minPointSize={(value) => value === 0 ? 3 : 0}
          cursor={onSelectDay ? "pointer" : undefined}
          onClick={(d: any) => onSelectDay?.(d?.payload?.date ?? d?.date)}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Arrival to leaving per day as a floating bar (one series), over the shift window drawn as a band, with the
 *  late-arrival line. Time of day runs downwards like a day planner. */
export function InOutChart({ days, shift, graceMinutes = 0, onSelectDay }: {
  days: DayRecord[];
  shift?: { start: number; end: number } | null;
  graceMinutes?: number;
  onSelectDay?: (date: string) => void;
}) {
  const data = days
    .map((d) => ({ ...d, inMin: minutesOfDay(d.first_in), outMin: minutesOfDay(d.last_out) }))
    .filter((d) => d.inMin !== null)
    .map((d) => ({ ...d, range: [d.inMin!, d.outMin !== null && d.outMin > d.inMin! ? d.outMin : d.inMin! + 10] as [number, number] }));
  const lows = data.map((d) => d.range[0]).concat(shift ? [shift.start] : []);
  const highs = data.map((d) => d.range[1]).concat(shift ? [shift.end] : []);
  const lo = Math.max(0, Math.floor((Math.min(...lows) - 30) / 60) * 60);
  const hi = Math.min(24 * 60, Math.ceil((Math.max(...highs) + 30) / 60) * 60);
  const ticks: number[] = [];
  for (let t = lo; t <= hi; t += hi - lo > 10 * 60 ? 120 : 60) ticks.push(t);
  const hourLabel = (m: number) => clockTime(m).replace(":00", "").replace(/^0/, "");
  const lateAfter = shift ? shift.start + graceMinutes : null;
  return (
    <ResponsiveContainer>
      <BarChart data={data} margin={{ top: 12, right: 20, bottom: 8, left: 4 }}>
        {grid}
        <XAxis dataKey="date" tickFormatter={shortDate} {...axis} interval="preserveStartEnd" minTickGap={12} tickMargin={8} />
        <YAxis {...axis} reversed domain={[lo, hi]} ticks={ticks} tickFormatter={hourLabel} width={48} />
        {shift && (
          <ReferenceArea y1={shift.start} y2={shift.end} fill="var(--surface-3)" fillOpacity={0.7} ifOverflow="extendDomain"
            label={{ value: "Shift", position: "insideTopRight", fill: "var(--text-3)", fontSize: 11 }} />
        )}
        {lateAfter !== null && (
          <ReferenceLine y={lateAfter} stroke="var(--serious)" strokeDasharray="4 4"
            label={{ value: "Late after", position: "insideTopRight", fill: "var(--text-3)", fontSize: 11 }} />
        )}
        <Tooltip
          cursor={cursor}
          content={
            <Tip
              title={(l) => formatDate(l, { weekday: "short" })}
              rows={(p) => {
                const d = p[0].payload as DayRecord & { inMin: number; outMin: number | null };
                return [
                  { label: "In", value: clockTime(d.inMin), color: "var(--series-1)" },
                  { label: "Out", value: d.outMin !== null ? clockTime(d.outMin) : "—" },
                  { label: "Office hours", value: d.hours_known ? formatMinutes(d.net_minutes) : "Not recorded" },
                  ...(lateAfter !== null ? [{ label: "Arrival", value: d.inMin > lateAfter ? signedMinutes(d.inMin - (shift?.start ?? 0), "after shift start") : "On time" }] : []),
                ];
              }}
            />
          }
        />
        <Bar isAnimationActive={false} dataKey="range" name="In to out" fill="var(--series-1)" radius={4} maxBarSize={18}
          cursor={onSelectDay ? "pointer" : undefined} onClick={(d: any) => onSelectDay?.(d?.payload?.date ?? d?.date)} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Actual (net) vs required hours per bucket: two series, one unit, one axis. */
export function ActualVsRequiredChart({ items }: { items: TrendBucket[] }) {
  // Required hours of the days whose hours the timesheet recorded, so actual and required compare like with like.
  const data = items.map((b) => ({ label: b.label, actual: +(b.net_minutes / 60).toFixed(1), required: +(b.hours_required_minutes / 60).toFixed(1) }));
  return (
    <ResponsiveContainer>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }} barGap={2}>
        {grid}
        <XAxis dataKey="label" {...axis} minTickGap={8} />
        <YAxis {...axis} unit="h" />
        <Tooltip cursor={cursor} content={<Tip rows={(p) => p.map((x) => ({ label: x.name, value: x.value + " h", color: x.color }))} />} />
        <Bar isAnimationActive={false} dataKey="actual" name="Actual (net)" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={20} />
        <Bar isAnimationActive={false} dataKey="required" name="Required" fill="var(--series-2)" radius={[4, 4, 0, 0]} maxBarSize={20} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Attendance % over time (0–100). */
export function AttendanceTrendChart({ items, onSelect }: { items: TrendBucket[]; onSelect?: (b: TrendBucket) => void }) {
  const data = items.map((b) => ({ ...b, pct: b.attendance_percentage }));
  return (
    <ResponsiveContainer>
      <LineChart
        data={data}
        margin={{ top: 8, right: 12, bottom: 0, left: -12 }}
        onClick={(s: any) => {
          const idx = s?.activeTooltipIndex ?? s?.activeIndex;
          if (onSelect && idx !== undefined && idx !== null && data[Number(idx)]) onSelect(data[Number(idx)]);
        }}
      >
        {grid}
        <XAxis dataKey="label" {...axis} minTickGap={16} />
        <YAxis {...axis} domain={[0, 100]} unit="%" />
        <Tooltip
          cursor={{ stroke: "var(--border-strong)" }}
          content={
            <Tip
              rows={(p) => {
                const b = p[0].payload as TrendBucket;
                return [
                  { label: "Attendance", value: b.attendance_percentage === null ? "—" : b.attendance_percentage + "%", color: "var(--series-1)" },
                  { label: "Office days / days counted", value: b.present_expected + " / " + b.expected },
                  { label: "Avg net / day", value: formatMinutes(b.average_net_minutes) },
                ];
              }}
            />
          }
        />
        <Line isAnimationActive={false}
          type="monotone"
          dataKey="pct"
          name="Attendance %"
          stroke="var(--series-1)"
          strokeWidth={2}
          dot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)", fill: "var(--series-1)" }}
          activeDot={{ r: 6, strokeWidth: 2, stroke: "var(--surface)" }}
          connectNulls
          cursor={onSelect ? "pointer" : undefined}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Day-status distribution as horizontal bars (status colours + icons in the legend/labels). */
export function StatusDistributionChart({ data, onSelect }: {
  data: { status: DayStatus; count: number }[];
  onSelect?: (s: DayStatus) => void;
}) {
  const rows = data.filter((d) => d.count > 0).map((d) => ({ ...d, label: STATUS_LABEL[d.status] }));
  return (
    <ResponsiveContainer>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 36, bottom: 0, left: 8 }}>
        <XAxis type="number" hide allowDecimals={false} />
        <YAxis type="category" dataKey="label" {...axis} width={96} />
        <Tooltip cursor={cursor} content={<Tip rows={(p) => [{ label: "Days", value: String(p[0].value), color: p[0].payload && STATUS_META[p[0].payload.status as DayStatus].color }]} />} />
        <Bar isAnimationActive={false} dataKey="count" name="Days" radius={[0, 4, 4, 0]} maxBarSize={18} cursor={onSelect ? "pointer" : undefined} onClick={(d: any) => onSelect?.(d?.payload?.status ?? d?.status)}>
          {rows.map((r) => (
            <Cell key={r.status} fill={STATUS_META[r.status].color} />
          ))}
          <LabelList dataKey="count" position="right" fill="var(--text-2)" fontSize={11} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// Present / WFH / Absent: adjacent pairs validated with the dataviz palette checker (light and dark).
export const TEAM_STACK = [
  { key: "present", label: "Present", color: "var(--st-present)" },
  { key: "wfh", label: "WFH", color: "var(--st-wfh)" },
  { key: "absent", label: "Absent", color: "var(--st-absent)" },
] as const;

/** People per status per day, stacked; click a day to drill down. */
export function TeamDailyChart({ items, onSelectDate }: { items: TrendBucket[]; onSelectDate?: (d: string) => void }) {
  return (
    <ResponsiveContainer>
      <BarChart data={items} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
        {grid}
        <XAxis dataKey="start" tickFormatter={shortDate} {...axis} minTickGap={16} />
        <YAxis {...axis} allowDecimals={false} />
        <Tooltip cursor={cursor} content={<Tip title={(l) => formatDate(l, { weekday: "short" })} rows={(p) => [...p].reverse().map((x) => ({ label: x.name, value: String(x.value), color: x.color }))} />} />
        {TEAM_STACK.map((s, i) => (
          <Bar isAnimationActive={false}
            key={s.key}
            dataKey={s.key}
            name={s.label}
            stackId="a"
            fill={s.color}
            stroke="var(--surface)"
            strokeWidth={1}
            maxBarSize={26}
            radius={i === TEAM_STACK.length - 1 ? [4, 4, 0, 0] : undefined}
            cursor={onSelectDate ? "pointer" : undefined}
            onClick={(d: any) => onSelectDate?.(d?.payload?.start ?? d?.start)}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export const EXCEPTION_SERIES = [
  { key: "late", label: "Late arrival", color: "var(--series-1)" },
  { key: "short_hours", label: "Short hours", color: "var(--series-2)" },
] as const;

export function ExceptionTrendChart({ items }: { items: TrendBucket[] }) {
  return (
    <ResponsiveContainer>
      <BarChart data={items} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
        {grid}
        <XAxis dataKey="label" {...axis} minTickGap={8} />
        <YAxis {...axis} allowDecimals={false} />
        <Tooltip cursor={cursor} content={<Tip rows={(p) => p.map((x) => ({ label: x.name, value: String(x.value), color: x.color }))} />} />
        {EXCEPTION_SERIES.map((s) => (
          <Bar isAnimationActive={false} key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={16} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Ranked horizontal bars for comparisons (employees, departments, managers). */
export function RankedBarChart({ data, unit, onSelect, color = "var(--series-1)", max }: {
  data: { id: number | string | null; label: string; value: number | null; hint?: string }[];
  unit: "h" | "%";
  onSelect?: (id: number | string | null) => void;
  color?: string;
  max?: number;
}) {
  const rows = data.filter((d) => d.value !== null);
  const fmt = (v: number) => (unit === "%" ? v.toFixed(1) + "%" : v.toFixed(1) + " h");
  return (
    <ResponsiveContainer>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 48, bottom: 0, left: 8 }}>
        <XAxis type="number" hide domain={[0, max ?? "auto"]} />
        <YAxis type="category" dataKey="label" {...axis} width={120} interval={0} />
        <Tooltip
          cursor={cursor}
          content={<Tip rows={(p) => [{ label: unit === "%" ? "Attendance" : "Avg net / day", value: fmt(p[0].value), color }, ...(p[0].payload.hint ? [{ label: "", value: p[0].payload.hint }] : [])]} />}
        />
        <Bar isAnimationActive={false} dataKey="value" fill={color} radius={[0, 4, 4, 0]} maxBarSize={16} cursor={onSelect ? "pointer" : undefined} onClick={(d: any) => onSelect?.(d?.payload?.id ?? d?.id)}>
          <LabelList dataKey="value" position="right" fill="var(--text-2)" fontSize={11} formatter={(v: any) => (typeof v === "number" ? fmt(v) : "")} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Histogram of employees by attendance-percentage band. */
export function DistributionChart({ bins }: { bins: { label: string; count: number }[] }) {
  return (
    <ResponsiveContainer>
      <BarChart data={bins} margin={{ top: 16, right: 8, bottom: 0, left: -16 }}>
        {grid}
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} allowDecimals={false} />
        <Tooltip cursor={cursor} content={<Tip rows={(p) => [{ label: "Employees", value: String(p[0].value), color: "var(--series-1)" }]} />} />
        <Bar isAnimationActive={false} dataKey="count" name="Employees" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={40}>
          <LabelList dataKey="count" position="top" fill="var(--text-2)" fontSize={11} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
