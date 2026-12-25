using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;

namespace MytechERP.Application.DTOs.Quotations
{
    public class QuoteTierItemDto
    {
        public string Description { get; set; } = string.Empty;
        public int Quantity { get; set; } = 1;
        public decimal UnitPrice { get; set; }
    }

    public class QuoteTierDto
    {
        /// <summary>Good | Better | Best</summary>
        public string Key { get; set; } = "Better";
        public string Label { get; set; } = string.Empty;
        public string Subtitle { get; set; } = string.Empty;
        public bool IsRecommended { get; set; }
        public List<QuoteTierItemDto> Items { get; set; } = new();
        public decimal SubTotal { get; set; }
        public decimal TaxAmount { get; set; }
        public decimal Total { get; set; }
    }

    public class CreateQuotationDto
    {
        [Required]
        public int CustomerId { get; set; }
        public int? OpportunityId { get; set; }
        public int? SiteId { get; set; }
        public int? AssetId { get; set; }

        public string Currency { get; set; } = "USD";
        public decimal ExchangeRate { get; set; } = 1.0m;

        public decimal GlobalCommissionPct { get; set; } = 0;
        public decimal GSTPercentage { get; set; } = 0;
        public decimal IncomeTaxPercentage { get; set; } = 0;
        public decimal Adjustment { get; set; } = 0;

        public string? Notes { get; set; }
        public DateTime? ValidUntil { get; set; }

        public bool IsTiered { get; set; } = false;
        public List<QuoteTierDto>? Tiers { get; set; }
        public string? SelectedTier { get; set; }
        public bool SendImmediately { get; set; } = false;

        public List<CreateQuotationItemDto> Items { get; set; } = new();
    }

    public class SelectQuoteTierDto
    {
        public string TierKey { get; set; } = "Better";
    }

    public class AcceptPublicQuoteDto
    {
        public string? TierKey { get; set; }
        public string CustomerName { get; set; } = string.Empty;
    }
}
