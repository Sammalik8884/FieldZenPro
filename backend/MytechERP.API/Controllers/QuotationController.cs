using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MytechERP.Application.DTOs.Quotations;
using MytechERP.Application.DTOs.sales;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using MytechERP.domain.Enums;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;
using MyTechERP.Infrastructure.Services;
using System;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;

namespace MytechERP.API.Controllers
{
    public class SendQuoteSmsRequestDto
    {
        public string? PhoneNumber { get; set; }
        public string? FrontendOrigin { get; set; }
    }

    [ApiController]
    [Route("api/[controller]")]
    [Authorize]
    public class QuotationController : ControllerBase
    {
        private readonly IQuotationService _service;
        private readonly IQuotationConversionService _conversionService;
        private readonly IEmailService _emailService;
        private readonly ISmsService _smsService;
        private readonly INotificationService _notificationService;
        private readonly ITenantScope _tenantScope;
        private readonly UserManager<AppUser> _userManager;
        private readonly QuotationPdfService _quotationPdfService;
        private readonly ApplicationDbContext _context;

        public QuotationController(
            IQuotationService service,
            IQuotationConversionService conversionService,
            IEmailService emailService,
            ISmsService smsService,
            INotificationService notificationService,
            ITenantScope tenantScope,
            UserManager<AppUser> userManager,
            QuotationPdfService quotationPdfService,
            ApplicationDbContext context)
        {
            _service = service;
            _conversionService = conversionService;
            _emailService = emailService;
            _smsService = smsService;
            _notificationService = notificationService;
            _tenantScope = tenantScope;
            _userManager = userManager;
            _quotationPdfService = quotationPdfService;
            _context = context;
        }

        [HttpGet]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> GetAll()
        {
            var data = await _service.GetAllQuotesAsync();
            return Ok(data);
        }

