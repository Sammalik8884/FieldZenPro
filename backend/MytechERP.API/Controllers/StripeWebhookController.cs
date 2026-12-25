using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using MytechERP.Application.Interfaces;
using Stripe;
using Stripe.Checkout;
using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;

namespace MytechERP.API.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    [AllowAnonymous]
    public class StripeWebhookController : ControllerBase
    {
        private readonly IPaymentTransactionService _transactionService;
        private readonly ISubscriptionService _subscriptionService;
        private readonly IPaymentGatewayService _paymentGatewayService;
        private readonly ILogger<StripeWebhookController> _logger;
        private readonly string _webhookSecret;

        public StripeWebhookController(
            IPaymentTransactionService transactionService,
            ISubscriptionService subscriptionService,
            IPaymentGatewayService paymentGatewayService,
            ILogger<StripeWebhookController> logger,
            IConfiguration config)
        {
            _transactionService = transactionService;
            _subscriptionService = subscriptionService;
            _paymentGatewayService = paymentGatewayService;
            _logger = logger;
            _webhookSecret = config["Stripe:WebhookSecret"] ?? string.Empty;
        }

        [HttpPost]
        public async Task<IActionResult> HandleWebhook()
        {
            if (string.IsNullOrWhiteSpace(_webhookSecret))
                return BadRequest(new { error = "Stripe:WebhookSecret is not configured." });

            string json;
            using (var reader = new StreamReader(HttpContext.Request.Body))
            {
                json = await reader.ReadToEndAsync();
            }

            Event stripeEvent;
            try
            {
                var signatureHeader = Request.Headers["Stripe-Signature"].ToString();
                stripeEvent = _paymentGatewayService.ConstructStripeEvent(json, signatureHeader, _webhookSecret);
            }
            catch (StripeException ex)
            {
                _logger.LogWarning("Stripe webhook signature verification failed: {Message}", ex.Message);
                return BadRequest(new { error = "Webhook signature verification failed.", details = ex.Message });
            }

            _logger.LogInformation("Received Stripe event: {EventType} ({EventId})", stripeEvent.Type, stripeEvent.Id);

            try
            {
                switch (stripeEvent.Type)
                {
                    case "checkout.session.completed":
                        await HandleCheckoutSessionCompleted(stripeEvent, isAsyncSettlement: false);
                        break;

                    case "checkout.session.async_payment_succeeded":
                        // Fired when US Bank Account (ACH) debit clears asynchronously
                        await HandleCheckoutSessionCompleted(stripeEvent, isAsyncSettlement: true);
                        break;

                    case "checkout.session.async_payment_failed":
                        await HandleCheckoutSessionPaymentFailed(stripeEvent);
                        break;

                    case "invoice.payment_failed":
                        await HandleInvoicePaymentFailed(stripeEvent);
                        break;

                    case "customer.subscription.deleted":
                        await HandleSubscriptionDeleted(stripeEvent);
                        break;
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error handling Stripe event {EventType}", stripeEvent.Type);
                return StatusCode(500, new { error = "Internal error processing webhook.", details = ex.Message });
            }

            return Ok();
        }

        private async Task HandleCheckoutSessionCompleted(Event stripeEvent, bool isAsyncSettlement)
        {
            var session = stripeEvent.Data.Object as Session;
            if (session == null) return;

            if (session.Mode == "subscription")
            {
                if (!session.Metadata.TryGetValue("tenantId", out var tenantIdStr)
                    || !int.TryParse(tenantIdStr, out var tenantId))
                {
                    return;
                }

                var subscriptionService = new Stripe.SubscriptionService();
                var subscription = await subscriptionService.GetAsync(session.SubscriptionId);

                var stripePriceId = subscription.Items.Data.FirstOrDefault()?.Price?.Id ?? string.Empty;
                var plan = await _subscriptionService.GetPlanByStripePriceIdAsync(stripePriceId);
                if (plan == null) return;

                var periodEnd = subscription.Items?.Data?.FirstOrDefault()?.CurrentPeriodEnd
                    ?? DateTime.UtcNow.AddMonths(1);

                await _subscriptionService.ActivateSubscriptionAsync(
                    tenantId,
                    session.CustomerId,
                    subscription.Id,
                    plan.Id,
                    periodEnd);
            }
            else if (session.Mode == "payment")
            {
                // For ACH bank transfers, checkout.session.completed may arrive with payment_status="unpaid" while bank settles;
                // only mark paid once payment_status == "paid" or on checkout.session.async_payment_succeeded.
                if (!isAsyncSettlement && !string.Equals(session.PaymentStatus, "paid", StringComparison.OrdinalIgnoreCase))
                {
                    _logger.LogInformation("ACH payment initiated for session {SessionId}; awaiting async settlement.", session.Id);
                    return;
                }

                string method = isAsyncSettlement ? "ACH" : "CreditCard";
                if (session.Metadata != null && session.Metadata.TryGetValue("paymentMethodPreference", out var pref) && pref == "ach")
                {
                    method = "ACH";
                }
                else if (session.PaymentMethodTypes != null && session.PaymentMethodTypes.Count == 1 && session.PaymentMethodTypes.Contains("us_bank_account"))
                {
                    method = "ACH";
                }

                await _transactionService.MarkPaymentSuccessAsync(session.Id, method);
            }
        }

        private async Task HandleCheckoutSessionPaymentFailed(Event stripeEvent)
        {
            var session = stripeEvent.Data.Object as Session;
            if (session == null) return;

            await _transactionService.MarkPaymentFailedAsync(session.Id, "ACH or asynchronous payment failed.");
        }

        private async Task HandleInvoicePaymentFailed(Event stripeEvent)
        {
            var invoice = stripeEvent.Data.Object as Stripe.Invoice;
            var subscriptionId = invoice?.Lines?.Data?.FirstOrDefault()?.SubscriptionId
                                 ?? invoice?.RawJObject?["subscription"]?.ToString();

            if (string.IsNullOrEmpty(subscriptionId)) return;
            await _subscriptionService.MarkPastDueAsync(subscriptionId);
        }

        private async Task HandleSubscriptionDeleted(Event stripeEvent)
        {
            var subscription = stripeEvent.Data.Object as Stripe.Subscription;
            if (subscription == null) return;
            await _subscriptionService.CancelSubscriptionAsync(subscription.Id);
        }
    }
}
