import { CalendarRange } from "lucide-react";
import { useId } from "react";

import { ReportingPeriod } from "@/components/layout/ReportingPeriod";
import { presetRange, todayInOffice, type RangePreset } from "@/lib/dates";

const PRESETS: { value: RangePreset; label: string }[] = [
  { value: "last_month", label: "Last month" },
  { value: "last_30", label: "Last 30 days" },
  { value: "last_90", label: "Last 90 days" },
  { value: "custom", label: "Custom" },
];

export function detectPreset(start: string, end: string): RangePreset {
  const today = todayInOffice();
  for (const p of PRESETS) {
    if (p.value === "custom") continue;
    const r = presetRange(p.value, today);
    if (r.start === start && r.end === end) return p.value;
  }
  return "custom";
}

export function DateRangeFilter({ start, end, onChange }: {
  start: string;
  end: string;
  onChange: (range: { start: string; end: string }) => void;
}) {
  const id = useId();
  const preset = detectPreset(start, end);
  const today = todayInOffice();
  const invalid = end < start;
  return (
    <ReportingPeriod><fieldset className="grid w-full min-w-0 grid-cols-3 items-center gap-2 sm:flex sm:w-auto sm:flex-wrap">
      <legend className="sr-only">Reporting period</legend>
      <CalendarRange className="hidden size-4 text-ink-3 sm:block" aria-hidden />
      <label htmlFor={id + "p"} className="sr-only">
        Preset
      </label>
      <select
        id={id + "p"}
        value={preset}
        onChange={(e) => {
          const v = e.target.value as RangePreset;
          if (v !== "custom") onChange(presetRange(v, today));
        }}
        className="h-9 min-w-0 rounded-control border border-line-strong bg-surface px-1 text-xs text-ink sm:px-2 sm:text-sm"
      >
        {PRESETS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
      <label htmlFor={id + "s"} className="sr-only">
        Start date
      </label>
      <input
        id={id + "s"}
        type="date"
        value={start}
        max={today}
        onChange={(e) => e.target.value && onChange({ start: e.target.value, end })}
        className="h-9 w-full min-w-0 rounded-control border border-line-strong bg-surface px-1 text-xs text-ink sm:w-auto sm:px-2 sm:text-sm"
      />
      <span className="hidden text-xs text-ink-3 sm:inline">to</span>
      <label htmlFor={id + "e"} className="sr-only">
        End date
      </label>
      <input
        id={id + "e"}
        type="date"
        value={end}
        min={start}
        onChange={(e) => e.target.value && onChange({ start, end: e.target.value })}
        aria-invalid={invalid}
        className="h-9 w-full min-w-0 rounded-control border border-line-strong bg-surface px-1 text-xs text-ink aria-[invalid=true]:border-critical sm:w-auto sm:px-2 sm:text-sm"
      />
      {invalid && (
        <span role="alert" className="col-span-3 text-xs text-critical-text">
          End date is before start date
        </span>
      )}
    </fieldset></ReportingPeriod>
  );
}
