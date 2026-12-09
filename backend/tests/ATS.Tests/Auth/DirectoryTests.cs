using System.Net;
using System.Text.Json;
using Ats.Application.Organisation;
using Ats.Domain;
using Ats.Domain.Entities;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Ats.Tests.Auth;

/// <summary>
/// The organisation directory from Microsoft Entra ID: the sync (matching, departments, managers, cycles, roles, heads,
/// audit), the detail / photo lookups and the permissions. Microsoft Graph is replaced by an in-memory directory.
/// </summary>
public sealed class DirectoryTests : IDisposable
{
    private readonly FakeGraph _graph = new();
    private readonly AuthHost _host;

    public DirectoryTests()
    {
        DirectoryPeopleService.ClearCache();
        _host = NewHost();
    }

    private AuthHost NewHost(string? countries = null, bool createUsers = false)
    {
        var settings = new Dictionary<string, string?>
        {
            ["ENTRA_TENANT_ID"] = "11111111-2222-3333-4444-555555555555", ["ENTRA_CLIENT_ID"] = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
            ["ENTRA_CLIENT_SECRET"] = new string('x', 32), ["ENTRA_REDIRECT_URI"] = "http://localhost/api/auth/entra/callback",
        };
        if (countries is not null)
        {
            settings["DIRECTORY_COUNTRIES"] = countries;
        }

        if (createUsers)
        {
            settings["DIRECTORY_CREATE_USERS"] = "true";
        }

        return new AuthHost(settings, s => s.Replace(ServiceDescriptor.Singleton<IGraphDirectory>(_graph)));
    }

    public void Dispose() => _host.Dispose();

    private Org Org => _host.Org;

    internal sealed class FakeGraph : IGraphDirectory
    {
        public bool Enabled { get; set; } = true;

        public List<GraphPerson> People { get; } = [];

        public Dictionary<string, GraphPhoto> PhotoById { get; } = [];

        public bool Fail { get; set; }

        private void Check()
        {
            if (Fail)
            {
                throw new DirectoryUnavailableException("Microsoft Graph refused access.");
            }
        }

        public Task<IReadOnlyList<GraphPerson>> ListUsersAsync(CancellationToken ct = default)
        {
            Check();
            return Task.FromResult<IReadOnlyList<GraphPerson>>([.. People]);
        }

        public Task<GraphPerson?> GetUserAsync(string objectId, CancellationToken ct = default)
        {
            Check();
            return Task.FromResult(People.FirstOrDefault(p => p.Id == objectId));
        }

        public Task<GraphPhoto?> GetPhotoAsync(string objectId, CancellationToken ct = default)
        {
            Check();
            return Task.FromResult(PhotoById.GetValueOrDefault(objectId));
        }
    }

    private static GraphPerson P(string oid, string name, string email, string? dept, string? manager, string? title = null, string? office = null) =>
        new(oid, name, email, email, title, dept, office, null, manager);

    private static string Email(string name) => $"{name.ToLowerInvariant().Replace(' ', '.')}@test.example";

    /// <summary>Azure: Vikram heads Engineering; Priya and Anil report to him in Engineering; Rahul moves to Anil; Sneha to HR under Priya.</summary>
    private void AzureOrg()
    {
        _graph.People.AddRange(
        [
            P("oid-vikram", "Vikram Desai", Email("Vikram Desai"), "Engineering", null, "CTO", "Bengaluru"),
            P("oid-priya", "Priya Sharma", Email("Priya Sharma"), "Engineering", "oid-vikram", "Engineering Manager"),
            P("oid-anil", "Anil Kumar", Email("Anil Kumar"), "Engineering", "oid-vikram", "Technical Lead"),
            P("oid-rahul", "Rahul Reddy", Email("Rahul Reddy"), "Engineering", "oid-anil", "Developer"),
            P("oid-sneha", "Sneha Rao", Email("Sneha Rao"), "  human   resources ", "oid-priya", "HR Executive"),
            P("oid-arjun", "Arjun Kumar", Email("Arjun Kumar"), "", "oid-unknown", "Developer"),
            P("oid-guest", "Not In App", "nobody@elsewhere.example", "Sales", null),
        ]);
    }

    private async Task<JsonElement> JsonAsync(HttpResponseMessage r)
    {
        var text = await r.Content.ReadAsStringAsync();
        r.IsSuccessStatusCode.Should().BeTrue(text);
        return JsonDocument.Parse(text).RootElement.Clone();
    }

