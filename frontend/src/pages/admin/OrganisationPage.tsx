import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { BarChart3, Building2, ChevronDown, ChevronRight, Crown, Mail, MapPin, Network, RefreshCw, UserRound, Users, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Checkbox, SearchInput, Select } from "@/components/ui/Fields";
import { Avatar } from "@/components/ui/Misc";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageSkeleton, Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { CardGrid, SummaryCard } from "@/components/ui/SummaryCard";
import { useToast } from "@/components/ui/Toast";
import { api, buildUrl } from "@/lib/api";
import { formatDateTime, ROLE_LABEL } from "@/lib/format";
import { qk } from "@/lib/queries";
import type { DirectoryStatus, DirectorySyncResult, HierarchyDepartment, HierarchyNode, HierarchyOut, PersonDetail } from "@/lib/types";

/** Department key: its id, or "none" for people without a department. */
type DeptKey = string;
const ALL = "all";
const keyOf = (d: HierarchyDepartment): DeptKey => (d.id === null ? "none" : String(d.id));

interface Located {
  node: HierarchyNode;
  parentId: number | null;
  dept: DeptKey;
  deptName: string;
}

/** Every person once, with their parent in the tree and their department (the tree never repeats anyone). */
function index(departments: HierarchyDepartment[]): Map<number, Located> {
  const map = new Map<number, Located>();
  const walk = (nodes: HierarchyNode[], parentId: number | null, d: HierarchyDepartment) => {
    for (const n of nodes) {
      if (map.has(n.id)) continue; // defensive: a person is shown once
      map.set(n.id, { node: n, parentId, dept: keyOf(d), deptName: d.name });
      walk(n.children, n.id, d);
    }
  };
  for (const d of departments) walk(d.nodes, null, d);
  return map;
}

function ancestors(people: Map<number, Located>, id: number): number[] {
  const out: number[] = [];
  const seen = new Set<number>([id]);
  for (let p = people.get(id)?.parentId ?? null; p !== null && !seen.has(p); p = people.get(p)?.parentId ?? null) {
    out.push(p);
    seen.add(p);
  }
  return out;
}

const isManager = (n: HierarchyNode) => n.direct_reports > 0;
const PAGE = 50;

interface TreeState {
  expanded: Set<number>;
  toggle: (id: number) => void;
  expandAll: boolean;
  selected: number | null;
  path: Set<number>;
  onSelect: (id: number) => void;
}

function NodeList({ nodes, depth, tree }: { nodes: HierarchyNode[]; depth: number; tree: TreeState }) {
  const [shown, setShown] = useState(PAGE);
  // Keep the selected person rendered even when they are past the first page.
  const selectedAt = nodes.findIndex((n) => n.id === tree.selected || tree.path.has(n.id));
  const limit = Math.max(shown, selectedAt + 1);
  const rest = nodes.length - limit;
  return (
    <>
      {nodes.slice(0, limit).map((n) => (
        <TreeNode key={n.id} node={n} depth={depth} tree={tree} />
      ))}
      {rest > 0 && (
        <li style={{ paddingLeft: depth * 22 + 40 }} className="py-1">
          <button type="button" onClick={() => setShown(limit + PAGE)} className="text-xs font-medium text-brand-text hover:underline">
            Show {Math.min(PAGE, rest)} more ({rest} not shown)
          </button>
        </li>
      )}
    </>
  );
}

