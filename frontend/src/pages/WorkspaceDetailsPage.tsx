import { useQuery } from "@tanstack/react-query";
import { Clock3, MapPin, RefreshCw, Wifi, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { errorMessage, api } from "@/lib/api";
import { clockTime, formatMinutes } from "@/lib/format";
import { useCurrentStatus } from "@/lib/queries";

interface WorkspaceDetails {
  office_location: string | null;
  directory_unavailable: boolean;
  office: { name: string; code: string; address: string | null; network_name: string | null } | null;
  ip_address: string | null;
  ip_version: "IPv4" | "IPv6" | null;
  is_loopback: boolean;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function DetailCard({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <Card role="region" aria-label={title}>
      <CardHeader title={<span className="flex items-center gap-2"><Icon className="size-4 text-brand-text" aria-hidden />{title}</span>} />
      <div className="p-4 sm:p-5">{children}</div>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-2 py-2.5 first:pt-0 last:pb-0">
      <dt className="text-xs leading-5 text-ink-3">{label}</dt>
      <dd className="text-sm font-medium leading-5 tabular-nums wrap-anywhere text-ink">{children}</dd>
    </div>
  );
}

export function WorkspaceDetailsPage() {
  const current = useCurrentStatus();
  const workspace = useQuery({
    queryKey: ["workspace", "me"],
    queryFn: ({ signal }) => api.get<WorkspaceDetails>("/me/workspace", undefined, signal),
  });
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  const shift = current.data?.schedule;
  const details = workspace.data;
  const office = details?.office;
  const shiftDays = WEEKDAYS.filter((_, index) => shift?.working_days.includes(index + 1));

  return (
    <div className="space-y-5">
      <PageHeader title="Shift & office" description="Your work schedule, directory office, and current connection details."
        actions={<Button variant="secondary" icon={<RefreshCw className="size-4" aria-hidden />}
          loading={current.isFetching || workspace.isFetching} onClick={() => { void current.refetch(); void workspace.refetch(); }}>Refresh details</Button>} />
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        <DetailCard title="Shift timings" icon={Clock3}>
          {current.isLoading ? <Skeleton className="h-24" /> : current.isError ? (
            <p role="alert" className="text-sm text-critical-text">{errorMessage(current.error)}</p>
          ) : (
            <dl className="divide-y divide-line">
              <Field label="Schedule">{shift?.name ?? "No schedule assigned"}</Field>
              {shift && <>
                <Field label="Shift starts">{clockTime(shift.start_time)}</Field>
                <Field label="Shift ends">{clockTime(shift.end_time)}{shift.end_time < shift.start_time ? " (next day)" : ""}</Field>
                <Field label="Working days">{shiftDays.join(", ") || "Not configured"}</Field>
                <Field label="Daily working time">{formatMinutes(shift.required_minutes)}</Field>
              </>}
              <Field label="Office time zone">{current.data?.office_timezone ?? "Unavailable"}</Field>
            </dl>
          )}
        </DetailCard>

        <DetailCard title="Office location" icon={MapPin}>
          {workspace.isLoading ? <Skeleton className="h-24" /> : workspace.isError ? (
            <p role="alert" className="text-sm text-critical-text">{errorMessage(workspace.error)}</p>
          ) : (
            <dl className="divide-y divide-line">
              <Field label="Assigned office">{office?.name ?? details?.office_location ?? (details?.directory_unavailable ? "Directory temporarily unavailable" : "No office listed in the directory")}</Field>
              {office && <Field label="Site code">{office.code}</Field>}
              <Field label="Address">{office?.address ?? "Not configured"}</Field>
              <Field label="Office Wi-Fi name">{office?.network_name ?? "Not configured"}</Field>
            </dl>
          )}
        </DetailCard>

        <DetailCard title="Network details" icon={Wifi}>
          <dl className="divide-y divide-line">
            <Field label="Browser status"><span aria-live="polite">{online ? "Online" : "Offline"}</span></Field>
            <Field label="IP seen by ATS">{workspace.isLoading ? "Checking…" : workspace.isError ? "Unavailable" : details?.ip_address ?? "Unavailable"}</Field>
            {details?.ip_version && <Field label="Address type">{details.ip_version}{details.is_loopback ? " · Local loopback" : ""}</Field>}
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-ink-3">
            {details?.is_loopback ? "This local setup connects through a loopback address." : "The app sees the address used to reach it, which may be a proxy, VPN, or shared network address."}
            {" "}Your device’s local IP and connected Wi-Fi name are unavailable in this browser view.
          </p>
        </DetailCard>
      </div>
    </div>
  );
}
