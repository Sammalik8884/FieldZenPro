using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Enums;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace MytechERP.API.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    [Authorize(Roles = Roles.Admin + "," + Roles.Manager)]
    public class MuseController : ControllerBase
    {
        private readonly IMuseService _muse;
        private readonly ApplicationDbContext _context;

        public MuseController(IMuseService muse, ApplicationDbContext context)
        {
            _muse = muse;
            _context = context;
        }

        // ── GET /api/muse/status ───────────────────────────────────────────
        [HttpGet("status")]
        public IActionResult GetStatus()
            => Ok(new { configured = _muse.IsConfigured });

        // ── POST /api/muse/chat ────────────────────────────────────────────
        [HttpPost("chat")]
        public async Task<IActionResult> Chat([FromBody] MuseChatRequest request)
        {
            if (string.IsNullOrWhiteSpace(request.Message))
                return BadRequest(new { Error = "Message is required." });

            var response = await _muse.ChatAsync(request.Message, request.Context);
            return Ok(new { response, success = true });
        }

        // ── POST /api/muse/identify-outliers ──────────────────────────────
        [HttpPost("identify-outliers")]
        public async Task<IActionResult> IdentifyOutliers([FromBody] List<RoutingJobDto> jobs)
        {
            if (jobs == null || !jobs.Any())
                return BadRequest(new { Error = "No jobs provided." });

            var result = await _muse.IdentifyOutliersAsync(jobs);
            return Ok(result);
        }

        // ── GET /api/muse/context ─────────────────────────────────────────
        // Builds a compact plain-text snapshot of live FieldZenPro data to
        // inject into every Muse chat message so Muse can answer data-aware questions.
        [HttpGet("context")]
        public async Task<IActionResult> GetContext()
        {
            var now = DateTime.UtcNow;
            var today = now.Date;
            var weekStart = today.AddDays(-(int)today.DayOfWeek + (int)DayOfWeek.Monday);
            var weekEnd = weekStart.AddDays(6);

            var doneStatuses = new[] {
                WorkOrderStatus.Completed, WorkOrderStatus.Approved,
                WorkOrderStatus.Cancelled, WorkOrderStatus.NoShow,
                WorkOrderStatus.CompletedAdditionalWork
            };

            // All open WOs with customer info
            var openWOs = await _context.WorkOrders
                .Where(w => !doneStatuses.Contains(w.Status))
                .Include(w => w.Customer)
                .OrderBy(w => w.ScheduledDate ?? DateTime.MaxValue)
                .Select(w => new {
                    w.Id,
                    w.Description,
                    w.Status,
                    w.ScheduledDate,
                    w.UpdatedAt,
                    CustomerName = w.Customer != null ? w.Customer.Name : "Unknown",
                    Address = w.Customer != null ? (w.Customer.Address ?? "") : "",
                    Phone = w.Customer != null ? (w.Customer.Phone ?? "") : "",
                    DaysOld = (int)(now - w.UpdatedAt).TotalDays
                })
                .ToListAsync();

            // This week's scheduled WOs
            var thisWeek = openWOs
                .Where(w => w.ScheduledDate.HasValue
                    && w.ScheduledDate.Value.Date >= weekStart
                    && w.ScheduledDate.Value.Date <= weekEnd)
                .ToList();

            // Today's WOs
            var todayWOs = openWOs
                .Where(w => w.ScheduledDate.HasValue && w.ScheduledDate.Value.Date == today)
                .ToList();

            // Parts-ready jobs
            var partsReady = openWOs
                .Where(w => w.Status == WorkOrderStatus.WaitingForParts)
                .ToList();

            // Completed this month
            var monthStart = new DateTime(now.Year, now.Month, 1);
            var completedThisMonth = await _context.WorkOrders
                .CountAsync(w => (w.Status == WorkOrderStatus.Completed || w.Status == WorkOrderStatus.Approved)
                    && w.UpdatedAt >= monthStart);

            // Build context string
            var sb = new System.Text.StringBuilder();
            sb.AppendLine($"=== FieldZenPro Live Data Snapshot — {now:MMM dd, yyyy HH:mm} UTC ===");
            sb.AppendLine();
            sb.AppendLine($"SUMMARY: {openWOs.Count} open work orders total | {completedThisMonth} completed this month | {partsReady.Count} parts-ready | {todayWOs.Count} scheduled today | {thisWeek.Count} scheduled this week");
            sb.AppendLine();

            if (todayWOs.Any())
            {
                sb.AppendLine($"TODAY'S JOBS ({todayWOs.Count}):");
                foreach (var w in todayWOs)
                    sb.AppendLine($"  WO-{w.Id:D4} | {w.CustomerName} | {w.Address} | {w.Description} | {w.Status} | {w.Phone}");
                sb.AppendLine();
            }

            if (thisWeek.Any())
            {
                sb.AppendLine($"THIS WEEK'S SCHEDULED JOBS ({thisWeek.Count}):");
                foreach (var w in thisWeek)
                    sb.AppendLine($"  WO-{w.Id:D4} | {w.ScheduledDate:ddd MMM dd} | {w.CustomerName} | {w.Address} | {w.Description} | {w.Status}");
                sb.AppendLine();
            }

            if (partsReady.Any())
            {
                sb.AppendLine($"PARTS-READY JOBS — Ready to Schedule ({partsReady.Count}):");
                foreach (var w in partsReady)
                    sb.AppendLine($"  WO-{w.Id:D4} | {w.CustomerName} | {w.Address} | {w.Description} | {w.DaysOld} days old");
                sb.AppendLine();
            }

            // Oldest open jobs (top 10)
            var oldest = openWOs.OrderByDescending(w => w.DaysOld).Take(10).ToList();
            if (oldest.Any())
            {
                sb.AppendLine("OLDEST OPEN JOBS (Top 10 by age):");
                foreach (var w in oldest)
                    sb.AppendLine($"  WO-{w.Id:D4} | {w.CustomerName} | {w.Description} | {w.Status} | {w.DaysOld} days old | Scheduled: {(w.ScheduledDate.HasValue ? w.ScheduledDate.Value.ToString("MMM dd") : "not scheduled")}");
                sb.AppendLine();
            }

            // All open WOs (capped at 100 to avoid token overflow)
            var allOpen = openWOs.Take(100).ToList();
            sb.AppendLine($"ALL OPEN WORK ORDERS ({Math.Min(openWOs.Count, 100)} shown):");
            foreach (var w in allOpen)
                sb.AppendLine($"  WO-{w.Id:D4} | {w.CustomerName} | {w.Address} | {w.Phone} | {w.Description} | {w.Status} | Scheduled: {(w.ScheduledDate.HasValue ? w.ScheduledDate.Value.ToString("MMM dd") : "none")} | {w.DaysOld}d old");
            sb.AppendLine();

            // ── HISTORICAL DATA ───────────────────────────────────────────────
            var ninetyDaysAgo = now.AddDays(-90);
            var sixMonthsAgo = now.AddDays(-180);

            // Completed WOs in last 90 days
            var recentCompleted = await _context.WorkOrders
                .Where(w => (w.Status == WorkOrderStatus.Completed || w.Status == WorkOrderStatus.Approved)
                    && w.UpdatedAt >= ninetyDaysAgo)
                .Include(w => w.Customer)
                .OrderByDescending(w => w.UpdatedAt)
                .Select(w => new {
                    w.Id,
                    w.Description,
                    w.Status,
                    w.UpdatedAt,
                    CustomerName = w.Customer != null ? w.Customer.Name : "Unknown",
                    Address = w.Customer != null ? (w.Customer.Address ?? "") : "",
                })
                .Take(100)
                .ToListAsync();

            if (recentCompleted.Any())
            {
                sb.AppendLine($"COMPLETED JOBS — Last 90 Days ({recentCompleted.Count} shown):");
                foreach (var w in recentCompleted)
                    sb.AppendLine($"  WO-{w.Id:D4} | {w.UpdatedAt:MMM dd yyyy} | {w.CustomerName} | {w.Address} | {w.Description} | {w.Status}");
                sb.AppendLine();
            }

            // Monthly completion counts — last 6 months
            var monthlyGroups = recentCompleted
                .Concat(await _context.WorkOrders
                    .Where(w => (w.Status == WorkOrderStatus.Completed || w.Status == WorkOrderStatus.Approved)
                        && w.UpdatedAt >= sixMonthsAgo && w.UpdatedAt < ninetyDaysAgo)
                    .Select(w => new { w.Id, w.Description, w.Status, w.UpdatedAt, CustomerName = "", Address = "" })
                    .ToListAsync())
                .GroupBy(w => new { w.UpdatedAt.Year, w.UpdatedAt.Month })
                .Select(g => new { g.Key.Year, g.Key.Month, Count = g.Count() })
                .OrderByDescending(g => g.Year).ThenByDescending(g => g.Month)
                .Take(6)
                .ToList();

            if (monthlyGroups.Any())
            {
                sb.AppendLine("MONTHLY COMPLETION COUNTS (last 6 months):");
                foreach (var m in monthlyGroups)
                    sb.AppendLine($"  {new DateTime(m.Year, m.Month, 1):MMM yyyy}: {m.Count} jobs completed");
                sb.AppendLine();
            }

            // Top customers by total WO count (all time)
            var topCustomers = await _context.WorkOrders
                .Where(w => w.Customer != null)
                .Include(w => w.Customer)
                .GroupBy(w => new { w.CustomerId, w.Customer!.Name, w.Customer.Address })
                .Select(g => new {
                    CustomerName = g.Key.Name,
                    Address = g.Key.Address,
                    TotalJobs = g.Count(),
                    CompletedJobs = g.Count(w => w.Status == WorkOrderStatus.Completed || w.Status == WorkOrderStatus.Approved),
                    OpenJobs = g.Count(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Approved && w.Status != WorkOrderStatus.Cancelled)
                })
                .OrderByDescending(g => g.TotalJobs)
                .Take(20)
                .ToListAsync();

            if (topCustomers.Any())
            {
                sb.AppendLine("TOP CUSTOMERS BY JOB HISTORY (all time, top 20):");
                foreach (var c in topCustomers)
                    sb.AppendLine($"  {c.CustomerName} | {c.Address} | {c.TotalJobs} total jobs | {c.CompletedJobs} completed | {c.OpenJobs} open");
                sb.AppendLine();
            }

            // Revenue summary from invoices — last 6 months
            var invoiceData = await _context.Invoices
                .Where(i => i.IssueDate >= sixMonthsAgo && !i.IsDeleted)
                .GroupBy(i => new { i.IssueDate.Year, i.IssueDate.Month })
                .Select(g => new {
                    g.Key.Year, g.Key.Month,
                    TotalRevenue = g.Sum(i => i.TotalAmount),
                    TotalPaid = g.Sum(i => i.AmountPaid),
                    InvoiceCount = g.Count()
                })
                .OrderByDescending(g => g.Year).ThenByDescending(g => g.Month)
                .Take(6)
                .ToListAsync();

            if (invoiceData.Any())
            {
                sb.AppendLine("REVENUE SUMMARY — Last 6 Months (from invoices):");
                foreach (var inv in invoiceData)
                    sb.AppendLine($"  {new DateTime(inv.Year, inv.Month, 1):MMM yyyy}: ${inv.TotalRevenue:F2} invoiced | ${inv.TotalPaid:F2} paid | {inv.InvoiceCount} invoices");
                sb.AppendLine();
            }

            return Ok(new { context = sb.ToString() });
        }

        // ── GET /api/muse/routing-candidates ──────────────────────────────
        // Returns pending WOs sorted: parts-ready (WaitingForParts back to Assigned) first,
        // then all others oldest scheduled date first. Excludes Completed/Cancelled/NoShow.
        [HttpGet("routing-candidates")]
        public async Task<IActionResult> GetRoutingCandidates()
        {
            var excludedStatuses = new[]
            {
                WorkOrderStatus.Completed, WorkOrderStatus.Approved,
                WorkOrderStatus.Cancelled, WorkOrderStatus.NoShow,
                WorkOrderStatus.CompletedAdditionalWork
            };

            var now = DateTime.UtcNow;

            var candidates = await _context.WorkOrders
                .Where(w => !excludedStatuses.Contains(w.Status))
                .Include(w => w.Customer)
                .OrderBy(w => w.ScheduledDate == null ? 1 : 0)
                .ThenBy(w => w.ScheduledDate)
                .ThenBy(w => w.Id)
                .Select(w => new RoutingJobDto
                {
                    Id = w.Id,
                    WoNumber = w.Id.ToString("D4"),
                    CustomerName = w.Customer != null ? w.Customer.Name : "",
                    Address = w.Customer != null ? w.Customer.Address ?? "" : "",
                    Phone = w.Customer != null ? w.Customer.Phone ?? "" : "",
                    Description = w.Description,
                    DaysSinceCreated = (int)(now - w.UpdatedAt).TotalDays,
                    HasPartsReady = w.Status == WorkOrderStatus.WaitingForParts,
                    Status = w.Status.ToString(),
                    ScheduledDate = w.ScheduledDate
                })
                .ToListAsync();

            // Sort: WaitingForParts first (parts arrived, ready to reschedule), then oldest
            var sorted = candidates
                .OrderByDescending(j => j.HasPartsReady)
                .ThenBy(j => j.ScheduledDate ?? DateTime.MaxValue)
                .ThenBy(j => j.DaysSinceCreated)
                .ToList();

            return Ok(sorted);
        }
    }

    public class MuseChatRequest
    {
        public string Message { get; set; } = string.Empty;
        public string? Context { get; set; }
    }
}
