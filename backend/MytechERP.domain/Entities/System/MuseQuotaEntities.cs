using System;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace MytechERP.domain.Entities.System
{
    public class MuseGlobalConfig
    {
        [Key]
        [DatabaseGenerated(DatabaseGeneratedOption.None)]
        public int Id { get; set; } = 1;

        public bool MuseGlobalEnabled { get; set; } = true;

        /// <summary>When false (default), anonymous /try visitors cannot run live Muse AI commands.</summary>
        public bool AllowGuestTrySandbox { get; set; } = false;

        /// <summary>Moderate test limit for registered 14-day Trial accounts.</summary>
        public int TrialMonthlyLimit { get; set; } = 12;

        /// <summary>Monthly limit for Starter / Basic ($49.99/mo) paid plan.</summary>
        public int BasicMonthlyLimit { get; set; } = 150;

        /// <summary>Monthly limit for Pro ($149.99/mo) paid plan.</summary>
        public int ProMonthlyLimit { get; set; } = 500;

        /// <summary>Monthly limit for Enterprise ($249.99/mo) paid plan.</summary>
        public int EnterpriseMonthlyLimit { get; set; } = 2000;

        /// <summary>Per-user monthly sub-cap for Technician role inside a company.</summary>
        public int TechnicianMonthlyLimit { get; set; } = 40;

        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }

    public class MuseTenantUsage
    {
        [Key]
        [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
        public int Id { get; set; }

        public int TenantId { get; set; }

        [MaxLength(7)]
        public string YearMonth { get; set; } = string.Empty;

        public int RequestCount { get; set; }

        public int ActionsExecuted { get; set; }

        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }
}
