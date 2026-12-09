import { ArrowDown, ArrowRight, ArrowUp, CalendarDays, CalendarX2, Clock3, Gauge, Home, UserCheck, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { AttendanceTrendChart, EXCEPTION_SERIES, ExceptionTrendChart, RankedBarChart, TEAM_STACK, TeamDailyChart } from "@/components/charts/Charts";
import { ChartCard, Legend } from "@/components/charts/ChartCard";
import { ReportingPeriod } from "@/components/layout/ReportingPeriod";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column, type SortState } from "@/components/ui/DataTable";
import { DateRangeFilter } from "@/components/ui/DateRangeFilter";
import { Disclosure } from "@/components/ui/Disclosure";
import { Input, SearchInput, Select } from "@/components/ui/Fields";
import { Avatar, ExportButton, LastUpdated, Tabs } from "@/components/ui/Misc";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { ExceptionTags, StatusBadge } from "@/components/ui/StatusBadge";
import { CardGrid, SummaryCard } from "@/components/ui/SummaryCard";
import { useRangeParams, withRange } from "@/hooks/useUrlState";
import { minDate, todayInOffice } from "@/lib/dates";
import { exceptionLabel, formatAttendanceHours, formatDate, formatMinutes, formatPercent, formatTime, hours, STATUS_LABEL } from "@/lib/format";
import { useEmployeeRows, useExceptions, useOverview, useTeamTrends, type ScopeParams } from "@/lib/queries";
import type { DayStatus, EmployeeRow, ExceptionRow } from "@/lib/types";

const RANKED_LIMIT = 12;
const MEMBER_SORTS: Array<[string, string]> = [
  ["name", "Employee name"], ["code", "Employee ID"], ["department", "Department"], ["status", "Day status"],
  ["first_in", "Arrival time"], ["net_minutes", "Office hours"], ["attendance_percentage", "Attendance"], ["exceptions", "Exceptions"],
];

const CARD_FILTER: Record<string, DayStatus> = { present: "PRESENT", wfh: "WFH", absent: "ABSENT", pending: "NO_TIMESHEET" };

/**
 * Team analytics for a scope: a manager's own subtree (no scope), another manager's subtree
 * (manager_id) or a department (department_id). The backend restricts every query to what the
 * signed-in user may see.
 */