    private async Task<JsonElement> SyncAsync()
    {
        var csrf = await _host.LoginAsync(Org.Admin);
        return await JsonAsync(await _host.PostAsync("/api/admin/directory/sync", csrf: csrf));
    }

    [Fact]
    public async Task Workspace_exposes_only_the_signed_in_persons_office_and_request_ip()
    {
        const string path = "/api/me/workspace";
        using var anonymous = await _host.Client.GetAsync(path);
        anonymous.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        AzureOrg();
        await SyncAsync();
        using (var db = _host.Db())
        {
            db.OfficeSites.AddRange(
                new OfficeSite { Name = "Bengaluru", Code = "BLR", Address = "Bengaluru office address", NetworkName = "Office Wi-Fi" },
                new OfficeSite { Name = "Other office", Code = "OTHER", NetworkName = "Other Wi-Fi" });
            await db.SaveChangesAsync();
        }

        await _host.LoginAsync(Org.Vikram);
        using var request = new HttpRequestMessage(HttpMethod.Get, $"{path}?employee_id={Org.Rahul.Id}");
        request.Headers.Add("X-Forwarded-For", "192.0.2.10");
        using var response = await _host.Client.SendAsync(request);
        var own = await JsonAsync(response);
        response.Headers.CacheControl!.NoStore.Should().BeTrue();
        own.GetProperty("office_location").GetString().Should().Be("Bengaluru");
        own.GetProperty("office").GetProperty("network_name").GetString().Should().Be("Office Wi-Fi");
        own.GetProperty("ip_address").GetString().Should().NotBe("192.0.2.10");

        await _host.LoginAsync(Org.Rahul);
        using var employeeResponse = await _host.Client.GetAsync($"{path}?employee_id={Org.Vikram.Id}");
        var employee = await JsonAsync(employeeResponse);
        employee.GetProperty("office").ValueKind.Should().Be(JsonValueKind.Null);
        using var admin = await _host.Client.GetAsync("/api/admin/sites");
        admin.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Sync_copies_departments_titles_and_reporting_lines_from_azure()
    {
        AzureOrg();
        var result = await SyncAsync();

        result.GetProperty("directory_users").GetInt32().Should().Be(7);
        result.GetProperty("matched").GetInt32().Should().Be(6);
        result.GetProperty("linked").GetInt32().Should().Be(6);
        result.GetProperty("unmatched_count").GetInt32().Should().Be(1);
        result.GetProperty("unmatched")[0].GetProperty("email").GetString().Should().Be("nobody@elsewhere.example");
        result.GetProperty("managers_not_in_app").GetInt32().Should().Be(1); // Arjun's manager is not an app user
        result.GetProperty("departments_created").GetInt32().Should().Be(2); // Engineering, human resources (spaces collapsed)

        using var db = _host.Db();
        var users = await db.Users.Include(u => u.Department).ToDictionaryAsync(u => u.Id);
        users[Org.Rahul.Id].ManagerId.Should().Be(Org.Anil.Id);
        users[Org.Rahul.Id].JobTitle.Should().Be("Developer");
        users[Org.Rahul.Id].Department!.Name.Should().Be("Engineering");
        users[Org.Sneha.Id].Department!.Name.Should().Be("human resources");
        users[Org.Arjun.Id].DepartmentId.Should().BeNull(); // blank department: unassigned
        users[Org.Arjun.Id].ManagerId.Should().BeNull();
        users[Org.Vikram.Id].GraphUserId.Should().Be("oid-vikram");
        users[Org.Admin.Id].DepartmentId.Should().BeNull("people not in the directory are left alone");

        var engineering = await db.Departments.SingleAsync(d => d.Name == "Engineering");
        engineering.DepartmentHeadId.Should().Be(Org.Vikram.Id);
        (await db.AuditLogs.CountAsync(a => a.Action == DirectorySyncService.SyncAction)).Should().Be(1);
        (await db.AuditLogs.AnyAsync(a => a.Action == "USER_UPDATED" && a.EntityId == Org.Rahul.Id.ToString(System.Globalization.CultureInfo.InvariantCulture))).Should().BeTrue();
    }

    [Fact]
    public async Task Hierarchy_shows_the_synced_tree_with_the_head_on_top()
    {
        AzureOrg();
        await SyncAsync();
        var tree = await JsonAsync(await _host.Client.GetAsync("/api/org/hierarchy"));
        var engineering = tree.GetProperty("departments").EnumerateArray().Single(d => d.GetProperty("name").GetString() == "Engineering");
        var vikram = engineering.GetProperty("nodes")[0];
        vikram.GetProperty("full_name").GetString().Should().Be("Vikram Desai");
        vikram.GetProperty("children").EnumerateArray().Select(c => c.GetProperty("full_name").GetString()).Should().Equal("Anil Kumar", "Priya Sharma");
        var anil = vikram.GetProperty("children")[0];
        anil.GetProperty("children")[0].GetProperty("full_name").GetString().Should().Be("Rahul Reddy");
        tree.GetProperty("departments").EnumerateArray().Single(d => d.GetProperty("name").GetString() == "Unassigned")
            .GetProperty("nodes").EnumerateArray().Select(n => n.GetProperty("full_name").GetString()).Should().Contain("Arjun Kumar");
    }

    [Fact]
    public async Task Only_people_in_the_configured_countries_are_synced_or_shown()
    {
        using var host = NewHost(" india , IN ");
        _graph.People.AddRange(
        [
            P("oid-rahul", "Rahul Reddy", Email("Rahul Reddy"), "Zeta Engineering", "oid-priya") with { Country = "India" },
            P("oid-sneha", "Sneha Rao", Email("Sneha Rao"), "Zeta Engineering", null) with { UsageLocation = "in" },
            P("oid-priya", "Priya Sharma", Email("Priya Sharma"), "Zeta Marketing", null, office: "New York") with { Country = "United States", UsageLocation = "US" },
            P("oid-outside", "Not In India", "nobody@elsewhere.example", "Zeta Finance", null) with { Country = "Germany" },
            P("oid-blank", "No Country", "blank@elsewhere.example", "Zeta Finance", null),
        ]);
        _graph.PhotoById["oid-priya"] = new GraphPhoto([0xFF, 0xD8, 0xFF], "image/jpeg");

        var csrf = await host.LoginAsync(host.Org.Admin);
        var result = await JsonAsync(await host.PostAsync("/api/admin/directory/sync", csrf: csrf));
        result.GetProperty("directory_users").GetInt32().Should().Be(2);
        result.GetProperty("matched").GetInt32().Should().Be(2);
        result.GetProperty("outside_countries").GetInt32().Should().Be(3);
        result.GetProperty("unmatched_count").GetInt32().Should().Be(0, "people outside India are not reported as missing either");
        result.GetProperty("managers_not_in_app").GetInt32().Should().Be(1, "Rahul's manager is outside India");

        using (var db = host.Db())
        {
            (await db.Departments.AnyAsync(d => d.Name == "Zeta Marketing" || d.Name == "Zeta Finance")).Should().BeFalse();
            (await db.Departments.AnyAsync(d => d.Name == "Zeta Engineering")).Should().BeTrue();
            var priya = (await db.Users.FindAsync(host.Org.Priya.Id))!;
            priya.GraphUserId.Should().BeNull();
            priya.GraphUserId = "oid-priya"; // linked some other way (e.g. a Microsoft sign-in)
            await db.SaveChangesAsync();
        }

        var detail = await JsonAsync(await host.Client.GetAsync($"/api/org/people/{host.Org.Priya.Id}"));
        detail.GetProperty("office_location").ValueKind.Should().Be(JsonValueKind.Null);
        detail.GetProperty("has_photo").GetBoolean().Should().BeFalse();
        (await host.Client.GetAsync($"/api/org/people/{host.Org.Priya.Id}/photo")).StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Sync_adds_people_in_the_configured_countries_who_have_no_app_account()
    {
        using var host = NewHost("India", createUsers: true);
        _graph.People.AddRange(
        [
            P("oid-rahul", "Rahul Reddy", Email("Rahul Reddy"), "Engineering", null) with { Country = "India" },
            new GraphPerson("0f1e2d3c-aaaa-bbbb-cccc-000000000001", "Kavya Iyer", "Kavya.Iyer@corp.example", "kavya@corp.example", "QA Engineer",
                            "Quality", "Chennai", "emp-777", "oid-rahul", "India", "IN", new DateOnly(2024, 6, 3)),
            new GraphPerson("0f1e2d3c-aaaa-bbbb-cccc-000000000002", "Dev Shah", null, "dev.shah@corp.example", null, "Quality", null, null,
                            "0f1e2d3c-aaaa-bbbb-cccc-000000000001", "India", null),
            new GraphPerson("oid-us", "Not In India", "us.person@corp.example", null, null, "Quality", null, null, null, "United States", "US"),
        ]);

        var csrf = await host.LoginAsync(host.Org.Admin);
        var result = await JsonAsync(await host.PostAsync("/api/admin/directory/sync", csrf: csrf));
        result.GetProperty("users_created").GetInt32().Should().Be(2);
        result.GetProperty("matched").GetInt32().Should().Be(3);
        result.GetProperty("unmatched_count").GetInt32().Should().Be(0);

        using var db = host.Db();
        var kavya = await db.Users.Include(u => u.Department).SingleAsync(u => u.Email == "kavya.iyer@corp.example");
        kavya.EmployeeCode.Should().Be("EMP-777");
        kavya.Role.Should().Be(Role.Manager, "Dev reports to her");
        kavya.ManagerId.Should().Be(host.Org.Rahul.Id);
        kavya.Department!.Name.Should().Be("Quality");
        kavya.JobTitle.Should().Be("QA Engineer");
        kavya.DateJoined.Should().Be(new DateOnly(2024, 6, 3));
        kavya.GraphUserId.Should().Be("0f1e2d3c-aaaa-bbbb-cccc-000000000001");
        kavya.PasswordHash.Should().Be(DirectorySyncService.NoPassword);
        var dev = await db.Users.SingleAsync(u => u.Email == "dev.shah@corp.example");
        dev.EmployeeCode.Should().Be("AAD-0F1E2D3C");
        dev.ManagerId.Should().Be(kavya.Id);
        (await db.Users.AnyAsync(u => u.Email == "us.person@corp.example")).Should().BeFalse();
        (await db.AuditLogs.CountAsync(a => a.Action == "USER_CREATED")).Should().Be(2);

        // No password: password sign-in is refused (Microsoft sign-in is the only way in).
        var login = await host.Client.PostAsync("/api/auth/login", new StringContent(
            """{"email":"dev.shah@corp.example","password":"!directory-no-password"}""", System.Text.Encoding.UTF8, "application/json"));
        login.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        // A second sync matches them by object id and creates nobody.
        var again = await JsonAsync(await host.PostAsync("/api/admin/directory/sync", csrf: csrf));
        again.GetProperty("users_created").GetInt32().Should().Be(0);
        again.GetProperty("matched").GetInt32().Should().Be(3);
    }

    [Fact]
    public async Task Sync_breaks_reporting_cycles()
    {
        _graph.People.AddRange(
        [
            P("oid-rahul", "Rahul Reddy", Email("Rahul Reddy"), "Engineering", "oid-sneha"),
            P("oid-sneha", "Sneha Rao", Email("Sneha Rao"), "Engineering", "oid-rahul"),
        ]);
        var result = await SyncAsync();
        result.GetProperty("cycles_broken").GetInt32().Should().Be(1);
        using var db = _host.Db();
        var managers = await db.Users.Where(u => u.Id == Org.Rahul.Id || u.Id == Org.Sneha.Id).Select(u => u.ManagerId).ToListAsync();
        managers.Count(m => m is null).Should().Be(1, "exactly one edge of the loop is cut");
    }

    [Fact]
    public async Task Sync_promotes_someone_who_gains_reports_and_never_demotes()
    {
        _graph.People.AddRange(
        [
            P("oid-rahul", "Rahul Reddy", Email("Rahul Reddy"), "Engineering", null),
            P("oid-sneha", "Sneha Rao", Email("Sneha Rao"), "Engineering", "oid-rahul"),
            P("oid-priya", "Priya Sharma", Email("Priya Sharma"), "Engineering", null),
        ]);
        var result = await SyncAsync();
        result.GetProperty("managers_promoted").GetInt32().Should().Be(1);
        using var db = _host.Db();
        (await db.Users.FindAsync(Org.Rahul.Id))!.Role.Should().Be(Role.Manager);
        (await db.Users.FindAsync(Org.Priya.Id))!.Role.Should().Be(Role.Manager, "roles are never lowered by the sync");
    }

    [Fact]
    public async Task Sync_never_relinks_an_account_linked_to_another_microsoft_identity()
    {
        using (var db = _host.Db())
        {
            (await db.Users.FindAsync(Org.Rahul.Id))!.GraphUserId = "oid-original";
            await db.SaveChangesAsync();
        }

        _graph.People.Add(P("oid-impostor", "Rahul Reddy", Email("Rahul Reddy"), "Sales", null));
        var result = await SyncAsync();
        result.GetProperty("matched").GetInt32().Should().Be(0);
        result.GetProperty("conflicts").GetArrayLength().Should().Be(1);
        using var check = _host.Db();
        (await check.Users.FindAsync(Org.Rahul.Id))!.DepartmentId.Should().Be(Org.Ai.Id);
    }

    [Fact]
    public async Task Graph_failure_is_502_and_changes_nothing()
    {
        AzureOrg();
        _graph.Fail = true;
        var csrf = await _host.LoginAsync(Org.Admin);
        var r = await _host.PostAsync("/api/admin/directory/sync", csrf: csrf);
        r.StatusCode.Should().Be(HttpStatusCode.BadGateway);
        (await r.Content.ReadAsStringAsync()).Should().Contain("directory_unavailable");
        using var db = _host.Db();
        (await db.Users.FindAsync(Org.Rahul.Id))!.ManagerId.Should().Be(Org.Priya.Id);
    }

    [Fact]
    public async Task Without_entra_settings_the_sync_is_refused()
    {
        _graph.Enabled = false;
        var csrf = await _host.LoginAsync(Org.Admin);
        var r = await _host.PostAsync("/api/admin/directory/sync", csrf: csrf);
        r.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await r.Content.ReadAsStringAsync()).Should().Contain("directory_not_configured");
        var status = await JsonAsync(await _host.Client.GetAsync("/api/admin/directory/status"));
        status.GetProperty("enabled").GetBoolean().Should().BeFalse();
    }

    [Fact]
    public async Task Status_reports_the_last_sync()
    {
        AzureOrg();
        await SyncAsync();
        var status = await JsonAsync(await _host.Client.GetAsync("/api/admin/directory/status"));
        status.GetProperty("enabled").GetBoolean().Should().BeTrue();
        status.GetProperty("last_sync_at").ValueKind.Should().Be(JsonValueKind.String);
        status.GetProperty("last_sync").GetProperty("matched").GetInt32().Should().Be(6);
    }

    [Fact]
    public async Task Person_detail_adds_office_location_and_photo_from_azure()
    {
        AzureOrg();
        _graph.PhotoById["oid-vikram"] = new GraphPhoto([0xFF, 0xD8, 0xFF], "image/jpeg");
        await SyncAsync();

        var vikram = await JsonAsync(await _host.Client.GetAsync($"/api/org/people/{Org.Vikram.Id}"));
        vikram.GetProperty("office_location").GetString().Should().Be("Bengaluru");
        vikram.GetProperty("job_title").GetString().Should().Be("CTO");
        vikram.GetProperty("department_name").GetString().Should().Be("Engineering");
        vikram.GetProperty("direct_reports").GetInt32().Should().Be(2);
        vikram.GetProperty("has_photo").GetBoolean().Should().BeTrue();

        var photo = await _host.Client.GetAsync($"/api/org/people/{Org.Vikram.Id}/photo");
        photo.StatusCode.Should().Be(HttpStatusCode.OK);
        photo.Content.Headers.ContentType!.MediaType.Should().Be("image/jpeg");
        (await _host.Client.GetAsync($"/api/org/people/{Org.Rahul.Id}/photo")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await _host.Client.GetAsync("/api/org/people/99999")).StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Person_detail_still_works_when_graph_is_down()
    {
        AzureOrg();
        await SyncAsync();
        DirectoryPeopleService.ClearCache();
        _graph.Fail = true;
        var detail = await JsonAsync(await _host.Client.GetAsync($"/api/org/people/{Org.Rahul.Id}"));
        detail.GetProperty("full_name").GetString().Should().Be("Rahul Reddy");
        detail.GetProperty("office_location").ValueKind.Should().Be(JsonValueKind.Null);
        detail.GetProperty("directory_error").GetString().Should().NotBeNullOrEmpty();
    }

    [Theory]
    [InlineData("/api/admin/directory/status")]
    [InlineData("/api/org/people/1")]
    [InlineData("/api/org/people/1/photo")]
    public async Task Non_admins_cannot_read_the_directory(string path)
    {
        await _host.LoginAsync(Org.Priya);
        (await _host.Client.GetAsync(path)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Sync_needs_admin_and_csrf()
    {
        var csrf = await _host.LoginAsync(Org.Priya);
        (await _host.PostAsync("/api/admin/directory/sync", csrf: csrf)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        await _host.LoginAsync(Org.Admin);
        var r = await _host.PostAsync("/api/admin/directory/sync");
        r.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await r.Content.ReadAsStringAsync()).Should().Contain("csrf_failed");
    }
}
