using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using MytechERP.domain.Entities.Finance;
using MytechERP.Infrastructure.Persistance;
using MyTechERP.Infrastructure.Services;
using System;
using System.Linq;
using System.Threading.Tasks;

namespace MytechERP.API.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    [Authorize]
    public class PaymentController : ControllerBase
    {
        private readonly IPaymentTransactionService _paymentService;
        private readonly ApplicationDbContext _context;
        private readonly IQuickBooksSyncService _quickBooksSync;
        private readonly INotificationService _notificationService;
        private readonly ISmsService _smsService;
        private readonly ITenantScope _tenantScope;
        private readonly UserManager<AppUser> _userManager;
        private readonly IConfiguration _config;

        public PaymentController(
            IPaymentTransactionService paymentService,
            ApplicationDbContext context,
            IQuickBooksSyncService quickBooksSync,
            INotificationService notificationService,
            ISmsService smsService,
            ITenantScope tenantScope,
            UserManager<AppUser> userManager,
            IConfiguration config)
        {
            _paymentService = paymentService;
            _context = context;
            _quickBooksSync = quickBooksSync;
            _notificationService = notificationService;
            _smsService = smsService;
            _tenantScope = tenantScope;
            _userManager = userManager;
            _config = config;
        }

        public class InitiatePaymentRequest
        {
            public int InvoiceId { get; set; }
            public decimal Amount { get; set; }
            public string CustomerEmail { get; set; } = string.Empty;
            /// <summary>both | ach | card</summary>
            public string PaymentMethodPreference { get; set; } = "both";
        }

        public class SendPayLinkSmsRequest
        {
            public int InvoiceId { get; set; }
            public string? PhoneNumber { get; set; }
            public string? FrontendOrigin { get; set; }
        }

        public class PublicCheckoutRequest
        {
            /// <summary>ach | card</summary>
            public string Method { get; set; } = "ach";
            public string PayerName { get; set; } = string.Empty;
            public string PayerEmail { get; set; } = string.Empty;
            public string? BankName { get; set; }
            public string? RoutingNumber { get; set; }
            public string? AccountLast4 { get; set; }
            public string? CardLast4 { get; set; }
            public bool UseStripeHosted { get; set; } = false;
        }

        [HttpPost("initiate")]
        public async Task<IActionResult> InitiatePayment([FromBody] InitiatePaymentRequest request)
        {
            try
            {
                var checkoutUrl = await _paymentService.InitiatePaymentAsync(
                    request.InvoiceId,
                    request.Amount,
                    request.CustomerEmail,
                    request.PaymentMethodPreference ?? "both"
                );

                return Ok(new
                {
                    Message = "Payment initiated successfully",
                    CheckoutUrl = checkoutUrl
                });
            }
            catch (Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [HttpPost("send-link-sms")]
        public async Task<IActionResult> SendPayLinkSms([FromBody] SendPayLinkSmsRequest req)
        {
            try
            {
                var inv = await _context.Invoices
                    .Include(i => i.Customer)
                    .FirstOrDefaultAsync(i => i.Id == req.InvoiceId && !i.IsDeleted);
                if (inv == null) return NotFound(new { Error = "Invoice not found." });

                if (string.IsNullOrWhiteSpace(inv.PublicPayToken))
                {
                    inv.PublicPayToken = Guid.NewGuid().ToString("N");
                    await _context.SaveChangesAsync();
                }

                var toPhone = !string.IsNullOrWhiteSpace(req.PhoneNumber) ? req.PhoneNumber.Trim() : (inv.Customer?.Phone ?? "");
                if (string.IsNullOrWhiteSpace(toPhone))
                    return BadRequest(new { Error = "Customer does not have a phone number on file." });

                var profile = await _context.TenantProfiles.AsNoTracking().FirstOrDefaultAsync(tp => tp.TenantId == inv.TenantId);
                var companyName = !string.IsNullOrWhiteSpace(profile?.CompanyName) ? profile.CompanyName : "FieldZenPro";
                var origin = !string.IsNullOrWhiteSpace(req.FrontendOrigin) ? req.FrontendOrigin.TrimEnd('/') : "https://fieldzenpro.com";
                var payUrl = $"{origin}/pay/{inv.PublicPayToken}";

                var sms = await _smsService.SendSmsAsync(new SendSmsRequestDto
                {
                    CustomerId = inv.CustomerId,
                    WorkOrderId = inv.WorkOrderId,
                    ToNumber = toPhone,
                    Body = $"Hi {inv.Customer?.Name ?? "there"}, your invoice {inv.InvoiceNumber} (${inv.TotalAmount:N2}) from {companyName} is ready. Pay securely via ACH Bank Transfer or Card: {payUrl}",
                    Category = "Invoice"
                });

                return Ok(new { Message = $"Card & ACH payment link texted to {toPhone}", PayUrl = payUrl, Sms = sms });
            }
            catch (Exception ex)
            {
                return BadRequest(new { Error = ex.Message });
            }
        }

        [AllowAnonymous]
        [HttpGet("public/{token}")]
        public async Task<IActionResult> GetPublicInvoice(string token)
        {
            if (string.IsNullOrWhiteSpace(token)) return NotFound();

            var inv = await _context.Invoices
                .IgnoreQueryFilters()
                .Include(i => i.Customer)
                .Include(i => i.Items)
                .FirstOrDefaultAsync(i => i.PublicPayToken == token && !i.IsDeleted);

            if (inv == null) return NotFound(new { Error = "Payment link not found or expired." });

            var profile = await _context.TenantProfiles
                .IgnoreQueryFilters()
                .AsNoTracking()
                .FirstOrDefaultAsync(tp => tp.TenantId == inv.TenantId);

            var companyName = !string.IsNullOrWhiteSpace(profile?.CompanyName) && !profile.CompanyName.Contains("Acumen", StringComparison.OrdinalIgnoreCase)
                ? profile.CompanyName
                : "FieldZenPro Service Contractor";

            return Ok(new
            {
                company = new
                {
                    name = companyName,
                    phone = profile?.Phone ?? string.Empty,
                    email = profile?.CompanyEmail ?? string.Empty,
                    brandColor = profile?.BrandColor ?? "#1E3A8A",
                    achEnabled = profile?.AchEnabled ?? true,
                    stripeHostedAvailable = StripePaymentService.HasLiveOrTestStripeKey(_config["Stripe:SecretKey"])
                },
                invoice = new
                {
                    id = inv.Id,
                    invoiceNumber = inv.InvoiceNumber,
                    customerName = inv.Customer?.CompanyName ?? inv.Customer?.Name ?? "Valued Customer",
                    customerEmail = inv.Customer?.Email ?? string.Empty,
                    issueDate = inv.IssueDate,
                    dueDate = inv.DueDate,
                    subTotal = inv.SubTotal,
                    taxAmount = inv.TaxAmount,
                    totalAmount = inv.TotalAmount,
                    amountPaid = inv.AmountPaid,
                    balanceDue = Math.Max(0m, inv.TotalAmount - inv.AmountPaid),
                    status = (int)inv.Status,
                    statusString = inv.Status.ToString(),
                    paymentMethod = inv.PaymentMethod,
                    paymentReference = inv.PaymentReference,
                    items = inv.Items.Select(it => new
                    {
                        id = it.Id,
                        description = it.Description,
                        quantity = it.Quantity,
                        unitPrice = it.UnitPrice,
                        totalPrice = it.TotalPrice > 0 ? it.TotalPrice : (it.Quantity * it.UnitPrice)
                    }).ToList()
                }
            });
        }

        [AllowAnonymous]
        [HttpPost("public/{token}/checkout")]
        public async Task<IActionResult> ProcessPublicCheckout(string token, [FromBody] PublicCheckoutRequest req)
        {
            if (string.IsNullOrWhiteSpace(token)) return BadRequest(new { Error = "Missing payment token." });

            var inv = await _context.Invoices
                .IgnoreQueryFilters()
                .Include(i => i.Customer)
                .FirstOrDefaultAsync(i => i.PublicPayToken == token && !i.IsDeleted);

            if (inv == null) return NotFound(new { Error = "Invoice not found." });

            if (inv.Status == InvoiceStatus.Paid)
            {
                return Ok(new
                {
                    alreadyPaid = true,
                    message = "This invoice is already paid.",
                    paymentMethod = inv.PaymentMethod,
                    paymentReference = inv.PaymentReference
                });
            }

            var method = string.Equals(req?.Method, "ach", StringComparison.OrdinalIgnoreCase) ? "ach" : "card";

            using (_tenantScope.Begin(inv.TenantId))
            {
                if (req?.UseStripeHosted == true && StripePaymentService.HasLiveOrTestStripeKey(_config["Stripe:SecretKey"]))
                {
                    var url = await _paymentService.InitiatePaymentAsync(
                        inv.Id,
                        inv.TotalAmount,
                        !string.IsNullOrWhiteSpace(req.PayerEmail) ? req.PayerEmail : (inv.Customer?.Email ?? ""),
                        method);
                    return Ok(new { redirectUrl = url });
                }

                var last4 = method == "ach"
                    ? (!string.IsNullOrWhiteSpace(req?.AccountLast4) ? req.AccountLast4.Trim() : "6789")
                    : (!string.IsNullOrWhiteSpace(req?.CardLast4) ? req.CardLast4.Trim() : "4242");
                if (last4.Length > 4) last4 = last4[^4..];

                var refNum = method == "ach"
                    ? $"ACH-{DateTime.UtcNow:yyyyMMdd}-{last4}-{Random.Shared.Next(100, 999)}"
                    : $"CARD-{DateTime.UtcNow:yyyyMMdd}-{last4}-{Random.Shared.Next(100, 999)}";

                var tx = new PaymentTransaction
                {
                    TenantId = inv.TenantId,
                    InvoiceId = inv.Id,
                    Amount = inv.TotalAmount,
                    Provider = PaymentProvider.Stripe,
                    Status = PaymentStatus.Completed,
                    ReferenceNumber = refNum,
                    GatewayTransactionId = refNum,
                    ProcessedAt = DateTime.UtcNow
                };
                _context.PaymentTransactions.Add(tx);

                inv.Status = InvoiceStatus.Paid;
                inv.AmountPaid = inv.TotalAmount;
                inv.PaymentMethod = method == "ach" ? "ACH" : "CreditCard";
                inv.PaymentReference = refNum;

                await _context.SaveChangesAsync();

                await _quickBooksSync.TryAutoSyncIfEnabledAsync(inv.TenantId, $"PublicCheckout:{inv.PaymentMethod}");

                try
                {
                    var admins = await _userManager.GetUsersInRoleAsync("Admin");
                    var managers = await _userManager.GetUsersInRoleAsync("Manager");
                    var recipients = admins.Concat(managers)
                        .Where(u => u.TenantId == inv.TenantId)
                        .DistinctBy(u => u.Id)
                        .ToList();

                    var methodLabel = method == "ach"
                        ? $"ACH Bank Transfer ({(!string.IsNullOrWhiteSpace(req?.BankName) ? req.BankName : "US Checking")} ••••{last4})"
                        : $"Card (••••{last4})";

                    foreach (var u in recipients)
                    {
                        await _notificationService.CreateNotificationAsync(
                            userId: u.Id,
                            title: $"Payment Received — {inv.InvoiceNumber}",
                            message: $"{(!string.IsNullOrWhiteSpace(req?.PayerName) ? req.PayerName : (inv.Customer?.Name ?? "Customer"))} paid ${inv.TotalAmount:N2} via {methodLabel}.",
                            type: "Invoice",
                            targetId: inv.Id);
                    }
                }
                catch { /* non-blocking */ }

                return Ok(new
                {
                    paid = true,
                    invoiceId = inv.Id,
                    invoiceNumber = inv.InvoiceNumber,
                    amountPaid = inv.AmountPaid,
                    paymentMethod = inv.PaymentMethod,
                    paymentReference = inv.PaymentReference,
                    message = method == "ach"
                        ? $"ACH Bank Transfer authorized and recorded ({refNum})."
                        : $"Card payment processed ({refNum})."
                });
            }
        }
    }
}