        [HttpGet("{id}")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> GetById(int id)
        {
            var quote = await _service.GetQuoteByIdAsync(id);
            if (quote == null)
            {
                return NotFound(new { Message = $"Estimate with ID {id} not found." });
            }
            return Ok(quote);
        }

        [HttpPost]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> Create([FromBody] CreateQuotationDto dto)
        {
            if (!ModelState.IsValid) return BadRequest(ModelState);

            try
            {
                var result = await _service.CreateQuoteAsync(dto);
                return CreatedAtAction(nameof(GetById), new { id = result.Id }, result);
            }
            catch (Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [HttpPut("{id}")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> Update(int id, [FromBody] CreateQuotationDto dto)
        {
            if (!ModelState.IsValid) return BadRequest(ModelState);

            try
            {
                var updatedQuote = await _service.UpdateQuoteAsync(id, dto);
                if (updatedQuote == null)
                    return NotFound(new { Message = "Estimate not found." });

                return Ok(updatedQuote);
            }
            catch (Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [HttpPost("{id}/select-tier")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> SelectTier(int id, [FromBody] SelectQuoteTierDto dto)
        {
            try
            {
                var updated = await _service.SelectTierAsync(id, dto?.TierKey ?? "Better");
                return Ok(updated);
            }
            catch (Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [HttpDelete("{id}")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> Delete(int id)
        {
            try
            {
                await _service.DeleteQuoteAsync(id);
                return NoContent();
            }
            catch (Exception ex)
            {
                var isConstraintError = ex.InnerException?.Message.Contains("REFERENCE constraint") == true ||
                                        ex.Message.Contains("REFERENCE constraint") ||
                                        ex.InnerException?.Message.Contains("foreign key") == true ||
                                        ex.Message.Contains("foreign key");

                if (isConstraintError || ex is DbUpdateException)
                {
                    return BadRequest(new { Error = "Cannot delete this estimate because it has linked jobs or invoices." });
                }

                return StatusCode(500, new { Error = "Server Error: " + (ex.InnerException?.Message ?? ex.Message) });
            }
        }

        [HttpGet("{id}/pdf")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.Customers + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> DownloadPdf(int id)
        {
            try
            {
                var quoteDto = await _service.GetQuoteByIdAsync(id);
                if (quoteDto == null) return NotFound(new { Message = "Estimate not found" });

                var pdfFileBytes = _quotationPdfService.GeneratePdf(quoteDto);
                string fileName = $"{quoteDto.QuoteNumber}.pdf";
                return File(pdfFileBytes, "application/pdf", fileName);
            }
            catch (Exception ex)
            {
                return BadRequest(new { Error = "Failed to generate PDF.", Details = ex.Message });
            }
        }

        [HttpPost("{id}/submit")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> Submit(int id)
        {
            return Ok(await _service.SubmitForApprovalAsync(id));
        }

        [HttpPost("{id}/approve")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> Approve(int id)
        {
            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "System";
            return Ok(await _service.ApproveAsync(id, userId));
        }

        [HttpPost("{id}/reject")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> Reject(int id, [FromBody] string comment)
        {
            return Ok(await _service.RejectAsync(id, comment));
        }

        [HttpPost("{id}/convert-to-workorder")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> ConvertToWorkOrder(int id)
        {
            try
            {
                var workOrderId = await _conversionService.ConvertToWorkOrderAsync(id);
                return Ok(new { Message = "Converted to Job successfully", WorkOrderId = workOrderId });
            }
            catch (Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [HttpPost("{id}/convert-to-contract")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> ConvertToContract(int id, [FromQuery] DateTime startDate)
        {
            try
            {
                if (startDate == default) startDate = DateTime.UtcNow;
                var contractId = await _conversionService.ConvertToContractAsync(id, startDate, 12);
                return Ok(new { Message = "Converted to Service Agreement successfully", ContractId = contractId });
            }
            catch (Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [HttpPost("{id}/send-sms")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> SendQuotationSms(int id, [FromBody] SendQuoteSmsRequestDto? req)
        {
            try
            {
                var quote = await _context.Quotations
                    .Include(q => q.Customer)
                    .FirstOrDefaultAsync(q => q.Id == id);
                if (quote == null) return NotFound(new { Error = "Estimate not found." });

                if (string.IsNullOrWhiteSpace(quote.PublicToken))
                {
                    quote.PublicToken = Guid.NewGuid().ToString("N");
                }

                var toPhone = !string.IsNullOrWhiteSpace(req?.PhoneNumber)
                    ? req.PhoneNumber.Trim()
                    : (quote.Customer?.Phone ?? string.Empty);

                if (string.IsNullOrWhiteSpace(toPhone))
                    return BadRequest(new { Error = "Customer does not have a phone number on file." });

                var profile = await _context.TenantProfiles.AsNoTracking().FirstOrDefaultAsync(tp => tp.TenantId == quote.TenantId);
                var companyName = !string.IsNullOrWhiteSpace(profile?.CompanyName) ? profile.CompanyName : "FieldZenPro";
                var origin = !string.IsNullOrWhiteSpace(req?.FrontendOrigin) ? req.FrontendOrigin.TrimEnd('/') : "https://fieldzenpro.com";
                var approvalUrl = $"{origin}/estimate/{quote.PublicToken}";

                var smsText = quote.IsTiered
                    ? $"Hi {quote.Customer?.Name ?? "there"}, {companyName} prepared your Good / Better / Best estimate ({quote.QuoteNumber}). Compare options & approve in 1 tap: {approvalUrl}"
                    : $"Hi {quote.Customer?.Name ?? "there"}, {companyName} sent estimate {quote.QuoteNumber} (${quote.GrandTotal:N2}). Review & approve online: {approvalUrl}";

                var sms = await _smsService.SendSmsAsync(new SendSmsRequestDto
                {
                    CustomerId = quote.CustomerId,
                    ToNumber = toPhone,
                    Body = smsText,
                    Category = "Quote"
                });

                if (quote.Status == QuotationStatus.Draft || quote.Status == QuotationStatus.PendingApproval)
                {
                    quote.Status = QuotationStatus.SentToCustomer;
                }
                await _context.SaveChangesAsync();

                return Ok(new { Message = $"Estimate link texted to {toPhone}", ApprovalUrl = approvalUrl, Sms = sms });
            }
            catch (Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [HttpPost("{id}/send-email")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> SendQuotationEmail(int id)
        {
            var quote = await _context.Quotations
                .Include(q => q.Items)
                .Include(q => q.Customer)
                .Include(q => q.Site)
                .FirstOrDefaultAsync(q => q.Id == id);

            if (quote == null) return NotFound(new { Error = "Estimate not found." });
            if (string.IsNullOrEmpty(quote.Customer?.Email)) return BadRequest(new { Error = "Customer has no email address." });

            if (string.IsNullOrWhiteSpace(quote.PublicToken))
            {
                quote.PublicToken = Guid.NewGuid().ToString("N");
            }

            var profile = await _context.TenantProfiles.AsNoTracking().FirstOrDefaultAsync(tp => tp.TenantId == quote.TenantId);
            var companyName = !string.IsNullOrWhiteSpace(profile?.CompanyName) && !profile.CompanyName.Contains("Acumen", StringComparison.OrdinalIgnoreCase)
                ? profile.CompanyName
                : "FieldZenPro";

            var quoteDto = QuotationService.MapToDto(quote);
            var pdfBytes = _quotationPdfService.GeneratePdf(quoteDto);
            var approvalUrl = $"https://fieldzenpro.com/estimate/{quote.PublicToken}";

            var subject = $"Estimate #{quote.QuoteNumber} from {companyName}";
            var body = $@"
                <h3>Hello {quote.Customer.Name},</h3>
                <p>Please review your estimate <strong>#{quote.QuoteNumber}</strong> from <strong>{companyName}</strong>.</p>
                <p><strong>{(quote.IsTiered ? "Recommended Option" : "Total Amount")}:</strong> ${quote.GrandTotal:N2}</p>
                <p><a href=""{approvalUrl}"" style=""background:#1e3a8a;color:#fff;padding:11px 20px;border-radius:8px;text-decoration:none;font-weight:700;display:inline-block;"">Compare Options &amp; Approve Online</a></p>
                <p>A PDF copy is also attached for your records.</p>
                <p>Best regards,<br/>{companyName}</p>";

            await _emailService.SendEmailWithAttachmentAsync(quote.Customer.Email, subject, body, pdfBytes, $"Estimate-{quote.QuoteNumber}.pdf");

            if (quote.Status == QuotationStatus.Draft || quote.Status == QuotationStatus.PendingApproval)
            {
                quote.Status = QuotationStatus.SentToCustomer;
            }
            await _context.SaveChangesAsync();

            return Ok(new { Message = $"Email sent successfully to {quote.Customer.Email}", ApprovalUrl = approvalUrl });
        }

        [AllowAnonymous]
        [HttpGet("public/{token}")]
        public async Task<IActionResult> GetPublicEstimate(string token)
        {
            if (string.IsNullOrWhiteSpace(token)) return NotFound();

            var quote = await _context.Quotations
                .IgnoreQueryFilters()
                .Include(q => q.Customer)
                .Include(q => q.Site)
                .Include(q => q.Items)
                .FirstOrDefaultAsync(q => q.PublicToken == token && !q.IsDeleted);

            if (quote == null) return NotFound(new { Error = "Estimate link not found or expired." });

            var profile = await _context.TenantProfiles
                .IgnoreQueryFilters()
                .AsNoTracking()
                .FirstOrDefaultAsync(tp => tp.TenantId == quote.TenantId);

            var companyName = !string.IsNullOrWhiteSpace(profile?.CompanyName) && !profile.CompanyName.Contains("Acumen", StringComparison.OrdinalIgnoreCase)
                ? profile.CompanyName
                : "FieldZenPro Service Contractor";

            var dto = QuotationService.MapToDto(quote);
            return Ok(new
            {
                company = new
                {
                    name = companyName,
                    phone = profile?.Phone ?? string.Empty,
                    email = profile?.CompanyEmail ?? string.Empty,
                    brandColor = profile?.BrandColor ?? "#1E3A8A"
                },
                estimate = dto
            });
        }

        [AllowAnonymous]
        [HttpPost("public/{token}/accept")]
        public async Task<IActionResult> AcceptPublicEstimate(string token, [FromBody] AcceptPublicQuoteDto dto)
        {
            if (string.IsNullOrWhiteSpace(token)) return BadRequest(new { Error = "Missing estimate token." });

            var quote = await _context.Quotations
                .IgnoreQueryFilters()
                .Include(q => q.Customer)
                .Include(q => q.Items)
                .FirstOrDefaultAsync(q => q.PublicToken == token && !q.IsDeleted);

            if (quote == null) return NotFound(new { Error = "Estimate not found." });

            using (_tenantScope.Begin(quote.TenantId))
            {
                if (quote.IsTiered && !string.IsNullOrWhiteSpace(dto?.TierKey))
                {
                    await _service.SelectTierAsync(quote.Id, dto.TierKey);
                    quote = await _context.Quotations
                        .IgnoreQueryFilters()
                        .Include(q => q.Customer)
                        .Include(q => q.Items)
                        .FirstAsync(q => q.Id == quote.Id);
                }

                if (quote.Status != QuotationStatus.Converted)
                {
                    quote.Status = QuotationStatus.Approved;
                }
                quote.ApprovedAt = DateTime.UtcNow;
                quote.AcceptedByName = !string.IsNullOrWhiteSpace(dto?.CustomerName)
                    ? dto.CustomerName.Trim()
                    : (quote.Customer?.Name ?? "Customer");

                await _context.SaveChangesAsync();

                try
                {
                    var admins = await _userManager.GetUsersInRoleAsync("Admin");
                    var managers = await _userManager.GetUsersInRoleAsync("Manager");
                    var recipients = admins.Concat(managers)
                        .Where(u => u.TenantId == quote.TenantId)
                        .DistinctBy(u => u.Id)
                        .ToList();

                    var tierInfo = quote.IsTiered && !string.IsNullOrWhiteSpace(quote.SelectedTier) ? $" ({quote.SelectedTier} tier)" : "";
                    foreach (var u in recipients)
                    {
                        await _notificationService.CreateNotificationAsync(
                            userId: u.Id,
                            title: $"Estimate {quote.QuoteNumber} Approved!",
                            message: $"{quote.AcceptedByName} approved {quote.QuoteNumber}{tierInfo} for ${quote.GrandTotal:N2}.",
                            type: "Quotation",
                            targetId: quote.Id);
                    }
                }
                catch { /* non-blocking */ }

                return Ok(new
                {
                    message = "Estimate approved! Our dispatch team has been notified.",
                    estimate = QuotationService.MapToDto(quote)
                });
            }
        }

        [HttpPost("create-from-failure")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> CreateFromFailure([FromBody] ConvertFailureToQuoteDto dto)
        {
            try
            {
                var userId = User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? "System";
                var quoteId = await _service.CreateQuoteFromFailureAsync(dto, userId);

                return Ok(new
                {
                    Message = "Repair Estimate Created Successfully",
                    QuoteId = quoteId,
                    NextStep = $"/quotations/edit/{quoteId}"
                });
            }
            catch (Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }
    }
}
