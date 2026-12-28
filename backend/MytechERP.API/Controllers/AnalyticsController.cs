using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities.System;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Text.Json;
using System.Threading.Tasks;

namespace MytechERP.API.Controllers
{
    public class EngagementEventDto
    {
        public string Source { get; set; } = string.Empty;
        public string FeatureKey { get; set; } = string.Empty;
        public string? FeatureLabel { get; set; }
        public int Clicks { get; set; }
        public int Seconds { get; set; }
    }

    public class EngagementTrackRequest
    {
        public string SessionId { get; set; } = string.Empty;
        public string? PagePath { get; set; }
        public string? CompanyHint { get; set; }
        public string? CompanyEmail { get; set; }
        public string? ContactPerson { get; set; }
        public string? Phone { get; set; }
        public string? LocationHint { get; set; }
        public string? TradePreset { get; set; }
        public string? TrafficChannel { get; set; }
        public string? TrafficDetail { get; set; }
        public string? ExitScreen { get; set; }
        public string? WorkspaceStatus { get; set; }
        public int UnsavedEdits { get; set; }
        public bool IsTabClosing { get; set; }
        public List<string>? JourneySteps { get; set; }
        public List<EngagementEventDto> Events { get; set; } = new();
    }

    [ApiController]
    public class AnalyticsController : ControllerBase
    {
        private static readonly string[] AllowedSources = { "pip_video", "landing_sandbox", "instant_trial" };
        private readonly ApplicationDbContext _context;
        private readonly ICurrentUserService _currentUser;

        public AnalyticsController(ApplicationDbContext context, ICurrentUserService currentUser)
        {
            _context = context;
            _currentUser = currentUser;
        }

        private static string Today() => DateTime.UtcNow.AddHours(-5).ToString("yyyy-MM-dd");

        private static string Clip(string? s, int max)
        {
            s = (s ?? string.Empty).Trim();
            return s.Length > max ? s.Substring(0, max) : s;
        }

        private static List<string> ParseJourney(string? json)
        {
            if (string.IsNullOrWhiteSpace(json)) return new List<string>();
            try
            {
                var list = JsonSerializer.Deserialize<List<string>>(json);
                return list ?? new List<string>();
            }
            catch
            {
                return new List<string>();
            }
        }

        private static string MergeJourney(string? existingJson, List<string>? incoming)
        {
            var merged = ParseJourney(existingJson);
            if (incoming != null)
            {
                foreach (var raw in incoming)
                {
                    var step = Clip(raw, 90);
                    if (string.IsNullOrWhiteSpace(step)) continue;
                    if (merged.Count == 0 || !string.Equals(merged[merged.Count - 1], step, StringComparison.OrdinalIgnoreCase))
                    {
                        merged.Add(step);
                    }
                }
            }
            if (merged.Count > 18)
            {
                // Keep first entry (landing/entry context) + most recent 17 steps
                var trimmed = new List<string> { merged[0] };
                trimmed.AddRange(merged.Skip(merged.Count - 17));
                merged = trimmed;
            }
            var serialized = JsonSerializer.Serialize(merged);
            return serialized.Length > 2000 ? Clip(serialized, 2000) : serialized;
        }

