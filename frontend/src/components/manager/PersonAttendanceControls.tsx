import { ChevronDown, Download } from "lucide-react";
import { useId, useRef, useState } from "react";

import { DownloadFeedback } from "@/components/ui/Misc";
import { useReportDownload } from "@/hooks/useReportDownload";
import type { Params } from "@/lib/api";
import { presetRange, todayInOffice } from "@/lib/dates";

const PRESETS = [
  ["last_month", "Last month"], ["last_30", "Last 30 days"], ["last_90", "Last 90 days"],
] as const;
const CONTROL = "h-8 min-w-0 rounded-control border border-line-strong bg-surface px-2 text-xs text-ink";

export function PersonAttendanceControls({ start, end, onChange, exportParams }: {
  start: string;
  end: string;
  onChange: (range: { start: string; end: string }) => void;
  exportParams?: Params;
}) {
  const id = useId();
  const today = todayInOffice();
  const [custom, setCustom] = useState(false);
  const preset = PRESETS.find(([key]) => {
    const range = presetRange(key, today);
    return start === range.start && end === range.end;
  })?.[0];
  const menu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const report = useReportDownload();
  const busy = report.state?.status === "pending";

  async function download(format: "csv" | "xlsx") {
    if (!exportParams || busy) return;
    trigger.current?.focus();
    if (menu.current) menu.current.open = false;
    await report.download({ path: `/reports/team-member-attendance.${format}`, params: exportParams, label: format === "csv" ? "CSV" : "Excel" });
  }

  return (
    <div className="no-print ml-auto flex w-full min-w-0 flex-wrap items-center justify-end gap-2 sm:w-auto">
      <fieldset className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
        <legend className="sr-only">Reporting period</legend>
        <select aria-label="Date range preset" value={custom ? "custom" : preset ?? "custom"} className={CONTROL} onChange={(event) => {
          const match = PRESETS.find(([key]) => key === event.target.value);
          setCustom(!match);
          if (match) onChange(presetRange(match[0], today));
          else document.getElementById(id)?.focus();
        }}>
          {PRESETS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          <option value="custom">Custom</option>
        </select>
        <input id={id} aria-label="Start date" type="date" value={start} max={today} className={CONTROL}
          onChange={(event) => { if (event.target.value) { setCustom(true); onChange({ start: event.target.value, end }); } }} />
        <span aria-hidden className="text-xs text-ink-3">to</span>
        <input aria-label="End date" type="date" value={end} min={start} aria-invalid={end < start} className={CONTROL}
          onChange={(event) => { if (event.target.value) { setCustom(true); onChange({ start, end: event.target.value }); } }} />
      </fieldset>
      {exportParams && (
        <details ref={menu} className="relative" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }} onKeyDown={(event) => {
          if (event.key === "Escape" && event.currentTarget.open) {
            event.stopPropagation();
            event.currentTarget.open = false;
            trigger.current?.focus();
          }
        }}>
          <summary ref={trigger} className={`${CONTROL} flex cursor-pointer list-none items-center gap-2 font-medium hover:bg-surface-2 [&::-webkit-details-marker]:hidden`}>
            <Download className="size-3.5" aria-hidden /> {busy ? "Exporting…" : "Export"} <ChevronDown className="size-3" aria-hidden />
          </summary>
          <div className="absolute end-0 z-(--layer-menu) mt-1 min-w-32 rounded-control border border-line bg-surface p-1 shadow-overlay">
            <button type="button" disabled={busy} onClick={() => void download("csv")} className="block w-full rounded-control px-2 py-1.5 text-left text-xs hover:bg-surface-2">CSV</button>
            <button type="button" disabled={busy} onClick={() => void download("xlsx")} className="block w-full rounded-control px-2 py-1.5 text-left text-xs hover:bg-surface-2">Excel (.xlsx)</button>
          </div>
        </details>
      )}
      <DownloadFeedback download={report} />
    </div>
  );
}
