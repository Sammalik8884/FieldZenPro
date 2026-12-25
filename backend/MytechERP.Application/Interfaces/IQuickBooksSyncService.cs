using System;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace MytechERP.Application.Interfaces
{
    public class QuickBooksMappingDto
    {
        public int Id { get; set; }
        public string EntityType { get; set; } = string.Empty;
        public int LocalEntityId { get; set; }
        public string QuickBooksId { get; set; } = string.Empty;
        public string QuickBooksSyncToken { get; set; } = "0";
        public string LastDirection { get; set; } = "Outbound";
        public DateTime LastSyncedAt { get; set; }
    }

    public class QuickBooksSyncLogDto
    {
        public int Id { get; set; }
        public string Direction { get; set; } = "TwoWay";
        public string TriggerSource { get; set; } = "Manual";
        public int CustomersPushed { get; set; }
        public int CustomersPulled { get; set; }
        public int InvoicesPushed { get; set; }
        public int InvoicesPulled { get; set; }
        public int PaymentsPushed { get; set; }
        public int PaymentsPulled { get; set; }
        public string Status { get; set; } = "Success";
        public string Summary { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
    }

    public class QuickBooksStatusDto
    {
        public bool IsConnected { get; set; }
        public string RealmId { get; set; } = string.Empty;
        public string CompanyName { get; set; } = string.Empty;
        public string Environment { get; set; } = "mirror";
        public bool TwoWayEnabled { get; set; } = true;
        public bool AutoSyncOnChange { get; set; } = true;
        public bool HasOAuthAppConfigured { get; set; }
        public DateTime? ConnectedAt { get; set; }
        public DateTime? LastOutboundSyncAt { get; set; }
        public DateTime? LastInboundSyncAt { get; set; }
        public string LastSyncStatus { get; set; } = string.Empty;
        public string LastSyncSummary { get; set; } = string.Empty;
        public int MappedCustomersCount { get; set; }
        public int MappedInvoicesCount { get; set; }
        public int MappedPaymentsCount { get; set; }
        public List<QuickBooksMappingDto> RecentMappings { get; set; } = new();
        public List<QuickBooksSyncLogDto> RecentLogs { get; set; } = new();
    }

    public class ConnectQuickBooksDto
    {
        public string? RealmId { get; set; }
        public string? CompanyName { get; set; }
        /// <summary>mirror | sandbox | production</summary>
        public string? Environment { get; set; }
        public string? AccessToken { get; set; }
        public string? RefreshToken { get; set; }
        public bool? TwoWayEnabled { get; set; }
        public bool? AutoSyncOnChange { get; set; }
        public bool RunInitialSync { get; set; } = true;
    }

    public class UpdateQuickBooksSettingsDto
    {
        public bool? TwoWayEnabled { get; set; }
        public bool? AutoSyncOnChange { get; set; }
    }

    public class SimulateQuickBooksEventDto
    {
        /// <summary>payment | customer | invoice</summary>
        public string EventType { get; set; } = "payment";
        public int? InvoiceId { get; set; }
        public string? CustomerName { get; set; }
        public string? CustomerEmail { get; set; }
        public string? CustomerPhone { get; set; }
        public string? CustomerAddress { get; set; }
        public decimal? Amount { get; set; }
    }

    public interface IQuickBooksSyncService
    {
        Task<QuickBooksStatusDto> GetStatusAsync();
        (string? Url, string Mode, string Message) GetOAuthAuthorizeUrl(string redirectUri);
        Task<QuickBooksStatusDto> CompleteOAuthCallbackAsync(string code, string realmId, int tenantId, string redirectUri);
        Task<QuickBooksStatusDto> ConnectAsync(ConnectQuickBooksDto dto);
        Task<QuickBooksStatusDto> UpdateSettingsAsync(UpdateQuickBooksSettingsDto dto);
        Task<QuickBooksStatusDto> DisconnectAsync();
        Task<QuickBooksSyncLogDto> RunSyncAsync(string direction = "TwoWay", string triggerSource = "Manual");
        Task<QuickBooksSyncLogDto> SimulateRemoteEventAsync(SimulateQuickBooksEventDto dto);
        Task HandleWebhookRealmNotificationAsync(string realmId);
        Task TryAutoSyncIfEnabledAsync(int tenantId, string reason);
    }
}