        [HttpPost("/api/analytics/track")]
        [AllowAnonymous]
        public async Task<IActionResult> Track([FromBody] EngagementTrackRequest req)
        {
            if (req == null || string.IsNullOrWhiteSpace(req.SessionId))
                return Ok(new { tracked = false });

            var date = Today();
            var sessionId = Clip(req.SessionId, 80);
            var events = (req.Events ?? new List<EngagementEventDto>())
                .Take(40)
                .Where(e => AllowedSources.Contains(e.Source) && !string.IsNullOrWhiteSpace(e.FeatureKey))
                .ToList();

            // Allow session state heartbeats / tab-close beacons for instant_trial even when Events is empty
            if (events.Count == 0 && (req.IsTabClosing || !string.IsNullOrWhiteSpace(req.ExitScreen) || !string.IsNullOrWhiteSpace(req.WorkspaceStatus)))
            {
                events.Add(new EngagementEventDto
                {
                    Source = "instant_trial",
                    FeatureKey = req.IsTabClosing ? "trial_tab_closed" : "trial_screen_view",
                    FeatureLabel = req.IsTabClosing ? "Closed browser tab" : (req.ExitScreen ?? "Instant Trial screen"),
                    Clicks = 0,
                    Seconds = 0
                });
            }

            if (events.Count == 0) return Ok(new { tracked = false });

            try
            {
                await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);
                var now = DateTime.UtcNow;

                foreach (var grp in events.GroupBy(e => e.Source))
                {
                    var source = grp.Key;
                    var sessRow = await _context.DailyEngagementSessions
                        .FirstOrDefaultAsync(s => s.EventDate == date && s.SessionId == sessionId && s.Source == source);
                    bool isNewSourceSession = sessRow == null;
                    if (sessRow == null)
                    {
                        sessRow = new DailyEngagementSession
                        {
                            EventDate = date,
                            SessionId = sessionId,
                            Source = source,
                            StartedAt = now,
                            WorkspaceStatus = "active"
                        };
                        _context.DailyEngagementSessions.Add(sessRow);
                    }

                    if (!string.IsNullOrWhiteSpace(req.PagePath)) sessRow.PagePath = Clip(req.PagePath, 200);
                    if (!string.IsNullOrWhiteSpace(req.ExitScreen)) sessRow.ExitScreen = Clip(req.ExitScreen, 200);
                    if (!string.IsNullOrWhiteSpace(req.CompanyHint) && !string.Equals(req.CompanyHint.Trim(), "Your Field Service Workspace", StringComparison.OrdinalIgnoreCase))
                        sessRow.CompanyHint = Clip(req.CompanyHint, 160);
                    if (!string.IsNullOrWhiteSpace(req.CompanyEmail)) sessRow.CompanyEmail = Clip(req.CompanyEmail, 200);
                    if (!string.IsNullOrWhiteSpace(req.ContactPerson)) sessRow.ContactPerson = Clip(req.ContactPerson, 160);
                    if (!string.IsNullOrWhiteSpace(req.Phone)) sessRow.Phone = Clip(req.Phone, 60);
                    if (!string.IsNullOrWhiteSpace(req.LocationHint)) sessRow.LocationHint = Clip(req.LocationHint, 120);
                    if (!string.IsNullOrWhiteSpace(req.TradePreset)) sessRow.TradePreset = Clip(req.TradePreset, 60);
                    if (!string.IsNullOrWhiteSpace(req.TrafficChannel) && (string.IsNullOrWhiteSpace(sessRow.TrafficChannel) || sessRow.TrafficChannel == "direct"))
                        sessRow.TrafficChannel = Clip(req.TrafficChannel, 40);
                    if (!string.IsNullOrWhiteSpace(req.TrafficDetail) && (string.IsNullOrWhiteSpace(sessRow.TrafficDetail) || sessRow.TrafficChannel == req.TrafficChannel))
                        sessRow.TrafficDetail = Clip(req.TrafficDetail, 240);

                    if (req.UnsavedEdits > sessRow.UnsavedEdits) sessRow.UnsavedEdits = Math.Clamp(req.UnsavedEdits, 0, 10000);
                    if (req.JourneySteps != null && req.JourneySteps.Count > 0)
                        sessRow.JourneyJson = MergeJourney(sessRow.JourneyJson, req.JourneySteps);

                    // Monotonic workspace status machine: never downgrade "saved"
                    var incomingStatus = Clip(req.WorkspaceStatus, 40).ToLowerInvariant();
                    if (sessRow.WorkspaceStatus == "saved" || incomingStatus == "saved")
                    {
                        sessRow.WorkspaceStatus = "saved";
                        sessRow.ClosedAt = null;
                    }
                    else if (incomingStatus == "otp_requested_unsaved" || sessRow.WorkspaceStatus == "otp_requested_unsaved")
                    {
                        sessRow.WorkspaceStatus = "otp_requested_unsaved";
                        if (req.IsTabClosing) sessRow.ClosedAt = now;
                    }
                    else if (req.IsTabClosing || incomingStatus == "tab_closed_unsaved")
                    {
                        sessRow.WorkspaceStatus = "tab_closed_unsaved";
                        sessRow.ClosedAt = now;
                    }
                    else
                    {
                        sessRow.WorkspaceStatus = "active";
                        sessRow.ClosedAt = null;
                    }

                    sessRow.UpdatedAt = now;

                    var countedThisSession = new HashSet<string>();
                    foreach (var ev in grp)
                    {
                        var clicks = Math.Clamp(ev.Clicks, 0, 100);
                        var secs = Math.Clamp(ev.Seconds, 0, 600);
                        var key = Clip(ev.FeatureKey, 80);

                        if (clicks > 0 || secs > 0)
                        {
                            var metric = await _context.DailyEngagementMetrics
                                .FirstOrDefaultAsync(m => m.EventDate == date && m.Source == source && m.FeatureKey == key);
                            bool isNewMetric = metric == null;
                            if (metric == null)
                            {
                                metric = new DailyEngagementMetric { EventDate = date, Source = source, FeatureKey = key };
                                _context.DailyEngagementMetrics.Add(metric);
                            }
                            if (!string.IsNullOrWhiteSpace(ev.FeatureLabel)) metric.FeatureLabel = Clip(ev.FeatureLabel, 160);
                            else if (string.IsNullOrEmpty(metric.FeatureLabel)) metric.FeatureLabel = key;
                            metric.ClickCount += clicks;
                            metric.DurationSeconds += secs;
                            if (isNewMetric) metric.UniqueSessions = 1;
                            else if (isNewSourceSession && !countedThisSession.Contains(key)) metric.UniqueSessions += 1;
                            countedThisSession.Add(key);
                            metric.UpdatedAt = now;
                        }

                        sessRow.TotalClicks += clicks;
                        sessRow.TotalSeconds += secs;
                        if (key != "trial_tab_closed" && (clicks > 0 || string.IsNullOrWhiteSpace(sessRow.LastFeature)))
                        {
                            sessRow.LastFeature = Clip(string.IsNullOrWhiteSpace(ev.FeatureLabel) ? key : ev.FeatureLabel, 160);
                        }
                    }
                    await _context.SaveChangesAsync();
                }
                return Ok(new { tracked = true, date });
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[ANALYTICS] track failed: {ex.Message}");
                return Ok(new { tracked = false });
            }
        }

