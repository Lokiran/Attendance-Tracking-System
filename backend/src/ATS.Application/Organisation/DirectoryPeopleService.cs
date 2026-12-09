using System.Collections.Concurrent;
using Ats.Application.Common;
using Ats.Application.Configuration;
using Ats.Application.Data;
using Ats.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Ats.Application.Organisation;

/// <summary>One person for the organisation page's detail panel: app data plus live directory details.</summary>
public sealed record PersonDetailOut(
    int Id, string EmployeeCode, string FullName, string Email, Role Role, string? JobTitle, bool IsActive, int? DepartmentId,
    string? DepartmentName, int? ManagerId, string? ManagerName, int DirectReports, bool DirectoryLinked, string? OfficeLocation,
    string? DirectoryEmployeeId, bool HasPhoto, string? DirectoryError);

/// <summary>
/// Detail and photo lookups for the organisation page. Office location and photos are read live from Microsoft Graph for
/// people linked to an Entra account and kept in memory for <see cref="Ttl"/>, so browsing the tree does not call Graph
/// again and again. A Graph failure never breaks the page: the app's own data is still returned. People outside
/// DIRECTORY_COUNTRIES get no directory details and no photo.
/// </summary>
public sealed partial class DirectoryPeopleService(IAtsDb db, IGraphDirectory graph, IClock clock, AtsSettings settings,
                                                   ILogger<DirectoryPeopleService> logger)
{
    public static readonly TimeSpan Ttl = TimeSpan.FromMinutes(15);
    private const int MaxEntries = 5000;

    private static readonly ConcurrentDictionary<string, (DateTimeOffset At, GraphPerson? Person)> People = new(StringComparer.Ordinal);
    private static readonly ConcurrentDictionary<string, (DateTimeOffset At, GraphPhoto? Photo)> Photos = new(StringComparer.Ordinal);

    /// <summary>Drops cached directory details (after a sync, and in tests).</summary>
    public static void ClearCache()
    {
        People.Clear();
        Photos.Clear();
    }

    private static void Trim<T>(ConcurrentDictionary<string, (DateTimeOffset At, T Value)> cache)
    {
        if (cache.Count > MaxEntries)
        {
            foreach (var key in cache.OrderBy(kv => kv.Value.At).Take(cache.Count - MaxEntries / 2).Select(kv => kv.Key).ToList())
            {
                cache.TryRemove(key, out _);
            }
        }
    }

    private async Task<T> CachedAsync<T>(ConcurrentDictionary<string, (DateTimeOffset At, T Value)> cache, string key, Func<Task<T>> load)
    {
        var now = clock.UtcNow;
        if (cache.TryGetValue(key, out var hit) && now - hit.At < Ttl)
        {
            return hit.Value;
        }

        var value = await load().ConfigureAwait(false);
        cache[key] = (now, value);
        Trim(cache);
        return value;
    }

    public async Task<PersonDetailOut> DetailAsync(int userId, CancellationToken ct = default)
    {
        var u = await db.Users.AsNoTracking().Include(x => x.Department).Include(x => x.Manager).FirstOrDefaultAsync(x => x.Id == userId, ct)
                    .ConfigureAwait(false) ?? throw new NotFoundException("Employee not found");
        var reports = await db.Users.CountAsync(x => x.ManagerId == u.Id && x.IsActive, ct).ConfigureAwait(false);
        GraphPerson? person = null;
        GraphPhoto? photo = null;
        string? error = null;
        if (graph.Enabled && u.GraphUserId is { } oid)
        {
            try
            {
                person = await PersonAsync(oid, ct).ConfigureAwait(false);
            }
            catch (DirectoryUnavailableException e)
            {
                LogLookupFailed(logger, e.Message);
                error = "Microsoft directory details are unavailable right now.";
            }

            photo = error is null && person is not null ? await PhotoAsync(u.Id, ct).ConfigureAwait(false) : null; // a missing photo is not an error
        }

        return new PersonDetailOut(u.Id, u.EmployeeCode, u.FullName, u.Email, u.Role, u.JobTitle, u.IsActive, u.DepartmentId, u.Department?.Name,
                                   u.ManagerId, u.Manager?.FullName, reports, u.GraphUserId is not null, person?.OfficeLocation,
                                   person?.EmployeeId, photo is not null, error);
    }

    /// <summary>The linked person's directory office without looking up their profile photo.</summary>
    public async Task<(string? Location, bool Unavailable)> OfficeLocationAsync(string? oid, CancellationToken ct)
    {
        if (!graph.Enabled || oid is null)
        {
            return (null, false);
        }

        try
        {
            var person = await PersonAsync(oid, ct).ConfigureAwait(false);
            return (string.IsNullOrWhiteSpace(person?.OfficeLocation) ? null : person.OfficeLocation.Trim(), false);
        }
        catch (DirectoryUnavailableException e)
        {
            LogLookupFailed(logger, e.Message);
            return (null, true);
        }
    }

    /// <summary>The person's profile photo, or null (no account link, no photo, or Graph unavailable).</summary>
    public async Task<GraphPhoto?> PhotoAsync(int userId, CancellationToken ct = default)
    {
        var oid = await db.Users.AsNoTracking().Where(x => x.Id == userId).Select(x => x.GraphUserId).FirstOrDefaultAsync(ct).ConfigureAwait(false);
        if (!graph.Enabled || oid is null)
        {
            return null;
        }

        try
        {
            if (settings.DirectoryCountries.Count > 0 && await PersonAsync(oid, ct).ConfigureAwait(false) is null)
            {
                return null; // outside the configured countries (or unknown to Graph)
            }

            return await CachedAsync(Photos, oid, () => graph.GetPhotoAsync(oid, ct)).ConfigureAwait(false);
        }
        catch (DirectoryUnavailableException e)
        {
            LogLookupFailed(logger, e.Message);
            return null;
        }
    }

    /// <summary>The directory account, or null when Graph does not know it or it is outside DIRECTORY_COUNTRIES.</summary>
    private async Task<GraphPerson?> PersonAsync(string oid, CancellationToken ct)
    {
        var person = await CachedAsync(People, oid, () => graph.GetUserAsync(oid, ct)).ConfigureAwait(false);
        return person is not null && DirectoryScope.Includes(person, settings.DirectoryCountries) ? person : null;
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "directory lookup failed: {Reason}")]
    private static partial void LogLookupFailed(ILogger logger, string reason);
}
