using System;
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

    public class MuseToolCallItem
    {
        public string Name { get; set; } = string.Empty;
        public string ArgumentsJson { get; set; } = "{}";
    }

    public class MuseAgentTurnResult
    {
        public bool UsedLlm { get; set; }
        public string TextReply { get; set; } = string.Empty;
        public List<MuseToolCallItem> ToolCalls { get; set; } = new();
    }

    public interface IMuseService
    {
        Task<string> ChatAsync(string message, string? context = null);
        Task<MuseAgentTurnResult> CompleteAgentTurnAsync(
            string systemInstruction,
            string userMessage,
            IReadOnlyList<object> geminiToolDeclarations,
            Func<string, string, Task<string?>>? readToolExecutor = null);
        Task<MuseOutlierResult> IdentifyOutliersAsync(List<RoutingJobDto> jobs);
        bool IsConfigured { get; }
    }
}
