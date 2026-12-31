using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities.Finance;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;
using System.Net;
using System.Text;

namespace MytechERP.API.Controllers
{
    public class ChaseListItemDto
    {
        public int InvoiceId { get; set; }
        public string InvoiceNumber { get; set; } = "";
        public int CustomerId { get; set; }
        public string CustomerName { get; set; } = "";
        public string CustomerPhone { get; set; } = "";
        public string CustomerAddress { get; set; } = "";
        public decimal TotalAmount { get; set; }
        public decimal AmountPaid { get; set; }
        public decimal BalanceDue { get; set; }
        public DateTime DueDate { get; set; }
        public int DaysOverdue { get; set; }
        public string Status { get; set; } = "";
        public string? SumUpPaymentLink { get; set; }
    }

    [Route("api/[controller]")]
    [ApiController]
    [Authorize]
    public class ChaseListController : ControllerBase
    {
        private readonly ApplicationDbContext _context;
        private readonly IEmailService _emailService;
        private readonly ICurrentUserService _currentUser;

        public ChaseListController(ApplicationDbContext context, IEmailService emailService, ICurrentUserService currentUser)
        {
            _context = context;
            _emailService = emailService;
            _currentUser = currentUser;
        }

        /// <summary>GET all overdue / unpaid invoices, sorted by days overdue descending.</summary>
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.SuperAdmin)]
        [HttpGet]
        public async Task<IActionResult> GetChaseList()
        {
            var today = DateTime.UtcNow.Date;
            var tenantId = _currentUser.TenantId ?? 0;
            var profile = await _context.TenantProfiles.AsNoTracking().FirstOrDefaultAsync(tp => tp.TenantId == tenantId);
            var settings = await _context.CompanySettings.AsNoTracking().FirstOrDefaultAsync();
            var payBaseUrl = !string.IsNullOrWhiteSpace(profile?.SumUpPaymentUrl) ? profile.SumUpPaymentUrl : settings?.SumUpPaymentUrl;

            var invoices = await _context.Invoices
                .Include(i => i.Customer)
                .Where(i => !i.IsDeleted
                    && (i.Status == InvoiceStatus.Issued || i.Status == InvoiceStatus.Overdue)
                    && i.DueDate < DateTime.UtcNow)
                .OrderByDescending(i => i.DueDate)
                .ToListAsync();

            var items = invoices.Select(inv =>
            {
                var daysOverdue = (today - inv.DueDate.Date).Days;
                var balance = inv.TotalAmount - inv.AmountPaid;
                var payLink = BuildSumUpLink(payBaseUrl, inv.InvoiceNumber, balance);

                return new ChaseListItemDto
                {
                    InvoiceId = inv.Id,
                    InvoiceNumber = inv.InvoiceNumber,
                    CustomerId = inv.CustomerId,
                    CustomerName = inv.Customer?.CompanyName ?? inv.Customer?.Name ?? "Unknown",
                    CustomerPhone = inv.Customer?.Phone ?? "",
                    CustomerAddress = inv.Customer?.Address ?? "",
                    TotalAmount = inv.TotalAmount,
                    AmountPaid = inv.AmountPaid,
                    BalanceDue = balance,
                    DueDate = inv.DueDate,
                    DaysOverdue = daysOverdue,
                    Status = inv.Status.ToString(),
                    SumUpPaymentLink = payLink
                };
            }).ToList();

            return Ok(items);
        }

        /// <summary>
        /// Email the chase list to Mark's phone (ChaseListEmail in CompanySettings).
        /// Does NOT contact customers — only emails the list to Mark so he can text them himself.
        /// </summary>
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.SuperAdmin)]
        [HttpPost("email")]
        public async Task<IActionResult> EmailChaseList()
        {
            var tenantId = _currentUser.TenantId ?? 0;
            var profile = await _context.TenantProfiles.AsNoTracking().FirstOrDefaultAsync(tp => tp.TenantId == tenantId);
            var settings = await _context.CompanySettings.AsNoTracking().FirstOrDefaultAsync();
            var chaseEmail = !string.IsNullOrWhiteSpace(profile?.ChaseListEmail)
                ? profile.ChaseListEmail
                : (!string.IsNullOrWhiteSpace(profile?.CompanyEmail) ? profile.CompanyEmail : settings?.ChaseListEmail);
            var companyName = !string.IsNullOrWhiteSpace(profile?.CompanyName) ? profile.CompanyName : (settings?.CompanyName ?? "FieldZenPro");
            var payBaseUrl = !string.IsNullOrWhiteSpace(profile?.SumUpPaymentUrl) ? profile.SumUpPaymentUrl : settings?.SumUpPaymentUrl;

            if (string.IsNullOrWhiteSpace(chaseEmail))
                return BadRequest(new { Error = "Chase List email address is not configured. Set it in Company Setup or via Muse AI." });

            var today = DateTime.UtcNow.Date;
            var invoices = await _context.Invoices
                .Include(i => i.Customer)
                .Where(i => !i.IsDeleted
                    && (i.Status == InvoiceStatus.Issued || i.Status == InvoiceStatus.Overdue)
                    && i.DueDate < DateTime.UtcNow)
                .OrderByDescending(i => i.DueDate)
                .ToListAsync();

            if (!invoices.Any())
                return Ok(new { Message = "No overdue invoices. Nothing to send." });

            // Build plain-text / HTML email body — easy to read on a phone
            var sb = new StringBuilder();
            sb.AppendLine($"<h2>Unpaid Invoice Chase List — {today:MMMM d, yyyy}</h2>");
            sb.AppendLine($"<p>{invoices.Count} overdue invoice(s). Call or text customers to follow up.</p>");
            sb.AppendLine("<table border='1' cellpadding='6' cellspacing='0' style='border-collapse:collapse;font-family:Arial;font-size:14px;'>");
            sb.AppendLine("<tr style='background:#2f6b33;color:white;'><th>Customer</th><th>Phone</th><th>Invoice</th><th>Balance</th><th>Days Overdue</th><th>Payment Link</th></tr>");

            foreach (var inv in invoices)
            {
                var daysOverdue = (today - inv.DueDate.Date).Days;
                var balance = inv.TotalAmount - inv.AmountPaid;
                var payLink = BuildSumUpLink(payBaseUrl, inv.InvoiceNumber, balance);
                var customerName = inv.Customer?.CompanyName ?? inv.Customer?.Name ?? "Unknown";
                var phone = inv.Customer?.Phone ?? "(no phone)";
                var rowColor = daysOverdue > 60 ? "#ffe1e1" : daysOverdue > 30 ? "#fff3cd" : "white";

                sb.AppendLine($"<tr style='background:{rowColor};'>");
                sb.AppendLine($"<td><strong>{System.Net.WebUtility.HtmlEncode(customerName)}</strong><br/><small>{System.Net.WebUtility.HtmlEncode(inv.Customer?.Address ?? "")}</small></td>");
                sb.AppendLine($"<td>{System.Net.WebUtility.HtmlEncode(phone)}</td>");
                sb.AppendLine($"<td>{System.Net.WebUtility.HtmlEncode(inv.InvoiceNumber)}</td>");
                sb.AppendLine($"<td><strong>${balance:F2}</strong></td>");
                sb.AppendLine($"<td style='color:{(daysOverdue > 30 ? "red" : "black")};'><strong>{daysOverdue}</strong></td>");
                sb.AppendLine(string.IsNullOrEmpty(payLink)
                    ? "<td>(no link configured)</td>"
                    : $"<td><a href='{payLink}'>Payment Link</a></td>");
                sb.AppendLine("</tr>");
            }

            sb.AppendLine("</table>");
            sb.AppendLine($"<p style='color:gray;font-size:12px;'>Sent from FieldZenPro — {System.Net.WebUtility.HtmlEncode(companyName)}</p>");

            await _emailService.SendEmailAsync(
                chaseEmail,
                $"Chase List — {today:MMM d yyyy} — {invoices.Count} unpaid invoice(s)",
                sb.ToString(),
                isHtml: true
            );

            return Ok(new { Message = $"Chase list emailed to {chaseEmail}." });
        }

        private static string? BuildSumUpLink(string? baseUrl, string invoiceNumber, decimal amount)
        {
            if (string.IsNullOrWhiteSpace(baseUrl)) return null;
            // Simple query-string approach; adjust to match Mark's actual SumUp link format
            var url = baseUrl.TrimEnd('/');
            return $"{url}?ref={Uri.EscapeDataString(invoiceNumber)}&amount={amount:F2}";
        }
    }
}