        private bool IsSuperAdminUser()
        {
            if (User.IsInRole(Roles.SuperAdmin)) return true;
            if (User.HasClaim(c => c.Type == "ImpersonatedBySuperAdmin" && c.Value == "true")) return true;
            var email = User.FindFirstValue(ClaimTypes.Email) ?? "";
            if (string.Equals(email, "admin@mytecherp.com", StringComparison.OrdinalIgnoreCase)) return true;
            var tid = _currentUser.TenantId;
            return tid.HasValue && tid.Value == 0 && User.IsInRole(Roles.Admin);
        }

        private static string ComputeEffectiveStatus(DailyEngagementSession s, DateTime nowUtc)
        {
            var raw = (s.WorkspaceStatus ?? "").ToLowerInvariant();
            if (raw == "saved") return "saved";
            if (raw == "otp_requested_unsaved")
            {
                var activeRecently = !s.ClosedAt.HasValue && (nowUtc - s.UpdatedAt).TotalSeconds <= 95;
                return activeRecently ? "otp_in_progress" : "otp_dropped_off";
            }
            if (raw == "tab_closed_unsaved" || s.ClosedAt.HasValue) return "dropped_off";
            if ((nowUtc - s.UpdatedAt).TotalSeconds <= 95) return "active_now";
            return "dropped_off";
        }

        private static string NormalizeChannel(DailyEngagementSession s)
        {
            var ch = (s.TrafficChannel ?? "").ToLowerInvariant().Trim();
            if (ch == "cold_email" || ch == "paid_ads" || ch == "organic" || ch == "direct") return ch;
            if (!string.IsNullOrWhiteSpace(s.CompanyHint) || !string.IsNullOrWhiteSpace(s.CompanyEmail)) return "cold_email";
            return "direct";
        }

