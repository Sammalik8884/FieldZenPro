using System.ComponentModel.DataAnnotations;

namespace MytechERP.Application.DTOs.Quotations
{
    public class CreateQuotationItemDto
    {
        public int? ProductId { get; set; }

        public string? Description { get; set; }

        [Range(1, int.MaxValue, ErrorMessage = "Quantity must be at least 1")]
        public int Quantity { get; set; } = 1;

        public decimal? UnitPrice { get; set; }

        public decimal? ManualCommissionPct { get; set; }
    }
}
