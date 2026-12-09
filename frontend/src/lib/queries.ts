import { useQuery, useQueryClient } from "@tanstack/react-query";

import { api, ApiError, type Params } from "./api";
import { DASHBOARD_REFRESH_MS } from "./config";
import { todayInOffice } from "./dates";
import type {
  CurrentStatus,
  DayDetail,
  DayRecord,
  DepartmentStats,
  EmployeeRow,
  EmployeeWfo,
  ExceptionsResponse,
  Holiday,
  ManagerStats,
  OrgWfo,
  Overview,
  Page,
  Summary,
  TeamWfo,
  MonthSummary,
  Trends,
} from "./types";

/** Query-key roots; invalidating a root refreshes every query beneath it. */
export const qk = {
  me: ["me"] as const,
  current: ["attendance", "current"] as const,
  attendance: ["attendance"] as const,
  dashboard: ["dashboard"] as const,
  admin: ["admin"] as const,
  wfo: ["wfo"] as const,
};

export type ScopeParams = {
  manager_id?: number | null;
  department_id?: number | null;
};

export function useOrganisationHolidays(start: string, end: string) {
  return useQuery({
    queryKey: ["holidays", "organisation", start, end],
    queryFn: ({ signal }) => api.get<Holiday[]>("/holidays", { start, end }, signal),
    enabled: !!start && !!end,
    select: (holidays) => holidays.filter((holiday) => holiday.department_id === null),
  });
}

export function useCurrentStatus() {
  return useQuery({
    queryKey: qk.current,
    queryFn: ({ signal }) => api.get<CurrentStatus>("/attendance/current", undefined, signal),
    refetchInterval: DASHBOARD_REFRESH_MS,
  });
}

export function useEmployeeSummary(id: number | undefined, start: string, end: string) {
  return useQuery({
    queryKey: [...qk.attendance, "summary", id, start, end],
    queryFn: ({ signal }) => api.get<Summary>(`/attendance/employees/${id}/summary`, { start, end }, signal),
    enabled: !!id,
  });
}

export function useEmployeeDays(
  id: number | undefined,
  params: { start: string; end: string; page?: number; page_size?: number; status?: string; order?: string; exceptions_only?: boolean },
) {
  return useQuery({
    queryKey: [...qk.attendance, "days", id, params] as const,
    queryFn: ({ signal }) => api.get<Page<DayRecord>>(`/attendance/employees/${id}/days`, params as Params, signal),
    enabled: !!id,
    placeholderData: (previous, query) => {
      const range = query?.queryKey[3];
      return query?.queryKey[2] === id && range?.start === params.start && range?.end === params.end &&
        range?.status === params.status && range?.order === params.order && range?.exceptions_only === params.exceptions_only
        ? previous : undefined;
    },
  });
}

export function useEmployeeTrends(id: number | undefined, start: string, end: string, granularity: string) {
  return useQuery({
    queryKey: [...qk.attendance, "trends", id, start, end, granularity],
    queryFn: ({ signal }) => api.get<Trends>(`/attendance/employees/${id}/trends`, { start, end, granularity }, signal),
    enabled: !!id,
  });
}

export function useEmployeeMonths(id: number | undefined, start: string, end: string) {
  return useQuery({
    queryKey: [...qk.attendance, "months", id, start, end],
    queryFn: ({ signal }) => api.get<MonthSummary[]>(`/attendance/employees/${id}/months`, { start, end }, signal),
    enabled: !!id,
  });
}

export function useDayDetail(id: number | undefined, day: string | null) {
  return useQuery({
    queryKey: [...qk.attendance, "day", id, day],
    queryFn: ({ signal }) => api.get<DayDetail>(`/attendance/employees/${id}/days/${day}`, undefined, signal),
    enabled: !!id && !!day,
  });
}

export function useOverview(params: ScopeParams & { start: string; end: string; on_date?: string }, enabled = true) {
  return useQuery({
    queryKey: [...qk.dashboard, "overview", params],
    queryFn: ({ signal }) => api.get<Overview>("/dashboard/overview", params as Params, signal),
    enabled,
    refetchInterval: params.on_date === todayInOffice() ? DASHBOARD_REFRESH_MS : false,
  });
}

