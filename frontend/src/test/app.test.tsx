import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { AuthProvider, useAuth } from "@/auth/AuthContext";
import { DataTable } from "@/components/ui/DataTable";
import { DateRangeFilter } from "@/components/ui/DateRangeFilter";
import { ErrorState } from "@/components/ui/States";
import { api, ApiError } from "@/lib/api";
import { addDays, endOfMonth, presetRange } from "@/lib/dates";
import { qk } from "@/lib/queries";

import { current, day, employeeRoutes, monthSummary, overview, row, summary } from "./fixtures";
import { apiError, emptyPage, me, mockApi, renderApp } from "./utils";

describe("login", () => {
  it("validates the form before calling the API", async () => {
    const { calls } = mockApi({ "/auth/me": apiError(401, "Not signed in", "not_authenticated") });
    renderApp("/login");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Email is required")).toBeInTheDocument();
    expect(screen.getByText("Password is required")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Email"), "not-an-email");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Enter a valid email address")).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/auth/login")).toBe(false);
  });

  it("shows the server's error message on failed sign-in", async () => {
    mockApi({
      "/auth/me": apiError(401, "Not signed in"),
      "POST /auth/login": apiError(401, "Invalid email or password", "invalid_credentials"),
    });
    renderApp("/login");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), "rahul.reddy@nexa.example");
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
  });

  it("signs in and lands on the dashboard", async () => {
    let signedIn = false;
    mockApi({
      "/auth/me": () => (signedIn ? me() : apiError(401, "Not signed in")),
      "POST /auth/login": () => {
        signedIn = true;
        return me();
      },
      ...employeeRoutes(),
    });
    renderApp("/login");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), "rahul.reddy@nexa.example");
    await user.type(screen.getByLabelText("Password"), "Secret12345");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: /Good (morning|afternoon|evening), Rahul/ })).toBeInTheDocument();
  });

  it("offers Microsoft sign-in, keeping the page to return to", async () => {
    mockApi({ "/auth/me": apiError(401, "Not signed in"), "/auth/providers": { password: true, entra: true, dev: false } });
    renderApp("/login");
    const link = await screen.findByRole("link", { name: "Sign in with Microsoft" });
    expect(link).toHaveAttribute("href", "/api/auth/entra/login?next=%2F");
    expect(screen.getByLabelText("Password")).toBeInTheDocument(); // password still available until Entra is live
    expect(screen.queryByText(/Development sign-in/)).not.toBeInTheDocument();
  });

  it("hides the password form when only Microsoft sign-in is enabled", async () => {
    mockApi({ "/auth/me": apiError(401, "Not signed in"), "/auth/providers": { password: false, entra: true, dev: false } });
    renderApp("/login");
    expect(await screen.findByRole("link", { name: "Sign in with Microsoft" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  });

  it("explains a refused Microsoft sign-in", async () => {
    mockApi({ "/auth/me": apiError(401, "Not signed in"), "/auth/providers": { password: true, entra: true, dev: false } });
    renderApp("/login?error=no_account");
    expect(await screen.findByRole("alert")).toHaveTextContent("isn't linked to an attendance account yet. Ask HR");
  });

  it("shows or hides the password and signs in with it", async () => {
    let signedIn = false;
    const { calls } = mockApi({
      "/auth/me": () => (signedIn ? me() : apiError(401, "Not signed in")),
      "/auth/providers": { password: true, entra: false, dev: false },
      "POST /auth/login": () => { signedIn = true; return me(); },
      ...employeeRoutes(),
    });
    renderApp("/login");
    const user = userEvent.setup();
    const password = await screen.findByLabelText("Password");
    expect(password).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(password).toHaveAttribute("type", "password");
    await user.type(screen.getByLabelText("Email"), "rahul.reddy@nexa.example");
    await user.type(password, "Secret12345");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: /Good (morning|afternoon|evening), Rahul/ })).toBeInTheDocument();
    expect(calls.find((c) => c.path === "/auth/login")?.body).toEqual({ email: "rahul.reddy@nexa.example", password: "Secret12345" });
  });

  it("dev sign-in accepts an employee ID", async () => {
    let signedIn = false;
    const { calls } = mockApi({
      "/auth/me": () => (signedIn ? me() : apiError(401, "Not signed in")),
      "/auth/providers": { password: true, entra: false, dev: true },
      "POST /auth/dev-login": () => { signedIn = true; return me(); },
      ...employeeRoutes(),
    });
    renderApp("/login");
    const user = userEvent.setup();
    await user.click(await screen.findByText("Development sign-in (no password)")); // collapsed next to the password form
    await user.type(screen.getByLabelText("Sign in as (email or employee ID)"), "Intern - 22026");
    await user.click(screen.getByRole("button", { name: "Dev sign-in" }));
    await waitFor(() => expect(calls.find((c) => c.path === "/auth/dev-login")?.body).toEqual({ email: "Intern - 22026" }));
  });

  it("signs in with the dev bypass when the backend enables it", async () => {
    let signedIn = false;
    const { calls } = mockApi({
      "/auth/me": () => (signedIn ? me() : apiError(401, "Not signed in")),
      "/auth/providers": { password: false, entra: false, dev: true },
      "POST /auth/dev-login": () => {
        signedIn = true;
        return me();
      },
      ...employeeRoutes(),
    });
    renderApp("/login");
    const user = userEvent.setup();
    expect(await screen.findByText("Development sign-in (no password)")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Sign in as (email or employee ID)"), "rahul.reddy@nexa.example");
    await user.click(screen.getByRole("button", { name: "Dev sign-in" }));
    expect(await screen.findByRole("heading", { name: /Good (morning|afternoon|evening), Rahul/ })).toBeInTheDocument();
    expect(calls.find((c) => c.path === "/auth/dev-login")?.body).toEqual({ email: "rahul.reddy@nexa.example" });
  });
});