export function TeamDashboardView({ scope, title, description, breadcrumb, extra }: {
  scope: ScopeParams;
  title: string;
  description?: ReactNode;
  breadcrumb?: ReactNode;
  extra?: (ctx: { start: string; end: string; onDate: string }) => ReactNode;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { start, end, valid, setRange, get, set } = useRangeParams();
  const today = todayInOffice();
  const onDate = get("on_date", minDate(end, today));
  const status = get("status") as DayStatus | "";
  const search = get("q");
  const page = Number(get("page", "1")) || 1;
  const sort: SortState = { sort: get("sort", "name"), order: (get("order", "asc") as "asc" | "desc") };
  const [granularity, setGranularity] = useState<"week" | "month">("week");
  const [excType, setExcType] = useState("");
  const [excPage, setExcPage] = useState(1);
  const [rankingsOpen, setRankingsOpen] = useState(false);
  const [exceptionsOpen, setExceptionsOpen] = useState(false);

  const base = { ...scope, start, end };
  const overview = useOverview({ ...base, on_date: onDate }, valid);
  const rows = useEmployeeRows({ ...base, on_date: onDate, search, status, sort: sort.sort, order: sort.order, page, page_size: 10 }, valid);
  // Per-person charts show who needs attention: the lowest few, sorted by the server over the whole scope.
  const lowAttendance = useEmployeeRows({ ...base, sort: "attendance_percentage", order: "asc", page_size: RANKED_LIMIT }, valid && rankingsOpen);
  const lowHours = useEmployeeRows({ ...base, sort: "average_net_minutes", order: "asc", page_size: RANKED_LIMIT }, valid && rankingsOpen);
  const daily = useTeamTrends({ ...base, granularity: "day" }, valid);
  const trend = useTeamTrends({ ...base, granularity }, valid);
  const exceptions = useExceptions({ ...base, exception_type: excType, page: excPage, page_size: 8 }, valid && exceptionsOpen);
  const o = overview.data;
  const snap = o?.snapshot;

  const employeeLink = (id: number) => withRange("/people/" + id, start, end);
  const employeeLinkState = { teamReturn: location.pathname + location.search };
  const openEmployee = (id: number) => navigate(employeeLink(id), { state: employeeLinkState });
  const statusCard = (key: keyof typeof CARD_FILTER) => ({
    active: status === CARD_FILTER[key],
    onClick: () => set({ status: status === CARD_FILTER[key] ? null : CARD_FILTER[key] }),
  });

  const columns: Column<EmployeeRow>[] = [
    {
      key: "name",
      header: "Employee",
      sortable: true,
      cell: (r) => (
        <div className="flex min-w-52 items-center gap-3 py-1">
          <Avatar name={r.full_name} />
          <div className="min-w-0 space-y-0.5">
            <Link to={employeeLink(r.employee_id)} state={employeeLinkState} className="font-semibold text-ink hover:text-brand-text hover:underline" onClick={(e) => e.stopPropagation()}>
              {r.full_name}
            </Link>
            {(r.job_title || r.department_name) && <p className="text-xs text-ink-2">{[r.job_title, r.department_name].filter(Boolean).join(" · ")}</p>}
            <p className="tabular text-caption text-ink-3">{r.employee_code}</p>
          </div>
        </div>
      ),
    },
    {
      key: "status", header: "Selected day", sortable: true,
      cell: (r) => (
        <div className="min-w-32 space-y-1">
          <StatusBadge status={r.day.status} />
          {(r.day.first_in || r.day.last_out) && (
            <p className="tabular whitespace-nowrap text-xs text-ink-3">
              {r.day.first_in && <span>In {formatTime(r.day.first_in)}</span>}
              {r.day.first_in && r.day.last_out && " · "}
              {r.day.last_out && <span>Out {formatTime(r.day.last_out)}</span>}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "net_minutes", header: "Office hours", sortable: true,
      cell: (r) => r.period.hours_days ? (
        <div className="whitespace-nowrap">
          <p className="tabular font-semibold">{formatMinutes(r.period.net_minutes)}</p>
          <p className="mt-0.5 text-xs text-ink-3">Across {r.period.hours_days} recorded {r.period.hours_days === 1 ? "day" : "days"}</p>
        </div>
      ) : <span className="whitespace-nowrap text-xs text-ink-3">
        {r.period.no_timesheet_days > 0 && !(r.period.present_days || r.period.absent_days || r.period.wfh_days || r.period.leave_days)
          ? "No timesheet" : "Not recorded"}
      </span>,
    },
    {
      key: "attendance_percentage", header: "Attendance", sortable: true,
      cell: (r) => {
        const rate = r.period.attendance_percentage;
        if (rate === null) return <span className="whitespace-nowrap text-xs text-ink-3">No attendance data</span>;
        const counted = r.period.counted_days ?? r.period.expected_days;
        return (
          <div className="min-w-32 space-y-1">
            <div className="flex items-baseline justify-between gap-2 whitespace-nowrap">
              <span className="tabular font-semibold">{formatPercent(rate)}</span>
              <span className="tabular text-xs text-ink-3">{r.period.present_days} / {counted} days</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
              <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(0, Math.min(100, rate))}%` }} />
            </div>
          </div>
        );
      },
    },
    {
      key: "exceptions", header: "Exceptions", sortable: true,
      cell: (r) => r.exception_count > 0
        ? <span className="tabular inline-flex rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-ink">{r.exception_count}</span>
        : <span className="text-xs text-ink-3">None</span>,
    },
    {
      key: "actions", header: "",
      cell: (r) => (
        <Link to={employeeLink(r.employee_id)} state={employeeLinkState} aria-label={`View attendance for ${r.full_name}`}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-semibold text-brand-text hover:bg-brand-soft"
          onClick={(e) => e.stopPropagation()}>
          View <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      ),
    },
  ];

  const excColumns: Column<ExceptionRow>[] = [
    { key: "date", header: "Date", cell: (r) => formatDate(r.date, { weekday: "short" }) },
    { key: "emp", header: "Employee", cell: (r) => <Link className="font-medium hover:underline" to={withRange("/people/" + r.employee_id, start, end, { day: r.date })}>{r.full_name}</Link> },
    { key: "status", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
    { key: "exc", header: "Exceptions", cell: (r) => <ExceptionTags codes={r.exceptions} /> },
    { key: "in", header: "In / out", cell: (r) => <span className="tabular text-xs">{formatTime(r.first_in)} – {formatTime(r.last_out)}</span> },
    { key: "net", header: "Office hours", align: "right", cell: (r) => formatAttendanceHours(r.status, r.hours_known ? r.net_minutes : null) },
  ];

  const byAttendance = lowAttendance.data?.items ?? [];
  const byHours = (lowHours.data?.items ?? []).filter((r) => r.period.average_net_minutes !== null);
  const rankedSubtitle = (total: number | undefined, what: string) =>
    total !== undefined && total > RANKED_LIMIT ? `The ${RANKED_LIMIT} lowest of ${total} by ${what} · click to open` : `Everyone, lowest ${what} first · click to open`;
  const exportParams = { ...scope, start, end };

  return (
    <div className="min-w-0 space-y-4 sm:space-y-5">
      <PageHeader
        title={title}
        description={description}
        breadcrumb={breadcrumb}
        actions={valid && <LastUpdated updatedAt={overview.dataUpdatedAt || undefined} fetching={overview.isFetching} onRefresh={() => {
          void overview.refetch();
          void rows.refetch();
          void daily.refetch();
          void trend.refetch();
          if (rankingsOpen) {
            void lowAttendance.refetch();
            void lowHours.refetch();
          }
          if (exceptionsOpen) void exceptions.refetch();
        }} />}
      />
      <DateRangeFilter start={start} end={end} onChange={setRange} />
      <ReportingPeriod>
        <div className="flex items-center gap-2">
          <label htmlFor="on-date" className="shrink-0 text-xs font-medium text-ink-2">Status on</label>
          <Input id="on-date" type="date" className="w-40" value={onDate} max={today} onChange={(e) => e.target.value && set({ on_date: e.target.value === today ? null : e.target.value })} />
        </div>
      </ReportingPeriod>

      {overview.isError ? (
        <Card><ErrorState error={overview.error} onRetry={() => overview.refetch()} /></Card>
      ) : (
        <CardGrid cols={6}>
          <SummaryCard label="Team size" icon={<Users className="size-4" />} loading={!o} value={o?.headcount} hint="active, tracked people" />
          <SummaryCard label="In office" icon={<UserCheck className="size-4" />} loading={!o} value={snap?.present} hint={snap && `on ${formatDate(onDate, { year: undefined })}${snap.leave ? ` · ${snap.leave} on leave` : ""}`} {...statusCard("present")} />
          <SummaryCard label="WFH" icon={<Home className="size-4" />} loading={!o} value={snap?.wfh} hint="working from home that day" {...statusCard("wfh")} />
          <SummaryCard label="Absent" icon={<CalendarX2 className="size-4" />} loading={!o} value={snap?.absent}
            hint={snap && (snap.no_timesheet ? `${snap.no_timesheet} with no timesheet yet` : `${snap.off} off / not scheduled`)} {...statusCard(snap?.no_timesheet && !snap.absent ? "pending" : "absent")} />
          <SummaryCard label="Avg office hours / day" icon={<Clock3 className="size-4" />} loading={!o} value={formatMinutes(o?.period.average_net_minutes)}
            hint={o && (o.period.hours_days ? `on ${o.period.hours_days} day(s) with hours` : "the timesheets have no hours")} />
          <SummaryCard label="Team attendance" icon={<Gauge className="size-4" />} loading={!o} value={formatPercent(o?.period.attendance_percentage)}
            hint={o && (o.timesheet_through ? `timesheets up to ${formatDate(o.timesheet_through)}` : "no timesheet imported yet")} />
        </CardGrid>
      )}
      {!valid && <p role="alert" className="text-sm text-critical-text">Choose an end date on or after the start date.</p>}

      {extra?.({ start, end, onDate })}

      <Card className="overflow-hidden">
        <CardHeader
          className="items-center py-4"
          title={<span className="flex flex-wrap items-center gap-2 text-base">
            <Users className="size-4 text-brand-text" aria-hidden />
            Team members
            {rows.data && <span className="tabular rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-text">{rows.data.total}</span>}
          </span>}
          subtitle={<>Period totals for {formatDate(start)} – {formatDate(end)}</>}
          actions={
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs text-ink-2">
              <CalendarDays className="size-3.5 text-ink-3" aria-hidden />
              Status on {formatDate(onDate, { weekday: "short" })}
            </span>
          }
        />
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3 sm:px-5">
          <SearchInput value={search} onChange={(v) => set({ q: v })} placeholder="Name or employee ID" label="Search employees" />
          <Select aria-label="Filter by status" className="w-auto! max-w-full" value={status} onChange={(e) => set({ status: e.target.value })}>
            <option value="">All statuses</option>
            {(Object.keys(STATUS_LABEL) as DayStatus[]).map((s) => (
              <option key={s} value={s}>{STATUS_LABEL[s]}</option>
            ))}
          </Select>
          <div className="flex items-center gap-1">
            <Select aria-label="Sort team members" className="w-auto! max-w-full" value={sort.sort} onChange={(e) => set({ sort: e.target.value, order: "asc" })}>
              {MEMBER_SORTS.map(([key, label]) => <option key={key} value={key}>Sort: {label}</option>)}
            </Select>
            <Button variant="secondary" className="w-9 px-0!" aria-label={sort.order === "asc" ? "Sort descending" : "Sort ascending"}
              icon={sort.order === "asc" ? <ArrowUp className="size-4" aria-hidden /> : <ArrowDown className="size-4" aria-hidden />}
              onClick={() => set({ order: sort.order === "asc" ? "desc" : "asc" })} />
          </div>
          <div className="sm:ml-auto"><ExportButton path="/reports/team-attendance.csv" params={exportParams} /></div>
        </div>
        <DataTable
          caption="Team attendance"
          columns={columns}
          rows={rows.data?.items}
          rowKey={(r) => r.employee_id}
          loading={rows.isFetching}
          error={rows.error}
          onRetry={() => rows.refetch()}
          sort={sort}
          onSort={(s) => set({ sort: s.sort, order: s.order })}
          onRowClick={(r) => openEmployee(r.employee_id)}
          empty={<EmptyState title={search || status ? "No employees match these filters" : "No team members in this scope"} description={search || status ? "Clear the search or status filter." : "People who report to this manager will appear here."} />}
        />
        {rows.data && <Pagination page={page} pageSize={10} total={rows.data.total} onPage={(p) => set({ page: p }, false)} />}
      </Card>

      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <ChartCard
          title="Daily team attendance"
          subtitle="People per status each day · click a day to inspect it"
          loading={daily.isLoading}
          error={daily.error}
          onRetry={() => daily.refetch()}
          isEmpty={!daily.data?.items.some((b) => b.expected || b.present)}
          legend={<Legend items={TEAM_STACK.map((s) => ({ label: s.label, color: s.color }))} />}
          table={{ columns: ["Date", ...TEAM_STACK.map((s) => s.label)], rows: (daily.data?.items ?? []).map((b) => [b.start, b.present, b.wfh, b.absent]) }}
        >
          <TeamDailyChart items={daily.data?.items ?? []} onSelectDate={(d) => set({ on_date: d === today ? null : d })} />
        </ChartCard>
        <ChartCard
          title={granularity === "week" ? "Weekly attendance trend" : "Monthly attendance trend"}
          subtitle="Attendance % of expected days"
          actions={<Tabs label="Trend granularity" value={granularity} onChange={setGranularity} options={[{ value: "week", label: "Weekly" }, { value: "month", label: "Monthly" }]} />}
          loading={trend.isLoading}
          error={trend.error}
          isEmpty={!trend.data?.items.some((b) => b.expected)}
          table={{ columns: ["Period", "Attendance", "Office days / days counted", "Avg office hours/day"], rows: (trend.data?.items ?? []).map((b) => [b.label, formatPercent(b.attendance_percentage), `${b.present_expected}/${b.expected}`, formatMinutes(b.average_net_minutes)]) }}
        >
          <AttendanceTrendChart items={trend.data?.items ?? []} onSelect={(b) => setRange({ start: b.start, end: minDate(b.end, today) })} />
        </ChartCard>
      </div>

      <Disclosure title="Employee rankings" initiallyOpen={false} onOpenChange={setRankingsOpen}>
        <div className="grid min-w-0 gap-4 xl:grid-cols-2">
          <ChartCard
            title="Lowest average office hours"
            subtitle={rankedSubtitle(lowHours.data?.total, "average office hours on days with hours")}
            loading={lowHours.isLoading}
            error={lowHours.error}
            onRetry={() => lowHours.refetch()}
            isEmpty={!byHours.length}
            height={Math.max(200, byHours.length * 30)}
            table={{ columns: ["Employee", "Avg office hours/day", "Office hours total"], rows: byHours.map((r) => [r.full_name, formatMinutes(r.period.average_net_minutes), formatMinutes(r.period.net_minutes)]) }}
          >
            <RankedBarChart
              unit="h"
              data={byHours.map((r) => ({ id: r.employee_id, label: r.full_name, value: hours(r.period.average_net_minutes, 2) }))}
              onSelect={(id) => openEmployee(Number(id))}
            />
          </ChartCard>
          <ChartCard
            title="Lowest attendance"
            subtitle={rankedSubtitle(lowAttendance.data?.total, "attendance %")}
            loading={lowAttendance.isLoading}
            error={lowAttendance.error}
            onRetry={() => lowAttendance.refetch()}
            isEmpty={!byAttendance.some((r) => r.period.attendance_percentage !== null)}
            height={Math.max(200, byAttendance.length * 30)}
            table={{ columns: ["Employee", "Attendance", "Office days / days counted"], rows: byAttendance.map((r) => [r.full_name, formatPercent(r.period.attendance_percentage), `${r.period.present_days}/${r.period.counted_days ?? r.period.expected_days}`]) }}
          >
            <RankedBarChart unit="%" max={100} data={byAttendance.map((r) => ({ id: r.employee_id, label: r.full_name, value: r.period.attendance_percentage }))} onSelect={(id) => openEmployee(Number(id))} />
          </ChartCard>
        </div>
      </Disclosure>

      <Disclosure title="Attendance exceptions" initiallyOpen={false} onOpenChange={setExceptionsOpen}>
        <div className="grid gap-5 xl:grid-cols-3">
          <ChartCard
            title="Attendance exceptions"
            subtitle="Weekly count by type"
            loading={trend.isLoading}
            isEmpty={!trend.data?.items.some((b) => b.late || b.short_hours)}
            emptyText="Late arrivals and short hours need in / out times or hours in the timesheet."
            legend={<Legend items={EXCEPTION_SERIES.map((s) => ({ label: s.label, color: s.color }))} />}
            table={{ columns: ["Period", ...EXCEPTION_SERIES.map((s) => s.label)], rows: (trend.data?.items ?? []).map((b) => [b.label, b.late, b.short_hours]) }}
          >
            <ExceptionTrendChart items={trend.data?.items ?? []} />
          </ChartCard>
          <Card className="xl:col-span-2">
            <CardHeader
              title="Exceptions"
              subtitle={exceptions.data ? Object.entries(exceptions.data.counts).map(([k, v]) => `${exceptionLabel(k)}: ${v}`).join(" · ") || "None in period" : undefined}
              actions={
                <>
                  <label htmlFor="exc-type" className="sr-only">Exception type</label>
                  <Select id="exc-type" className="w-44" value={excType} onChange={(e) => { setExcType(e.target.value); setExcPage(1); }}>
                    <option value="">All exceptions</option>
                    {["ABSENT", "LATE_ARRIVAL", "SHORT_HOURS", "BELOW_MINIMUM"].map((x) => (
                      <option key={x} value={x}>{exceptionLabel(x)}</option>
                    ))}
                  </Select>
                  <ExportButton path="/reports/exceptions.csv" params={exportParams} size="sm" />
                </>
              }
            />
            <DataTable caption="Attendance exceptions" columns={excColumns} rows={exceptions.data?.items} rowKey={(r) => r.employee_id + r.date} loading={exceptions.isFetching} error={exceptions.error} onRetry={() => exceptions.refetch()} empty={<EmptyState title="No exceptions in this period" />} />
            {exceptions.data && <Pagination page={excPage} pageSize={8} total={exceptions.data.total} onPage={setExcPage} />}
          </Card>
        </div>
      </Disclosure>
    </div>
  );
}

export function TeamDashboard() {
  return <TeamDashboardView scope={{}} title="Team attendance" description="Everyone in your reporting line (direct and indirect reports)." />;
}