export function useEmployeeRows(params: ScopeParams & Params & { start: string; end: string }, enabled = true) {
  return useQuery({
    queryKey: [...qk.dashboard, "employees", params],
    queryFn: ({ signal }) => api.get<Page<EmployeeRow>>("/dashboard/employees", params, signal),
    enabled,
    refetchInterval: params.on_date === todayInOffice() && DASHBOARD_REFRESH_MS ? DASHBOARD_REFRESH_MS * 2 : false,
  });
}

export function useTeamTrends(params: ScopeParams & { start: string; end: string; granularity: string }, enabled = true) {
  return useQuery({
    queryKey: [...qk.dashboard, "trends", params],
    queryFn: ({ signal }) => api.get<Trends>("/dashboard/trends", params as Params, signal),
    enabled,
  });
}

export function useExceptions(params: ScopeParams & Params & { start: string; end: string }, enabled = true) {
  return useQuery({
    queryKey: [...qk.dashboard, "exceptions", params],
    queryFn: ({ signal }) => api.get<ExceptionsResponse>("/dashboard/exceptions", params, signal),
    enabled,
  });
}

export function useDepartmentStats(params: { start: string; end: string; on_date?: string }) {
  return useQuery({
    queryKey: [...qk.dashboard, "departments", params],
    queryFn: ({ signal }) => api.get<DepartmentStats[]>("/dashboard/departments", params as Params, signal),
  });
}

export function useManagerStats(params: { start: string; end: string; on_date?: string; department_id?: number | null }) {
  return useQuery({
    queryKey: [...qk.dashboard, "managers", params],
    queryFn: ({ signal }) => api.get<ManagerStats[]>("/dashboard/managers", params as Params, signal),
  });
}

/** Invalidate only overlapping dates and, where a result is person-specific, the affected employee. */
export function useInvalidateAttendance() {
  const qc = useQueryClient();
  return (change?: { start: string; end: string; employeeId?: number }) =>
    qc.invalidateQueries({ predicate: ({ queryKey: [root, kind, subject, range, end] }) => {
      if (root !== "attendance" && root !== "dashboard" && root !== "wfo") return false;
      if (!change) return true;
      if (root === "attendance" && kind === "current") return change.employeeId === undefined;
      const personal = root === "attendance" || (root === "wfo" && kind === "member");
      if (personal && change.employeeId !== undefined && subject !== change.employeeId) return false;
      const params = (root === "dashboard" ? subject : range) as Params | undefined;
      const month = root === "wfo" ? (kind === "org" ? (subject as Params | undefined)?.month : kind === "member" ? range : subject) : undefined;
      if (typeof month === "string") return month.slice(0, 7) >= change.start.slice(0, 7) && month.slice(0, 7) <= change.end.slice(0, 7);
      const startDate = typeof range === "string" ? range : params?.start;
      const endDate = typeof end === "string" ? end : params?.end ?? (kind === "day" ? startDate : undefined);
      const onDate = params?.on_date;
      return (typeof onDate === "string" && onDate >= change.start && onDate <= change.end) ||
        typeof startDate !== "string" || typeof endDate !== "string" ||
        (startDate <= change.end && endDate >= change.start);
    } });
}

// ------------------------------------------------------------------ WFO

export function useMemberWfo(employeeId: number | undefined, month: string) {
  return useQuery({
    queryKey: [...qk.wfo, "member", employeeId, month],
    queryFn: ({ signal }) => api.get<EmployeeWfo>(`/team/wfo/employees/${employeeId}`, { month }, signal),
    enabled: !!employeeId,
    retry: (count, e) => !(e instanceof ApiError && e.status === 403) && count < 2,
  });
}

export function useTeamWfo(month: string) {
  return useQuery({ queryKey: [...qk.wfo, "team", month], queryFn: ({ signal }) => api.get<TeamWfo>("/team/wfo", { month }, signal) });
}

export function useOrgWfo(params: { month: string; manager_id?: string; department_id?: string }) {
  return useQuery({
    queryKey: [...qk.wfo, "org", params],
    queryFn: ({ signal }) => api.get<OrgWfo>("/org/wfo", { month: params.month, manager_id: params.manager_id || undefined,
      department_id: params.department_id || undefined }, signal),
  });
}
