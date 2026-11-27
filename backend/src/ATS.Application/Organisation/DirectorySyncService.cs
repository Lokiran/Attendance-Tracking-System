using System.Text.Json.Nodes;
using Ats.Application.Audit;
using Ats.Application.Common;
using Ats.Application.Configuration;
using Ats.Application.Data;
using Ats.Application.Uploads;
using Ats.Domain;
using Ats.Domain.Entities;
using Ats.Domain.Rules;
using Microsoft.EntityFrameworkCore;

namespace Ats.Application.Organisation;

/// <summary>A person the sync could not use, as the result lists them.</summary>
public sealed record DirectoryPersonBrief(string? Name, string? Email, string? Reason = null);

/// <summary>What one directory sync changed and what it could not match.</summary>
public sealed record DirectorySyncResult(
    DateTimeOffset SyncedAt, int DirectoryUsers, int Matched, int Linked, int UsersUpdated, int DepartmentsCreated,
    int ManagersPromoted, int DepartmentHeadsSet, int ManagersNotInApp, int CyclesBroken, int UnmatchedCount,
    IReadOnlyList<DirectoryPersonBrief> Unmatched, int AppUsersNotInDirectory, IReadOnlyList<DirectoryPersonBrief> Conflicts,
    int OutsideCountries, IReadOnlyList<string> Countries, int UsersCreated);

/// <summary>The last sync, read back from the audit log (null fields when there was none).</summary>
public sealed record DirectoryStatus(bool Enabled, int SyncMinutes, DateTimeOffset? LastSyncAt, JsonObject? LastSync);

/// <summary>
/// Copies the organisation structure from Microsoft Entra ID into the app (Azure owns it): for every app user matched to a
/// directory account (by Entra object id, then by email, linking the object id), the name, job title, department and
/// manager are set from the directory. Departments are created from the directory's department names; a department's
/// head is the single person at the top of its tree. People are never created, deleted, deactivated or demoted:
/// HR still adds people and manages roles, and someone who gains reports becomes MANAGER so their reporting-line scope
/// works. Reporting cycles are cut. Every change is audited (with <c>via: directory_sync</c>) and the sync is one
/// transaction. With DIRECTORY_COUNTRIES set, accounts outside those countries are ignored completely (only counted).
/// </summary>
public sealed class DirectorySyncService(IAtsDb db, IGraphDirectory graph, IClock clock, AtsSettings settings)
{
    public const string SyncAction = "DIRECTORY_SYNCED";

    /// <summary>Password hash of an account created by the sync: never verifies, so only Microsoft sign-in works.</summary>
    public const string NoPassword = "!directory-no-password";

    private const int Sample = 50;

    /// <summary>The Entra employee id (upper case, up to 32 characters) when free, otherwise one derived from the object id.</summary>
    private static string NewEmployeeCode(GraphPerson p, HashSet<string> taken)
    {
        var fromDirectory = Clean(p.EmployeeId).ToUpperInvariant();
        if (fromDirectory.Length is > 0 and <= 32 && taken.Add(fromDirectory))
        {
            return fromDirectory;
        }

        var hex = new string(p.Id.Where(char.IsAsciiLetterOrDigit).ToArray()).ToUpperInvariant();
        for (var length = 8; ; length++)
        {
            var code = "AAD-" + (length <= hex.Length ? hex[..length] : hex + (length - hex.Length).ToString(System.Globalization.CultureInfo.InvariantCulture));
            if (taken.Add(code))
            {
                return code;
            }
        }
    }

    // One sync at a time in this process (manual button and the periodic job).
    private static readonly SemaphoreSlim Gate = new(1, 1);

    private static string Clean(string? s) => PyText.SplitJoin(s ?? "");

