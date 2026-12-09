using System.Net;
using System.Net.Sockets;
using Ats.Api.Auth;
using Ats.Application.Data;
using Ats.Application.Organisation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Ats.Api.Controllers;

[ApiController]
[Tags("workspace")]
[Authorize(Policy = SessionAuth.User)]
public sealed class WorkspaceController(DirectoryPeopleService people, IAtsDb db) : ControllerBase
{
    public sealed record WorkspaceSite(string Name, string Code, string? Address, string? NetworkName);

    public sealed record WorkspaceOut(string? OfficeLocation, bool DirectoryUnavailable, WorkspaceSite? Office,
                                       string? IpAddress, string? IpVersion, bool IsLoopback);

    [HttpGet("api/me/workspace")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<WorkspaceOut> Current(CancellationToken ct)
    {
        var (location, unavailable) = await people.OfficeLocationAsync(HttpContext.Auth().User.GraphUserId, ct).ConfigureAwait(false);
        WorkspaceSite? office = null;
        if (location is not null)
        {
            var sites = await db.OfficeSites.AsNoTracking().Where(s => s.IsActive).OrderBy(s => s.Id)
                .Select(s => new WorkspaceSite(s.Name, s.Code, s.Address, s.NetworkName)).ToListAsync(ct).ConfigureAwait(false);
            office = sites.FirstOrDefault(s => string.Equals(s.Code, location, StringComparison.OrdinalIgnoreCase))
                ?? sites.FirstOrDefault(s => string.Equals(s.Name, location, StringComparison.OrdinalIgnoreCase));
        }

        if (!IPAddress.TryParse(HttpContext.ToRequestContext().IpAddress, out var ip))
        {
            return new WorkspaceOut(location, unavailable, office, null, null, false);
        }

        if (ip.IsIPv4MappedToIPv6)
        {
            ip = ip.MapToIPv4();
        }

        return new WorkspaceOut(location, unavailable, office, ip.ToString(),
            ip.AddressFamily == AddressFamily.InterNetwork ? "IPv4" : "IPv6", IPAddress.IsLoopback(ip));
    }
}
