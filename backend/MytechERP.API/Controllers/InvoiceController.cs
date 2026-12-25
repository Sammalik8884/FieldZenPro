using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using MytechERP.Infrastructure.Persistance;
using Microsoft.AspNetCore.Mvc;
using MytechERP.domain.Roles;
using MytechERP.Application.Interfaces;
using System.Security.Claims;

namespace MytechERP.API.Controllers
{
    public class MarkAsPaidDto
    {
        public string? PaymentReference { get; set; }
        public string? PaymentMethod { get; set; }
    }

    [Route("api/[controller]")]
    [ApiController]
    [Authorize]
    public class InvoiceController : ControllerBase
    {
        private readonly IInvoiceService _service;
        private readonly ApplicationDbContext _context;

        public InvoiceController(IInvoiceService service, ApplicationDbContext context)
        {
            _service = service;
            _context = context;
        }

        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer)]
        [HttpPost("from-quote/{id}")]
        public async Task<IActionResult> CreateFromQuote(int id)
        {
            try
            {
                var invoice = await _service.CreateFromQuotationAsync(id);
                return Ok(new
                {
                    Message = "Invoice Generated Successfully",
                    InvoiceId = invoice.Id,
                    InvoiceNumber = invoice.InvoiceNumber
                });
            }
            catch (System.Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician)]
        [HttpPost("generate-from-job/{workOrderId}")]
        public async Task<IActionResult> GenerateInvoice(int workOrderId)
        {
            try
            {
                var invoiceId = await _service.GenerateInvoiceFromJobAsync(workOrderId);
                return Ok(new { Message = "Invoice Generated Successfully", InvoiceId = invoiceId });
            }
            catch (System.Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician)]
        [HttpGet("preview-from-job/{workOrderId}")]
        public async Task<IActionResult> GetInvoicePreview(int workOrderId)
        {
            try
            {
                var (customerId, laborCost) = await _service.GetJobInvoicePreviewAsync(workOrderId);
                return Ok(new { customerId, laborCost });
            }
            catch (System.Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician)]
        [HttpPost("custom")]
        public async Task<IActionResult> CreateCustom([FromBody] MytechERP.Application.DTOs.Finance.CreateInvoiceDto dto)
        {
            try
            {
                var tenantId = User.FindFirst("TenantId")?.Value ?? "1";
                var invoice = await _service.CreateCustomInvoiceAsync(dto, tenantId);
                return Ok(new
                {
                    Message = "Custom Invoice Generated Successfully",
                    InvoiceId = invoice.Id,
                    InvoiceNumber = invoice.InvoiceNumber
                });
            }
            catch (System.Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer)]
        [HttpGet]
        public async Task<IActionResult> GetAll()
        {
            var tenantId = User.FindFirst("TenantId")?.Value ?? "1";
            var invoices = await _service.GetAllAsync(tenantId);
            return Ok(invoices);
        }

        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Customers + "," + Roles.Technician)]
        [HttpGet("{id}")]
        public async Task<IActionResult> GetById(int id)
        {
            try
            {
                var tenantId = User.FindFirst("TenantId")?.Value ?? "1";
                var invoice = await _service.GetByIdAsync(id, tenantId);
                return Ok(invoice);
            }
            catch (System.Collections.Generic.KeyNotFoundException)
            {
                return NotFound();
            }
        }

        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician)]
        [HttpPut("{id}/status")]
        public async Task<IActionResult> UpdateStatus(int id, [FromBody] int status)
        {
            var tenantId = User.FindFirst("TenantId")?.Value ?? "1";
            var result = await _service.UpdateStatusAsync(id, status, tenantId);
            if (!result) return NotFound();
            return Ok(new { Message = "Invoice status updated successfully." });
        }

        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician)]
        [HttpPut("{id}/mark-paid")]
        public async Task<IActionResult> MarkAsPaid(int id, [FromBody] MarkAsPaidDto dto)
        {
            var tenantId = User.FindFirst("TenantId")?.Value ?? "1";
            var result = await _service.UpdateStatusAsync(id, 2, tenantId, dto?.PaymentReference, dto?.PaymentMethod);
            if (!result) return NotFound();
            return Ok(new { Message = "Invoice marked as paid successfully." });
        }

        [Authorize(Roles = Roles.Customers)]
        [HttpGet("my")]
        public async Task<IActionResult> GetMyInvoices()
        {
            var email = User.FindFirst(ClaimTypes.Email)?.Value
                     ?? User.FindFirst("email")?.Value;
            if (string.IsNullOrEmpty(email))
                return Unauthorized(new { Error = "Cannot determine identity from token." });

            var invoices = await _service.GetByCustomerEmailAsync(email);
            return Ok(invoices);
        }

        [Authorize]
        [HttpGet("{id}/pdf")]
        public async Task<IActionResult> GetPdf(int id, [FromServices] IPdfService pdfService)
        {
            try
            {
                var pdfBytes = await pdfService.GenerateInvoicePdfAsync(id);
                return File(pdfBytes, "application/pdf", $"Invoice_{id}.pdf");
            }
            catch (System.Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.SuperAdmin)]
        [HttpGet("export-weekly-completed")]
        public async Task<IActionResult> ExportWeeklyCompleted()
        {
            try
            {
                var userTenantId = User.Claims.FirstOrDefault(c => c.Type == "TenantId")?.Value ?? "1";
                var zipBytes = await _service.ExportWeeklyCompletedZippedPdfsAsync(userTenantId);
                return File(zipBytes, "application/zip", $"Completed_Invoices_WeekOf_{DateTime.UtcNow:yyyyMMdd}.zip");
            }
            catch (System.Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [Authorize]
        [HttpGet("weekly-report")]
        public async Task<IActionResult> GetWeeklyReport([FromQuery] DateTime start, [FromQuery] DateTime end)
        {
            var tenantId = User.FindFirst("TenantId")?.Value ?? "1";
            if (string.IsNullOrEmpty(tenantId)) return Unauthorized();

            var report = await _service.GetWeeklyAccountingReportAsync(tenantId, start, end);
            return Ok(report);
        }

        [HttpPost("{id}/send")]
        [Authorize(Roles = "Admin,Manager,Engineer,Technician")]
        public async Task<IActionResult> SendInvoiceEmail(int id, [FromBody] string recipientEmail)
        {
            var tenantId = User.FindFirst("TenantId")?.Value ?? "1";
            if (string.IsNullOrEmpty(tenantId)) return Unauthorized();

            await _service.SendInvoiceEmailAsync(id, tenantId, recipientEmail);
            return Ok(new { message = "Invoice sent successfully" });
        }

        [HttpPost("weekly-report/send")]
        [Authorize(Roles = "Admin,Manager")]
        public async Task<IActionResult> SendWeeklyReportEmail([FromQuery] DateTime start, [FromQuery] DateTime end, [FromBody] string recipientEmail)
        {
            var tenantId = User.FindFirst("TenantId")?.Value ?? "1";
            if (string.IsNullOrEmpty(tenantId)) return Unauthorized();

            await _service.SendWeeklyReportEmailAsync(tenantId, start, end, recipientEmail);
            return Ok(new { message = "Weekly report sent successfully" });
        }
        /// <summary>
        /// Generate a No Show receipt for a work order.
        /// Fees come from CompanySettings. Auto-creates the invoice (Issued = Billed).
        /// Returns receipt data for the frontend to render as a print dialog.
        /// </summary>
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician)]
        [HttpPost("no-show-receipt/{workOrderId}")]
        public async Task<IActionResult> GenerateNoShowReceipt(int workOrderId)
        {
            try
            {
                var wo = await _context.WorkOrders
                    .Include(w => w.Customer)
                    .FirstOrDefaultAsync(w => w.Id == workOrderId);
                if (wo == null) return NotFound(new { Error = "Work order not found." });

                MytechERP.domain.Entities.System.TenantProfile? profile = null;
                try
                {
                    profile = await _context.TenantProfiles.AsNoTracking().FirstOrDefaultAsync(tp => tp.TenantId == wo.TenantId);
                }
                catch { /* ignore if table not initialized */ }

                var laborFee = profile?.NoShowLaborFee ?? 45.00m;
                var truckFee = profile?.NoShowTruckFee ?? 40.00m;
                var taxRate  = profile?.TaxRate ?? 0.055m;

                // Avoid duplicate invoices for the same WO
                var existing = await _context.Invoices
                    .Include(i => i.Items)
                    .FirstOrDefaultAsync(i => i.WorkOrderId == workOrderId && !i.IsDeleted);

                bool wasAlreadyCreated = (existing != null); // true = receipt existed before this call

                if (existing == null)
                {
                    var subTotal = laborFee + truckFee;
                    var taxAmt   = Math.Round(subTotal * (taxRate > 1 ? taxRate / 100m : taxRate), 2);
                    existing = new MytechERP.domain.Entities.Finance.Invoice
                    {
                        InvoiceNumber  = $"NS-{DateTime.UtcNow:yyyyMMdd}-{workOrderId}",
                        CustomerId     = wo.CustomerId,
                        WorkOrderId    = workOrderId,
                        IssueDate      = DateTime.UtcNow,
                        DueDate        = DateTime.UtcNow,
                        SubTotal       = subTotal,
                        TaxAmount      = taxAmt,
                        TotalAmount    = subTotal + taxAmt,
                        AmountPaid     = 0,
                        Status         = MytechERP.domain.Entities.Finance.InvoiceStatus.Issued,
                        PublicPayToken = Guid.NewGuid().ToString("N"),
                        TenantId       = wo.TenantId,
                        TechnicianNotes = "No Show — customer was not present at scheduled appointment time."
                    };
                    existing.Items.Add(new MytechERP.domain.Entities.Finance.InvoiceItem { Description = "Labor — No Show",     Quantity = 1, UnitPrice = laborFee, TenantId = wo.TenantId });
                    existing.Items.Add(new MytechERP.domain.Entities.Finance.InvoiceItem { Description = "Truck Fee — No Show", Quantity = 1, UnitPrice = truckFee, TenantId = wo.TenantId });
                    _context.Invoices.Add(existing);
                    await _context.SaveChangesAsync();
                }

                var rawCompanyName = profile?.CompanyName?.Trim();
                if (string.IsNullOrWhiteSpace(rawCompanyName) || rawCompanyName.Contains("Acumen", StringComparison.OrdinalIgnoreCase))
                {
                    var tenant = await _context.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == wo.TenantId);
                    var tenantName = tenant?.CompanyName?.Trim();
                    rawCompanyName = (!string.IsNullOrWhiteSpace(tenantName) && !tenantName.Contains("Acumen", StringComparison.OrdinalIgnoreCase))
                        ? tenantName
                        : "FieldZenPro";
                }

                return Ok(new
                {
                    ReceiptType    = "NoShow",
                    IsExisting     = wasAlreadyCreated,
                    InvoiceId      = existing.Id,
                    InvoiceNumber  = existing.InvoiceNumber,
                    Date           = DateTime.Now.ToString("MMMM d, yyyy h:mm tt"),
                    Company = new
                    {
                        Name    = rawCompanyName,
                        Address = profile?.Address ?? "",
                        City    = profile?.City ?? "",
                        State   = profile?.State ?? "",
                        Zip     = profile?.Zip ?? "",
                        Phone   = profile?.Phone ?? ""
                    },
                    Customer = new
                    {
                        Name    = wo.Customer?.CompanyName ?? wo.Customer?.Name ?? "Unknown",
                        Phone   = wo.Customer?.Phone ?? "",
                        Address = wo.Customer?.Address ?? ""
                    },
                    LineItems = new[]
                    {
                        new { Description = "Labor — No Show",     Amount = laborFee },
                        new { Description = "Truck Fee — No Show", Amount = truckFee }
                    },
                    SubTotal       = existing.SubTotal,
                    TaxAmount      = existing.TaxAmount,
                    TaxRate        = taxRate,
                    TotalAmount    = existing.TotalAmount,
                    Note           = "Customer was not present at scheduled appointment time.",
                    SumUpPaymentLink = string.IsNullOrWhiteSpace(profile?.SumUpPaymentUrl)
                        ? (string?)null
                        : $"{profile.SumUpPaymentUrl.TrimEnd('/')}?ref={Uri.EscapeDataString(existing.InvoiceNumber)}&amount={existing.TotalAmount:F2}"
                });
            }
            catch (Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }
    }
}



