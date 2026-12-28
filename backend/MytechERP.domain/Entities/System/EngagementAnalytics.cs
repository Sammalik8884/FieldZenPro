using System;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace MytechERP.domain.Entities.System
{
    /// <summary>Daily aggregated clicks / seconds per feature (PiP video, landing sandbox, instant trial).</summary>
    public class DailyEngagementMetric
    {
        [Key]
        [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
        public int Id { get; set; }

        [MaxLength(10)]
        public string EventDate { get; set; } = string.Empty;

        [MaxLength(40)]
        public string Source { get; set; } = string.Empty;

        [MaxLength(80)]
        public string FeatureKey { get; set; } = string.Empty;

        [MaxLength(160)]
        public string FeatureLabel { get; set; } = string.Empty;

        public int ClickCount { get; set; }
        public int DurationSeconds { get; set; }
        public int UniqueSessions { get; set; }
        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }

    /// <summary>Per visitor session per day summary, including /try instant trial drop-off & attribution telemetry.</summary>
    public class DailyEngagementSession
    {
        [Key]
        [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
        public int Id { get; set; }

        [MaxLength(10)]
        public string EventDate { get; set; } = string.Empty;

        [MaxLength(80)]
        public string SessionId { get; set; } = string.Empty;

        [MaxLength(40)]
        public string Source { get; set; } = string.Empty;

        [MaxLength(200)]
        public string PagePath { get; set; } = string.Empty;

        [MaxLength(160)]
        public string CompanyHint { get; set; } = string.Empty;

        [MaxLength(200)]
        public string CompanyEmail { get; set; } = string.Empty;

        [MaxLength(160)]
        public string ContactPerson { get; set; } = string.Empty;

        [MaxLength(60)]
        public string Phone { get; set; } = string.Empty;

        [MaxLength(120)]
        public string LocationHint { get; set; } = string.Empty;

        [MaxLength(60)]
        public string TradePreset { get; set; } = string.Empty;

        [MaxLength(40)]
        public string TrafficChannel { get; set; } = string.Empty;

        [MaxLength(240)]
        public string TrafficDetail { get; set; } = string.Empty;

        [MaxLength(200)]
        public string ExitScreen { get; set; } = string.Empty;

        [MaxLength(40)]
        public string WorkspaceStatus { get; set; } = "active";

        public int UnsavedEdits { get; set; }

        [MaxLength(2000)]
        public string JourneyJson { get; set; } = "[]";

        public int TotalClicks { get; set; }
        public int TotalSeconds { get; set; }

        [MaxLength(160)]
        public string LastFeature { get; set; } = string.Empty;

        public DateTime StartedAt { get; set; } = DateTime.UtcNow;
        public DateTime? ClosedAt { get; set; }
        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }
}
