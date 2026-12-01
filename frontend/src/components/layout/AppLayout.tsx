import { clsx } from "clsx";
import {
  Building,
  Building2,
  CalendarCheck,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FileSpreadsheet,
  FileUp,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Network,
  ScrollText,
  Laptop,
  Settings2,
  Sun,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "@/auth/AuthContext";
import { ReportingPeriodTarget } from "@/components/layout/ReportingPeriod";
import { Avatar } from "@/components/ui/Misc";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { todayInOffice } from "@/lib/dates";
import { formatDate, ROLE_LABEL } from "@/lib/format";
import type { Role } from "@/lib/types";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  roles?: Role[];
  end?: boolean;
}

const SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: "Workspace",
    items: [
      { to: "/", label: "My dashboard", icon: LayoutDashboard, end: true },
      { to: "/my/wfo", label: "Office days", icon: Building },
    ],
  },
  {
    title: "Team",
    items: [
      { to: "/team", label: "Team attendance", icon: Users, roles: ["MANAGER", "ADMIN"], end: true },
      { to: "/team/wfo", label: "Team office days", icon: Building, roles: ["MANAGER", "ADMIN"] },
      { to: "/reports", label: "Reports", icon: FileSpreadsheet, roles: ["MANAGER", "ADMIN"] },
    ],
  },
  {
    title: "Administration",
    items: [
      { to: "/admin", label: "Organisation", icon: Building2, roles: ["ADMIN"], end: true },
      { to: "/admin/wfo", label: "Org office days", icon: Building, roles: ["ADMIN"] },
      { to: "/admin/attendance-import", label: "Import timesheets", icon: FileUp, roles: ["ADMIN"] },
      { to: "/admin/organisation", label: "People & departments", icon: Network, roles: ["ADMIN"] },
      { to: "/admin/employees", label: "Employees", icon: UserCog, roles: ["ADMIN"] },
      { to: "/admin/schedules", label: "Schedules", icon: CalendarDays, roles: ["ADMIN"] },
      { to: "/admin/holidays", label: "Holidays", icon: CalendarCheck, roles: ["ADMIN"] },
      { to: "/admin/devices", label: "Offices & devices", icon: Laptop, roles: ["ADMIN"] },
      { to: "/admin/policy", label: "Attendance policy", icon: Settings2, roles: ["ADMIN"] },
      { to: "/admin/audit", label: "Audit log", icon: ScrollText, roles: ["ADMIN"] },
    ],
  },
];

type Theme = "system" | "light" | "dark";
const THEME_KEY = "ats-color-theme";

function readPref(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: preference lasts for this page only */
  }
}

/** Light is the default; "system" follows the OS (see index.css and the boot script in index.html). */
function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
}

function Sidebar({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [sectionPreferences, setSectionPreferences] = useState<Record<string, boolean>>({});
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-4 overflow-y-auto px-3 py-4">
      <NavLink to="/" onClick={onNavigate} aria-label="Nexa Attendance home"
        className={clsx("flex items-center gap-3 rounded-control px-2 py-1", collapsed && "justify-center px-0")}>
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-control bg-brand text-on-brand" aria-hidden>
          <CalendarCheck className="size-5" />
        </span>
        {!collapsed && (
          <div className="leading-tight">
            <div className="text-sm font-semibold text-on-secondary">Nexa Attendance</div>
            <div className="text-caption text-on-secondary-muted">Nexa Technologies</div>
          </div>
        )}
      </NavLink>
      {SECTIONS.map((section) => {
        const items = section.items.filter((i) => !i.roles || (user && i.roles.includes(user.role)));
        if (!items.length) return null;
        const activeSection = items.some((item) => pathname === item.to || (!item.end && pathname.startsWith(item.to + "/")));
        const defaultExpanded = section.title !== "Administration" || pathname.startsWith("/admin") || pathname.startsWith("/people/");
        const expanded = collapsed || (sectionPreferences[section.title] ?? defaultExpanded);
        return (
          <section key={section.title} aria-label={section.title} className="border-t border-secondary-line pt-3">
            {!collapsed && (
              <button type="button" aria-expanded={expanded}
                className={clsx("mb-1 flex w-full items-center justify-between rounded-control px-2 py-1 text-left text-xs font-semibold text-on-secondary-muted hover:bg-secondary-raised hover:text-on-secondary", activeSection && "text-on-secondary")}
                onClick={() => setSectionPreferences((sections) => ({ ...sections, [section.title]: !expanded }))}>
                {section.title}
                {expanded ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}
              </button>
            )}
            {expanded && <ul className="space-y-1">
              {items.map((item, index) => (
                <li key={item.to} className={section.title === "Administration" && (index === 3 || index === 5) ? "mt-2 border-t border-secondary-line pt-2" : undefined}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      clsx(
                        "group relative flex min-h-9 items-center gap-3 rounded-control px-2.5 py-1.5 text-sm transition-colors duration-(--motion-ui)",
                        collapsed && "justify-center",
                        isActive
                          ? "active bg-brand font-semibold text-on-brand"
                          : "text-on-secondary-muted hover:bg-secondary-raised hover:text-on-secondary",
                      )
                    }
                  >
                    <item.icon className="size-4 shrink-0 text-on-secondary-muted group-[.active]:text-on-brand" aria-hidden />
                    {collapsed ? <span className="sr-only">{item.label}</span> : item.label}
                  </NavLink>
                </li>
              ))}
            </ul>}
          </section>
        );
      })}
    </nav>
  );
}

