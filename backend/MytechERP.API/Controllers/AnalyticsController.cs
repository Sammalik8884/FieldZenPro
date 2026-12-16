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

        [HttpPost("/api/analytics/track")]
        [AllowAnonymous]
        public async Task<IActionResult> Track([FromBody] EngagementTrackRequest req)
        {
            if (req == null || string.IsNullOrWhiteSpace(req.SessionId) || req.Events == null || req.Events.Count == 0)
                return Ok(new { tracked = false });

            var date = Today();
            var sessionId = Clip(req.SessionId, 80);
            var events = req.Events.Take(40).Where(e => AllowedSources.Contains(e.Source) && !string.IsNullOrWhiteSpace(e.FeatureKey)).ToList();
            if (events.Count == 0) return Ok(new { tracked = false });

            try
            {
                await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);
                foreach (var grp in events.GroupBy(e => e.Source))
                {
                    var source = grp.Key;
                    var sessRow = await _context.DailyEngagementSessions
                        .FirstOrDefaultAsync(s => s.EventDate == date && s.SessionId == sessionId && s.Source == source);
                    bool isNewSourceSession = sessRow == null;
                    if (sessRow == null)
                    {
                        sessRow = new DailyEngagementSession { EventDate = date, SessionId = sessionId, Source = source };
                        _context.DailyEngagementSessions.Add(sessRow);
                    }
                    sessRow.PagePath = Clip(req.PagePath, 200);
                    if (!string.IsNullOrWhiteSpace(req.CompanyHint)) sessRow.CompanyHint = Clip(req.CompanyHint, 160);
                    sessRow.UpdatedAt = DateTime.UtcNow;

                    var countedThisSession = new HashSet<string>();
                    foreach (var ev in grp)
                    {
                        var clicks = Math.Clamp(ev.Clicks, 0, 100);
                        var secs = Math.Clamp(ev.Seconds, 0, 600);
                        var key = Clip(ev.FeatureKey, 80);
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
                        metric.UpdatedAt = DateTime.UtcNow;

                        sessRow.TotalClicks += clicks;
                        sessRow.TotalSeconds += secs;
                        sessRow.LastFeature = Clip(string.IsNullOrWhiteSpace(ev.FeatureLabel) ? key : ev.FeatureLabel, 160);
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

        [HttpGet("/api/super-admin/engagement")]
        [Authorize]
        public async Task<IActionResult> GetEngagement([FromQuery] int days = 14, [FromQuery] string? date = null)
        {
            if (!IsSuperAdminUser()) return Forbid();
            await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);
            days = Math.Clamp(days, 1, 90);
            var today = Today();
            var since = DateTime.UtcNow.AddHours(-5).Date.AddDays(-(days - 1)).ToString("yyyy-MM-dd");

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
                    companyHint = s.CompanyHint,
                    clicks = s.TotalClicks,
                    seconds = s.TotalSeconds,
                    lastFeature = s.LastFeature,
                    updatedAt = s.UpdatedAt
                }).ToList();

            return Ok(new { todayDate = today, todaySummary, dailySeries, featureBreakdown, recentSessions });
        }
    }
}
