import { useQuery } from "@tanstack/react-query";
import { Building2, CalendarDays, FileSpreadsheet, Flag, Users, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { useAuth } from "@/auth/AuthContext";
import { Card } from "@/components/ui/Card";
import { DateRangeFilter } from "@/components/ui/DateRangeFilter";
import { Field, Input, Select } from "@/components/ui/Fields";
import { ExportButton } from "@/components/ui/Misc";
import { PageHeader } from "@/components/ui/PageHeader";
import { PersonPicker } from "@/components/ui/PersonPicker";
import { api } from "@/lib/api";
import { presetRange, todayInOffice } from "@/lib/dates";
import type { Department } from "@/lib/types";

type ReportKind = "employee" | "team" | "department" | "monthly" | "exceptions";

const REPORTS: { kind: ReportKind; title: string; description: string; icon: LucideIcon; adminOnly?: boolean }[] = [
  { kind: "team", title: "Team attendance", description: "Compare attendance, office hours and shift variance across your team.", icon: Users },
  { kind: "employee", title: "Employee attendance", description: "Export one person’s daily status, arrival and departure, hours, and exceptions.", icon: FileSpreadsheet },
  { kind: "monthly", title: "Monthly attendance", description: "Export the per-employee summary for a calendar month.", icon: CalendarDays },
  { kind: "exceptions", title: "Attendance exceptions", description: "Review recorded absences, late arrivals, and short office hours.", icon: Flag },
  { kind: "department", title: "Department attendance", description: "Compare attendance across departments.", icon: Building2, adminOnly: true },
];

export function ReportsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN";
  const today = todayInOffice();
  const [range, setRange] = useState(presetRange("this_month", today));
  const [month, setMonth] = useState(today.slice(0, 7));
  const [departmentId, setDepartmentId] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const departments = useQuery({ queryKey: ["departments"], queryFn: ({ signal }) => api.get<Department[]>("/departments", undefined, signal), enabled: isAdmin });
  const scope = { department_id: departmentId || undefined };
  const [year, mon] = month.split("-").map(Number);

  return (
    <div className="space-y-5">
      <PageHeader title="Reports" description="CSV exports use the same access rules as the dashboards: you only export people in your scope." />
      <DateRangeFilter start={range.start} end={range.end} onChange={setRange} />
      {isAdmin && (
        <Card className="no-print flex flex-wrap items-end gap-4 p-4">
          <Field label="Department" htmlFor="r-dept">
            <Select id="r-dept" className="w-48" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">All departments</option>
              {departments.data?.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </Select>
          </Field>
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {REPORTS.filter((r) => !r.adminOnly || isAdmin).map((r) => (
          <Card key={r.kind} className="report-section flex flex-col gap-4 p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <span className="shrink-0 rounded-control bg-brand-soft p-2.5 text-brand-text"><r.icon className="size-5" aria-hidden /></span>
              <div>
                <h2 className="text-base font-semibold tracking-tight text-ink">{r.title}</h2>
                <p className="mt-1 text-sm leading-relaxed text-ink-2">{r.description}</p>
              </div>
            </div>
            {r.kind === "employee" && (
              <Field label="Employee" htmlFor="r-emp">
                <PersonPicker id="r-emp" source="team" includeInactive value={employeeId} onChange={(id) => setEmployeeId(id)} />
              </Field>
            )}
            {r.kind === "monthly" && (
              <Field label="Month" htmlFor="r-month">
                <Input id="r-month" type="month" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} />
              </Field>
            )}
            <div className="no-print mt-auto flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
              {r.kind === "team" && <ExportButton path="/reports/team-attendance.csv" params={{ ...range, ...scope }} />}
              {r.kind === "employee" && (employeeId ? <ExportButton path="/reports/employee-attendance.csv" params={{ ...range, employee_id: employeeId }} /> : <p className="text-xs text-ink-3">Choose an employee to export.</p>)}
              {r.kind === "monthly" && <ExportButton path="/reports/monthly-attendance.csv" params={{ year, month: mon, ...scope }} />}
              {r.kind === "exceptions" && <ExportButton path="/reports/exceptions.csv" params={{ ...range, ...scope }} />}
              {r.kind === "department" && <ExportButton path="/reports/department-attendance.csv" params={range} />}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
