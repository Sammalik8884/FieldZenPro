using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using MytechERP.Application.Interfaces;
using System;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace MytechERP.API.Controllers
{
    public class SimulateInboundSmsDto
    {
        public int? CustomerId { get; set; }
        public string? FromNumber { get; set; }
        public string Body { get; set; } = "Yes, gate is unlocked — see your technician soon!";
    }

    [Route("api/sms")]
    [ApiController]
    [Authorize]
    public class SmsController : ControllerBase
    {
        private readonly ISmsService _smsService;
        private readonly ICurrentUserService _currentUser;

        public SmsController(ISmsService smsService, ICurrentUserService currentUser)
        {
            _smsService = smsService;
            _currentUser = currentUser;
        }

        [HttpGet("threads")]
        public async Task<IActionResult> GetThreads()
        {
            return Ok(await _smsService.GetThreadsAsync());
        }

        [HttpGet("messages")]
        public async Task<IActionResult> GetMessages([FromQuery] int? customerId, [FromQuery] string? phone)
        {
            return Ok(await _smsService.GetMessagesAsync(customerId, phone));
        }

        [HttpPost("send")]
        public async Task<IActionResult> Send([FromBody] SendSmsRequestDto dto)
        {
            try
            {
                var msg = await _smsService.SendSmsAsync(dto);
                return Ok(msg);
            }
            catch (Exception ex)
            {
                return BadRequest(new { error = ex.Message });
            }
        }

        [HttpPost("simulate-inbound")]
        public async Task<IActionResult> SimulateInbound([FromBody] SimulateInboundSmsDto dto)
        {
            var msg = await _smsService.ReceiveInboundSmsAsync(new InboundSmsWebhookDto
            {
                TenantId = _currentUser.TenantId ?? 0,
                CustomerId = dto?.CustomerId,
                FromNumber = dto?.FromNumber ?? string.Empty,
                ToNumber = "+1 (800) 555-0199",
                Body = string.IsNullOrWhiteSpace(dto?.Body)
                    ? "Sounds great, the side gate is unlocked. Thank you!"
                    : dto.Body,
                Provider = "Simulated"
            });
            return Ok(msg);
        }

        [AllowAnonymous]
        [HttpPost("webhook/twilio")]
        public async Task<IActionResult> TwilioWebhook()
        {
            InboundSmsWebhookDto inbound;
            bool isForm = Request.HasFormContentType;

            if (isForm)
            {
                var form = await Request.ReadFormAsync();
                inbound = new InboundSmsWebhookDto
                {
                    FromNumber = form["From"].ToString(),
                    ToNumber = form["To"].ToString(),
                    Body = form["Body"].ToString(),
                    ProviderMessageSid = form["MessageSid"].ToString(),
                    Provider = "Twilio"
                };
                if (int.TryParse(Request.Query["tenantId"], out var qTid))
                {
                    inbound.TenantId = qTid;
                }
            }
            else
            {
                using var reader = new StreamReader(Request.Body, Encoding.UTF8);
                var raw = await reader.ReadToEndAsync();
                inbound = string.IsNullOrWhiteSpace(raw)
                    ? new InboundSmsWebhookDto()
                    : (JsonSerializer.Deserialize<InboundSmsWebhookDto>(raw, new JsonSerializerOptions { PropertyNameCaseInsensitive = true }) ?? new InboundSmsWebhookDto());
            }

            if (string.IsNullOrWhiteSpace(inbound.Body))
            {
                return isForm
                    ? Content("<Response></Response>", "application/xml")
                    : BadRequest(new { error = "Empty SMS body." });
            }

            var saved = await _smsService.ReceiveInboundSmsAsync(inbound);
            if (isForm)
            {
                return Content("<Response></Response>", "application/xml");
            }
            return Ok(saved);
        }
    }
}
