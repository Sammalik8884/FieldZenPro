using System;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace MytechERP.Application.Interfaces
{
    public class GoogleReviewRequestDto
    {
        public int Id { get; set; }
        public int WorkOrderId { get; set; }
        public int CustomerId { get; set; }
        public string CustomerName { get; set; } = string.Empty;
        public string CustomerPhone { get; set; } = string.Empty;
        public string CustomerEmail { get; set; } = string.Empty;
        public string Channel { get; set; } = "SMS";
        public string ReviewUrl { get; set; } = string.Empty;
        public string MessageBody { get; set; } = string.Empty;
        public string Status { get; set; } = "Sent";
        public DateTime SentAt { get; set; }
    }

    public interface IGoogleReviewService
    {
        Task<GoogleReviewRequestDto?> TriggerOnJobCompletedAsync(int workOrderId, bool forceManual = false);
        Task<List<GoogleReviewRequestDto>> GetAllAsync();
        Task<GoogleReviewRequestDto?> GetByWorkOrderAsync(int workOrderId);
    }
}
