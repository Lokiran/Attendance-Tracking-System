import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";

import { PersonAttendanceControls } from "@/components/manager/PersonAttendanceControls";
import { AttendanceLog, AttendanceSummary, type PersonAttendance } from "@/components/manager/PersonAttendanceLog";
import { useRangeParams, withRange } from "@/hooks/useUrlState";
import { api, ApiError, errorMessage } from "@/lib/api";
import { ROLE_LABEL } from "@/lib/format";

export function ManagerPersonAttendancePage() {
  const { id } = useParams();
  return <PersonAttendancePage key={id} employeeId={Number(id)} />;
}

function PersonAttendancePage({ employeeId }: { employeeId: number }) {
  const { state } = useLocation();
  const { start, end, setRange, valid } = useRangeParams();
  const [showWeekends, setShowWeekends] = useState(false);
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const params = { start, end, show_weekends: showWeekends, order };
  const validId = Number.isSafeInteger(employeeId) && employeeId > 0;
  const log = useQuery({
    queryKey: ["attendance", "team-log", employeeId, params],
    queryFn: ({ signal }) => api.get<PersonAttendance>(`/attendance/team/${employeeId}/log`, params, signal),
    enabled: valid && validId,
    placeholderData: keepPreviousData,
  });
  const status = log.error instanceof ApiError ? log.error.status : null;
  const locked = status === 403 || status === 404 || !validId;
  const missingLogRoute = status === 404 && log.error?.message !== "Employee not found";
  const member = locked ? undefined : log.data?.member;
  const result = valid && !log.isPlaceholderData && !log.isError ? log.data : undefined;
  const exportParams = result ? { ...params, employee_id: employeeId } : undefined;
  const initials = member?.full_name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

  return (
    <section aria-label="Person attendance" className="min-w-0 rounded-control border border-line bg-surface text-sm">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 sm:px-5">
        <Link to={state?.teamReturn ?? (valid ? withRange("/team", start, end) : "/team")} aria-label="Back to Team"
          className="inline-flex min-h-8 shrink-0 items-center gap-2 rounded-control text-xs font-medium text-brand-text hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> Team
        </Link>
        <div className="flex min-w-0 flex-1 basis-auto items-center gap-2 sm:gap-3">
          {initials && <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-xs font-semibold text-ink-2">{initials}</span>}
          <div className="min-w-0">
            <h1 className="text-base font-semibold wrap-anywhere">{member?.full_name ?? "Person attendance"}</h1>
            {member && <p className="text-xs text-ink-3 wrap-anywhere">
              {member.employee_code} · {member.job_title ?? ROLE_LABEL[member.role]} · Reports to {member.manager_name ?? "—"}{!member.is_active && " · Inactive"}
            </p>}
          </div>
        </div>
        {!locked && <PersonAttendanceControls start={start} end={end} onChange={setRange} exportParams={exportParams} />}
      </header>

      {result && <AttendanceSummary data={result} />}
      <div className="border-t border-line px-4 py-5 sm:px-5">
        {locked ? (
          <p role="alert">{status === 403 ? "Access denied. This person is outside your reporting scope."
            : missingLogRoute ? "The attendance API could not find the person log. In local development, restart the backend and reload this page."
            : "Employee not found"}</p>
        ) : !valid ? (
          <p role="alert">End date must be on or after the start date.</p>
        ) : log.isError ? (
          <p role="alert">{errorMessage(log.error)}</p>
        ) : !result ? (
          <p role="status" className="text-ink-3">Loading attendance…</p>
        ) : null}
        {!locked && valid && !log.isError && (
          <AttendanceLog rows={result?.rows} showWeekends={showWeekends} onShowWeekends={setShowWeekends}
            order={order} onSort={() => setOrder(order === "asc" ? "desc" : "asc")} />
        )}
      </div>
    </section>
  );
}