function TreeNode({ node, depth, tree }: { node: HierarchyNode; depth: number; tree: TreeState }) {
  // The top of each department starts open (a click collapses it); deeper levels start closed (a click opens them).
  const toggled = tree.expanded.has(node.id);
  const open = tree.expandAll || tree.path.has(node.id) || (depth === 0 ? !toggled : toggled);
  const selected = tree.selected === node.id;
  const manager = isManager(node);
  return (
    <li role="treeitem" aria-expanded={node.children.length ? open : undefined} aria-selected={selected} aria-level={depth + 2}>
      <div
        id={"org-node-" + node.id}
        className={clsx(
          "group flex items-center gap-2 rounded-lg py-1.5 pr-2 transition-colors",
          selected ? "bg-brand-soft ring-1 ring-brand" : tree.path.has(node.id) ? "bg-surface-2" : "hover:bg-surface-2",
        )}
        style={{ paddingLeft: depth * 22 + 8 }}
      >
        {node.children.length ? (
          <button
            type="button"
            onClick={() => tree.toggle(node.id)}
            className="rounded p-0.5 text-ink-3 hover:text-ink"
            aria-label={(open ? "Collapse " : "Expand ") + node.full_name}
          >
            {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </button>
        ) : (
          <span className="w-5" aria-hidden />
        )}
        <span className={clsx("rounded-full", manager && "ring-2 ring-brand/60 ring-offset-1 ring-offset-surface")}>
          <Avatar name={node.full_name} size="sm" />
        </span>
        <button type="button" onClick={() => tree.onSelect(node.id)} className="min-w-0 text-left" aria-label={"Show details for " + node.full_name}>
          <span className={clsx("block truncate text-sm text-ink group-hover:underline", manager ? "font-semibold" : "font-medium")}>{node.full_name}</span>
          <span className="block truncate text-xs text-ink-3">{node.job_title ?? ROLE_LABEL[node.role]}</span>
        </button>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {!node.is_active && <span className="rounded-md bg-surface-3 px-1.5 py-0.5 text-caption text-ink-3">Inactive</span>}
          {manager && (
            <span className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-caption font-medium text-brand-text">
              <Users className="size-3" aria-hidden /> {node.direct_reports} {node.direct_reports === 1 ? "report" : "reports"}
            </span>
          )}
        </span>
      </div>
      {open && node.children.length > 0 && (
        <ul role="group">
          <NodeList nodes={node.children} depth={depth + 1} tree={tree} />
        </ul>
      )}
    </li>
  );
}

function DepartmentTree({ dept, tree }: { dept: HierarchyDepartment; tree: TreeState }) {
  return (
    <li role="treeitem" aria-expanded aria-level={1}>
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <Building2 className="size-4 text-ink-3" aria-hidden />
          <h2 className="text-sm font-semibold text-ink">{dept.name}</h2>
          <span className="text-xs text-ink-3">
            {dept.member_count} {dept.member_count === 1 ? "person" : "people"}
            {dept.head && (
              <>
                {" · "}
                <Crown className="inline size-3 align-[-1px]" aria-hidden /> head: {dept.head.full_name}
              </>
            )}
          </span>
          {dept.id !== null && (
            <Link
              to={"/admin/departments/" + dept.id + "/dashboard"}
              className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-ink-2 hover:bg-surface-2"
            >
              <BarChart3 className="size-3.5" aria-hidden /> Statistics
            </Link>
          )}
        </div>
        <ul role="group" className="p-2">
          {dept.nodes.length ? <NodeList nodes={dept.nodes} depth={0} tree={tree} /> : <li className="px-3 py-2 text-xs text-ink-3">No members</li>}
        </ul>
      </Card>
    </li>
  );
}

function Photo({ person }: { person: PersonDetail }) {
  const [failed, setFailed] = useState(false);
  if (!person.has_photo || failed) {
    return (
      <span className="inline-flex size-16 items-center justify-center rounded-full bg-surface-3 text-lg font-semibold text-ink-2" aria-hidden>
        {person.full_name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("")}
      </span>
    );
  }
  return <img src={buildUrl(`/org/people/${person.id}/photo`)} alt="" className="size-16 rounded-full object-cover" onError={() => setFailed(true)} />;
}

function Detail({ label, icon, children }: { label: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="py-2">
      <dt className="flex items-center gap-1.5 text-xs text-ink-3">
        {icon}
        {label}
      </dt>
      <dd className="mt-0.5 break-words text-sm text-ink">{children}</dd>
    </div>
  );
}

function PersonPanel({ id, onSelect, onClose }: { id: number; onSelect: (id: number) => void; onClose: () => void }) {
  const q = useQuery({ queryKey: ["admin", "person", id], queryFn: ({ signal }) => api.get<PersonDetail>(`/org/people/${id}`, undefined, signal) });
  const p = q.data;
  return (
    <Card className="p-4" aria-live="polite">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">Employee details</h2>
        <button type="button" onClick={onClose} className="rounded p-1 text-ink-3 hover:bg-surface-2 hover:text-ink" aria-label="Close details">
          <X className="size-4" />
        </button>
      </div>
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !p ? (
        <div className="mt-4 space-y-3">
          <Skeleton className="size-16 rounded-full" />
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      ) : (
        <>
          <div className="mt-4 flex items-center gap-3">
            <Photo person={p} />
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-ink">{p.full_name}</p>
              <p className="truncate text-sm text-ink-2">{p.job_title ?? ROLE_LABEL[p.role]}</p>
              {p.direct_reports > 0 && <p className="mt-0.5 text-xs font-medium text-brand-text">Manager · {p.direct_reports} direct reports</p>}
            </div>
          </div>
          <dl className="mt-3 divide-y divide-line">
            <Detail label="Department" icon={<Building2 className="size-3.5" aria-hidden />}>{p.department_name ?? "Unassigned"}</Detail>
            <Detail label="Email" icon={<Mail className="size-3.5" aria-hidden />}>
              <a href={"mailto:" + p.email} className="text-brand-text hover:underline">{p.email}</a>
            </Detail>
            <Detail label="Manager" icon={<UserRound className="size-3.5" aria-hidden />}>
              {p.manager_id && p.manager_name ? (
                <button type="button" onClick={() => onSelect(p.manager_id!)} className="text-brand-text hover:underline">{p.manager_name}</button>
              ) : (
                "No manager"
              )}
            </Detail>
            <Detail label="Office location" icon={<MapPin className="size-3.5" aria-hidden />}>
              {p.office_location ?? <span className="text-ink-3">{p.directory_linked ? "Not set in Microsoft Entra ID" : "Not linked to Microsoft Entra ID"}</span>}
            </Detail>
            <Detail label="Employee ID">{p.employee_code}</Detail>
          </dl>
          {p.directory_error && <p className="mt-2 rounded-lg bg-surface-2 px-3 py-2 text-xs text-ink-2">{p.directory_error}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to={"/people/" + p.id} className="inline-flex h-8 items-center rounded-lg border border-line px-3 text-xs font-medium text-ink-2 hover:bg-surface-2">
              Attendance
            </Link>
            {p.direct_reports > 0 && (
              <Link to={"/admin/managers/" + p.id} className="inline-flex h-8 items-center rounded-lg border border-line px-3 text-xs font-medium text-ink-2 hover:bg-surface-2">
                Team dashboard
              </Link>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

function SyncReport({ result, onClose }: { result: DirectorySyncResult; onClose: () => void }) {
  const notes = [
    result.outside_countries > 0 &&
      `${result.outside_countries} Microsoft account(s) outside ${result.countries.join(" / ")} were ignored`,
    result.unmatched_count > 0 && `${result.unmatched_count} Microsoft account(s) have no app account (HR adds people on the Employees page)`,
    result.app_users_not_in_directory > 0 && `${result.app_users_not_in_directory} active app user(s) were not found in Microsoft Entra ID and were left unchanged`,
    result.managers_not_in_app > 0 && `${result.managers_not_in_app} manager(s) in Microsoft Entra ID are not active app users; those people have no manager here`,
    result.cycles_broken > 0 && `${result.cycles_broken} circular reporting line(s) were cut`,
    result.conflicts.length > 0 && `${result.conflicts.length} account(s) could not be matched safely`,
  ].filter(Boolean) as string[];
  return (
    <Card className="p-4" role="status">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink">Synced from Microsoft Entra ID</h2>
          <p className="mt-0.5 text-xs text-ink-2">
            {result.matched} of {result.directory_users} people matched · {result.users_created} added · {result.users_updated} updated ·{" "}
            {result.departments_created} new departments ·{" "}
            {result.managers_promoted} promoted to manager
          </p>
        </div>
        <button type="button" onClick={onClose} className="rounded p-1 text-ink-3 hover:bg-surface-2 hover:text-ink" aria-label="Dismiss sync report">
          <X className="size-4" />
        </button>
      </div>
      {notes.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-ink-2">
          {notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
      {(result.unmatched.length > 0 || result.conflicts.length > 0) && (
        <details className="mt-2 text-xs text-ink-2">
          <summary className="cursor-pointer font-medium text-brand-text">Show the people</summary>
          <ul className="mt-1 max-h-48 space-y-0.5 overflow-auto">
            {[...result.conflicts, ...result.unmatched].map((p, i) => (
              <li key={i}>{p.name ?? "—"} · {p.email ?? "no email"}{p.reason && ` — ${p.reason}`}</li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}

/** Departments and their reporting trees in one place (people, departments and managers come from Microsoft Entra ID). */
export function OrganisationPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ["admin", "hierarchy"], queryFn: ({ signal }) => api.get<HierarchyOut>("/org/hierarchy", undefined, signal) });
  const status = useQuery({ queryKey: ["admin", "directory"], queryFn: ({ signal }) => api.get<DirectoryStatus>("/admin/directory/status", undefined, signal) });
  const [dept, setDept] = useState<DeptKey>(ALL);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [expandAll, setExpandAll] = useState(false);
  const [report, setReport] = useState<DirectorySyncResult | null>(null);

  const departments = useMemo(() => data.data?.departments ?? [], [data.data]);
  const people = useMemo(() => index(departments), [departments]);
  const path = useMemo(() => new Set(selected === null ? [] : ancestors(people, selected)), [people, selected]);

  const sync = useMutation({
    mutationFn: () => api.post<DirectorySyncResult>("/admin/directory/sync"),
    onSuccess: (r) => {
      setReport(r);
      toast.success(`Synced: ${r.users_updated} people updated`);
      qc.invalidateQueries({ queryKey: ["admin"] });
      qc.invalidateQueries({ queryKey: ["departments"] });
      qc.invalidateQueries({ queryKey: qk.dashboard });
    },
    onError: (e) => toast.error(e),
  });

  // Scroll the selected person into view once their branch is open.
  useEffect(() => {
    if (selected !== null) document.getElementById("org-node-" + selected)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, [selected, dept]);

  const select = (id: number) => {
    const where = people.get(id);
    if (where && dept !== ALL && dept !== where.dept) setDept(where.dept);
    setSelected(id);
  };
  const tree: TreeState = {
    expanded,
    toggle: (id) => setExpanded((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    }),
    expandAll,
    selected,
    path,
    onSelect: select,
  };

  const query = q.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!query) return [];
    return [...people.values()]
      .filter(({ node: n }) => n.full_name.toLowerCase().includes(query) || n.employee_code.toLowerCase().includes(query) || (n.job_title ?? "").toLowerCase().includes(query))
      .filter((p) => dept === ALL || p.dept === dept)
      .sort((a, b) => a.node.full_name.localeCompare(b.node.full_name))
      .slice(0, 20);
  }, [people, query, dept]);

  if (data.isError) return <ErrorState error={data.error} onRetry={() => data.refetch()} />;
  if (!data.data) return <PageSkeleton />;

  const shown = dept === ALL ? departments : departments.filter((d) => keyOf(d) === dept);
  const realDepartments = departments.filter((d) => d.id !== null).length;
  const managers = [...people.values()].filter((p) => isManager(p.node)).length;
  const inSelected = dept === ALL ? data.data.total_people : (departments.find((d) => keyOf(d) === dept)?.member_count ?? 0);
  const dir = status.data;
  const description = !dir
    ? "Departments, managers and their teams"
    : dir.enabled
      ? `From Microsoft Entra ID · ${dir.last_sync_at ? "last synced " + formatDateTime(dir.last_sync_at) : "not synced yet"}${dir.sync_minutes ? ` · syncs every ${dir.sync_minutes} min` : ""}`
      : "Microsoft Entra ID is not configured, so this shows the app's own data";

  return (
    <div className="space-y-5">
      <PageHeader
        title="Organisation structure"
        description={description}
        actions={
          <>
            <Checkbox label="Expand all" checked={expandAll} onChange={(e) => setExpandAll(e.target.checked)} />
            {dir?.enabled && (
              <Button icon={<RefreshCw className="size-4" />} loading={sync.isPending} onClick={() => sync.mutate()}>
                Sync from Microsoft
              </Button>
            )}
          </>
        }
      />

      <CardGrid cols={4}>
        <SummaryCard label="Departments" value={realDepartments} icon={<Building2 className="size-4" />} />
        <SummaryCard label="Employees" value={data.data.total_people} hint="Active people" icon={<Users className="size-4" />} />
        <SummaryCard label="Managers" value={managers} hint="People with direct reports" icon={<Network className="size-4" />} />
        <SummaryCard
          label={dept === ALL ? "In all departments" : "In " + (departments.find((d) => keyOf(d) === dept)?.name ?? "department")}
          value={inSelected}
          icon={<UserRound className="size-4" />}
        />
      </CardGrid>

      {report && <SyncReport result={report} onClose={() => setReport(null)} />}

      <div className="grid min-w-0 gap-4 lg:grid-cols-[var(--department-rail)_minmax(0,1fr)] xl:grid-cols-[var(--department-rail)_minmax(0,1fr)_var(--person-inspector)]">
        <aside className="space-y-3" aria-label="Departments">
          <div className="lg:hidden">
            <label htmlFor="org-dept" className="mb-1 block text-xs font-medium text-ink-2">Department</label>
            <Select id="org-dept" value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value={ALL}>All departments ({data.data.total_people})</option>
              {departments.map((d) => <option key={keyOf(d)} value={keyOf(d)}>{d.name} ({d.member_count})</option>)}
            </Select>
          </div>
          <Card className="hidden p-2 lg:block">
            <ul className="space-y-0.5">
              {[{ key: ALL, name: "All departments", count: data.data.total_people }, ...departments.map((d) => ({ key: keyOf(d), name: d.name, count: d.member_count }))].map((d) => (
                <li key={d.key}>
                  <button
                    type="button"
                    onClick={() => setDept(d.key)}
                    aria-pressed={dept === d.key}
                    className={clsx(
                      "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm",
                      dept === d.key ? "bg-brand-soft font-semibold text-brand-text" : "text-ink-2 hover:bg-surface-2",
                    )}
                  >
                    <span className="truncate">{d.name}</span>
                    <span className="tabular text-xs text-ink-3">{d.count}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </aside>

        <section className="min-w-0 space-y-4" aria-label="Hierarchy">
          <div className="relative">
            <SearchInput value={q} onChange={setQ} placeholder="Find a person by name, employee ID or job title" label="Search employees" delay={150} />
            {query && (
              <Card className="mt-2 p-1">
                {matches.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-ink-3">No one matches “{q.trim()}”{dept !== ALL && " in this department"}.</p>
                ) : (
                  <ul aria-label="Search results">
                    {matches.map(({ node: n, deptName }) => (
                      <li key={n.id}>
                        <button
                          type="button"
                          onClick={() => { select(n.id); setQ(""); }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left hover:bg-surface-2"
                        >
                          <Avatar name={n.full_name} size="sm" />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-ink">{n.full_name}</span>
                            <span className="block truncate text-xs text-ink-3">{(n.job_title ?? ROLE_LABEL[n.role]) + " · " + deptName}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}
          </div>

          {shown.length === 0 || data.data.total_people === 0 ? (
            <Card>
              <EmptyState
                title="No people yet"
                description={dir?.enabled ? "Sync from Microsoft to bring in departments and reporting lines." : "Add people on the Employees page."}
              />
            </Card>
          ) : (
            <ul role="tree" aria-label="Organisation" className="space-y-4">
              {shown.map((d) => <DepartmentTree key={keyOf(d)} dept={d} tree={tree} />)}
            </ul>
          )}
        </section>

        {selected !== null && (
          <aside className="lg:col-span-2 xl:col-span-1 xl:sticky xl:top-4 xl:self-start" aria-label="Employee details">
            <PersonPanel id={selected} onSelect={select} onClose={() => setSelected(null)} />
          </aside>
        )}
      </div>
    </div>
  );
}
