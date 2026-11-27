using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Ats.Application.Configuration;
using Ats.Application.Organisation;
using Microsoft.Extensions.Logging;

namespace Ats.Infrastructure.Security;

/// <summary>
/// Microsoft Graph with the app's own identity: OAuth 2.0 client credentials against the tenant (the ENTRA_* app
/// registration), scope <c>{graph}/.default</c>. Needs the application permission <c>User.Read.All</c> with admin consent.
/// The token is cached until shortly before it expires. Throttling (429 / 503) is retried with Retry-After; any other
/// failure becomes <see cref="DirectoryUnavailableException"/> with a message an administrator can act on (never the
/// token or secret).
/// </summary>
public sealed partial class GraphDirectoryClient(HttpClient http, AtsSettings settings, ILogger<GraphDirectoryClient> logger) : IGraphDirectory
{
    private const string Select =
        "id,displayName,mail,userPrincipalName,jobTitle,department,officeLocation,employeeId,accountEnabled,userType,country,usageLocation,employeeHireDate";
    private const int MaxPages = 2000; // 100 per page: 200,000 people, a guard against a paging loop
    private const int MaxAttempts = 3;

    private static readonly SemaphoreSlim TokenLock = new(1, 1);
    private static (string Key, string Token, DateTimeOffset ExpiresAt)? _token;

    public bool Enabled => settings.EntraEnabled;

    private string GraphRoot => settings.GraphBaseUrl.TrimEnd('/');

