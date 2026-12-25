using System;
using System.Collections.Generic;

namespace MytechERP.Application.DTOs.Quotations
{
    public class QuotationDto
    {
        public int Id { get; set; }
        public string QuoteNumber { get; set; } = string.Empty;
        public DateTime ValidUntil { get; set; }
        public string Status { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }

        public int CustomerId { get; set; }
        public string CustomerName { get; set; } = string.Empty;
        public string? CustomerPhone { get; set; }
        public string? CustomerEmail { get; set; }
        public string? SiteName { get; set; }

        public string Currency { get; set; } = "USD";

        public decimal SubTotal { get; set; }
        public decimal GSTPercentage { get; set; }
        public decimal GSTAmount { get; set; }
        public decimal IncomeTaxPercentage { get; set; }
        public decimal IncomeTaxAmount { get; set; }
        public decimal Adjustment { get; set; }
        public decimal GrandTotal { get; set; }

        public string? Notes { get; set; }
        public bool IsTiered { get; set; }
        public List<QuoteTierDto> Tiers { get; set; } = new();
        public string? SelectedTier { get; set; }
        public string PublicToken { get; set; } = string.Empty;
        public string? AcceptedByName { get; set; }
        public DateTime? ApprovedAt { get; set; }

        public List<QuotationItemDto> Items { get; set; } = new();
    }
}
