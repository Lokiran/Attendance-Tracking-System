using Ats.Application.Common;
using Ats.Application.Configuration;
using Ats.Application.Organisation;

namespace Ats.Api.Setup;

/// <summary>
/// The periodic directory sync (DIRECTORY_SYNC_MINUTES; off when 0). Each run uses its own scope and database context and is
/// audited with trigger "schedule". A failed run is logged and retried at the next interval; it never stops the API.
/// </summary>
internal sealed partial class DirectorySyncWorker(IServiceScopeFactory scopes, AtsSettings settings, ILogger<DirectorySyncWorker> logger)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (settings.DirectorySyncMinutes <= 0 || !settings.EntraEnabled)
        {
            return;
        }

        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(settings.DirectorySyncMinutes));
        do
        {
            try
            {
                using var scope = scopes.CreateScope();
                var result = await scope.ServiceProvider.GetRequiredService<DirectorySyncService>().SyncAsync(null, new RequestContext(), stoppingToken)
                    .ConfigureAwait(false);
                DirectoryPeopleService.ClearCache();
                LogSynced(logger, result.Matched, result.UsersUpdated);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
#pragma warning disable CA1031 // a background job must survive any failure and try again next time
            catch (Exception ex)
#pragma warning restore CA1031
            {
                LogFailed(logger, ex);
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken).ConfigureAwait(false));
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "directory sync: {Matched} people matched, {Updated} updated")]
    private static partial void LogSynced(ILogger logger, int matched, int updated);

    [LoggerMessage(Level = LogLevel.Error, Message = "directory sync failed")]
    private static partial void LogFailed(ILogger logger, Exception exception);
}
