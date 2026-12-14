using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using MytechERP.domain.Entities.CRM;
using MytechERP.domain.Entities.Finance;
using MytechERP.domain.Enums;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace MytechERP.API.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.SuperAdmin + "," + Roles.Technician)]
    public class MuseController : ControllerBase
    {
        private readonly IMuseService _muse;
        private readonly ApplicationDbContext _context;
        private readonly ICurrentUserService _currentUser;

        public MuseController(IMuseService muse, ApplicationDbContext context, ICurrentUserService currentUser)
        {
            _muse = muse;
            _context = context;
            _currentUser = currentUser;
        }

        // ── GET /api/muse/status ───────────────────────────────────────────
        [HttpGet("status")]
        public IActionResult GetStatus()
            => Ok(new { configured = true, llmConnected = _muse.IsConfigured, engine = _muse.IsConfigured ? "Muse LLM + Action Copilot" : "Built-in FieldZenPro Action Copilot" });

        // ── POST /api/muse/chat ────────────────────────────────────────────
        [HttpPost("chat")]
        public async Task<IActionResult> Chat([FromBody] MuseChatRequest request)
        {
            if (string.IsNullOrWhiteSpace(request.Message))
                return BadRequest(new { Error = "Message is required." });

            // Always run through the intelligent command/query analyzer first so works even without Azure LLM key
            var cmdResult = await AnalyzeAndOptionallyExecuteAsync(request.Message, request.Context, autoExecute: false);
            return Ok(new
            {
                response = cmdResult.Reply,
                proposedActions = cmdResult.ProposedActions,
                success = true
            });
        }

        // ── POST /api/muse/command ─────────────────────────────────────────
        [HttpPost("command")]
        public async Task<IActionResult> Command([FromBody] MuseCommandRequest request)
        {
            if (string.IsNullOrWhiteSpace(request.Message))
                return BadRequest(new { error = "Command message is required." });

            var res = await AnalyzeAndOptionallyExecuteAsync(request.Message, request.Context, request.AutoExecute);
            return Ok(res);
        }

        // ── POST /api/muse/execute-action ──────────────────────────────────
        [HttpPost("execute-action")]
        public async Task<IActionResult> ExecuteAction([FromBody] MuseActionDto action)
        {
            if (action == null || string.IsNullOrWhiteSpace(action.ActionType))
                return BadRequest(new { error = "ActionType is required." });

            var tenantId = _currentUser.TenantId ?? 0;
            var type = action.ActionType.Trim().ToLowerInvariant();

            if (type == "assign_tech")
            {
                var wo = await _context.WorkOrders.FirstOrDefaultAsync(w => w.Id == action.WorkOrderId);
                if (wo == null) return NotFound(new { error = $"Work order WO-{action.WorkOrderId:D4} not found." });

                wo.TechnicianId = action.TechnicianId;
                if (wo.Status == WorkOrderStatus.Created || wo.Status == WorkOrderStatus.Unscheduled || wo.Status == WorkOrderStatus.NotDone)
                    wo.Status = WorkOrderStatus.Assigned;
                if (!string.IsNullOrWhiteSpace(action.TargetDate) && DateTime.TryParse(action.TargetDate, out var dt))
                    wo.ScheduledDate = dt;
                wo.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                return Ok(new { success = true, message = $"Assigned WO-{wo.Id:D4} to {action.TechnicianName ?? "technician"}." });
            }

            if (type == "batch_dispatch")
            {
                var ids = action.WorkOrderIds ?? new List<int>();
                var wos = await _context.WorkOrders.Where(w => ids.Contains(w.Id)).ToListAsync();
                DateTime? sched = (!string.IsNullOrWhiteSpace(action.TargetDate) && DateTime.TryParse(action.TargetDate, out var dt)) ? dt : DateTime.UtcNow.Date;
                foreach (var w in wos)
                {
                    if (!string.IsNullOrWhiteSpace(action.TechnicianId))
                        w.TechnicianId = action.TechnicianId;
                    if (w.Status == WorkOrderStatus.Created || w.Status == WorkOrderStatus.Unscheduled || w.Status == WorkOrderStatus.WaitingForParts || w.Status == WorkOrderStatus.NotDone)
                        w.Status = !string.IsNullOrWhiteSpace(w.TechnicianId) ? WorkOrderStatus.Assigned : WorkOrderStatus.Created;
                    w.ScheduledDate = sched;
                    w.UpdatedAt = DateTime.UtcNow;
                }
                await _context.SaveChangesAsync();
                return Ok(new { success = true, message = $"Scheduled & dispatched {wos.Count} work order(s) for {sched:MMM dd}." });
            }

            if (type == "schedule_wo")
            {
                var wo = await _context.WorkOrders.FirstOrDefaultAsync(w => w.Id == action.WorkOrderId);
                if (wo == null) return NotFound(new { error = $"Work order WO-{action.WorkOrderId:D4} not found." });

                if (!DateTime.TryParse(action.TargetDate, out var dt))
                    dt = DateTime.UtcNow.Date.AddDays(1);

                wo.ScheduledDate = dt;
                if (wo.Status == WorkOrderStatus.Unscheduled || wo.Status == WorkOrderStatus.WaitingForParts)
                    wo.Status = !string.IsNullOrWhiteSpace(wo.TechnicianId) ? WorkOrderStatus.Assigned : WorkOrderStatus.Created;
                if (!string.IsNullOrWhiteSpace(action.TechnicianId))
                {
                    wo.TechnicianId = action.TechnicianId;
                    wo.Status = WorkOrderStatus.Assigned;
                }
                wo.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                return Ok(new { success = true, message = $"Scheduled WO-{wo.Id:D4} for {dt:ddd, MMM dd}." });
            }

            if (type == "update_status")
            {
                var wo = await _context.WorkOrders.FirstOrDefaultAsync(w => w.Id == action.WorkOrderId);
                if (wo == null) return NotFound(new { error = $"Work order WO-{action.WorkOrderId:D4} not found." });

                if (!Enum.TryParse<WorkOrderStatus>(action.NewStatus ?? "InProgress", true, out var st))
                    st = WorkOrderStatus.InProgress;

                wo.Status = st;
                if (st == WorkOrderStatus.Completed) wo.CompletedDate = DateTime.UtcNow;
                wo.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                return Ok(new { success = true, message = $"Updated WO-{wo.Id:D4} status to {st}." });
            }

            if (type == "create_customer")
            {
                var name = string.IsNullOrWhiteSpace(action.CustomerName) ? "New Service Client" : action.CustomerName.Trim();
                var cust = new Customer
                {
                    TenantId = tenantId,
                    Name = name,
                    CompanyName = name,
                    Phone = action.CustomerPhone ?? "",
                    Address = action.CustomerAddress ?? "",
                    Email = action.CustomerEmail ?? "",
                    IsActive = true,
                    UpdatedAt = DateTime.UtcNow
                };
                _context.Customers.Add(cust);
                await _context.SaveChangesAsync();
                return Ok(new { success = true, entityId = cust.Id, message = $"Created customer '{cust.Name}'." });
            }

            if (type == "create_wo")
            {
                int custId = action.CustomerId ?? 0;
                if (custId <= 0)
                {
                    var cname = string.IsNullOrWhiteSpace(action.CustomerName) ? "Walk-In Service Client" : action.CustomerName.Trim();
                    var existing = await _context.Customers.FirstOrDefaultAsync(c => c.Name.ToLower() == cname.ToLower());
                    if (existing != null)
                    {
                        custId = existing.Id;
                    }
                    else
                    {
                        var newCust = new Customer
                        {
                            TenantId = tenantId,
                            Name = cname,
                            CompanyName = cname,
                            Phone = action.CustomerPhone ?? "",
                            Address = action.CustomerAddress ?? "",
                            IsActive = true,
                            UpdatedAt = DateTime.UtcNow
                        };
                        _context.Customers.Add(newCust);
                        await _context.SaveChangesAsync();
                        custId = newCust.Id;
                    }
                }

                DateTime? sched = (!string.IsNullOrWhiteSpace(action.TargetDate) && DateTime.TryParse(action.TargetDate, out var dt))
                    ? dt
                    : DateTime.UtcNow.Date;

                var desc = string.IsNullOrWhiteSpace(action.Description) ? "Field Service Inspection & Repair" : action.Description.Trim();
                if (desc.Length > 195) desc = desc.Substring(0, 195);

                var wo = new WorkOrder
                {
                    TenantId = tenantId,
                    CustomerId = custId,
                    Description = desc,
                    TechnicianId = string.IsNullOrWhiteSpace(action.TechnicianId) ? null : action.TechnicianId,
                    Status = !string.IsNullOrWhiteSpace(action.TechnicianId) ? WorkOrderStatus.Assigned : WorkOrderStatus.Created,
                    ScheduledDate = sched,
                    CreatedAt = DateTime.UtcNow,
                    UpdatedAt = DateTime.UtcNow
                };
                _context.WorkOrders.Add(wo);
                await _context.SaveChangesAsync();
                return Ok(new { success = true, entityId = wo.Id, message = $"Created work order WO-{wo.Id:D4} ({wo.Description})." });
            }

            return BadRequest(new { error = $"Unsupported action type '{action.ActionType}'." });
        }

        private DateTime ParseNaturalDate(string text)
        {
            var lower = text.ToLowerInvariant();
            var today = DateTime.UtcNow.Date;
            if (lower.Contains("tomorrow")) return today.AddDays(1);
            if (lower.Contains("next week")) return today.AddDays(7);

            foreach (DayOfWeek dow in Enum.GetValues(typeof(DayOfWeek)))
            {
                if (lower.Contains(dow.ToString().ToLowerInvariant()))
                {
                    int diff = ((int)dow - (int)today.DayOfWeek + 7) % 7;
                    if (diff == 0) diff = 7;
                    return today.AddDays(diff);
                }
            }

            var isoMatch = Regex.Match(text, @"\b(\d{4}-\d{2}-\d{2})\b");
            if (isoMatch.Success && DateTime.TryParse(isoMatch.Groups[1].Value, out var isoDt))
                return isoDt.Date;

            return today;
        }

        private async Task<MuseCommandResponse> AnalyzeAndOptionallyExecuteAsync(string message, string? contextText, bool autoExecute)
        {
            var tenantId = _currentUser.TenantId ?? 0;
            var text = message.Trim();
            var lower = text.ToLowerInvariant();
            var actions = new List<MuseActionDto>();
            var executed = new List<string>();

            var tenantUsers = await _context.Users
                .AsNoTracking()
                .Where(u => u.TenantId == tenantId && u.IsActive)
                .Select(u => new { u.Id, Name = u.FullName ?? u.Email ?? "Technician" })
                .ToListAsync();

            var openWos = await _context.WorkOrders
                .Include(w => w.Customer)
                .Where(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Cancelled)
                .OrderByDescending(w => w.IsPriority)
                .ThenBy(w => w.ScheduledDate ?? DateTime.MaxValue)
                .Take(120)
                .ToListAsync();

            // Helper: match technician mentioned in message
            var matchedTech = tenantUsers.FirstOrDefault(u =>
            {
                var first = u.Name.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "";
                return (!string.IsNullOrWhiteSpace(u.Name) && lower.Contains(u.Name.ToLowerInvariant()))
                    || (first.Length >= 3 && Regex.IsMatch(lower, $@"\b{Regex.Escape(first.ToLowerInvariant())}\b"));
            });

            // Helper: match WO number (e.g. WO-0012, WO-12, #12)
            var woMatch = Regex.Match(text, @"(?:wo[-#\s]*|#)(\d{1,6})\b", RegexOptions.IgnoreCase);
            int? mentionedWoId = woMatch.Success && int.TryParse(woMatch.Groups[1].Value, out int parsedWo) ? parsedWo : null;

            var targetDate = ParseNaturalDate(text);

            // 1. Specific WO Assignment / Reschedule / Status Update
            if (mentionedWoId.HasValue)
            {
                var targetWo = await _context.WorkOrders.Include(w => w.Customer).FirstOrDefaultAsync(w => w.Id == mentionedWoId.Value);
                if (targetWo != null)
                {
                    if (lower.Contains("waiting") && lower.Contains("part"))
                    {
                        actions.Add(new MuseActionDto
                        {
                            ActionId = Guid.NewGuid().ToString("N"),
                            ActionType = "update_status",
                            Summary = $"Mark WO-{targetWo.Id:D4} ({targetWo.Customer?.Name}) as Waiting for Parts",
                            WorkOrderId = targetWo.Id,
                            NewStatus = "WaitingForParts"
                        });
                    }
                    else if (lower.Contains("complete") || lower.Contains("close") || lower.Contains("done"))
                    {
                        actions.Add(new MuseActionDto
                        {
                            ActionId = Guid.NewGuid().ToString("N"),
                            ActionType = "update_status",
                            Summary = $"Mark WO-{targetWo.Id:D4} ({targetWo.Customer?.Name}) as Completed",
                            WorkOrderId = targetWo.Id,
                            NewStatus = "Completed"
                        });
                    }
                    else if (matchedTech != null || lower.Contains("assign") || lower.Contains("dispatch"))
                    {
                        var techToUse = matchedTech ?? tenantUsers.FirstOrDefault();
                        if (techToUse != null)
                        {
                            actions.Add(new MuseActionDto
                            {
                                ActionId = Guid.NewGuid().ToString("N"),
                                ActionType = "assign_tech",
                                Summary = $"Assign WO-{targetWo.Id:D4} ({targetWo.Customer?.Name}) to {techToUse.Name} on {targetDate:ddd MMM dd}",
                                WorkOrderId = targetWo.Id,
                                TechnicianId = techToUse.Id,
                                TechnicianName = techToUse.Name,
                                TargetDate = targetDate.ToString("yyyy-MM-dd")
                            });
                        }
                    }
                    else if (lower.Contains("schedule") || lower.Contains("move") || lower.Contains("tomorrow") || lower.Contains("monday") || lower.Contains("tuesday") || lower.Contains("wednesday") || lower.Contains("thursday") || lower.Contains("friday"))
                    {
                        actions.Add(new MuseActionDto
                        {
                            ActionId = Guid.NewGuid().ToString("N"),
                            ActionType = "schedule_wo",
                            Summary = $"Schedule WO-{targetWo.Id:D4} ({targetWo.Customer?.Name}) for {targetDate:ddd MMM dd}",
                            WorkOrderId = targetWo.Id,
                            TechnicianId = matchedTech?.Id,
                            TechnicianName = matchedTech?.Name,
                            TargetDate = targetDate.ToString("yyyy-MM-dd")
                        });
                    }
                }
            }
            // 2. Batch Dispatch / Batch Schedule ("schedule parts-ready jobs", "assign unassigned/priority jobs to Mike")
            else if ((lower.Contains("parts-ready") || lower.Contains("parts ready") || lower.Contains("waiting for parts")) && (lower.Contains("schedule") || lower.Contains("dispatch") || lower.Contains("assign") || lower.Contains("move")))
            {
                var partsJobs = openWos.Where(w => w.Status == WorkOrderStatus.WaitingForParts).Take(15).ToList();
                if (partsJobs.Any())
                {
                    actions.Add(new MuseActionDto
                    {
                        ActionId = Guid.NewGuid().ToString("N"),
                        ActionType = "batch_dispatch",
                        Summary = $"Schedule {partsJobs.Count} parts-ready job(s) for {targetDate:ddd MMM dd}" + (matchedTech != null ? $" with {matchedTech.Name}" : ""),
                        WorkOrderIds = partsJobs.Select(w => w.Id).ToList(),
                        TechnicianId = matchedTech?.Id,
                        TechnicianName = matchedTech?.Name,
                        TargetDate = targetDate.ToString("yyyy-MM-dd")
                    });
                }
            }
            else if ((lower.Contains("unassigned") || lower.Contains("unscheduled") || lower.Contains("priority") || lower.Contains("morning")) && (lower.Contains("assign") || lower.Contains("dispatch") || lower.Contains("schedule")))
            {
                var candidates = openWos
                    .Where(w => string.IsNullOrEmpty(w.TechnicianId) || !w.ScheduledDate.HasValue || w.IsPriority || w.Status == WorkOrderStatus.NotDone)
                    .Take(10)
                    .ToList();
                var techToUse = matchedTech ?? tenantUsers.FirstOrDefault();
                if (candidates.Any())
                {
                    actions.Add(new MuseActionDto
                    {
                        ActionId = Guid.NewGuid().ToString("N"),
                        ActionType = "batch_dispatch",
                        Summary = $"Dispatch {candidates.Count} priority/unassigned job(s) for {targetDate:ddd MMM dd}" + (techToUse != null ? $" to {techToUse.Name}" : ""),
                        WorkOrderIds = candidates.Select(w => w.Id).ToList(),
                        TechnicianId = techToUse?.Id,
                        TechnicianName = techToUse?.Name,
                        TargetDate = targetDate.ToString("yyyy-MM-dd")
                    });
                }
            }
            // 3. Create Customer Command
            else if (Regex.IsMatch(lower, @"^(add|create|new)\s+customer\b"))
            {
                var phoneM = Regex.Match(text, @"(\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}");
                var addrM = Regex.Match(text, @"\baddress\s+(.+)$", RegexOptions.IgnoreCase);
                var cleanedName = Regex.Replace(text, @"^(add|create|new)\s+customer\s+", "", RegexOptions.IgnoreCase);
                if (phoneM.Success) cleanedName = cleanedName.Replace(phoneM.Value, "");
                if (addrM.Success) cleanedName = cleanedName.Replace(addrM.Value, "");
                cleanedName = Regex.Replace(cleanedName, @"\bphone\b", "", RegexOptions.IgnoreCase).Trim(' ', ',', ':', '-');

                actions.Add(new MuseActionDto
                {
                    ActionId = Guid.NewGuid().ToString("N"),
                    ActionType = "create_customer",
                    Summary = $"Create Customer '{cleanedName}'" + (phoneM.Success ? $" ({phoneM.Value})" : ""),
                    CustomerName = string.IsNullOrWhiteSpace(cleanedName) ? "New Service Customer" : cleanedName,
                    CustomerPhone = phoneM.Success ? phoneM.Value : "",
                    CustomerAddress = addrM.Success ? addrM.Groups[1].Value.Trim() : ""
                });
            }
            // 4. Create Work Order / Job Command
            else if (Regex.IsMatch(lower, @"\b(create|add|new|book)\s+(work\s*order|wo|job|service\s*call|dispatch|stop)\b"))
            {
                // Format support: "Create work order for Acme Corp: replace condenser fan"
                string custName = "Walk-In Service Client";
                string desc = text;

                var forMatch = Regex.Match(text, @"\bfor\s+([^:,-]+)(?:[:,-]\s*(.+))?$", RegexOptions.IgnoreCase);
                if (forMatch.Success)
                {
                    custName = forMatch.Groups[1].Value.Trim();
                    desc = forMatch.Groups[2].Success && !string.IsNullOrWhiteSpace(forMatch.Groups[2].Value)
                        ? forMatch.Groups[2].Value.Trim()
                        : $"Service call for {custName}";
                }
                else
                {
                    desc = Regex.Replace(text, @"^(please\s+)?(create|add|new|book)\s+(a\s+)?(work\s*order|wo|job|service\s*call|dispatch|stop)\s*[:,-]?\s*", "", RegexOptions.IgnoreCase).Trim();
                }

                var existingCust = await _context.Customers.AsNoTracking().FirstOrDefaultAsync(c => c.Name.ToLower().Contains(custName.ToLower()));
                actions.Add(new MuseActionDto
                {
                    ActionId = Guid.NewGuid().ToString("N"),
                    ActionType = "create_wo",
                    Summary = $"Create Job for {(existingCust?.Name ?? custName)}: \"{desc}\" on {targetDate:ddd MMM dd}" + (matchedTech != null ? $" ({matchedTech.Name})" : ""),
                    CustomerId = existingCust?.Id,
                    CustomerName = existingCust?.Name ?? custName,
                    Description = desc,
                    TechnicianId = matchedTech?.Id,
                    TechnicianName = matchedTech?.Name,
                    TargetDate = targetDate.ToString("yyyy-MM-dd")
                });
            }

            if (autoExecute && actions.Any())
            {
                foreach (var act in actions)
                {
                    var execRes = await ExecuteAction(act) as OkObjectResult;
                    if (execRes != null) executed.Add(act.Summary);
                }
            }

            // Build crisp, immediate natural-language response
            string reply;
            if (actions.Any())
            {
                reply = autoExecute
                    ? $"Done! Executed {executed.Count} action(s):\n• " + string.Join("\n• ", executed)
                    : $"I prepared the following dispatch action for you. Click **Confirm & Run** below to apply it immediately:\n• " + string.Join("\n• ", actions.Select(a => a.Summary));
            }
            else if (_muse.IsConfigured)
            {
                reply = await _muse.ChatAsync(message, contextText);
            }
            else
            {
                // Built-in data-aware operations intelligence when external LLM key is not yet set
                var today = DateTime.UtcNow.Date;
                if (lower.Contains("invoice") || lower.Contains("unpaid") || lower.Contains("overdue") || lower.Contains("chase") || lower.Contains("revenue"))
                {
                    var unpaid = await _context.Invoices
                        .Include(i => i.Customer)
                        .Where(i => !i.IsDeleted && i.Status != InvoiceStatus.Paid)
                        .OrderBy(i => i.DueDate)
                        .Take(8)
                        .ToListAsync();
                    var totalDue = unpaid.Sum(i => Math.Max(0, i.TotalAmount - i.AmountPaid));
                    reply = unpaid.Any()
                        ? $"You have **{unpaid.Count} open invoice(s)** totaling **${totalDue:N2}** outstanding:\n" +
                          string.Join("\n", unpaid.Select(i => $"• **{i.InvoiceNumber}** — {i.Customer?.Name ?? "Client"}: ${(i.TotalAmount - i.AmountPaid):N2} (Due {i.DueDate:MMM dd})"))
                        : "Great news — you have **0 unpaid invoices** right now!";
                }
                else if (lower.Contains("part"))
                {
                    var parts = openWos.Where(w => w.Status == WorkOrderStatus.WaitingForParts).ToList();
                    reply = parts.Any()
                        ? $"There are **{parts.Count} job(s) waiting for parts**:\n" +
                          string.Join("\n", parts.Take(8).Select(w => $"• **WO-{w.Id:D4}** — {w.Customer?.Name}: {w.Description}")) +
                          "\n\nTip: Tell me *\"Schedule parts-ready jobs for tomorrow\"* to dispatch them in one click."
                        : "No open jobs are currently waiting for parts.";
                }
                else
                {
                    var todayJobs = openWos.Where(w => w.ScheduledDate.HasValue && w.ScheduledDate.Value.Date == today).ToList();
                    var unscheduled = openWos.Count(w => !w.ScheduledDate.HasValue || string.IsNullOrEmpty(w.TechnicianId));
                    reply = $"**Live Operations Snapshot:**\n" +
                            $"• **{openWos.Count}** active open jobs (**{todayJobs.Count}** scheduled today, **{unscheduled}** unassigned/unscheduled)\n" +
                            $"• **{tenantUsers.Count}** active team member(s): {(tenantUsers.Any() ? string.Join(", ", tenantUsers.Select(u => u.Name)) : "None yet")}\n\n" +
                            (todayJobs.Any()
                                ? "**Today's Route:**\n" + string.Join("\n", todayJobs.Take(6).Select(w => $"• **WO-{w.Id:D4}** — {w.Customer?.Name}: {w.Description} ({w.Status})")) + "\n\n"
                                : "") +
                            "You can command me directly, e.g.:\n" +
                            "• *\"Create job for Harbor Grill: walk-in cooler leaking\"*\n" +
                            "• *\"Assign unassigned jobs to " + (tenantUsers.FirstOrDefault()?.Name.Split(' ')[0] ?? "Mike") + "\"*\n" +
                            "• *\"Schedule WO-" + ((openWos.FirstOrDefault()?.Id ?? 1).ToString("D4")) + " for tomorrow\"*\n" +
                            "• *\"Show unpaid invoices\"*";
                }
            }

            return new MuseCommandResponse
            {
                Reply = reply,
                ProposedActions = autoExecute ? new List<MuseActionDto>() : actions,
                ExecutedActions = executed
            };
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

            var thisWeek = openWOs
                .Where(w => w.ScheduledDate.HasValue
                    && w.ScheduledDate.Value.Date >= weekStart
                    && w.ScheduledDate.Value.Date <= weekEnd)
                .ToList();

            var todayWOs = openWOs
                .Where(w => w.ScheduledDate.HasValue && w.ScheduledDate.Value.Date == today)
                .ToList();

            var partsReady = openWOs
                .Where(w => w.Status == WorkOrderStatus.WaitingForParts)
                .ToList();

            var monthStart = new DateTime(now.Year, now.Month, 1);
            var completedThisMonth = await _context.WorkOrders
                .CountAsync(w => (w.Status == WorkOrderStatus.Completed || w.Status == WorkOrderStatus.Approved)
                    && w.UpdatedAt >= monthStart);

            var sb = new System.Text.StringBuilder();
            sb.AppendLine($"=== FieldZenPro Live Data Snapshot — {now:MMM dd, yyyy HH:mm} UTC ===");
            sb.AppendLine($"SUMMARY: {openWOs.Count} open work orders | {completedThisMonth} completed this month | {partsReady.Count} parts-ready | {todayWOs.Count} scheduled today | {thisWeek.Count} this week");
            foreach (var w in openWOs.Take(60))
                sb.AppendLine($"  WO-{w.Id:D4} | {w.CustomerName} | {w.Address} | {w.Description} | {w.Status} | Scheduled: {(w.ScheduledDate.HasValue ? w.ScheduledDate.Value.ToString("MMM dd") : "none")}");

            return Ok(new { context = sb.ToString() });
        }

        // ── GET /api/muse/routing-candidates ──────────────────────────────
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

    public class MuseCommandRequest
    {
        public string Message { get; set; } = string.Empty;
        public string? Context { get; set; }
        public bool AutoExecute { get; set; } = false;
    }

    public class MuseActionDto
    {
        public string ActionId { get; set; } = string.Empty;
        public string ActionType { get; set; } = string.Empty;
        public string Summary { get; set; } = string.Empty;
        public int? WorkOrderId { get; set; }
        public List<int>? WorkOrderIds { get; set; }
        public string? TechnicianId { get; set; }
        public string? TechnicianName { get; set; }
        public string? TargetDate { get; set; }
        public string? NewStatus { get; set; }
        public int? CustomerId { get; set; }
        public string? CustomerName { get; set; }
        public string? CustomerPhone { get; set; }
        public string? CustomerAddress { get; set; }
        public string? CustomerEmail { get; set; }
        public string? Description { get; set; }
    }

    public class MuseCommandResponse
    {
        public string Reply { get; set; } = string.Empty;
        public List<MuseActionDto> ProposedActions { get; set; } = new();
        public List<string> ExecutedActions { get; set; } = new();
    }
}
