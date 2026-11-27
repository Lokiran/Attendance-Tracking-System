import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { DirectoryStatus, DirectorySyncResult, HierarchyNode, HierarchyOut, PersonDetail } from "@/lib/types";

import { me, mockApi, renderApp } from "./utils";

const node = (id: number, full_name: string, job_title: string, children: HierarchyNode[] = []): HierarchyNode => ({
  id, employee_code: "E" + id, full_name, role: children.length ? "MANAGER" : "EMPLOYEE", job_title, is_active: true,
  direct_reports: children.length, children,
});

const hierarchy: HierarchyOut = {
  total_people: 6,
  departments: [
    {
      id: 1, name: "Engineering", description: null, head: { id: 2, full_name: "Vikram Desai" }, member_count: 4,
      nodes: [node(2, "Vikram Desai", "CTO", [node(3, "Anil Kumar", "Technical Lead", [node(4, "Rahul Reddy", "Developer")]), node(5, "Priya Sharma", "Engineering Manager")])],
    },
    { id: 7, name: "Human Resources", description: null, head: null, member_count: 1, nodes: [node(6, "Sneha Rao", "HR Executive")] },
    { id: null, name: "Unassigned", description: null, head: null, member_count: 1, nodes: [node(8, "Arjun Kumar", "Developer")] },
  ],
};

const status: DirectoryStatus = { enabled: true, sync_minutes: 0, last_sync_at: "2026-11-27T05:00:00Z", last_sync: { matched: 6 } };

const rahul: PersonDetail = {
  id: 4, employee_code: "E4", full_name: "Rahul Reddy", email: "rahul.reddy@nexa.example", role: "EMPLOYEE", job_title: "Developer",
  is_active: true, department_id: 1, department_name: "Engineering", manager_id: 3, manager_name: "Anil Kumar", direct_reports: 0,
  directory_linked: true, office_location: "Bengaluru", directory_employee_id: null, has_photo: false, directory_error: null,
};

const admin = me("ADMIN", { id: 1, full_name: "System Administrator" });

describe("People & departments", () => {
  it("shows the summary and every department's tree", async () => {
    mockApi({ "/auth/me": admin, "/org/hierarchy": hierarchy, "/admin/directory/status": status });
    renderApp("/admin/organisation");
    expect(await screen.findByRole("heading", { name: "Organisation structure" })).toBeInTheDocument();
    expect(screen.getByText(/From Microsoft Entra ID · last synced/)).toBeInTheDocument();
    const cards = screen.getByText("Managers").closest("div")!.parentElement!;
    expect(within(cards).getByText("2")).toBeInTheDocument(); // Vikram and Anil have reports
    expect(screen.getByRole("heading", { name: "Engineering" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Unassigned" })).toBeInTheDocument();
    // Top level open, deeper levels collapsed until expanded.
    expect(screen.getByText("Anil Kumar")).toBeInTheDocument();
    expect(screen.queryByText("Rahul Reddy")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Expand Anil Kumar" }));
    expect(screen.getByText("Rahul Reddy")).toBeInTheDocument();
  });

  it("filters by department", async () => {
    mockApi({ "/auth/me": admin, "/org/hierarchy": hierarchy, "/admin/directory/status": status });
    renderApp("/admin/organisation");
    await screen.findByRole("heading", { name: "Engineering" });
    await userEvent.click(within(screen.getByRole("complementary", { name: "Departments" })).getByRole("button", { name: /Human Resources/ }));
    expect(screen.queryByRole("heading", { name: "Engineering" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Human Resources" })).toBeInTheDocument();
    expect(screen.getByText("In Human Resources")).toBeInTheDocument();
  });

  it("finds a person, opens their branch and shows their details", async () => {
    mockApi({ "/auth/me": admin, "/org/hierarchy": hierarchy, "/admin/directory/status": status, "/org/people/4": rahul });
    renderApp("/admin/organisation");
    await screen.findByRole("heading", { name: "Engineering" });
    await userEvent.type(screen.getByRole("searchbox", { name: "Search employees" }), "rahul");
    const results = await screen.findByRole("list", { name: "Search results" });
    await userEvent.click(within(results).getByRole("button", { name: /Rahul Reddy/ }));
    // The branch opened and the person is selected in the tree.
    const item = await screen.findByRole("treeitem", { selected: true });
    expect(within(item).getByText("Rahul Reddy")).toBeInTheDocument();
    const panel = screen.getByRole("complementary", { name: "Employee details" });
    expect(await within(panel).findByText("Bengaluru")).toBeInTheDocument();
    expect(within(panel).getByText("rahul.reddy@nexa.example")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Anil Kumar" })).toBeInTheDocument();
  });

  it("syncs from Microsoft and reports what could not be matched", async () => {
    const result: DirectorySyncResult = {
      synced_at: "2026-11-27T06:00:00Z", directory_users: 8, matched: 6, linked: 2, users_updated: 3, departments_created: 1, managers_promoted: 1,
      department_heads_set: 1, managers_not_in_app: 0, cycles_broken: 0, unmatched_count: 2,
      unmatched: [{ name: "Not In App", email: "nobody@nexa.example", reason: null }], app_users_not_in_directory: 0, conflicts: [],
      outside_countries: 40, countries: ["India", "IN"], users_created: 0,
    };
    const { calls } = mockApi({ "/auth/me": admin, "/org/hierarchy": hierarchy, "/admin/directory/status": status, "POST /admin/directory/sync": result });
    renderApp("/admin/organisation");
    await userEvent.click(await screen.findByRole("button", { name: "Sync from Microsoft" }));
    expect(await screen.findByText("Synced from Microsoft Entra ID")).toBeInTheDocument();
    expect(screen.getByText(/2 Microsoft account\(s\) have no app account/)).toBeInTheDocument();
    expect(screen.getByText("40 Microsoft account(s) outside India / IN were ignored")).toBeInTheDocument();
    const post = calls.find((c) => c.method === "POST" && c.path === "/admin/directory/sync");
    expect(post?.headers["X-CSRF-Token"]).toBe("csrf-123");
  });

  it("hides the sync button when Microsoft Entra ID is not configured", async () => {
    mockApi({ "/auth/me": admin, "/org/hierarchy": hierarchy, "/admin/directory/status": { ...status, enabled: false, last_sync_at: null } });
    renderApp("/admin/organisation");
    expect(await screen.findByText(/Microsoft Entra ID is not configured/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sync from Microsoft" })).not.toBeInTheDocument();
  });

  it("redirects the former Hierarchy and Departments pages and shows one nav entry", async () => {
    mockApi({ "/auth/me": admin, "/org/hierarchy": hierarchy, "/admin/directory/status": status });
    renderApp("/admin/departments");
    expect(await screen.findByRole("heading", { name: "Organisation structure" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "People & departments" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Hierarchy" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Departments" })).not.toBeInTheDocument();
  });

  it("shows an error state when the hierarchy cannot be loaded", async () => {
    mockApi({ "/auth/me": admin, "/admin/directory/status": status });
    renderApp("/admin/hierarchy");
    await waitFor(() => expect(screen.getByText("Could not load data")).toBeInTheDocument(), { timeout: 5000 });
  });
});