describe("employee dashboard", () => {
  it("shows May Day as a holiday even when ATS has no holiday entry", async () => {
    mockApi({
      "/auth/me": me(), ...employeeRoutes(),
      "/attendance/current": { ...current("2026-10-31"), timesheet_months: ["2026-10-01"] },
      "/holidays": [],
    });
    renderApp("/?start=2026-05-01&end=2026-05-31");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("gridcell", { name: /01 May 2026, Holiday, International Labour Day/ }));
    expect(await screen.findByRole("region", { name: "Holiday information" })).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText("International Labour Day / May Day")).toBeInTheDocument();
  });

  it("shows the full calendar and keeps holidays clickable before a timesheet is imported", async () => {
    mockApi({
      "/auth/me": me(),
      ...employeeRoutes(),
      "/attendance/current": { ...current("2026-10-31"), timesheet_months: ["2026-10-01"] },
      "/holidays": [
        { id: 4, name: "Office holiday", holiday_date: "2026-11-08", department_id: null },
        { id: 2, name: "Deepavali", holiday_date: "2026-11-09", department_id: null },
        { id: 3, name: "Christmas", holiday_date: "2026-12-25", department_id: null },
      ],
    });
    renderApp("/?start=2026-11-01&end=2026-11-30");
    expect(await screen.findByText("Attendance timesheet pending")).toBeInTheDocument();
    const november = screen.getByRole("grid", { name: "Attendance for November 2026" });
    expect(await within(november).findByRole("gridcell", { name: /09 Nov 2026, Holiday, Deepavali/ })).toBeEnabled();
    expect(within(november).getByRole("gridcell", { name: /08 Nov 2026, Holiday, Office holiday, Weekend/ })).toBeEnabled();
    expect(within(november).getAllByRole("gridcell")).toHaveLength(30);
    expect(within(november).getByRole("gridcell", { name: /01 Nov 2026, Weekend/ })).toBeEnabled();
    expect(within(november).getByRole("gridcell", { name: /02 Nov 2026, No data/ })).toBeEnabled();
    expect(screen.queryByRole("progressbar", { name: "Attendance rate" })).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(within(november).getByRole("gridcell", { name: /01 Nov 2026, Weekend/ }));
    expect(within(await screen.findByRole("dialog")).getAllByText("Weekend").length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    await user.click(screen.getByRole("button", { name: "Next month" }));
    const december = screen.getByRole("grid", { name: "Attendance for December 2026" });
    await user.click(await within(december).findByRole("gridcell", { name: /25 Dec 2026, Holiday, Christmas/ }));
    expect(within(await screen.findByRole("dialog")).getByText(/birth of Jesus Christ/)).toBeInTheDocument();
    expect(within(december).getAllByRole("gridcell")).toHaveLength(31);
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    await user.click(screen.getByRole("button", { name: "Next month" }));
    const january = screen.getByRole("grid", { name: "Attendance for January 2027" });
    expect(within(january).getByRole("gridcell", { name: /02 Jan 2027, Weekend/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next year" }));
    expect(screen.getByRole("grid", { name: "Attendance for January 2028" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Previous year" }));
    await user.click(screen.getByRole("button", { name: "Previous year" }));
    expect(screen.getByRole("grid", { name: "Attendance for January 2026" })).toBeInTheDocument();
  });

  it.each([[179, "Under 4h"], [239, "Under 4h"], [240, "4h to under 7h"], [419, "4h to under 7h"], [420, "7h or more"]])(
    "shows the correct average office hours band for %i minutes",
    async (minutes, label) => {
      mockApi({
        "/auth/me": me(),
        ...employeeRoutes(),
        "/attendance/employees/5/summary": { ...summary, hours_days: 2, net_minutes: minutes * 2, average_net_minutes: minutes },
      });
      renderApp("/");
      const card = await screen.findByRole("button", { name: "Average office hours: show hours per day" });
      expect(within(card).getByText(label)).toBeInTheDocument();
      expect(screen.getByText("Required this period").previousElementSibling).toHaveTextContent(/^4h$/);
    },
  );

  it("counts weekdays and organisation holidays when the summary lacks the working-day count", async () => {
    mockApi({
      "/auth/me": me(),
      ...employeeRoutes(),
      "/holidays": [{ id: 1, name: "Gandhi Jayanti", holiday_date: "2026-10-02", department_id: null }],
      "/attendance/employees/5/summary": {
        ...summary, start: "2026-10-01", end: "2026-10-31",
        wfo: { ...summary.wfo!, wfo_days: 7, calendar_working_days: undefined },
      },
    });
    renderApp("/");
    await waitFor(() => expect(screen.getByText("Working days", { exact: true }).previousElementSibling).toHaveTextContent("21"));
    const attendance = screen.getByRole("button", { name: "Attendance: show the attendance history" });
    expect(within(attendance).getByText("33.3%")).toBeInTheDocument();
    expect(within(attendance).getByText("7 of 21 working days")).toBeInTheDocument();
    expect(screen.queryByText("WFO share")).not.toBeInTheDocument();
    expect(screen.queryByText("Late days")).not.toBeInTheDocument();
  });

  it("opens holiday information even when the attendance record has no schedule", async () => {
    mockApi({
      "/auth/me": me(),
      ...employeeRoutes(),
      "/holidays": [{ id: 1, name: "Gandhi Jayanti", holiday_date: "2026-10-02", department_id: null }],
      "/attendance/employees/5/days/2026-10-02": {
        record: { ...day, date: "2026-10-02", status: "NOT_SCHEDULED", exceptions: [] },
        timesheet: null,
      },
    });
    renderApp("/?start=2026-10-01&end=2026-10-31");
    await userEvent.setup().click(await screen.findByRole("gridcell", { name: /02 Oct 2026, Holiday, Gandhi Jayanti/ }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/birth of Mahatma Gandhi/)).toBeInTheDocument();
    expect(within(dialog).getByText(/No leave application is needed/)).toBeInTheDocument();
    expect(within(dialog).queryByText("Not in any timesheet")).not.toBeInTheDocument();
  });

  it("loads profile and summary metrics from the API", async () => {
    mockApi({ "/auth/me": me(), ...employeeRoutes() });
    renderApp("/");
    expect(await screen.findByRole("heading", { name: /Good (morning|afternoon|evening|night), Rahul/ })).toBeInTheDocument();
    expect(screen.getByText("EMP001")).toBeInTheDocument();
    expect(screen.getByText("Reports to Priya Sharma")).toBeInTheDocument();
    expect(await screen.findByText("73.7%")).toBeInTheDocument();
    // Office hours panel: the average in office against the shift, and the required hours
    expect(screen.getByText("Average office hours")).toBeInTheDocument();
    expect(screen.getByText("8h 00m")).toBeInTheDocument();
    expect(screen.getByText("per day · shift 8h 00m")).toBeInTheDocument();
    expect(screen.getByText("Required this period").previousElementSibling).toHaveTextContent(/^4h$/);
    // WFO panel: 14 of 12 -> green "On target"
    expect(screen.getByText("of 12 days required")).toBeInTheDocument();
    expect(screen.getAllByText("On target").length).toBeGreaterThan(0); // the status pill (and the chart legend)
    expect(screen.getByText("2 days above the 12-day minimum")).toBeInTheDocument();
  });

  it.each([
    { wfo: 6, required: 9, shortfall: 3, band: "NEAR", label: "Close" },
    { wfo: 10, required: 14, shortfall: 4, band: "BELOW", label: "Below target" },
    { wfo: 6, required: 6, shortfall: 0, band: "MET", label: "On target" },
    { wfo: 0, required: 0, shortfall: 0, band: "MET", label: "On target" },
  ] as const)(
    "shows the API WFO band for $wfo of $required days",
    async ({ wfo, required, shortfall, band, label }) => {
      mockApi({ "/auth/me": me(), ...employeeRoutes(), "/attendance/employees/5/summary": {
        ...summary, wfo: { ...summary.wfo!, wfo_days: wfo, required_days: required, shortfall_days: shortfall, wfo_band: band },
      } });
      renderApp("/");
      const card = await screen.findByRole("button", { name: "Work from office: show week by week" });
      expect(within(card).getByText(label)).toBeInTheDocument();
      if (required > 0) {
        expect(within(card).getByRole("progressbar", { name: `WFO days: ${wfo} of ${required} required` })).toHaveAttribute("aria-valuemax", String(required));
      } else {
        expect(within(card).queryByRole("progressbar")).not.toBeInTheDocument();
        expect(within(card).getByText("No office days required for this period.")).toBeInTheDocument();
      }
      if (shortfall > 0) {
        expect(screen.getByText("Short by").previousElementSibling).toHaveTextContent(`${shortfall} days`);
      }
      const workingDays = screen.getByText("Working days", { exact: true });
      expect(workingDays.previousElementSibling).toHaveTextContent("19");
    },
  );

  it("compares monthly office days and hours and opens the selected month", async () => {
    const { calls } = mockApi({
      "/auth/me": me(), ...employeeRoutes(),
      "/attendance/employees/5/months": [
        monthSummary("Jun 2026", "2026-06", { covered: false }),
        monthSummary("Jul 2026", "2026-07", { office_days: 6, required_days: 9, wfo_band: "NEAR", partial: true }),
        monthSummary("Aug 2026", "2026-08", { covered: false }),
        monthSummary("Sep 2026", "2026-09", { required_days: 14, average_net_minutes: 474 }),
      ],
    });
    renderApp("/");
    expect(await screen.findByText("Office days by month")).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.path === "/attendance/employees/5/months")).toBe(true));
    const user = userEvent.setup();
    const card = screen.getByRole("region", { name: "Office days by month" });
    await user.click(within(card).getByRole("button", { name: /table/i }));
    const table = await within(card).findByRole("table");
    expect(within(table).queryByText("Jun 2026")).not.toBeInTheDocument();
    expect(within(table).getByRole("row", { name: /Jul 2026 6 9 Close/ })).toBeInTheDocument();
    expect(within(table).getByRole("row", { name: /Aug 2026 — — No timesheet/ })).toBeInTheDocument();
    expect(within(table).getByRole("row", { name: /Sep 2026 14 14 On target/ })).toBeInTheDocument();
    const hours = screen.getByRole("region", { name: "Average office hours by month" });
    await user.click(within(hours).getByRole("button", { name: "Show data table" }));
    expect(within(hours).getByRole("row", { name: /Sep 2026 7h 54m/ })).toBeInTheDocument();
    expect(within(hours).getByRole("row", { name: /Aug 2026 No timesheet/ })).toBeInTheDocument();
    expect(within(hours).getByRole("row", { name: /Jul 2026 Not recorded/ })).toBeInTheDocument();
    await user.selectOptions(within(card).getByRole("combobox", { name: "Open a month" }), "Sep 2026");
    expect(screen.getByRole("grid", { name: "Attendance for September 2026" })).toBeInTheDocument();
    expect(screen.getByLabelText("Start date")).toHaveValue("2026-09-01");
    expect(screen.getByLabelText("End date")).toHaveValue("2026-09-30");
  });

  it("shows holidays alongside WFO, Weekend, and No data while retaining day details", async () => {
    const leave = day("2026-10-05", { status: "LEAVE", hours_known: false, work_mode: "LEAVE" });
    const home = day("2026-10-06", { status: "WFH", hours_known: false, work_mode: "WFH" });
    mockApi({
      "/auth/me": me(), ...employeeRoutes(),
      "/attendance/employees/5/days": { items: [day("2026-10-01"), day("2026-10-03", { status: "NOT_SCHEDULED" }), day("2026-10-04"), leave, home, day("2026-10-07", { status: "ABSENT" }), day("2026-10-20")], total: 7 },
      "/attendance/employees/5/days/2026-10-05": { record: leave, timesheet: null },
      "/holidays": [{ id: 1, name: "Gandhi Jayanti", holiday_date: "2026-10-02", department_id: null }],
    });
    renderApp("/?start=2026-10-01&end=2026-10-31");
    const group = within(await screen.findByRole("group", { name: "Highlight calendar days by status" }));
    const noDataFilter = await group.findByRole("button", { name: "No data 18" });
    for (const label of ["WFO 2", "Holiday 1", "Optional leave 2", "Weekend 9", "No data 18"]) {
      expect(group.getByRole("button", { name: label })).toBeEnabled();
    }
    const user = userEvent.setup();
    await user.click(group.getByRole("button", { name: "Optional leave 2" }));
    const optional = screen.getByRole("gridcell", { name: /19 Oct 2026, Optional leave, Ayudha Pooja/, selected: true });
    expect(screen.getByRole("gridcell", { name: /20 Oct 2026, WFO, Optional leave: Dussehra/, selected: true })).toBeInTheDocument();
    await user.click(optional);
    expect(await screen.findByRole("region", { name: "Optional leave information" })).toHaveTextContent("Ayudha Pooja");
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    await user.click(noDataFilter);
    expect(noDataFilter).toHaveAttribute("aria-pressed", "true");
    const cell = screen.getByRole("gridcell", { name: /05 Oct 2026, No data/, selected: true });
    await user.click(cell);
    expect(await within(await screen.findByRole("dialog")).findByText("On leave")).toBeInTheDocument();
  });

  it("exports my attendance as PDF, Excel or CSV", async () => {
    const file = (name: string) => () => new Response("x", { status: 200, headers: { "content-disposition": `attachment; filename="${name}"` } });
    const { calls } = mockApi({
      "/auth/me": me(), ...employeeRoutes(),
      "/reports/employee-attendance.pdf": file("attendance_EMP001.pdf"),
      "/reports/employee-attendance.xlsx": file("attendance_EMP001.xlsx"),
    });
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    renderApp("/");
    const user = userEvent.setup();
    const button = await screen.findByRole("button", { name: "Export" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await user.click(button);
    const menu = screen.getByRole("menu", { name: "Export" });
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      expect.stringContaining("PDF report"), expect.stringContaining("Excel workbook"), expect.stringContaining("CSV")]);
    await user.click(within(menu).getByRole("menuitem", { name: /PDF report/ }));
    expect(await screen.findByText("Downloaded attendance_EMP001.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    const pdf = calls.find((c) => c.path === "/reports/employee-attendance.pdf")!;
    expect(pdf).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.click(screen.getByRole("menuitem", { name: /Excel workbook/ }));
    expect(await screen.findByText("Downloaded attendance_EMP001.xlsx")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("shows export progress and retries the same failed file and range", async () => {
    let rejectDownload!: (error: Error) => void;
    const pending = new Promise<string>((_, reject) => { rejectDownload = reject; });
    const download = vi.spyOn(api, "download").mockReturnValueOnce(pending).mockResolvedValueOnce("attendance.pdf");
    mockApi({ "/auth/me": me(), ...employeeRoutes() });
    renderApp("/");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Export" }));
    await user.click(screen.getByRole("menuitem", { name: /PDF report/ }));
    expect(await screen.findByText("Preparing download: PDF report…")).toBeInTheDocument();
    rejectDownload(new Error("Report service unavailable"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Report service unavailable");
    await user.click(screen.getByRole("button", { name: "Retry download" }));
    expect(await screen.findByText("Downloaded attendance.pdf")).toBeInTheDocument();
    expect(download.mock.calls[1]).toEqual(download.mock.calls[0]);
  });

  it("shows recorded zero hours alongside unrecorded hours and missing timesheets", async () => {
    const rows = [
      day("2026-10-05", { status: "ABSENT", net_minutes: 0, first_in: null, last_out: null }),
      day("2026-10-06", { net_minutes: 0, hours_known: false, first_in: null, last_out: null }),
      day("2026-10-07", { status: "NO_TIMESHEET", net_minutes: 0, hours_known: false, first_in: null, last_out: null }),
    ];
    mockApi({
      "/auth/me": me(), ...employeeRoutes(),
      "/attendance/current": current("2026-10-09"),
      "/attendance/employees/5/summary": { ...summary, hours_days: 1, net_minutes: 0, average_net_minutes: 0 },
      "/attendance/employees/5/days": { ...emptyPage, total: rows.length, items: rows },
    });
    renderApp("/?start=2026-10-01&end=2026-10-09");
    const grid = within(await screen.findByRole("grid", { name: "Attendance for October 2026" }));
    expect(await grid.findByRole("gridcell", { name: /05 Oct 2026, No data/ })).toBeInTheDocument();
    expect(grid.getByRole("gridcell", { name: /06 Oct 2026, WFO, Office hours not recorded/ })).toBeInTheDocument();
    expect(grid.getByRole("gridcell", { name: /07 Oct 2026, No data/ })).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByText("Daily hours and weekly progress", { exact: true }));
    const hours = within(await screen.findByRole("region", { name: "Office hours per day" }));
    await user.click(hours.getByRole("button", { name: "Show data table" }));
    expect(hours.getByRole("row", { name: /05 Oct.*0h 00m/ })).toBeInTheDocument();
    expect(hours.getByRole("row", { name: /06 Oct.*Not recorded/ })).toBeInTheDocument();
    expect(hours.getByRole("row", { name: /07 Oct.*No timesheet/ })).toBeInTheDocument();
  });

  it("has no check-in, check-out or correction requests", async () => {
    const { calls } = mockApi({ "/auth/me": me(), ...employeeRoutes() });
    renderApp("/");
    expect(await screen.findByText("Your timesheets up to")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /check in|check out|fix a past day/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "My requests" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /import a timesheet/i })).not.toBeInTheDocument(); // admins only
    expect(calls.some((c) => c.method !== "GET")).toBe(false);
  });

  it("says when hours are not in the timesheet instead of showing a shortfall", async () => {
    mockApi({
      "/auth/me": me(),
      ...employeeRoutes(),
      "/attendance/employees/5/summary": { ...summary, net_minutes: 0, hours_days: 0, hours_required_minutes: 0, variance_minutes: 0, average_net_minutes: null },
      "/attendance/employees/5/days": { items: [day("2026-10-26", { net_minutes: 0, hours_known: false, first_in: null, last_out: null })], total: 1, page: 1, page_size: 10 },
    });
    renderApp("/");
    expect(await screen.findByText(/Office hours appear when the timesheet includes hours/)).toBeInTheDocument();
    expect(screen.queryByRole("progressbar", { name: /average office hours/i })).not.toBeInTheDocument();
    // No empty hours charts: the week-by-week view takes their place beside the calendar.
    expect(await screen.findByText("Week by week")).toBeInTheDocument();
    expect(screen.queryByText("Actual vs required hours")).not.toBeInTheDocument();
    expect(screen.queryByText("Office hours per day")).not.toBeInTheDocument();
    expect(screen.queryByText(/short of the shift hours/)).not.toBeInTheDocument();
    expect(screen.getByText("Required this period").previousElementSibling).toHaveTextContent(/^4h$/);
  });

  it("renders the attendance history table with statuses", async () => {
    mockApi({ "/auth/me": me(), ...employeeRoutes() });
    renderApp("/");
    await userEvent.setup().click(await screen.findByText("Attendance records", { exact: true }));
    const table = await screen.findByRole("table", { name: "Daily attendance records" });
    expect(within(table).getAllByText("Present").length).toBeGreaterThan(0);
    expect(within(table).getByText("Absent")).toBeInTheDocument();
    expect(within(table).getByText("Not in the timesheet")).toBeInTheDocument();
  });

  it("filters the history from the attendance counts and opens the hours from the KPI panel", async () => {
    const statuses: (string | null)[] = [];
    mockApi({
      "/auth/me": me(),
      ...employeeRoutes(),
      "/attendance/employees/5/days": (url: URL) => {
        statuses.push(url.searchParams.get("status"));
        return { items: [day("2026-10-26")], total: 1, page: 1, page_size: 10 };
      },
    });
    Element.prototype.scrollIntoView = vi.fn();
    renderApp("/");
    const user = userEvent.setup();
    await screen.findByText("73.7%");
    const absent = screen.getByRole("button", { name: /^1\s*Absent$/ });
    await user.click(absent);
    expect(absent).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(statuses).toContain("ABSENT"));
    expect(await screen.findByText(/showing 1 absent day/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(absent).toHaveAttribute("aria-pressed", "false");
    // The hours panel opens the daily chart, which can switch to arrival and leaving times.
    await user.click(screen.getByRole("button", { name: /Average office hours: show hours per day/ }));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    await user.click(screen.getByRole("tab", { name: "In & out" }));
    expect(await screen.findByText("Arrival and leaving")).toBeInTheDocument();
  });

  it("shows a day against the shift, with the week around it", async () => {
    mockApi({
      "/auth/me": me(),
      ...employeeRoutes(),
      "/attendance/employees/5/days/2026-10-26": {
        record: day("2026-10-26", { net_minutes: 445, exceptions: ["LATE_ARRIVAL", "SHORT_HOURS"], first_in: "2026-10-26T04:22:00Z", last_out: "2026-10-26T11:47:00Z" }),
        timesheet: { work_mode: "OFFICE", wfo_source: "UPLOAD_COLUMN", upload_work_mode: "OFFICE", upload_minutes: 445, badge_minutes: null,
          first_in: "2026-10-26T04:22:00Z", last_out: "2026-10-26T11:47:00Z", upload_filename: "October 2026.pdf", override_work_mode: null,
          override_note: null, overridden_by_name: null, overridden_at: null, conflicts: [] },
        shift: { name: "General shift", start_time: "09:30:00", end_time: "18:30:00", required_minutes: 480, working_days: [1, 2, 3, 4, 5] },
        late_grace_minutes: 15,
      },
    });
    renderApp("/?day=2026-10-26");
    const dialog = await screen.findByRole("dialog");
    // 09:52 in (22 minutes after a 09:30 start), 17:17 out, 7h 25m: 35m short of the 8h shift.
    expect(await within(dialog).findByText("09:52 am")).toBeInTheDocument();
    expect(within(dialog).getByText("22m after shift start")).toBeInTheDocument();
    expect(within(dialog).getByText("1h 13m before shift end")).toBeInTheDocument();
    expect(within(dialog).getByText("35m short of the 8h 00m shift")).toBeInTheDocument();
    expect(within(dialog).getByRole("img", { name: /In 09:52 am, out 05:17 pm; shift 09:30 am to 06:30 pm/ })).toBeInTheDocument();
    expect(within(dialog).getByText(/Late arrival: in after 09:45 am/)).toBeInTheDocument();
    expect(within(dialog).getByText("That week")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Previous day" })).toBeInTheDocument();
  });

  it("shows the timesheet entry behind a day", async () => {
    mockApi({
      "/auth/me": me(),
      ...employeeRoutes(),
      "/attendance/employees/5/days/2026-10-26": {
        record: day("2026-10-26", { net_minutes: 0, hours_known: false, first_in: null, last_out: null }),
        timesheet: { work_mode: "OFFICE", wfo_source: "UPLOAD_COLUMN", upload_work_mode: "OFFICE", upload_minutes: null, badge_minutes: null,
          first_in: null, last_out: null, upload_filename: "October 2026.xlsx", override_work_mode: null, override_note: null,
          overridden_by_name: null, overridden_at: null, conflicts: [] },
      },
    });
    renderApp("/?day=2026-10-26");
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("October 2026.xlsx")).toBeInTheDocument();
    expect(within(dialog).getByText("Imported timesheet")).toBeInTheDocument();
    expect(within(dialog).getByText("Not recorded")).toBeInTheDocument();
  });
});

describe("date range filter", () => {
  it("applies presets and flags invalid custom ranges", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<DateRangeFilter start="2026-10-01" end="2026-10-27" onChange={onChange} />);
    const user = userEvent.setup();
    expect(screen.queryByRole("option", { name: "Last 7 days" })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Preset"), "last_30");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    expect(onChange).toHaveBeenCalledWith({ start: addDays(today, -29), end: today });
    rerender(<DateRangeFilter start="2026-10-20" end="2026-10-10" onChange={onChange} />);
    expect(screen.getByRole("alert")).toHaveTextContent("End date is before start date");
  });

  it("computes month boundaries without timezone drift", () => {
    expect(endOfMonth("2024-02-10")).toBe("2024-02-29");
    expect(presetRange("last_month", "2026-03-31")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("manager dashboard", () => {
  it("aborts obsolete searches and ignores an unauthorized response from the aborted request", async () => {
    let previousSignal: AbortSignal | null | undefined;
    let finishPrevious!: (response: Response) => void;
    const previousRequest = new Promise<Response>((resolve) => { finishPrevious = resolve; });
    mockApi({
      "/auth/me": me("MANAGER", { id: 3 }),
      "/dashboard/overview": overview,
      "/dashboard/trends": { granularity: "day", headcount: 2, items: [] },
      "/dashboard/employees": (url: URL, init: RequestInit) => {
        if (url.searchParams.get("search") === "rah") {
          previousSignal = init.signal;
          return previousRequest;
        }
        return { ...emptyPage, total: 1, items: [row(6, "Sneha Rao")] };
      },
    });
    renderApp("/team?q=rah");
    const user = userEvent.setup();
    const input = await screen.findByLabelText("Search employees");
    await waitFor(() => expect(previousSignal).toBeDefined());
    await user.clear(input);
    await user.type(input, "sne");
    await waitFor(() => expect(previousSignal?.aborted).toBe(true));
    finishPrevious(apiError(401, "Obsolete session"));
    expect(await screen.findByText("Sneha Rao")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Team attendance" })).toBeInTheDocument();
  });

  it("shows team cards and rows from the API and filters by search", async () => {
    const { calls } = mockApi({
      "/auth/me": me("MANAGER", { full_name: "Priya Sharma", id: 3 }),
      "/dashboard/overview": overview,
      "/dashboard/employees": (url: URL) => {
        const q = url.searchParams.get("search");
        const items = [row(5, "Rahul Reddy"), row(6, "Sneha Rao")].filter((r) => !q || r.full_name.toLowerCase().includes(q.toLowerCase()));
        return { items, total: items.length, page: 1, page_size: 10 };
      },
      "/dashboard/trends": { granularity: "day", headcount: 3, items: [] },
      "/dashboard/exceptions": { ...emptyPage, counts: {} },
    });
    renderApp("/team");
    expect(await screen.findByRole("heading", { name: "Team attendance" })).toBeInTheDocument();
    const table = await screen.findByRole("table", { name: "Team attendance" });
    expect(within(table).getByText("Rahul Reddy")).toBeInTheDocument();
    expect(within(table).getByText("Sneha Rao")).toBeInTheDocument();
    expect(within(table).getByRole("link", { name: "View attendance for Rahul Reddy" })).toHaveAttribute("href", expect.stringMatching(/^\/people\/5\?/));
    expect(screen.getAllByText("85.0%").length).toBeGreaterThan(0);
    expect(screen.getByText("timesheets up to 30 Sept 2026")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Sort team members"), "department");
    expect(screen.getByLabelText("Sort team members")).toHaveValue("department");
    await user.type(screen.getByLabelText("Search employees"), "sne");
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Team attendance" })).queryByText("Rahul Reddy")).not.toBeInTheDocument());
    expect(calls.some((c) => c.path === "/dashboard/employees")).toBe(true);
  });

  it("drills down to an employee when a summary card is clicked (status filter)", async () => {
    const statuses: (string | null)[] = [];
    const { calls } = mockApi({
      "/auth/me": me("MANAGER", { full_name: "Priya Sharma", id: 3 }),
      "/dashboard/overview": overview,
      "/dashboard/employees": (url: URL) => {
        statuses.push(url.searchParams.get("status"));
        return { items: [row(5, "Rahul Reddy")], total: 1, page: 1, page_size: 10 };
      },
      "/dashboard/trends": { granularity: "day", headcount: 3, items: [] },
      "/dashboard/exceptions": { ...emptyPage, counts: {} },
    });
    renderApp("/team");
    await userEvent.setup().click(await screen.findByRole("button", { name: /In office/ }));
    await waitFor(() => expect(statuses).toContain("PRESENT"));
    expect(calls.some((c) => c.path === "/dashboard/employees")).toBe(true);
    expect(screen.getByRole("button", { name: /In office/ })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("large organisations", () => {
  const member = { id: 5, employee_code: "EMP001", full_name: "Rahul Reddy", role: "EMPLOYEE", job_title: "ML Engineer", department_name: "AI Engineering", manager_id: 3, manager_name: "Priya Sharma", is_active: true };

  it("charts only the lowest 12 of a big team, sorted by the server", async () => {
    const requests: URLSearchParams[] = [];
    mockApi({
      "/auth/me": me("MANAGER", { full_name: "Priya Sharma", id: 3 }),
      "/dashboard/overview": { ...overview, headcount: 625 },
      "/dashboard/employees": (url: URL) => {
        requests.push(url.searchParams);
        return { items: [row(5, "Rahul Reddy")], total: 625, page: 1, page_size: Number(url.searchParams.get("page_size")) };
      },
      "/dashboard/trends": { granularity: "day", headcount: 625, items: [] },
      "/dashboard/exceptions": { ...emptyPage, counts: {} },
    });
    renderApp("/team");
    await screen.findByRole("table", { name: "Team attendance" });
    expect(requests.some((p) => p.get("page_size") === "12")).toBe(false);
    await userEvent.setup().click(screen.getByText("Employee rankings", { exact: true }));
    expect(await screen.findByText(/The 12 lowest of 625 by attendance %/)).toBeInTheDocument();
    expect(screen.getByText(/The 12 lowest of 625 by average office hours/)).toBeInTheDocument();
    const ranked = requests.filter((p) => p.get("page_size") === "12");
    expect(ranked.map((p) => p.get("sort")).sort()).toEqual(["attendance_percentage", "average_net_minutes"]);
    expect(ranked.every((p) => p.get("order") === "asc")).toBe(true);
    expect(requests.some((p) => Number(p.get("page_size")) > 50)).toBe(false);
  });

  it("finds a person for a report by searching, never by downloading everyone", async () => {
    const searches: URLSearchParams[] = [];
    const { calls } = mockApi({
      "/auth/me": me("MANAGER", { full_name: "Priya Sharma", id: 3 }),
      "/team/members": (url: URL) => {
        searches.push(url.searchParams);
        const q = (url.searchParams.get("search") ?? "").toLowerCase();
        return [member].filter((m) => m.full_name.toLowerCase().includes(q));
      },
    });
    renderApp("/reports");
    const user = userEvent.setup();
    const box = await screen.findByRole("combobox", { name: "Employee" });
    await user.type(box, "rah");
    await waitFor(() => expect(searches.some((p) => p.get("search") === "rah")).toBe(true)); // debounced
    await user.click(await screen.findByRole("option", { name: /Rahul Reddy/ }));
    expect(screen.getByText("Rahul Reddy")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Employee" })).not.toBeInTheDocument();
    expect(searches.length).toBeGreaterThan(0);
    expect(searches.every((p) => p.get("limit") === "20")).toBe(true);
    expect(searches.some((p) => p.get("search") === "rah")).toBe(true);
    expect(calls.filter((c) => c.path === "/team/members").length).toBe(searches.length);
  });

  it("shows a read-only person log and exports the selected range, weekend setting and date order", async () => {
    const download = vi.spyOn(api, "download").mockResolvedValue("attendance.csv");
    const rows = [
      { date: "2026-10-01", status: "NO_TIMESHEET" },
      { date: "2026-10-02", status: "HOLIDAY", note: "Gandhi Jayanti" },
      { date: "2026-10-03", status: "WEEKEND" },
      { date: "2026-10-05", status: "PRESENT", first_in: "09:30", last_out: "16:30", minutes: 420, note: "Short hours", has_exception: true },
    ];
    const { calls } = mockApi({
      "/auth/me": me("MANAGER", { full_name: "Priya Sharma", id: 3 }),
      "/attendance/team/5/log": (url: URL) => {
        const visible = rows.filter((row) => row.status !== "WEEKEND" || url.searchParams.get("show_weekends") === "true");
        return {
          member, wfo_days: 1, working_days: 2, average_net_minutes: 420, present_days: 1,
          absent_days: 0, wfh_days: 0, holiday_days: 1, no_data_days: 1,
          rows: url.searchParams.get("order") === "desc" ? visible.reverse() : visible,
        };
      },
    });
    renderApp("/people/5?start=2026-10-01&end=2026-10-05&day=2026-10-02");
    const user = userEvent.setup();
    expect(await screen.findByText(/EMP001 · ML Engineer · Reports to Priya Sharma/)).toBeInTheDocument();
    expect(screen.getByText("50.0% (1 / 2)")).toBeInTheDocument();
    expect(screen.getByText("Below target")).toBeInTheDocument();
    const table = within(screen.getByRole("table"));
    expect(table.getByRole("row", { name: /No timesheet/ })).toBeInTheDocument();
    expect(table.getByRole("row", { name: /Holiday.*Gandhi Jayanti/ })).toBeInTheDocument();
    expect(table.queryByRole("row", { name: /Weekend/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Attendance calendar")).not.toBeInTheDocument();
    expect(screen.queryByText("Office hours per day")).not.toBeInTheDocument();
    expect(calls.some((c) => c.path.startsWith("/team/members") || c.path.startsWith("/attendance/employees/"))).toBe(false);

    await user.click(screen.getByRole("checkbox", { name: "Show weekends" }));
    expect(await table.findByRole("row", { name: /Weekend/ })).toBeInTheDocument();
    await user.click(table.getByRole("button", { name: "Date" }));
    await table.findByText("2026-10-05");
    expect(table.getAllByRole("row")[1]).toHaveTextContent("2026-10-05");
    await user.click(screen.getByText("Export", { exact: true }));
    await user.click(screen.getByRole("button", { name: "CSV" }));
    expect(download).toHaveBeenCalledWith("/reports/team-member-attendance.csv", {
      employee_id: 5, start: "2026-10-01", end: "2026-10-05", show_weekends: true, order: "desc",
    });
  });

  it("says when a person is outside the manager's scope", async () => {
    mockApi({ "/auth/me": me("MANAGER", { full_name: "Priya Sharma", id: 3 }), "/attendance/team/99/log": apiError(403, "Forbidden") });
    renderApp("/people/99");
    expect(await screen.findByRole("alert")).toHaveTextContent(/Access denied/);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("explains when the running API is missing the person log route", async () => {
    mockApi({ "/auth/me": me("MANAGER", { id: 3 }), "/attendance/team/5/log": apiError(404, "Not Found", "not_found") });
    renderApp("/people/5");
    expect(await screen.findByRole("alert")).toHaveTextContent(/restart the backend/);
  });

  it("redirects an employee away from the person route without requesting the log", async () => {
    const { calls } = mockApi({ "/auth/me": me(), ...employeeRoutes() });
    renderApp("/people/5");
    expect(await screen.findByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeInTheDocument();
    expect(calls.some((call) => call.path === "/attendance/team/5/log")).toBe(false);
  });
});

describe("navigation and guards", () => {
  it("shows administration links only to admins", async () => {
    mockApi({ "/auth/me": me("ADMIN", { full_name: "System Administrator", id: 1 }), ...employeeRoutes(), "/attendance/employees/1/summary": {}, "/attendance/employees/1/days": emptyPage, "/attendance/employees/1/trends": { items: [] } });
    renderApp("/");
    const nav = await screen.findAllByRole("navigation", { name: "Main" });
    await userEvent.setup().click(within(nav[0]).getByRole("button", { name: "Administration" }));
    expect(within(nav[0]).getByRole("link", { name: "Organisation" })).toBeInTheDocument();
    expect(within(nav[0]).getByRole("link", { name: "Audit log" })).toBeInTheDocument();
  });

  it("hides team and admin links from employees and redirects /admin", async () => {
    mockApi({ "/auth/me": me(), ...employeeRoutes() });
    renderApp("/admin");
    expect(await screen.findByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeInTheDocument();
    const nav = screen.getAllByRole("navigation", { name: "Main" })[0];
    expect(within(nav).queryByRole("link", { name: "Team attendance" })).not.toBeInTheDocument();
    expect(within(nav).queryByRole("link", { name: "Organisation" })).not.toBeInTheDocument();
  });

  it("redirects to login when the session has expired", async () => {
    mockApi({ "/auth/me": apiError(401, "Your session has expired", "session_expired") });
    renderApp("/team");
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });
});

describe("states", () => {
  it("renders error state with retry", async () => {
    const retry = vi.fn();
    render(<ErrorState error={new ApiError(503, "database_unavailable", "The database is temporarily unavailable.")} onRetry={retry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("The database is temporarily unavailable.");
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });

  it("renders empty state for an empty table", () => {
    render(<DataTable columns={[{ key: "a", header: "A", cell: () => null }]} rows={[]} rowKey={() => 1} />);
    expect(screen.getByText("No records found")).toBeInTheDocument();
  });

  it("shows a friendly error when the backend is unreachable", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    renderApp("/");
    expect(await screen.findByText("Unable to reach the attendance service")).toBeInTheDocument();
  });

  it("keeps a signed-in tab open after a failed focus refresh and clears it on a confirmed 401", async () => {
    const outcomes = [me(), apiError(500, "Temporary error"), apiError(401, "Session expired")];
    mockApi({ "/auth/me": () => outcomes.shift() });
    const client = new QueryClient();
    function SessionStatus() {
      const { user } = useAuth();
      return <p>{user?.full_name ?? "Signed out"}</p>;
    }
    render(<QueryClientProvider client={client}><AuthProvider><SessionStatus /></AuthProvider></QueryClientProvider>);
    try {
      expect(await screen.findByText("Rahul Reddy")).toBeInTheDocument();
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await waitFor(() => expect(client.getQueryState(qk.me)?.status).toBe("error"));
      expect(screen.getByText("Rahul Reddy")).toBeInTheDocument();
      expect(screen.queryByText("Unable to reach the attendance service")).not.toBeInTheDocument();

      focusManager.setFocused(false);
      focusManager.setFocused(true);
      expect(await screen.findByText("Signed out")).toBeInTheDocument();
    } finally {
      focusManager.setFocused(undefined);
    }
  });
});

describe("today panel", () => {
  it("greets by the office clock", async () => {
    const { greeting } = await import("@/components/attendance/TodayCard");
    expect(greeting(new Date("2026-11-04T03:00:00Z"))).toBe("Good morning"); // 08:30 IST
    expect(greeting(new Date("2026-11-03T23:30:00Z"))).toBe("Good morning"); // 05:00 IST
    expect(greeting(new Date("2026-11-04T06:30:00Z"))).toBe("Good afternoon"); // 12:00 IST
    expect(greeting(new Date("2026-11-04T09:00:00Z"))).toBe("Good afternoon"); // 14:30 IST
    expect(greeting(new Date("2026-11-04T11:30:00Z"))).toBe("Good evening"); // 17:00 IST
    expect(greeting(new Date("2026-11-04T13:00:00Z"))).toBe("Good evening"); // 18:30 IST
    expect(greeting(new Date("2026-11-04T15:30:00Z"))).toBe("Good night"); // 21:00 IST
    expect(greeting(new Date("2026-11-04T18:30:00Z"))).toBe("Good night"); // 00:00 IST
    expect(greeting(new Date("2026-11-03T23:29:00Z"))).toBe("Good night"); // 04:59 IST
  });

  it("shows how far the imported timesheets reach and the shift", async () => {
    mockApi({ "/auth/me": me(), ...employeeRoutes(), "/attendance/current": current() });
    renderApp("/");
    expect(await screen.findByText(/^Reports to /)).toBeInTheDocument();
    expect(await screen.findByText("30 Sept 2026")).toBeInTheDocument();
    expect(screen.getByText(/Later days fill in after the next import/)).toBeInTheDocument();
    expect(screen.getByText("09:30–18:30")).toBeInTheDocument();
    expect(screen.getByText("8h 00m a day · Mon–Fri")).toBeInTheDocument();
    expect(screen.queryByText("Last import")).not.toBeInTheDocument();
  });

  it("gives the admin a shortcut to import a timesheet", async () => {
    mockApi({ "/auth/me": me("ADMIN", { full_name: "System Administrator", id: 1 }), ...employeeRoutes(), "/attendance/current": current(null),
      "/attendance/employees/1/summary": summary, "/attendance/employees/1/days": { items: [], total: 0, page: 1, page_size: 10 },
      "/attendance/employees/1/trends": { granularity: "month", headcount: 1, items: [] } });
    renderApp("/");
    expect(await screen.findByRole("link", { name: /Import a timesheet/ })).toHaveAttribute("href", "/admin/attendance-import");
    expect(screen.getByText("No timesheet imported yet")).toBeInTheDocument();
  });

  it("gives accounts left out of attendance shortcuts instead of an empty dashboard", async () => {
    const { calls } = mockApi({ "/auth/me": me("ADMIN", { full_name: "System Administrator", id: 1, attendance_tracked: false }), "/attendance/current": current() });
    renderApp("/");
    expect(await screen.findByText(/Your own attendance is not tracked/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Org office days.*Who met/ })).toHaveAttribute("href", "/admin/wfo");
    expect(await screen.findByText("Timesheets imported up to")).toBeInTheDocument();
    expect(screen.queryByText("Work from office")).not.toBeInTheDocument();
    expect(calls.some((c) => c.path.startsWith("/attendance/employees/"))).toBe(false);
  });

  it("offers no leave requests", async () => {
    mockApi({ "/auth/me": me(), ...employeeRoutes() });
    renderApp("/");
    expect(await screen.findByText("Your timesheets up to")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /(?:request|apply for) leave|leave request/i })).not.toBeInTheDocument();
  });
});

describe("default period", () => {
  it("opens on the latest timesheet month while the current month has none", async () => {
    const { calls } = mockApi({ "/auth/me": { ...me(), latest_timesheet_date: "2026-09-30" }, ...employeeRoutes() });
    renderApp("/");
    expect(await screen.findByText("Your timesheets up to")).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.path === "/attendance/employees/5/summary")).toBe(true));
    const { setLatestTimesheetDate, defaultMonthDate } = await import("@/lib/dates");
    expect(defaultMonthDate("2026-11-10")).toBe("2026-09-30");
    setLatestTimesheetDate("2026-11-09");
    expect(defaultMonthDate("2026-11-10")).toBe("2026-11-10"); // the current month has a timesheet
    setLatestTimesheetDate(null);
    expect(defaultMonthDate("2026-11-10")).toBe("2026-11-10");
  });
});