        [HttpGet("/api/super-admin/trial-tracker")]
        [Authorize]
        public async Task<IActionResult> GetTrialTracker([FromQuery] int days = 14)
        {
            if (!IsSuperAdminUser()) return Forbid();
            await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);
            days = Math.Clamp(days, 1, 90);
            var nowUtc = DateTime.UtcNow;
            var today = Today();
            var since = nowUtc.AddHours(-5).Date.AddDays(-(days - 1)).ToString("yyyy-MM-dd");

            var rawSessions = await _context.DailyEngagementSessions.AsNoTracking()
                .Where(s => s.Source == "instant_trial" && string.Compare(s.EventDate, since) >= 0)
                .OrderByDescending(s => s.UpdatedAt)
                .Take(300)
                .ToListAsync();

            var mapped = rawSessions.Select(s =>
            {
                var effectiveStatus = ComputeEffectiveStatus(s, nowUtc);
                var channel = NormalizeChannel(s);
                var hasCompanyOrEmail = !string.IsNullOrWhiteSpace(s.CompanyHint) || !string.IsNullOrWhiteSpace(s.CompanyEmail);
                var journey = ParseJourney(s.JourneyJson);
                var exitScreen = !string.IsNullOrWhiteSpace(s.ExitScreen)
                    ? s.ExitScreen
                    : (!string.IsNullOrWhiteSpace(s.PagePath) ? s.PagePath : "/dashboard");

                return new
                {
                    id = s.Id,
                    date = s.EventDate,
                    sessionId = s.SessionId.Length > 8 ? s.SessionId.Substring(0, 8) : s.SessionId,
                    fullSessionId = s.SessionId,
                    companyName = s.CompanyHint ?? "",
                    companyEmail = s.CompanyEmail ?? "",
                    contactPerson = s.ContactPerson ?? "",
                    phone = s.Phone ?? "",
                    locationHint = s.LocationHint ?? "",
                    tradePreset = s.TradePreset ?? "",
                    hasCompanyOrEmail,
                    trafficChannel = channel,
                    trafficDetail = string.IsNullOrWhiteSpace(s.TrafficDetail)
                        ? (channel == "cold_email" ? "Cold Email / Magic Link" : channel == "paid_ads" ? "Paid Ad Click" : channel == "organic" ? "Organic Search / Blog" : "Direct /try")
                        : s.TrafficDetail,
                    pagePath = s.PagePath ?? "",
                    exitScreen,
                    lastFeature = s.LastFeature ?? "",
                    effectiveStatus,
                    workspaceStatus = s.WorkspaceStatus ?? "active",
                    unsavedEdits = s.UnsavedEdits,
                    clicks = s.TotalClicks,
                    seconds = s.TotalSeconds,
                    journeySteps = journey,
                    startedAt = s.StartedAt,
                    closedAt = s.ClosedAt,
                    updatedAt = s.UpdatedAt
                };
            }).ToList();

            var summary = new
            {
                todayDate = today,
                totalSessions = mapped.Count,
                activeNow = mapped.Count(x => x.effectiveStatus == "active_now" || x.effectiveStatus == "otp_in_progress"),
                unsavedDropOffs = mapped.Count(x => x.effectiveStatus == "dropped_off" || x.effectiveStatus == "otp_dropped_off"),
                otpHotLeads = mapped.Count(x => x.effectiveStatus == "otp_dropped_off" || x.effectiveStatus == "otp_in_progress"),
                savedConversions = mapped.Count(x => x.effectiveStatus == "saved"),
                withCompanyOrEmail = mapped.Count(x => x.hasCompanyOrEmail),
                anonymousVisitors = mapped.Count(x => !x.hasCompanyOrEmail),
                byChannel = new
                {
                    coldEmail = mapped.Count(x => x.trafficChannel == "cold_email"),
                    paidAds = mapped.Count(x => x.trafficChannel == "paid_ads"),
                    organic = mapped.Count(x => x.trafficChannel == "organic"),
                    direct = mapped.Count(x => x.trafficChannel == "direct")
                }
            };

