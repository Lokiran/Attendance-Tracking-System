/** Confirmed holidays from the supplied HR calendar that may be missing from ATS. */
const holidaysByDate = new Map([
  ["2026-05-01", "International Labour Day / May Day"],
]);

export function calendarHolidayName(date: string | null) {
  return date ? holidaysByDate.get(date) : undefined;
}

/** Dates marked Apply in the supplied 2026 HR calendar. Display only. */
const optionalLeaveByDate = new Map([
  ["2026-05-28", "Bakrid"],
  ["2026-06-02", "Telangana State Formation Day"],
  ["2026-09-01", "Onam"],
  ["2026-09-14", "Ganesh Chaturthi"],
  ["2026-10-19", "Ayudha Pooja"],
  ["2026-10-20", "Dussehra / Vijayadashami"],
]);

export function optionalLeaveName(date: string | null) {
  return date ? optionalLeaveByDate.get(date) : undefined;
}