    private async Task<string> TokenAsync(CancellationToken ct)
    {
        var key = $"{settings.EntraAuthority}|{settings.EntraTenantId}|{settings.EntraClientId}";
        await TokenLock.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            if (_token is { } cached && cached.Key == key && cached.ExpiresAt > DateTimeOffset.UtcNow.AddMinutes(5))
            {
                return cached.Token;
            }

            using var form = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["client_id"] = settings.EntraClientId, ["client_secret"] = settings.EntraClientSecret,
                ["grant_type"] = "client_credentials", ["scope"] = GraphRoot + "/.default",
            });
            HttpResponseMessage response;
            try
            {
                response = await http.PostAsync(new Uri($"{settings.EntraAuthority.TrimEnd('/')}/{settings.EntraTenantId}/oauth2/v2.0/token"), form, ct)
                    .ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                throw new DirectoryUnavailableException("Microsoft Entra ID could not be reached.");
            }

            using (response)
            {
                using var doc = await ReadJsonAsync(response, ct).ConfigureAwait(false);
                if (!response.IsSuccessStatusCode || doc?.RootElement.TryGetProperty("access_token", out var tokenProp) != true)
                {
                    var code = doc?.RootElement.TryGetProperty("error", out var e) == true ? e.GetString() : null;
                    LogFailure(logger, "token", (int)response.StatusCode, code ?? "");
                    throw new DirectoryUnavailableException(
                        "Microsoft Entra ID refused the app's credentials. Check ENTRA_TENANT_ID, ENTRA_CLIENT_ID and that ENTRA_CLIENT_SECRET has not expired.");
                }

                var seconds = doc.RootElement.TryGetProperty("expires_in", out var exp) && exp.TryGetInt32(out var s) ? s : 3600;
                var token = tokenProp.GetString()!;
                _token = (key, token, DateTimeOffset.UtcNow.AddSeconds(seconds));
                return token;
            }
        }
        finally
        {
            TokenLock.Release();
        }
    }

    private static async Task<JsonDocument?> ReadJsonAsync(HttpResponseMessage response, CancellationToken ct)
    {
        var text = await response.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
        try
        {
            return text.Length == 0 ? null : JsonDocument.Parse(text);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>A Graph GET with throttling retries; null for 404.</summary>
    private async Task<HttpResponseMessage?> GetAsync(string url, CancellationToken ct)
    {
        for (var attempt = 1; ; attempt++)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(url));
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await TokenAsync(ct).ConfigureAwait(false));
            HttpResponseMessage response;
            try
            {
                response = await http.SendAsync(request, ct).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                throw new DirectoryUnavailableException("Microsoft Graph could not be reached.");
            }

            if (response.IsSuccessStatusCode)
            {
                return response;
            }

            var status = (int)response.StatusCode;
            if (response.StatusCode == HttpStatusCode.NotFound)
            {
                response.Dispose();
                return null;
            }

            if ((status == 429 || status == 503 || status == 504) && attempt < MaxAttempts)
            {
                var wait = response.Headers.RetryAfter?.Delta ?? TimeSpan.FromSeconds(2 * attempt);
                response.Dispose();
                await Task.Delay(wait > TimeSpan.FromSeconds(30) ? TimeSpan.FromSeconds(30) : wait, ct).ConfigureAwait(false);
                continue;
            }

            using (response)
            {
                using var doc = await ReadJsonAsync(response, ct).ConfigureAwait(false);
                var code = doc?.RootElement.TryGetProperty("error", out var e) == true && e.ValueKind == JsonValueKind.Object
                           && e.TryGetProperty("code", out var c) ? c.GetString() : null;
                LogFailure(logger, "graph", status, code ?? "");
                throw new DirectoryUnavailableException(status is 401 or 403
                    ? "Microsoft Graph refused access. The app registration needs the application permission User.Read.All with admin consent."
                    : $"Microsoft Graph answered HTTP {status.ToString(CultureInfo.InvariantCulture)}. Please try again later.");
            }
        }
    }

    private static string? Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static GraphPerson Person(JsonElement e) => new(
        Str(e, "id")!, Str(e, "displayName"), Str(e, "mail"), Str(e, "userPrincipalName"), Str(e, "jobTitle"), Str(e, "department"),
        Str(e, "officeLocation"), Str(e, "employeeId"),
        e.TryGetProperty("manager", out var m) && m.ValueKind == JsonValueKind.Object ? Str(m, "id") : null,
        Str(e, "country"), Str(e, "usageLocation"),
        DateTimeOffset.TryParse(Str(e, "employeeHireDate"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var hired)
            ? DateOnly.FromDateTime(hired.UtcDateTime) : null);

    public async Task<IReadOnlyList<GraphPerson>> ListUsersAsync(CancellationToken ct = default)
    {
        var output = new List<GraphPerson>();
        string? url = $"{GraphRoot}/v1.0/users?$select={Select}&$expand=manager($select=id)&$top=100";
        for (var page = 0; url is not null; page++)
        {
            if (page >= MaxPages)
            {
                throw new DirectoryUnavailableException("Microsoft Graph returned too many pages.");
            }

            using var response = await GetAsync(url, ct).ConfigureAwait(false)
                                 ?? throw new DirectoryUnavailableException("Microsoft Graph did not find the users list.");
            using var doc = await ReadJsonAsync(response, ct).ConfigureAwait(false)
                            ?? throw new DirectoryUnavailableException("Microsoft Graph answered with something that is not JSON.");
            if (doc.RootElement.TryGetProperty("value", out var items) && items.ValueKind == JsonValueKind.Array)
            {
                foreach (var e in items.EnumerateArray())
                {
                    var enabled = !(e.TryGetProperty("accountEnabled", out var a) && a.ValueKind == JsonValueKind.False);
                    var member = !string.Equals(Str(e, "userType"), "Guest", StringComparison.OrdinalIgnoreCase);
                    if (enabled && member && Str(e, "id") is { Length: > 0 })
                    {
                        output.Add(Person(e));
                    }
                }
            }

            url = Str(doc.RootElement, "@odata.nextLink");
            if (url is not null && !url.StartsWith(GraphRoot + "/", StringComparison.OrdinalIgnoreCase))
            {
                throw new DirectoryUnavailableException("Microsoft Graph returned an unexpected next-page link.");
            }
        }

        return output;
    }

    public async Task<GraphPerson?> GetUserAsync(string objectId, CancellationToken ct = default)
    {
        ArgumentException.ThrowIfNullOrEmpty(objectId);
        using var response = await GetAsync($"{GraphRoot}/v1.0/users/{Uri.EscapeDataString(objectId)}?$select={Select}&$expand=manager($select=id)", ct)
            .ConfigureAwait(false);
        if (response is null)
        {
            return null;
        }

        using var doc = await ReadJsonAsync(response, ct).ConfigureAwait(false);
        return doc is null ? null : Person(doc.RootElement);
    }

    public async Task<GraphPhoto?> GetPhotoAsync(string objectId, CancellationToken ct = default)
    {
        ArgumentException.ThrowIfNullOrEmpty(objectId);
        using var response = await GetAsync($"{GraphRoot}/v1.0/users/{Uri.EscapeDataString(objectId)}/photos/96x96/$value", ct).ConfigureAwait(false);
        if (response is null)
        {
            return null;
        }

        var type = response.Content.Headers.ContentType?.MediaType ?? "image/jpeg";
        if (!type.StartsWith("image/", StringComparison.Ordinal))
        {
            return null;
        }

        var bytes = await response.Content.ReadAsByteArrayAsync(ct).ConfigureAwait(false);
        return bytes.Length is 0 or > 1_000_000 ? null : new GraphPhoto(bytes, type);
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Microsoft {Call} request failed: HTTP {Status} {Code}")]
    private static partial void LogFailure(ILogger logger, string call, int status, string code);
}