function ProfileMenu() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  useEffect(() => {
    if (open) ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [open]);
  if (!user) return null;
  return (
    <div className="relative" ref={ref} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (event.key === "Escape" && open) {
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      if (!open) { setOpen(true); return; }
      const menuItems = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
      const index = menuItems.findIndex((item) => item === document.activeElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? menuItems.length - 1
        : (index + menuItems.length + (event.key === "ArrowDown" ? 1 : -1)) % menuItems.length;
      menuItems[next]?.focus();
    }}>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${user.full_name}`}
        className="flex items-center gap-2 rounded-control px-1.5 py-1 hover:bg-secondary-raised"
      >
        <Avatar name={user.full_name} size="sm" />
        <span className="hidden text-left leading-tight sm:block">
          <span className="block text-sm font-medium text-on-secondary">{user.full_name}</span>
          <span className="block text-caption text-on-secondary-muted">{ROLE_LABEL[user.role]}</span>
        </span>
        <ChevronDown className="hidden size-3.5 text-on-secondary-muted sm:block" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-(--layer-menu) mt-2 w-60 rounded-panel border border-line bg-surface p-1.5 shadow-overlay">
          <div className="border-b border-line px-2.5 pb-2 pt-1">
            <div className="text-sm font-medium text-ink">{user.full_name}</div>
            <div className="truncate text-xs text-ink-3">{user.email}</div>
          </div>
          <button
            role="menuitem"
            tabIndex={-1}
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-ink hover:bg-surface-2"
            onClick={() => {
              setOpen(false);
              navigate("/profile");
            }}
          >
            <UserCog className="size-4" aria-hidden /> Profile & password
          </button>
          <button
            role="menuitem"
            tabIndex={-1}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-ink hover:bg-surface-2"
            onClick={async () => {
              setOpen(false);
              try {
                await logout();
                navigate("/login", { replace: true });
              } catch (e) {
                toast.error(e);
              }
            }}
          >
            <LogOut className="size-4" aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => readPref(THEME_KEY, "light") as Theme);
  const next: Record<Theme, Theme> = { light: "dark", dark: "system", system: "light" };
  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  return (
    <button
      type="button"
      onClick={() => {
        const t = next[theme];
        setTheme(t);
        writePref(THEME_KEY, t);
        applyTheme(t);
      }}
      className="rounded-lg p-2 text-on-secondary-muted hover:bg-secondary-raised hover:text-on-secondary"
      aria-label={"Theme: " + theme + ". Switch to " + next[theme]}
      title={"Theme: " + theme}
    >
      <Icon className="size-4" />
    </button>
  );
}

export function AppLayout() {
  const { user } = useAuth();
  const [collapsed, setCollapsed] = useState(() => readPref(
    "ats-sidebar", window.matchMedia?.("(max-width: 1279px)").matches ? "collapsed" : "open",
  ) === "collapsed");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [periodTarget, setPeriodTarget] = useState<HTMLDivElement | null>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const location = useLocation();
  useEffect(() => setMobileOpen(false), [location.pathname]);
  useEffect(() => {
    const panel = drawer.current;
    if (!panel) return;
    if (mobileOpen && !panel.open) panel.showModal();
    if (!mobileOpen && panel.open) panel.close();
  }, [mobileOpen]);
  useEffect(() => {
    const desktop = window.matchMedia?.("(min-width: 768px)");
    if (!desktop) return;
    const close = () => { if (desktop.matches) setMobileOpen(false); };
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, []);
  const items = SECTIONS.flatMap((section) => section.items.map((item) => ({ ...item, section: section.title })));
  const active = items.find((item) => item.to === location.pathname)
    ?? items.find((item) => !item.end && location.pathname.startsWith(item.to + "/"));
  const isPerson = location.pathname.startsWith("/people/");
  const section = active?.section ?? (location.pathname.startsWith("/admin/") || (isPerson && user?.role === "ADMIN")
    ? "Administration" : isPerson ? "Team" : "Workspace");
  const sectionUrl = section === "Administration" ? "/admin" : section === "Team" ? "/team" : "/";
  const page = active?.label ?? (isPerson ? "Person attendance" : location.pathname === "/profile" ? "Profile" : "Attendance");
  const today = todayInOffice();

  return (
    <div className="app-shell flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-(--layer-toast) focus:rounded-control focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside
        className={clsx(
          "app-sidebar sticky top-0 hidden h-dvh shrink-0 border-r border-secondary-line bg-secondary transition-[width] duration-(--motion-ui) md:block",
          collapsed ? "w-(--shell-rail-compact)" : "w-(--shell-rail)",
        )}
      >
        <Sidebar collapsed={collapsed} />
      </aside>
      <dialog ref={drawer} aria-label="Navigation drawer" onClose={() => setMobileOpen(false)}
        onClick={(event) => { if (event.target === event.currentTarget) setMobileOpen(false); }}
        className="app-sidebar fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-(--shell-rail) max-w-full border-r border-secondary-line bg-secondary text-on-secondary shadow-overlay backdrop:bg-scrim">
        {mobileOpen && <>
          <button autoFocus onClick={() => setMobileOpen(false)}
            className="absolute right-2 top-4 rounded-control p-2 text-on-secondary-muted hover:bg-secondary-raised hover:text-on-secondary" aria-label="Close navigation">
            <X className="size-4" />
          </button>
          <Sidebar collapsed={false} onNavigate={() => setMobileOpen(false)} />
        </>}
      </dialog>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="app-topbar sticky top-0 z-(--layer-sticky)">
        <div className="topbar-row flex min-h-(--shell-top) items-center gap-2 border-b border-secondary-line bg-secondary px-3 text-on-secondary sm:px-5">
          <button onClick={() => setMobileOpen(true)} className="rounded-control p-2 text-on-secondary-muted hover:bg-secondary-raised hover:text-on-secondary md:hidden" aria-label="Open navigation" aria-expanded={mobileOpen}>
            <Menu className="size-5" />
          </button>
          <button
            onClick={() => {
              setCollapsed((c) => {
                writePref("ats-sidebar", c ? "open" : "collapsed");
                return !c;
              });
            }}
            className="hidden rounded-control p-2 text-on-secondary-muted hover:bg-secondary-raised hover:text-on-secondary md:inline-flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
          </button>
          <nav aria-label="Page location" className="flex min-w-0 items-center gap-2 text-sm">
            <NavLink to={sectionUrl} end className="hidden rounded-control text-on-secondary-muted hover:text-on-secondary lg:inline">{section}</NavLink>
            <ChevronRight className="hidden size-3.5 shrink-0 text-on-secondary-muted lg:block" aria-hidden />
            <span className="truncate font-semibold" aria-current="page">{page}</span>
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <time dateTime={today} className="items-center gap-2 border-r border-secondary-line pr-2 text-xs whitespace-nowrap text-on-secondary-muted sm:flex sm:pr-3">
              <CalendarDays className="hidden size-4 sm:block" aria-hidden />
              <span className="sm:hidden">{formatDate(today, { year: undefined })}</span>
              <span className="hidden sm:inline">{formatDate(today, { weekday: "short" })}</span>
            </time>
            <ThemeToggle />
            <ProfileMenu />
          </div>
        </div>
        <div ref={setPeriodTarget} className="reporting-period flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line bg-surface px-3 py-2 sm:px-5" />
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full min-w-0 max-w-(--page-max) flex-1 px-3 py-4 sm:px-5 lg:px-7 lg:py-6">
          <Suspense fallback={<PageSkeleton />}>
            <ReportingPeriodTarget.Provider value={periodTarget}><Outlet /></ReportingPeriodTarget.Provider>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