    private static string? Lower(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim().ToLowerInvariant();

    private static Dictionary<string, object?> Snapshot(User u) => new()
    {
        ["full_name"] = u.FullName, ["job_title"] = u.JobTitle, ["department_id"] = u.DepartmentId, ["manager_id"] = u.ManagerId,
    };

    public async Task<DirectoryStatus> StatusAsync(int syncMinutes, CancellationToken ct = default)
    {
        var last = await db.AuditLogs.AsNoTracking().Where(a => a.Action == SyncAction).OrderByDescending(a => a.Id)
            .Select(a => new { a.CreatedAt, a.AfterValues }).FirstOrDefaultAsync(ct).ConfigureAwait(false);
        return new DirectoryStatus(graph.Enabled, syncMinutes, last?.CreatedAt, last?.AfterValues);
    }

    /// <summary>Runs a sync; <paramref name="actor"/> is null for the periodic job.</summary>
    public async Task<DirectorySyncResult> SyncAsync(User? actor, RequestContext? ctx, CancellationToken ct = default)
    {
        if (!graph.Enabled)
        {
            throw new AppException("Microsoft Entra ID is not configured (ENTRA_* settings)", "directory_not_configured", 400);
        }

        if (!await Gate.WaitAsync(0, ct).ConfigureAwait(false))
        {
            throw new ConflictException("A directory sync is already running");
        }

        try
        {
            var all = await graph.ListUsersAsync(ct).ConfigureAwait(false);
            var people = all.Where(p => DirectoryScope.Includes(p, settings.DirectoryCountries)).ToList();
            await using var tx = await db.Database.BeginTransactionAsync(ct).ConfigureAwait(false);
            var result = await ApplyAsync(people, all.Count - people.Count, actor?.Id, ctx, ct).ConfigureAwait(false);
            await db.SaveChangesAsync(ct).ConfigureAwait(false);
            await tx.CommitAsync(ct).ConfigureAwait(false);
            return result;
        }
        finally
        {
            Gate.Release();
        }
    }

    private async Task<DirectorySyncResult> ApplyAsync(List<GraphPerson> directory, int outsideCountries, int? actorId, RequestContext? ctx,
                                                       CancellationToken ct)
    {
        var now = clock.UtcNow;
        var users = await db.Users.OrderBy(u => u.Id).ToListAsync(ct).ConfigureAwait(false);
        var byOid = users.Where(u => u.GraphUserId is not null).GroupBy(u => u.GraphUserId!.ToLowerInvariant())
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.Ordinal);
        var byEmail = users.ToDictionary(u => u.Email.ToLowerInvariant(), StringComparer.Ordinal);
        var conflicts = new List<DirectoryPersonBrief>();
        var unmatched = new List<GraphPerson>();
        var linked = 0;

        // 1. Match directory accounts to app users (each app user at most once; each account at most once).
        var matches = new List<(GraphPerson Person, User User)>();
        var userOfOid = new Dictionary<string, User>(StringComparer.Ordinal);
        var taken = new HashSet<int>();
        foreach (var p in directory.GroupBy(p => p.Id.ToLowerInvariant()).Select(g => g.First()).OrderBy(p => p.Id, StringComparer.Ordinal))
        {
            var oid = p.Id.ToLowerInvariant();
            var user = byOid.GetValueOrDefault(oid);
            if (user is null)
            {
                foreach (var email in new[] { Lower(p.Mail), Lower(p.UserPrincipalName) })
                {
                    if (email is not null && byEmail.TryGetValue(email, out var found))
                    {
                        user = found;
                        break;
                    }
                }

                if (user is not null && user.GraphUserId is not null)
                {
                    // The address belongs to someone already linked to another Microsoft identity: never re-link silently.
                    conflicts.Add(new(p.DisplayName, p.Mail ?? p.UserPrincipalName, "the matching app account is linked to another Microsoft account"));
                    continue;
                }
            }

            if (user is null)
            {
                unmatched.Add(p);
                continue;
            }

            if (!taken.Add(user.Id))
            {
                conflicts.Add(new(p.DisplayName, p.Mail ?? p.UserPrincipalName, $"{user.FullName} already matched another Microsoft account"));
                continue;
            }

            if (user.GraphUserId is null)
            {
                user.GraphUserId = oid;
                AuditTrail.Record(db, actorId, "USER_IDENTITY_LINKED", "user", user.Id,
                                  after: new Dictionary<string, object?> { ["graph_user_id"] = oid, ["via"] = "directory_sync" }, ctx: ctx);
                linked++;
            }

            matches.Add((p, user));
            userOfOid[oid] = user;
        }

        // 1b. Add the directory accounts that have no app account yet (DIRECTORY_CREATE_USERS): employees without a
        // password, linked to their Microsoft account; their title, department and manager are set below like everyone's.
        var created = new HashSet<int>();
        if (settings.DirectoryCreateUsers && unmatched.Count > 0)
        {
            var today = OfficeTime.LocalDate(now, settings.TimeZone);
            var codes = users.Select(u => u.EmployeeCode.ToUpperInvariant()).ToHashSet(StringComparer.Ordinal);
            var added = new List<(GraphPerson Person, User User)>();
            foreach (var p in unmatched.ToList())
            {
                var email = Lower(p.Mail) ?? Lower(p.UserPrincipalName);
                var name = PyText.Slice(Clean(p.DisplayName), 120);
                if (email is null || email.Length > 255 || !email.Contains('@', StringComparison.Ordinal) || byEmail.ContainsKey(email) || name.Length < 2)
                {
                    continue; // stays in the unmatched list for HR
                }

                var user = new User
                {
                    EmployeeCode = NewEmployeeCode(p, codes), FullName = name, Email = email, PasswordHash = NoPassword, Role = Role.Employee,
                    IsActive = true, AttendanceTracked = true, DateJoined = p.HireDate ?? today, GraphUserId = p.Id.ToLowerInvariant(),
                };
                db.Users.Add(user);
                users.Add(user);
                byEmail[email] = user;
                unmatched.Remove(p);
                added.Add((p, user));
            }

            if (added.Count > 0)
            {
                await db.SaveChangesAsync(ct).ConfigureAwait(false); // ids
                foreach (var (p, user) in added)
                {
                    created.Add(user.Id);
                    matches.Add((p, user));
                    userOfOid[p.Id.ToLowerInvariant()] = user;
                }
            }
        }

        // 2. Departments from the directory's department names (matched ignoring case; blank = unassigned).
        var departments = await db.Departments.ToListAsync(ct).ConfigureAwait(false);
        var deptByName = departments.GroupBy(d => d.Name.ToLowerInvariant()).ToDictionary(g => g.Key, g => g.First(), StringComparer.Ordinal);
        var createdDepts = new List<Department>();
        Department? DepartmentFor(string? name)
        {
            var clean = PyText.Slice(Clean(name), 100);
            if (clean.Length < 2)
            {
                return null; // the departments table needs at least 2 characters; such a value is treated as missing
            }

            var key = clean.ToLowerInvariant();
            if (!deptByName.TryGetValue(key, out var dept))
            {
                dept = new Department { Name = clean };
                db.Departments.Add(dept);
                deptByName[key] = dept;
                createdDepts.Add(dept);
            }

            return dept;
        }

        var wantedDept = matches.ToDictionary(m => m.User.Id, m => DepartmentFor(m.Person.Department));
        if (createdDepts.Count > 0)
        {
            await db.SaveChangesAsync(ct).ConfigureAwait(false); // ids for the new departments
            foreach (var d in createdDepts)
            {
                AuditTrail.Record(db, actorId, "DEPARTMENT_CREATED", "department", d.Id,
                                  after: new Dictionary<string, object?> { ["name"] = d.Name, ["via"] = "directory_sync" }, ctx: ctx);
            }
        }

        // 3. Managers from the directory, only when the manager is an active app user; then cut any reporting cycle.
        var managerOf = users.ToDictionary(u => u.Id, u => u.ManagerId);
        var managersNotInApp = 0;
        foreach (var (p, u) in matches)
        {
            int? manager = null;
            if (p.ManagerId is { Length: > 0 } mid)
            {
                if (userOfOid.TryGetValue(mid.ToLowerInvariant(), out var boss) && boss.IsActive && boss.Id != u.Id)
                {
                    manager = boss.Id;
                }
                else
                {
                    managersNotInApp++;
                }
            }

            managerOf[u.Id] = manager;
        }

        var cycles = 0;
        foreach (var (_, u) in matches)
        {
            var seen = new HashSet<int> { u.Id };
            for (var m = managerOf[u.Id]; m is { } id; m = managerOf.GetValueOrDefault(id))
            {
                if (!seen.Add(id))
                {
                    if (id == u.Id)
                    {
                        managerOf[u.Id] = null; // u is in a loop: u becomes the top of their chain
                        cycles++;
                    }

                    break;
                }
            }
        }

        // 4. Apply the directory values (audited when something changed).
        var updated = 0;
        foreach (var (p, u) in matches)
        {
            var before = Snapshot(u);
            var name = PyText.Slice(Clean(p.DisplayName), 120);
            if (name.Length >= 2)
            {
                u.FullName = name;
            }

            var title = PyText.Slice(Clean(p.JobTitle), 120);
            u.JobTitle = title.Length > 0 ? title : null;
            u.DepartmentId = wantedDept[u.Id]?.Id;
            u.ManagerId = managerOf[u.Id];
            if (created.Contains(u.Id))
            {
                var after = Snapshot(u);
                after["employee_code"] = u.EmployeeCode;
                after["email"] = u.Email;
                after["role"] = u.Role;
                after["date_joined"] = u.DateJoined;
                after["via"] = "directory_sync";
                AuditTrail.Record(db, actorId, "USER_CREATED", "user", u.Id, after: after, ctx: ctx);
                continue;
            }

            var (b, a) = AuditTrail.Changes(before, Snapshot(u));
            if (a.Count > 0)
            {
                a["via"] = "directory_sync";
                AuditTrail.Record(db, actorId, "USER_UPDATED", "user", u.Id, b, a, ctx);
                updated++;
            }
        }

        // 5. Someone with active reports needs the MANAGER role for their reporting-line scope (never demoted here).
        var reports = users.Where(u => u.IsActive && u.ManagerId is not null).GroupBy(u => u.ManagerId!.Value).ToDictionary(g => g.Key, g => g.Count());
        var promoted = 0;
        foreach (var (_, u) in matches.Where(m => m.User.Role == Role.Employee && reports.ContainsKey(m.User.Id)))
        {
            u.Role = Role.Manager;
            AuditTrail.Record(db, actorId, "USER_ROLE_CHANGED", "user", u.Id, new Dictionary<string, object?> { ["role"] = Role.Employee },
                              new Dictionary<string, object?> { ["role"] = Role.Manager, ["via"] = "directory_sync" }, ctx);
            promoted++;
        }

        // 6. Department head: the one active member at the top of the department's tree (left alone when there are several).
        var heads = 0;
        var byId = users.ToDictionary(u => u.Id);
        foreach (var dept in deptByName.Values)
        {
            var roots = users.Where(u => u.IsActive && u.DepartmentId == dept.Id
                                         && (u.ManagerId is not { } m || !byId.TryGetValue(m, out var boss) || boss.DepartmentId != dept.Id)).ToList();
            if (roots.Count == 1 && dept.DepartmentHeadId != roots[0].Id)
            {
                AuditTrail.Record(db, actorId, "DEPARTMENT_UPDATED", "department", dept.Id,
                                  new Dictionary<string, object?> { ["department_head_id"] = dept.DepartmentHeadId },
                                  new Dictionary<string, object?> { ["department_head_id"] = roots[0].Id, ["via"] = "directory_sync" }, ctx);
                dept.DepartmentHeadId = roots[0].Id;
                heads++;
            }
        }

        var matchedIds = matches.Select(m => m.User.Id).ToHashSet();
        var notInDirectory = users.Count(u => u.IsActive && u.Role != Role.Admin && !matchedIds.Contains(u.Id));
        var result = new DirectorySyncResult(
            now, directory.Count, matches.Count, linked, updated, createdDepts.Count, promoted, heads, managersNotInApp, cycles, unmatched.Count,
            [.. unmatched.OrderBy(p => p.DisplayName, StringComparer.Ordinal).Take(Sample).Select(p => new DirectoryPersonBrief(p.DisplayName, p.Mail ?? p.UserPrincipalName))],
            notInDirectory, [.. conflicts.Take(Sample)], outsideCountries, settings.DirectoryCountries, created.Count);
        AuditTrail.Record(db, actorId, SyncAction, "directory", null, after: new Dictionary<string, object?>
        {
            ["directory_users"] = result.DirectoryUsers, ["matched"] = result.Matched, ["linked"] = result.Linked,
            ["users_updated"] = result.UsersUpdated, ["departments_created"] = result.DepartmentsCreated,
            ["managers_promoted"] = result.ManagersPromoted, ["department_heads_set"] = result.DepartmentHeadsSet,
            ["managers_not_in_app"] = result.ManagersNotInApp, ["cycles_broken"] = result.CyclesBroken,
            ["unmatched"] = result.UnmatchedCount, ["app_users_not_in_directory"] = result.AppUsersNotInDirectory,
            ["conflicts"] = conflicts.Count, ["outside_countries"] = outsideCountries, ["users_created"] = created.Count,
            ["countries"] = string.Join(", ", settings.DirectoryCountries), ["trigger"] = actorId is null ? "schedule" : "manual",
        }, ctx: ctx);
        return result;
    }
}
