using Microsoft.Extensions.Configuration;
using MytechERP.Application.DTOs.Finance;
using MytechERP.Application.Interfaces;
using Stripe;
using Stripe.Checkout;
using System;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace MyTechERP.Infrastructure.Services
{
    public class StripePaymentService : IPaymentGatewayService
    {
        private readonly IConfiguration _config;

        public StripePaymentService(IConfiguration config)
        {
            _config = config;
            StripeConfiguration.ApiKey = _config["Stripe:SecretKey"];
        }

        public static bool HasLiveOrTestStripeKey(string? key)
        {
            return !string.IsNullOrWhiteSpace(key)
                && key.StartsWith("sk_", StringComparison.OrdinalIgnoreCase)
                && !key.Contains("...")
                && !key.Contains("CONFIGURE", StringComparison.OrdinalIgnoreCase)
                && key.Length >= 40;
        }

        // ─── One-off Invoice Payment (Native Card + US Bank Account ACH) ───────────

        public async Task<PaymentResponseDto> CreateCheckoutSessionAsync(PaymentRequestDto request)
        {
            var secretKey = _config["Stripe:SecretKey"];
            var pref = (request.PaymentMethodPreference ?? "both").Trim().ToLowerInvariant();
            var frontendBase = (_config["FrontendBaseUrl"] ?? "https://fieldzenpro.com").TrimEnd('/');

            if (!HasLiveOrTestStripeKey(secretKey))
            {
                // Out-of-the-box built-in Card & ACH checkout page so links work immediately without 400 errors
                var token = string.IsNullOrWhiteSpace(request.PublicPayToken) ? request.InvoiceId.ToString() : request.PublicPayToken;
                return new PaymentResponseDto
                {
                    IsSuccess = true,
                    GatewayTransactionId = $"FZP-PAY-{Guid.NewGuid():N}"[..24],
                    CheckoutUrl = $"/pay/{token}?method={Uri.EscapeDataString(pref)}"
                };
            }

            try
            {
                var methodTypes = pref switch
                {
                    "ach" => new List<string> { "us_bank_account" },
                    "card" => new List<string> { "card" },
                    _ => new List<string> { "card", "us_bank_account" }
                };

                var successUrl = !string.IsNullOrWhiteSpace(request.PublicPayToken)
                    ? $"{frontendBase}/pay/{request.PublicPayToken}?paid=1&session_id={{CHECKOUT_SESSION_ID}}"
                    : (_config["Stripe:SuccessUrl"] ?? $"{frontendBase}/invoices?paid=1");
                var cancelUrl = !string.IsNullOrWhiteSpace(request.PublicPayToken)
                    ? $"{frontendBase}/pay/{request.PublicPayToken}"
                    : (_config["Stripe:CancelUrl"] ?? $"{frontendBase}/invoices");

                var options = new SessionCreateOptions
                {
                    PaymentMethodTypes = methodTypes,
                    CustomerEmail = string.IsNullOrWhiteSpace(request.CustomerEmail) ? null : request.CustomerEmail,
                    LineItems = new List<SessionLineItemOptions>
                    {
                        new SessionLineItemOptions
                        {
                            PriceData = new SessionLineItemPriceDataOptions
                            {
                                UnitAmount = (long)Math.Round(request.Amount * 100m),
                                Currency = string.IsNullOrWhiteSpace(request.Currency) ? "usd" : request.Currency.ToLowerInvariant(),
                                ProductData = new SessionLineItemPriceDataProductDataOptions
                                {
                                    Name = string.IsNullOrWhiteSpace(request.Description) ? $"Invoice #{request.InvoiceId}" : request.Description,
                                },
                            },
                            Quantity = 1,
                        },
                    },
                    Mode = "payment",
                    ClientReferenceId = request.InvoiceId.ToString(),
                    Metadata = new Dictionary<string, string>
                    {
                        ["invoiceId"] = request.InvoiceId.ToString(),
                        ["paymentMethodPreference"] = pref
                    },
                    SuccessUrl = successUrl,
                    CancelUrl = cancelUrl,
                };

                if (methodTypes.Contains("us_bank_account"))
                {
                    options.PaymentMethodOptions = new SessionPaymentMethodOptionsOptions
                    {
                        UsBankAccount = new SessionPaymentMethodOptionsUsBankAccountOptions
                        {
                            FinancialConnections = new SessionPaymentMethodOptionsUsBankAccountFinancialConnectionsOptions
                            {
                                Permissions = new List<string> { "payment_method" }
                            }
                        }
                    };
                }

                var service = new SessionService();
                Session session = await service.CreateAsync(options);

                return new PaymentResponseDto
                {
                    IsSuccess = true,
                    GatewayTransactionId = session.Id,
                    CheckoutUrl = session.Url
                };
            }
            catch (Exception ex)
            {
                return new PaymentResponseDto { IsSuccess = false, ErrorMessage = ex.Message };
            }
        }

        // ─── Recurring Subscription Checkout ────────────────────────────────────────

        public async Task<PaymentResponseDto> CreateSubscriptionCheckoutAsync(
            int tenantId,
            string customerEmail,
            string stripePriceId)
        {
            try
            {
                var frontendBase = (_config["FrontendBaseUrl"] ?? "https://fieldzenpro.com").TrimEnd('/');
                var options = new SessionCreateOptions
                {
                    PaymentMethodTypes = new List<string> { "card", "us_bank_account" },
                    CustomerEmail = customerEmail,
                    LineItems = new List<SessionLineItemOptions>
                    {
                        new SessionLineItemOptions
                        {
                            Price = stripePriceId,
                            Quantity = 1,
                        },
                    },
                    Mode = "subscription",
                    ClientReferenceId = tenantId.ToString(),
                    Metadata = new Dictionary<string, string>
                    {
                        { "tenantId", tenantId.ToString() }
                    },
                    SuccessUrl = _config["Stripe:SubscriptionSuccessUrl"] ?? $"{frontendBase}/subscription?status=success&session_id={{CHECKOUT_SESSION_ID}}",
                    CancelUrl = _config["Stripe:SubscriptionCancelUrl"] ?? $"{frontendBase}/subscription?status=cancelled",
                };

                var service = new SessionService();
                Session session = await service.CreateAsync(options);

                return new PaymentResponseDto
                {
                    IsSuccess = true,
                    GatewayTransactionId = session.Id,
                    CheckoutUrl = session.Url
                };
            }
            catch (Exception ex)
            {
                return new PaymentResponseDto { IsSuccess = false, ErrorMessage = ex.Message };
            }
        }

        public Event ConstructStripeEvent(string payload, string signatureHeader, string webhookSecret)
        {
            return EventUtility.ConstructEvent(payload, signatureHeader, webhookSecret);
        }
    }
}
