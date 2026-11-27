using Ats.Application.Common;

namespace Ats.Application.Organisation;

/// <summary>One person as Microsoft Graph lists them (<c>GET /users</c> with the manager expanded).</summary>
public sealed record GraphPerson(string Id, string? DisplayName, string? Mail, string? UserPrincipalName, string? JobTitle,
                                 string? Department, string? OfficeLocation, string? EmployeeId, string? ManagerId,
                                 string? Country = null, string? UsageLocation = null, DateOnly? HireDate = null);

/// <summary>Which directory accounts the app uses at all (DIRECTORY_COUNTRIES).</summary>
public static class DirectoryScope
{
    /// <summary>
    /// True when no countries are configured, or the person's Entra <c>country</c> (free text, e.g. "India") or
    /// <c>usageLocation</c> (ISO code, e.g. "IN") is one of them, ignoring case and surrounding spaces.
    /// </summary>
    public static bool Includes(GraphPerson person, IReadOnlyList<string> countries)
    {
        ArgumentNullException.ThrowIfNull(person);
        ArgumentNullException.ThrowIfNull(countries);
        return countries.Count == 0
               || countries.Any(c => string.Equals(c, person.Country?.Trim(), StringComparison.OrdinalIgnoreCase)
                                     || string.Equals(c, person.UsageLocation?.Trim(), StringComparison.OrdinalIgnoreCase));
    }
}

/// <summary>A profile photo from Microsoft Graph.</summary>
public sealed record GraphPhoto(byte[] Content, string ContentType);

/// <summary>
/// The organisation's people in Microsoft Entra ID, read through Microsoft Graph with the app's own identity
/// (client credentials; application permission <c>User.Read.All</c> with admin consent). Implemented in Infrastructure;
/// tokens and the client secret never leave the backend.
/// </summary>
public interface IGraphDirectory
{
    /// <summary>Graph is usable: the ENTRA_* settings are configured.</summary>
    bool Enabled { get; }

    /// <summary>Every enabled member account (guests and disabled accounts left out), all pages followed.</summary>
    Task<IReadOnlyList<GraphPerson>> ListUsersAsync(CancellationToken ct = default);

    /// <summary>One person by object id, or null when Graph does not know them.</summary>
    Task<GraphPerson?> GetUserAsync(string objectId, CancellationToken ct = default);

    /// <summary>A small profile photo, or null when the person has none.</summary>
    Task<GraphPhoto?> GetPhotoAsync(string objectId, CancellationToken ct = default);
}

/// <summary>Microsoft Graph could not be reached or refused the request (502 <c>directory_unavailable</c>).</summary>
public sealed class DirectoryUnavailableException(string message) : AppException(message, "directory_unavailable", 502);
