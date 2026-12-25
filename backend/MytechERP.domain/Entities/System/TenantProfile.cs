using System;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace MytechERP.domain.Entities.System
{
    /// <summary>
    /// Strictly tenant-isolated company identity and custom workflow configuration.
    /// Changes to Company A never affect Company B on the shared multi-tenant backend.
    /// </summary>
    public class TenantProfile
    {
        [Key]
        [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
        public int Id { get; set; }

        public int TenantId { get; set; }

        [MaxLength(200)]
        public string CompanyName { get; set; } = string.Empty;

        [MaxLength(150)]
        public string ContactPerson { get; set; } = string.Empty;

        [MaxLength(300)]
        public string Address { get; set; } = string.Empty;

        [MaxLength(100)]
        public string City { get; set; } = string.Empty;

        [MaxLength(50)]
        public string State { get; set; } = string.Empty;

        [MaxLength(20)]
        public string Zip { get; set; } = string.Empty;

        [MaxLength(40)]
        public string Phone { get; set; } = string.Empty;

        [MaxLength(200)]
        public string CompanyEmail { get; set; } = string.Empty;

        [MaxLength(200)]
        public string ChaseListEmail { get; set; } = string.Empty;

        public decimal TaxRate { get; set; } = 0.055m;

        [MaxLength(500)]
        public string SumUpPaymentUrl { get; set; } = string.Empty;

        public decimal NoShowLaborFee { get; set; } = 45.00m;

        public decimal NoShowTruckFee { get; set; } = 40.00m;

        /// <summary>general | hvac | plumbing | electrical | small_engine | cleaning | custom</summary>
        [MaxLength(60)]
        public string TradePreset { get; set; } = "general";

        /// <summary>simple (50+ friendly 1-screen &amp; truck mode) | full (all ERP modules expanded)</summary>
        [MaxLength(20)]
        public string UiMode { get; set; } = "simple";

        [MaxLength(20)]
        public string BrandColor { get; set; } = "#1E3A8A";

        [MaxLength(1000)]
        public string MagicLinkToken { get; set; } = string.Empty;

        /// <summary>
        /// Isolated JSON configuration for enabledModules, custom menu/entity labels,
        /// customFields on jobs/customers, and custom workflow stages.
        /// </summary>
        public string CustomizationJson { get; set; } = "{}";

        [MaxLength(1000)]
        public string AdminNotes { get; set; } = string.Empty;

        public bool SmsEnabled { get; set; } = true;

        [MaxLength(120)]
        public string TwilioAccountSid { get; set; } = string.Empty;

        [MaxLength(200)]
        public string TwilioAuthToken { get; set; } = string.Empty;

        [MaxLength(40)]
        public string TwilioFromNumber { get; set; } = string.Empty;

        [MaxLength(500)]
        public string GoogleReviewUrl { get; set; } = string.Empty;

        public bool AutoGoogleReviewOnComplete { get; set; } = true;

        [MaxLength(1000)]
        public string GoogleReviewSmsTemplate { get; set; } =
            "Hi [CustomerName], thank you for choosing [CompanyName]! Our technician just completed your service ([JobRef]). Could you take 30 seconds to share a quick Google review? [ReviewUrl]";

        public bool AchEnabled { get; set; } = true;

        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }
}
