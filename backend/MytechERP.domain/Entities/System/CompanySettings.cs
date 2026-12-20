using System.ComponentModel.DataAnnotations;

namespace MytechERP.domain.Entities.System
{
    /// <summary>
    /// Legacy single-row business identity table (superseded per-tenant by TenantProfile).
    /// Every PDF, receipt, and email pulls from TenantProfile with FieldZenPro fallback.
    /// </summary>
    public class CompanySettings
    {
        [Key]
        public int Id { get; set; } = 1; // always row 1

        [MaxLength(200)]
        public string CompanyName { get; set; } = string.Empty;

        [MaxLength(300)]
        public string Address { get; set; } = string.Empty;

        [MaxLength(100)]
        public string City { get; set; } = string.Empty;

        [MaxLength(50)]
        public string State { get; set; } = string.Empty;

        [MaxLength(20)]
        public string Zip { get; set; } = string.Empty;

        [MaxLength(30)]
        public string Phone { get; set; } = string.Empty;

        /// <summary>Company's own email (shown on PDFs, used as sender).</summary>
        [MaxLength(200)]
        public string CompanyEmail { get; set; } = string.Empty;

        /// <summary>
        /// WHERE the Chase List email is SENT TO — Mark's phone/personal email.
        /// Not the company email. Mark uses this to text customers himself.
        /// </summary>
        [MaxLength(200)]
        public string ChaseListEmail { get; set; } = string.Empty;

        /// <summary>Maine sales tax rate, e.g. 0.055 for 5.5%.</summary>
        public decimal TaxRate { get; set; } = 0.055m;

        /// <summary>SumUp account ID or payment link base URL for constructing per-invoice payment links.</summary>
        [MaxLength(500)]
        public string SumUpPaymentUrl { get; set; } = string.Empty;

        /// <summary>No-show labor charge in dollars.</summary>
        public decimal NoShowLaborFee { get; set; } = 45.00m;

        /// <summary>No-show truck fee in dollars.</summary>
        public decimal NoShowTruckFee { get; set; } = 40.00m;

        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }
}
