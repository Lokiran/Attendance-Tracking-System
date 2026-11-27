using Ats.Api.Auth;
using Ats.Api.Common;
using Ats.Application.Configuration;
using Ats.Application.Organisation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Ats.Api.Controllers;

/// <summary>
/// The organisation directory from Microsoft Entra ID (admin): sync status, a manual sync, and one person's details and photo
/// for the organisation page. Graph is called by the backend only; no token reaches the browser.
/// </summary>
[ApiController]
[Tags("directory")]
[Authorize(Policy = SessionAuth.Admin)]
public sealed class DirectoryController(DirectorySyncService sync, DirectoryPeopleService people, AtsSettings settings) : ControllerBase
{
    /// <summary>Whether Microsoft Graph is configured, and the last sync.</summary>
    [HttpGet("api/admin/directory/status")]
    public Task<DirectoryStatus> Status(CancellationToken ct) => sync.StatusAsync(settings.DirectorySyncMinutes, ct);

    /// <summary>Copy departments, job titles and reporting lines from Microsoft Entra ID now (audited).</summary>
    [HttpPost("api/admin/directory/sync")]
    public async Task<DirectorySyncResult> Sync(CancellationToken ct)
    {
        var result = await sync.SyncAsync(HttpContext.Auth().User, HttpContext.ToRequestContext(), ct).ConfigureAwait(false);
        DirectoryPeopleService.ClearCache();
        return result;
    }

    /// <summary>One person: app data plus office location from Microsoft Entra ID.</summary>
    [HttpGet("api/org/people/{employeeId}")]
    public Task<PersonDetailOut> Person(string employeeId, CancellationToken ct)
    {
        var q = new QueryReader(Request);
        var id = q.PathInt("employee_id", employeeId);
        q.ThrowIfInvalid();
        return people.DetailAsync(id, ct);
    }

    /// <summary>The person's profile photo from Microsoft Entra ID (404 when there is none).</summary>
    [HttpGet("api/org/people/{employeeId}/photo")]
    public async Task<IActionResult> Photo(string employeeId, CancellationToken ct)
    {
        var q = new QueryReader(Request);
        var id = q.PathInt("employee_id", employeeId);
        q.ThrowIfInvalid();
        var photo = await people.PhotoAsync(id, ct).ConfigureAwait(false);
        if (photo is null)
        {
            return NotFound(); // rendered as the usual error envelope
        }

        Response.Headers.CacheControl = "private, max-age=900";
        return new FileContentResult(photo.Content, photo.ContentType);
    }
}
