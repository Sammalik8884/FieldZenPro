using System;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace MytechERP.Application.Interfaces
{
    public class SmsThreadDto
    {
        public string ThreadKey { get; set; } = string.Empty;
        public int? CustomerId { get; set; }
        public string CustomerName { get; set; } = string.Empty;
        public string Phone { get; set; } = string.Empty;
        public string LastMessageBody { get; set; } = string.Empty;
        public string LastDirection { get; set; } = "Outbound";
        public DateTime? LastMessageAt { get; set; }
        public int UnreadCount { get; set; }
        public int TotalMessages { get; set; }
    }

    public class SmsMessageDto
    {
        public int Id { get; set; }
        public int? CustomerId { get; set; }
        public string CustomerName { get; set; } = string.Empty;
        public int? WorkOrderId { get; set; }
        public string Direction { get; set; } = "Outbound";
        public string FromNumber { get; set; } = string.Empty;
        public string ToNumber { get; set; } = string.Empty;
        public string Body { get; set; } = string.Empty;
        public string Provider { get; set; } = "Simulated";
        public string ProviderMessageSid { get; set; } = string.Empty;
        public string Status { get; set; } = "Delivered";
        public bool IsRead { get; set; }
        public string Category { get; set; } = "Chat";
        public DateTime CreatedAt { get; set; }
    }

    public class SendSmsRequestDto
    {
        public int? CustomerId { get; set; }
        public int? WorkOrderId { get; set; }
        public string? ToNumber { get; set; }
        public string Body { get; set; } = string.Empty;
        public string Category { get; set; } = "Chat";
    }

    public class InboundSmsWebhookDto
    {
        public int? TenantId { get; set; }
        public int? CustomerId { get; set; }
        public string FromNumber { get; set; } = string.Empty;
        public string ToNumber { get; set; } = string.Empty;
        public string Body { get; set; } = string.Empty;
        public string? ProviderMessageSid { get; set; }
        public string Provider { get; set; } = "Twilio";
    }

    public interface ISmsService
    {
        Task<List<SmsThreadDto>> GetThreadsAsync();
        Task<List<SmsMessageDto>> GetMessagesAsync(int? customerId, string? phone);
        Task<SmsMessageDto> SendSmsAsync(SendSmsRequestDto dto);
        Task<SmsMessageDto> ReceiveInboundSmsAsync(InboundSmsWebhookDto dto);
    }
}
