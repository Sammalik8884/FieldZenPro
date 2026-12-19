using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using MytechERP.Application.DTOs.Finance;
using MytechERP.Application.Interfaces;

namespace MytechERP.API.Controllers
{
    [ApiController]
    [Authorize]
    [Route("api/hrm-integration")]
    public class HrmIntegrationController : ControllerBase
    {
        private const string AdminRoles = "Admin,Manager,SuperAdmin";
        private static readonly JsonSerializerOptions Json = new() { PropertyNameCaseInsensitive = true };

        private readonly IHrmIntegrationService _service;
        private readonly ITenantScope _tenantScope;

        public HrmIntegrationController(IHrmIntegrationService service, ITenantScope tenantScope)
        {
            _service = service;
            _tenantScope = tenantScope;
        }

        [HttpGet("status")]
        [Authorize(Roles = AdminRoles)]
        public Task<IActionResult> Status() => Run(async () => Ok(await _service.GetStatusAsync()));

        [HttpPost("connect")]
        [Authorize(Roles = AdminRoles)]
        public Task<IActionResult> Connect([FromBody] HrmConnectRequestDto? dto) => Run(async () => Ok(await _service.ConnectAsync(dto)));

        [HttpPost("sync-workforce")]
        [Authorize(Roles = AdminRoles)]
        public Task<IActionResult> SyncWorkforce([FromBody] HrmSyncWorkforceRequestDto? dto) =>
            Run(async () => Ok(await _service.SyncWorkforceAsync(dto ?? new HrmSyncWorkforceRequestDto())));

        public class FieldInputsRequest { public int Year { get; set; } public int Month { get; set; } }

        [HttpPost("push-field-inputs")]
        [Authorize(Roles = AdminRoles)]
        public Task<IActionResult> PushFieldInputs([FromBody] FieldInputsRequest? dto) =>
            Run(async () =>
            {
                var prev = DateTime.UtcNow.AddMonths(-1);
                var y = dto?.Year > 0 ? dto.Year : prev.Year;
                var m = dto?.Month > 0 ? dto.Month : prev.Month;
                return Ok(new { applied = await _service.PushFieldInputsAsync(y, m), year = y, month = m });
            });

        [HttpPost("pull-finances")]
        [Authorize(Roles = AdminRoles)]
        public Task<IActionResult> PullFinances() => Run(async () => Ok(await _service.PullFinancesAsync()));

        [HttpPost("sso-launch")]
        [Authorize(Roles = AdminRoles)]
        public Task<IActionResult> SsoLaunch() => Run(async () => Ok(await _service.CreateSsoLaunchAsync()));

        [HttpPost("vouchers/{id:int}/disburse")]
        [Authorize(Roles = AdminRoles)]
        public Task<IActionResult> Disburse(int id, [FromBody] HrmDisburseVoucherDto? dto) =>
            Run(async () => Ok(await _service.DisburseVoucherAsync(id, dto ?? new HrmDisburseVoucherDto())));

        [HttpPost("run-complete-workflow")]
        [Authorize(Roles = AdminRoles)]
        public Task<IActionResult> RunWorkflow([FromBody] HrmRunWorkflowRequestDto? dto) =>
            Run(async () => Ok(await _service.RunCompleteWorkflowAsync(dto ?? new HrmRunWorkflowRequestDto())));

        [AllowAnonymous]
        [HttpPost("inbound-webhook")]
        public async Task<IActionResult> InboundWebhook()
        {
            using var reader = new StreamReader(Request.Body, Encoding.UTF8, leaveOpen: true);
            var raw = await reader.ReadToEndAsync();
            try
            {
                var conn = await _service.VerifyInboundAsync(
                    Request.Headers["X-Hrm-Product"], Request.Headers["X-Hrm-External-TenantId"], Request.Headers["X-Hrm-CompanyId"],
                    Request.Headers["X-Hrm-Timestamp"], Request.Headers["X-Hrm-Signature"], raw);

                HrmInboundEventDto evt;
                try { evt = JsonSerializer.Deserialize<HrmInboundEventDto>(raw, Json) ?? throw new JsonException(); }
                catch (JsonException) { return BadRequest(new { error = "Malformed event payload." }); }
                if (evt.HrmCompanyId != conn.HrmCompanyId) return Unauthorized(new { error = "Company mismatch." });

                using var scope = _tenantScope.Begin(conn.TenantId);
                var result = await _service.IngestEventAsync(evt, raw);
                return Ok(new
                {
                    voucherNumber = result.VoucherNumber,
                    arfNumber = result.ArfNumber,
                    paymentStatus = result.PaymentStatus,
                    paymentReference = result.PaymentReference,
                    alreadyPosted = result.AlreadyPosted
                });
            }
            catch (UnauthorizedAccessException ex) { return Unauthorized(new { error = ex.Message }); }
            catch (InvalidOperationException ex) { return BadRequest(new { error = ex.Message }); }
        }

        private async Task<IActionResult> Run(Func<Task<IActionResult>> action)
        {
            try { return await action(); }
            catch (InvalidOperationException ex) { return BadRequest(new { error = ex.Message }); }
            catch (UnauthorizedAccessException ex) { return Unauthorized(new { error = ex.Message }); }
            catch (KeyNotFoundException ex) { return NotFound(new { error = ex.Message }); }
        }
    }
}
