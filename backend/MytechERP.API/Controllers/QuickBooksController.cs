using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using MytechERP.Application.Interfaces;
using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace MytechERP.API.Controllers
{
    public class RunQuickBooksSyncDto
    {
        public string? Direction { get; set; } = "TwoWay";
    }

    [Route("api/quickbooks")]
    [ApiController]
    [Authorize]
    public class QuickBooksController : ControllerBase
    {
        private readonly IQuickBooksSyncService _qbService;
        private readonly IConfiguration _config;

        public QuickBooksController(IQuickBooksSyncService qbService, IConfiguration config)
        {
            _qbService = qbService;
            _config = config;
        }

        [HttpGet("status")]
        public async Task<IActionResult> GetStatus()
        {
            return Ok(await _qbService.GetStatusAsync());
        }

        [HttpGet("oauth-url")]
        public IActionResult GetOAuthUrl()
        {
            var redirectUri = _config["QuickBooks:RedirectUri"]
                ?? $"{Request.Scheme}://{Request.Host}/api/quickbooks/callback";
            var (url, mode, message) = _qbService.GetOAuthAuthorizeUrl(redirectUri);
            return Ok(new { url, mode, message, redirectUri });
        }

        [AllowAnonymous]
        [HttpGet("callback")]
        public async Task<IActionResult> OAuthCallback(
            [FromQuery] string? code,
            [FromQuery] string? realmId,
            [FromQuery] string? state)
        {
            int tenantId = 0;
            if (!string.IsNullOrWhiteSpace(state))
            {
                var parts = state.Split(':');
                int.TryParse(parts[0], out tenantId);
            }

            var redirectUri = _config["QuickBooks:RedirectUri"]
                ?? $"{Request.Scheme}://{Request.Host}/api/quickbooks/callback";

            await _qbService.CompleteOAuthCallbackAsync(code ?? string.Empty, realmId ?? string.Empty, tenantId, redirectUri);

            var frontendBase = _config["FrontendBaseUrl"] ?? "https://fieldzenpro.com";
            return Redirect($"{frontendBase.TrimEnd('/')}/invoices?qb=connected");
        }

        [HttpPost("connect")]
        public async Task<IActionResult> Connect([FromBody] ConnectQuickBooksDto dto)
        {
            var status = await _qbService.ConnectAsync(dto ?? new ConnectQuickBooksDto());
            return Ok(status);
        }

        [HttpPut("settings")]
        public async Task<IActionResult> UpdateSettings([FromBody] UpdateQuickBooksSettingsDto dto)
        {
            var status = await _qbService.UpdateSettingsAsync(dto ?? new UpdateQuickBooksSettingsDto());
            return Ok(status);
        }

        [HttpPost("disconnect")]
        public async Task<IActionResult> Disconnect()
        {
            var status = await _qbService.DisconnectAsync();
            return Ok(status);
        }

        [HttpPost("sync")]
        public async Task<IActionResult> Sync([FromBody] RunQuickBooksSyncDto? dto)
        {
            var log = await _qbService.RunSyncAsync(dto?.Direction ?? "TwoWay", "Manual");
            var status = await _qbService.GetStatusAsync();
            return Ok(new { log, status });
        }

        [HttpPost("simulate-remote-event")]
        public async Task<IActionResult> SimulateRemoteEvent([FromBody] SimulateQuickBooksEventDto dto)
        {
            try
            {
                var log = await _qbService.SimulateRemoteEventAsync(dto ?? new SimulateQuickBooksEventDto());
                var status = await _qbService.GetStatusAsync();
                return Ok(new { log, status });
            }
            catch (Exception ex)
            {
                return BadRequest(new { error = ex.Message });
            }
        }

        [AllowAnonymous]
        [HttpPost("webhook")]
        public async Task<IActionResult> Webhook()
        {
            using var reader = new StreamReader(Request.Body, Encoding.UTF8);
            var payload = await reader.ReadToEndAsync();

            var verifierToken = _config["QuickBooks:WebhookVerifierToken"];
            if (!string.IsNullOrWhiteSpace(verifierToken) && !verifierToken.Contains("CONFIGURE", StringComparison.OrdinalIgnoreCase))
            {
                var signature = Request.Headers["intuit-signature"].ToString();
                using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(verifierToken));
                var computed = Convert.ToBase64String(hmac.ComputeHash(Encoding.UTF8.GetBytes(payload)));
                if (!string.Equals(signature, computed, StringComparison.Ordinal))
                {
                    return Unauthorized(new { error = "Invalid Intuit webhook signature." });
                }
            }

            if (!string.IsNullOrWhiteSpace(payload))
            {
                try
                {
                    using var doc = JsonDocument.Parse(payload);
                    if (doc.RootElement.TryGetProperty("eventNotifications", out var notifications) && notifications.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var item in notifications.EnumerateArray())
                        {
                            if (item.TryGetProperty("realmId", out var realmEl))
                            {
                                var realmId = realmEl.GetString();
                                if (!string.IsNullOrWhiteSpace(realmId))
                                {
                                    await _qbService.HandleWebhookRealmNotificationAsync(realmId);
                                }
                            }
                        }
                    }
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[QBO-WEBHOOK] Parse warning: {ex.Message}");
                }
            }

            return Ok(new { received = true });
        }
    }
}