            return Ok(new { summary, sessions = mapped });
        }

        [HttpGet("/api/super-admin/engagement")]
        [Authorize]
        public async Task<IActionResult> GetEngagement([FromQuery] int days = 14, [FromQuery] string? date = null)
        {
            if (!IsSuperAdminUser()) return Forbid();
            await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);
            days = Math.Clamp(days, 1, 90);
            var nowUtc = DateTime.UtcNow;
            var today = Today();
            var since = nowUtc.AddHours(-5).Date.AddDays(-(days - 1)).ToString("yyyy-MM-dd");

            var metrics = await _context.DailyEngagementMetrics.AsNoTracking()
                .Where(m => string.Compare(m.EventDate, since) >= 0)
                .ToListAsync();

            var sessions = await _context.DailyEngagementSessions.AsNoTracking()
                .Where(s => string.Compare(s.EventDate, since) >= 0)
                .ToListAsync();

            object SourceSum(IEnumerable<DailyEngagementMetric> src, string source)
            {
                var rows = src.Where(m => m.Source == source).ToList();
                return new { clicks = rows.Sum(r => r.ClickCount), seconds = rows.Sum(r => r.DurationSeconds) };
            }

            var todayMetrics = metrics.Where(m => m.EventDate == today).ToList();
            var todaySessions = sessions.Where(s => s.EventDate == today).ToList();

            var todaySummary = new
            {
                pip = SourceSum(todayMetrics, "pip_video"),
                sandbox = SourceSum(todayMetrics, "landing_sandbox"),
                trial = SourceSum(todayMetrics, "instant_trial"),
                activeSessions = todaySessions.Select(s => s.SessionId).Distinct().Count()
            };

            var dailySeries = metrics.GroupBy(m => m.EventDate).OrderByDescending(g => g.Key).Select(g => new
            {
                date = g.Key,
                pip = SourceSum(g, "pip_video"),
                sandbox = SourceSum(g, "landing_sandbox"),
                trial = SourceSum(g, "instant_trial"),
                sessions = sessions.Where(s => s.EventDate == g.Key).Select(s => s.SessionId).Distinct().Count(),
                totalClicks = g.Sum(x => x.ClickCount),
                totalSeconds = g.Sum(x => x.DurationSeconds)
            }).ToList();

            var featureScope = string.IsNullOrWhiteSpace(date) ? metrics : metrics.Where(m => m.EventDate == date).ToList();
            var featureBreakdown = featureScope
                .GroupBy(m => new { m.Source, m.FeatureKey })
                .Select(g => new
                {
                    source = g.Key.Source,
                    featureKey = g.Key.FeatureKey,
                    label = g.OrderByDescending(x => x.UpdatedAt).First().FeatureLabel,
                    clicks = g.Sum(x => x.ClickCount),
                    totalSeconds = g.Sum(x => x.DurationSeconds),
                    sessions = g.Sum(x => x.UniqueSessions)
                })
                .OrderByDescending(x => x.clicks).ThenByDescending(x => x.totalSeconds)
                .Take(80).ToList();

            var recentSessions = sessions
                .Where(s => string.IsNullOrWhiteSpace(date) || s.EventDate == date)
                .OrderByDescending(s => s.UpdatedAt).Take(50)
                .Select(s => new
                {
                    date = s.EventDate,
                    sessionId = s.SessionId.Length > 8 ? s.SessionId.Substring(0, 8) : s.SessionId,
                    source = s.Source,
                    pagePath = s.PagePath,
                    exitScreen = s.ExitScreen,
                    companyHint = s.CompanyHint,
                    companyEmail = s.CompanyEmail,
                    trafficChannel = NormalizeChannel(s),
                    effectiveStatus = ComputeEffectiveStatus(s, nowUtc),
                    clicks = s.TotalClicks,
                    seconds = s.TotalSeconds,
                    lastFeature = s.LastFeature,
                    updatedAt = s.UpdatedAt
                }).ToList();

            return Ok(new { todayDate = today, todaySummary, dailySeries, featureBreakdown, recentSessions });
        }
    }
}
