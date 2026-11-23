using System.Collections.Generic;
using System.Threading.Tasks;

namespace MytechERP.Application.Interfaces
{
    public class RoutingJobDto
    {
        public int Id { get; set; }
        public string WoNumber { get; set; } = string.Empty;
        public string CustomerName { get; set; } = string.Empty;
        public string Address { get; set; } = string.Empty;
        public string Phone { get; set; } = string.Empty;
        public string Description { get; set; } = string.Empty;
        public int DaysSinceCreated { get; set; }
        public bool HasPartsReady { get; set; }
        public string Status { get; set; } = string.Empty;
        public System.DateTime? ScheduledDate { get; set; }
    }

    public class MuseOutlierResult
    {
        public List<int> OutlierIds { get; set; } = new();
        public string Reasoning { get; set; } = string.Empty;
    }

    public interface IMuseService
    {
        Task<string> ChatAsync(string message, string? context = null);
        Task<MuseOutlierResult> IdentifyOutliersAsync(List<RoutingJobDto> jobs);
        bool IsConfigured { get; }
    }
}
