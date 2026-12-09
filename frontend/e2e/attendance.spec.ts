import { expect, test, type Page, type Route } from "@playwright/test";

import { current, employeeRoutes, overview, row } from "../src/test/fixtures";
import type { AttendanceUpload, MeResponse, Role } from "../src/lib/types";

const dates = "start=2026-09-01&end=2026-09-30";
const empty = { items: [], total: 0, page: 1, page_size: 10 };
const expired = { error: { code: "not_authenticated", message: "Your session has expired." } };

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-08T05:00:00Z"));
});

function session(role: Role, id: number, fullName: string): MeResponse {
  return {
    user: {
      id, full_name: fullName, employee_code: "EMP001", email: "person@nexa.example", role,
      department: null, manager: null, date_joined: "2025-01-01", job_title: null,
      is_active: true, attendance_tracked: true,
    },
    csrf_token: "browser-test-csrf",
    office_timezone: "Asia/Kolkata",
    latest_timesheet_date: "2026-09-30",
    has_reports: role !== "EMPLOYEE",
  };
}

type Response = unknown | ((route: Route, url: URL) => Promise<void>);

async function mockApi(page: Page, responses: Record<string, Response>) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(4);
    const response = responses[`${route.request().method()} ${path}`] ?? responses[path];
    if (typeof response === "function") await response(route, url);
    else await route.fulfill({ status: response === undefined ? 404 : 200, json: response ?? { error: { message: "Unmocked API route" } } });
  });
}

test("keyboard sign-in loads the employee dashboard and exports on a small screen", async ({ page }) => {
  const employee = session("EMPLOYEE", 5, "Rahul Reddy");
  let signedIn = false;
  const attendance = employeeRoutes();
  const scripts: string[] = [];
  page.on("request", (request) => { if (request.resourceType() === "script") scripts.push(request.url()); });
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, {
    ...attendance,
    "/auth/providers": { password: true, entra: false, dev: false },
    "/attendance/current": current("2026-09-30"),
    "/attendance/employees/5/days": (route: Route, url: URL) => route.fulfill({ json: attendance["/attendance/employees/5/days"](url) }),
    "/auth/me": (route: Route) => route.fulfill({ status: signedIn ? 200 : 401, json: signedIn ? employee : expired }),
    "POST /auth/login": async (route: Route) => {
      signedIn = true;
      await route.fulfill({ json: employee });
    },
    "/reports/employee-attendance.pdf": (route: Route) => route.fulfill({
      body: "%PDF-1.4",
      headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="attendance.pdf"' },
    }),
  });
  await page.goto(`/?${dates}`);
  await page.getByLabel("Email").fill("person@nexa.example");
  expect(scripts.some((url) => /(?:CategoricalChart|Charts|MyDashboard)-/.test(url))).toBe(false);
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByLabel("Password", { exact: true }).press("Enter");
  await expect(page.getByRole("grid", { name: "Attendance for September 2026" })).toBeVisible();
  const monthly = page.getByRole("region", { name: "Office days by month" });
  await monthly.getByRole("button", { name: "Show data table" }).press("Enter");
  await expect(monthly.getByRole("table")).toBeVisible();
  const exportButton = page.getByRole("button", { name: "Export", exact: true });
  await exportButton.click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: /PDF report/ }).press("Enter");
  expect((await download).suggestedFilename()).toBe("attendance.pdf");
});

