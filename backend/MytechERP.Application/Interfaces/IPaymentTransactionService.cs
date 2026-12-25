using System.Threading.Tasks;

namespace MytechERP.Application.Interfaces
{
    public interface IPaymentTransactionService
    {
        Task<string> InitiatePaymentAsync(int invoiceId, decimal amount, string email, string paymentMethodPreference = "both");
        Task MarkPaymentSuccessAsync(string gatewayTransactionId, string? paymentMethod = null);
        Task MarkPaymentFailedAsync(string gatewayTransactionId, string errorMessage);
    }
}
