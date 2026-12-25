using System;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace MytechERP.domain.Entities.Integrations
{
    public class QuickBooksConnection
    {
        [Key]
        [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
        public int Id { get; set; }

        public int TenantId { get; set; }

        [MaxLength(80)]
        public string RealmId { get; set; } = string.Empty;

        [MaxLength(200)]
        public string CompanyName { get; set; } = string.Empty;

        /// <summary>production | sandbox | mirror</summary>
        [MaxLength(30)]
        public string Environment { get; set; } = "mirror";

        public string AccessToken { get; set; } = string.Empty;

        public string RefreshToken { get; set; } = string.Empty;

        public DateTime? AccessTokenExpiresAt { get; set; }

        public bool IsConnected { get; set; } = false;

        public bool TwoWayEnabled { get; set; } = true;

        public bool AutoSyncOnChange { get; set; } = true;

        public DateTime? ConnectedAt { get; set; }

        public DateTime? LastOutboundSyncAt { get; set; }

        public DateTime? LastInboundSyncAt { get; set; }

        [MaxLength(60)]
        public string LastSyncStatus { get; set; } = string.Empty;

        [MaxLength(1000)]
        public string LastSyncSummary { get; set; } = string.Empty;

        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }

    public class QuickBooksEntityMapping
    {
        [Key]
        [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
        public int Id { get; set; }

        public int TenantId { get; set; }

        /// <summary>Customer | Invoice | Payment</summary>
        [MaxLength(40)]
        public string EntityType { get; set; } = string.Empty;

        public int LocalEntityId { get; set; }

        [MaxLength(80)]
        public string QuickBooksId { get; set; } = string.Empty;

        [MaxLength(40)]
        public string QuickBooksSyncToken { get; set; } = "0";

        [MaxLength(128)]
        public string LocalHash { get; set; } = string.Empty;

        public DateTime? RemoteUpdatedAt { get; set; }

        /// <summary>Outbound | Inbound</summary>
        [MaxLength(30)]
        public string LastDirection { get; set; } = "Outbound";

        public DateTime LastSyncedAt { get; set; } = DateTime.UtcNow;
    }

    public class QuickBooksSyncLog
    {
        [Key]
        [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
        public int Id { get; set; }

        public int TenantId { get; set; }

        /// <summary>Outbound | Inbound | TwoWay | Webhook</summary>
        [MaxLength(30)]
        public string Direction { get; set; } = "TwoWay";

        /// <summary>Manual | Auto | Webhook | SimulatedRemote</summary>
        [MaxLength(40)]
        public string TriggerSource { get; set; } = "Manual";

        public int CustomersPushed { get; set; }
        public int CustomersPulled { get; set; }
        public int InvoicesPushed { get; set; }
        public int InvoicesPulled { get; set; }
        public int PaymentsPushed { get; set; }
        public int PaymentsPulled { get; set; }

        [MaxLength(40)]
        public string Status { get; set; } = "Success";

        [MaxLength(1000)]
        public string Summary { get; set; } = string.Empty;

        public string DetailsJson { get; set; } = "{}";

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }

    public class SmsMessage
    {
        [Key]
        [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
        public int Id { get; set; }

        public int TenantId { get; set; }

        public int? CustomerId { get; set; }

        [MaxLength(200)]
        public string CustomerName { get; set; } = string.Empty;

        public int? WorkOrderId { get; set; }

        /// <summary>Outbound | Inbound</summary>
        [MaxLength(20)]
        public string Direction { get; set; } = "Outbound";

        [MaxLength(40)]
        public string FromNumber { get; set; } = string.Empty;

        [MaxLength(40)]
        public string ToNumber { get; set; } = string.Empty;

        [MaxLength(2000)]
        public string Body { get; set; } = string.Empty;

        /// <summary>Twilio | Simulated</summary>
        [MaxLength(40)]
        public string Provider { get; set; } = "Simulated";

        [MaxLength(100)]
        public string ProviderMessageSid { get; set; } = string.Empty;

        /// <summary>Queued | Sent | Delivered | Received | Failed</summary>
        [MaxLength(40)]
        public string Status { get; set; } = "Delivered";

        public bool IsRead { get; set; } = true;

        /// <summary>Chat | Dispatch | Quote | Invoice | GoogleReview</summary>
        [MaxLength(40)]
        public string Category { get; set; } = "Chat";

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }

    public class GoogleReviewRequest
    {
        [Key]
        [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
        public int Id { get; set; }

        public int TenantId { get; set; }

        public int WorkOrderId { get; set; }

        public int CustomerId { get; set; }

        [MaxLength(200)]
        public string CustomerName { get; set; } = string.Empty;

        [MaxLength(40)]
        public string CustomerPhone { get; set; } = string.Empty;

        [MaxLength(200)]
        public string CustomerEmail { get; set; } = string.Empty;

        /// <summary>SMS | Email | SMS+Email</summary>
        [MaxLength(40)]
        public string Channel { get; set; } = "SMS";

        [MaxLength(500)]
        public string ReviewUrl { get; set; } = string.Empty;

        [MaxLength(1500)]
        public string MessageBody { get; set; } = string.Empty;

        /// <summary>Sent | Skipped | Failed</summary>
        [MaxLength(40)]
        public string Status { get; set; } = "Sent";

        public DateTime SentAt { get; set; } = DateTime.UtcNow;
    }
}
