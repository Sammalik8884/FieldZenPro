using Microsoft.EntityFrameworkCore;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities.Integrations;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace MyTechERP.Infrastructure.Services
{
    public class GoogleReviewService : IGoogleReviewService
    {
        private readonly ApplicationDbContext _context;
        private readonly ICurrentUserService _currentUser;
        private readonly ITenantScope _tenantScope;
        private readonly ISmsService _smsService;
        private readonly IEmailService _emailService;

        public GoogleReviewService(
            ApplicationDbContext context,
            ICurrentUserService currentUser,
            ITenantScope tenantScope,
            ISmsService smsService,
            IEmailService emailService)
        {
            _context = context;
            _currentUser = currentUser;
            _tenantScope = tenantScope;
            _smsService = smsService;
            _emailService = emailService;
        }

        private static GoogleReviewRequestDto MapToDto(GoogleReviewRequest r) => new()
        {
            Id = r.Id,
            WorkOrderId = r.WorkOrderId,
            CustomerId = r.CustomerId,
            CustomerName = r.CustomerName,
            CustomerPhone = r.CustomerPhone,
            CustomerEmail = r.CustomerEmail,
            Channel = r.Channel,
            ReviewUrl = r.ReviewUrl,
            MessageBody = r.MessageBody,
            Status = r.Status,
            SentAt = r.SentAt
        };

        public async Task<List<GoogleReviewRequestDto>> GetAllAsync()
        {
            var tenantId = _currentUser.TenantId ?? 0;
            var rows = await _context.GoogleReviewRequests
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(r => r.TenantId == tenantId)
                .OrderByDescending(r => r.SentAt)
                .Take(100)
                .ToListAsync();

            return rows.Select(MapToDto).ToList();
        }

        public async Task<GoogleReviewRequestDto?> GetByWorkOrderAsync(int workOrderId)
        {
            var tenantId = _currentUser.TenantId ?? 0;
            var row = await _context.GoogleReviewRequests
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(r => r.TenantId == tenantId && r.WorkOrderId == workOrderId)
                .OrderByDescending(r => r.SentAt)
                .FirstOrDefaultAsync();

            return row == null ? null : MapToDto(row);
        }

        public async Task<GoogleReviewRequestDto?> TriggerOnJobCompletedAsync(int workOrderId, bool forceManual = false)
        {
            try
            {
                var wo = await _context.WorkOrders
                    .IgnoreQueryFilters()
                    .Include(w => w.Customer)
                    .Include(w => w.Contract)
                        .ThenInclude(c => c.Customer)
                    .Include(w => w.ReferenceQuotation)
                        .ThenInclude(q => q.Customer)
                    .FirstOrDefaultAsync(w => w.Id == workOrderId);

                if (wo == null) return null;

                var tenantId = wo.TenantId;
                using (_tenantScope.Begin(tenantId))
                {
                    var profile = await _context.TenantProfiles
                        .IgnoreQueryFilters()
                        .AsNoTracking()
                        .FirstOrDefaultAsync(tp => tp.TenantId == tenantId);

                    if (!forceManual && profile != null && !profile.AutoGoogleReviewOnComplete)
                    {
                        return null;
                    }

                    if (!forceManual)
                    {
                        var existing = await _context.GoogleReviewRequests
                            .IgnoreQueryFilters()
                            .AsNoTracking()
                            .FirstOrDefaultAsync(r => r.TenantId == tenantId && r.WorkOrderId == workOrderId && r.Status == "Sent");
                        if (existing != null)
                        {
                            return MapToDto(existing);
                        }
                    }

                    var customer = wo.Customer ?? wo.Contract?.Customer ?? wo.ReferenceQuotation?.Customer;
                    var customerId = customer?.Id ?? wo.CustomerId;
                    var customerName = !string.IsNullOrWhiteSpace(customer?.CompanyName)
                        ? customer.CompanyName
                        : (!string.IsNullOrWhiteSpace(customer?.Name) ? customer.Name : "Valued Customer");
                    var customerPhone = customer?.Phone?.Trim() ?? string.Empty;
                    var customerEmail = customer?.Email?.Trim() ?? string.Empty;

                    var companyName = !string.IsNullOrWhiteSpace(profile?.CompanyName) && !profile.CompanyName.Contains("Acumen", StringComparison.OrdinalIgnoreCase)
                        ? profile.CompanyName.Trim()
                        : "FieldZenPro Service Team";

                    var reviewUrl = !string.IsNullOrWhiteSpace(profile?.GoogleReviewUrl)
                        ? profile.GoogleReviewUrl.Trim()
                        : $"https://search.google.com/local/writereview?company={Uri.EscapeDataString(companyName)}";

                    var jobRef = !string.IsNullOrWhiteSpace(wo.JobNumber) ? wo.JobNumber : $"Job #{wo.Id}";

                    var template = !string.IsNullOrWhiteSpace(profile?.GoogleReviewSmsTemplate)
                        ? profile.GoogleReviewSmsTemplate
                        : "Hi [CustomerName], thank you for choosing [CompanyName]! Our technician just completed your service ([JobRef]). Could you take 30 seconds to share a quick Google review? [ReviewUrl]";

                    var messageBody = template
                        .Replace("[CustomerName]", customerName, StringComparison.OrdinalIgnoreCase)
                        .Replace("{CustomerName}", customerName, StringComparison.OrdinalIgnoreCase)
                        .Replace("[CompanyName]", companyName, StringComparison.OrdinalIgnoreCase)
                        .Replace("{CompanyName}", companyName, StringComparison.OrdinalIgnoreCase)
                        .Replace("[JobRef]", jobRef, StringComparison.OrdinalIgnoreCase)
                        .Replace("{JobRef}", jobRef, StringComparison.OrdinalIgnoreCase)
                        .Replace("[ReviewUrl]", reviewUrl, StringComparison.OrdinalIgnoreCase)
                        .Replace("{ReviewUrl}", reviewUrl, StringComparison.OrdinalIgnoreCase);

                    if (!messageBody.Contains(reviewUrl, StringComparison.OrdinalIgnoreCase))
                    {
                        messageBody = $"{messageBody.Trim()} {reviewUrl}";
                    }

                    bool sentSms = false;
                    bool sentEmail = false;

                    if (!string.IsNullOrWhiteSpace(customerPhone) && (profile == null || profile.SmsEnabled))
                    {
                        await _smsService.SendSmsAsync(new SendSmsRequestDto
                        {
                            CustomerId = customerId,
                            WorkOrderId = workOrderId,
                            ToNumber = customerPhone,
                            Body = messageBody,
                            Category = "GoogleReview"
                        });
                        sentSms = true;
                    }

                    if (!string.IsNullOrWhiteSpace(customerEmail))
                    {
                        try
                        {
                            var html = $@"
                                <div style=""font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;"">
                                    <h2 style=""color:#1e3a8a;margin-top:0;"">Thank you for choosing {companyName}!</h2>
                                    <p style=""color:#334155;font-size:15px;line-height:1.6;"">Hi {customerName}, our technician has completed <strong>{jobRef}</strong>.</p>
                                    <p style=""color:#334155;font-size:15px;line-height:1.6;"">Your feedback helps local homeowners find reliable service. Could you take 30 seconds to leave us a quick Google review?</p>
                                    <p style=""margin:24px 0;"">
                                        <a href=""{reviewUrl}"" style=""background:#f97316;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700;display:inline-block;"">Leave a Google Review ★</a>
                                    </p>
                                    <p style=""color:#64748b;font-size:13px;"">— {companyName}</p>
                                </div>";
                            await _emailService.SendEmailAsync(customerEmail, $"How did {companyName} do today? ({jobRef})", html);
                            sentEmail = true;
                        }
                        catch (Exception emEx)
                        {
                            Console.WriteLine($"[GOOGLE-REVIEW-EMAIL] Skipped: {emEx.Message}");
                        }
                    }

                    var channel = sentSms && sentEmail ? "SMS+Email" : (sentSms ? "SMS" : (sentEmail ? "Email" : "SMS"));
                    var status = (sentSms || sentEmail) ? "Sent" : "Skipped";

                    var record = new GoogleReviewRequest
                    {
                        TenantId = tenantId,
                        WorkOrderId = workOrderId,
                        CustomerId = customerId,
                        CustomerName = customerName,
                        CustomerPhone = customerPhone,
                        CustomerEmail = customerEmail,
                        Channel = channel,
                        ReviewUrl = reviewUrl,
                        MessageBody = messageBody,
                        Status = status,
                        SentAt = DateTime.UtcNow
                    };

                    _context.GoogleReviewRequests.Add(record);
                    await _context.SaveChangesAsync();
                    return MapToDto(record);
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[GOOGLE-REVIEW] Warning on WO #{workOrderId}: {ex.Message}");
                if (forceManual) throw;
                return null;
            }
        }
    }
}