test("team filters survive drill-down and back navigation, then an expired session redirects", async ({ page }) => {
  let isExpired = false;
  const manager = session("MANAGER", 3, "Priya Sharma");
  await mockApi(page, {
    "/auth/me": (route: Route) => route.fulfill({ status: isExpired ? 401 : 200, json: isExpired ? expired : manager }),
    "/dashboard/overview": (route: Route) => route.fulfill({ status: isExpired ? 401 : 200, json: isExpired ? expired : overview }),
    "/dashboard/employees": { ...empty, total: 1, items: [row(5, "Rahul Reddy")] },
    "/dashboard/trends": { granularity: "day", headcount: 1, items: [] },
    "/dashboard/exceptions": { ...empty, counts: {} },
    "/attendance/team/5/log": {
      member: { ...session("EMPLOYEE", 5, "Rahul Reddy").user, manager_name: "Priya Sharma" },
      wfo_days: 1, working_days: 2, average_net_minutes: 420, present_days: 1,
      absent_days: 0, wfh_days: 0, holiday_days: 0, no_data_days: 1,
      rows: [{ date: "2026-09-01", status: "PRESENT", minutes: 420 }],
    },
  });
  await page.goto(`/team?${dates}&q=rah`);
  await page.getByRole("link", { name: "View attendance for Rahul Reddy" }).click();
  await expect(page.getByRole("heading", { name: "Rahul Reddy" })).toBeVisible();
  await expect(page.getByLabel("Start date")).toHaveValue("2026-09-01");
  await page.goBack();
  await expect(page.getByLabel("Search employees")).toHaveValue("rah");
  await page.getByRole("link", { name: "View attendance for Rahul Reddy" }).click();
  await page.getByRole("link", { name: "Back to Team" }).click();
  await expect(page.getByLabel("Search employees")).toHaveValue("rah");
  isExpired = true;
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByText("Your session has expired.")).toBeVisible();
});

test("HR reviews the import impact and downloads validation results before committing", async ({ page }) => {
  const preview: AttendanceUpload = {
    id: 7, filename: "hr.csv", status: "PREVIEW", file_size: 100, row_count: 3, error_count: 2,
    overwrite_overrides: false, uploaded_by_name: "HR Administrator", created_at: "2026-10-10T00:00:00Z",
    committed_at: null, commit_summary: null,
    summary: {
      columns: {}, rows: 3, valid_rows: 1, error_rows: 2, badge_rows: 0, duplicate_rows: 0,
      employee_days: 1, employees: 1, new_days: 0, by_work_mode: { OFFICE: 1 }, office: 1, wfh: 0,
      office_below_minimum: 0, conflict_count: 0, conflicts: [], protected_overrides: 1,
      errors: [{ row: 3, employee: "EMP001", error: "Invalid date" }], date_from: "2026-09-03", date_to: "2026-09-03",
      coverage_start: "2026-09-01", coverage_end: "2026-09-30", new_absences: 15,
    },
  };
  let overwriteSent: boolean | undefined;
  await mockApi(page, {
    "/auth/me": session("ADMIN", 1, "HR Administrator"),
    "/admin/attendance-uploads": [],
    "POST /admin/attendance-uploads": preview,
    "/admin/attendance-uploads/7/row-problems": (route: Route) => route.fulfill({
      json: preview.summary?.errors,
      headers: { "Content-Disposition": 'attachment; filename="timesheet-7-row-problems.json"' },
    }),
    "POST /admin/attendance-uploads/7/commit": async (route: Route) => {
      overwriteSent = route.request().postDataJSON().overwrite_overrides;
      await route.fulfill({ json: {
        ...preview, status: "COMMITTED", period_start: "2026-09-01", period_end: "2026-09-30",
        commit_summary: { applied_days: 1, created_days: 0, skipped_overrides: 0, overrides_overwritten: 1, error_rows: 2 },
      } });
    },
  });
  await page.goto("/admin/attendance-import");
  await page.getByLabel("File", { exact: true }).setInputFiles({ name: "hr.csv", mimeType: "text/csv", buffer: Buffer.from("Employee ID,Date\nEMP001,2026-09-03") });
  await page.getByRole("button", { name: "Upload and preview" }).click();
  await expect(page.getByRole("region", { name: "Import impact" })).toContainText("15 previously uncovered scheduled days");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download all row problems (JSON)" }).click();
  expect((await download).suggestedFilename()).toBe("timesheet-7-row-problems.json");
  await page.getByRole("checkbox", { name: /Overwrite 1 day/ }).check();
  await page.getByRole("button", { name: "Import 1 day(s)" }).click();
  await expect(page.getByText(/Applied 1 day/)).toBeVisible();
  expect(overwriteSent).toBe(true);
});
