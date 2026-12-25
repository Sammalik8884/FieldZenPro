using Microsoft.EntityFrameworkCore;
using MytechERP.Application.DTOs.Finance;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities.Finance;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Threading.Tasks;

namespace MyTechERP.Infrastructure.Services
{
    public class PaymentTransactionService : IPaymentTransactionService
    {
        private readonly ApplicationDbContext _context;
        private readonly IPaymentGatewayService _gateway;
        private readonly IQuickBooksSyncService _quickBooksSync;

        public PaymentTransactionService(
            ApplicationDbContext context,
            IPaymentGatewayService gateway,
            IQuickBooksSyncService quickBooksSync)
        {
            _context = context;
            _gateway = gateway;
            _quickBooksSync = quickBooksSync;
        }

        public async Task<string> InitiatePaymentAsync(int invoiceId, decimal amount, string email, string paymentMethodPreference = "both")
        {
            var invoice = await _context.Invoices
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(i => i.Id == invoiceId && !i.IsDeleted);

            if (invoice != null && string.IsNullOrWhiteSpace(invoice.PublicPayToken))
            {
                invoice.PublicPayToken = Guid.NewGuid().ToString("N");
                await _context.SaveChangesAsync();
            }

            var transaction = new PaymentTransaction
            {
                InvoiceId = invoiceId,
                Amount = amount > 0 ? amount : (invoice?.TotalAmount ?? 0m),
                Provider = PaymentProvider.Stripe,
                Status = PaymentStatus.Pending,
                TenantId = invoice?.TenantId ?? 0,
                ReferenceNumber = $"PAY-{DateTime.UtcNow:yyyyMMdd}-{Random.Shared.Next(1000, 9999)}"
            };

            _context.PaymentTransactions.Add(transaction);
            await _context.SaveChangesAsync();

            var request = new PaymentRequestDto
            {
                InvoiceId = invoiceId,
                Amount = transaction.Amount,
                CustomerEmail = email,
                Description = invoice != null ? $"Invoice {invoice.InvoiceNumber}" : $"Payment for Invoice #{invoiceId}",
                PaymentMethodPreference = paymentMethodPreference,
                PublicPayToken = invoice?.PublicPayToken ?? string.Empty
            };

            var gatewayResponse = await _gateway.CreateCheckoutSessionAsync(request);

            if (!gatewayResponse.IsSuccess)
            {
                transaction.Status = PaymentStatus.Failed;
                transaction.ErrorMessage = gatewayResponse.ErrorMessage;
                await _context.SaveChangesAsync();
                throw new Exception("Payment Gateway Failed: " + gatewayResponse.ErrorMessage);
            }

            transaction.GatewayTransactionId = gatewayResponse.GatewayTransactionId;
            await _context.SaveChangesAsync();

            return gatewayResponse.CheckoutUrl ?? string.Empty;
        }

        public async Task MarkPaymentSuccessAsync(string gatewayTransactionId, string? paymentMethod = null)
        {
            var transaction = await _context.PaymentTransactions
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(t => t.GatewayTransactionId == gatewayTransactionId);

            if (transaction == null) return;

            transaction.Status = PaymentStatus.Completed;
            transaction.ProcessedAt = DateTime.UtcNow;

            var invoice = await _context.Invoices
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(i => i.Id == transaction.InvoiceId);

            if (invoice != null)
            {
                invoice.Status = InvoiceStatus.Paid;
                invoice.AmountPaid = transaction.Amount > 0 ? transaction.Amount : invoice.TotalAmount;
                invoice.PaymentMethod = !string.IsNullOrWhiteSpace(paymentMethod) ? paymentMethod : "CreditCard";
                invoice.PaymentReference = gatewayTransactionId;
            }

            await _context.SaveChangesAsync();

            if (invoice != null)
            {
                await _quickBooksSync.TryAutoSyncIfEnabledAsync(invoice.TenantId, "StripePaymentSucceeded");
            }
        }

        public async Task MarkPaymentFailedAsync(string gatewayTransactionId, string errorMessage)
        {
            var transaction = await _context.PaymentTransactions
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(t => t.GatewayTransactionId == gatewayTransactionId);

            if (transaction == null) return;

            transaction.Status = PaymentStatus.Failed;
            transaction.ErrorMessage = errorMessage;
            transaction.ProcessedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();
        }
    }
}
