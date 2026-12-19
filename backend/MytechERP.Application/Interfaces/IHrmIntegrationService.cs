using System.Threading.Tasks;
using MytechERP.Application.DTOs.Finance;
using MytechERP.domain.Entities.Finance;

namespace MytechERP.Application.Interfaces
{
    public interface IHrmIntegrationService
    {
        Task<HrmStatusDto> GetStatusAsync();
        Task<HrmStatusDto> ConnectAsync(HrmConnectRequestDto? dto = null);
        Task<HrmSyncWorkforceResultDto> SyncWorkforceAsync(HrmSyncWorkforceRequestDto dto);
        Task<int> PushFieldInputsAsync(int year, int month);
        Task<HrmPullResultDto> PullFinancesAsync();
        Task<HrmSsoLaunchResultDto> CreateSsoLaunchAsync();
        Task<HrmVoucherDto> DisburseVoucherAsync(int voucherId, HrmDisburseVoucherDto dto);
        Task<HrmWorkflowResultDto> RunCompleteWorkflowAsync(HrmRunWorkflowRequestDto dto);
        Task<HrmTenantConnection> VerifyInboundAsync(string? product, string? externalTenantId, string? hrmCompanyId, string? timestamp, string? signature, string body);
        Task<HrmIngestResultDto> IngestEventAsync(HrmInboundEventDto evt, string rawPayloadJson);
    }
}
