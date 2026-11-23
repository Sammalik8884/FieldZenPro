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
