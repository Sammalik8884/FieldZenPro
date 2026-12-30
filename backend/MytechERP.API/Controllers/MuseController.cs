using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MytechERP.API.Services;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using MytechERP.domain.Entities.CRM;
using MytechERP.domain.Entities.Finance;
using MytechERP.domain.Entities.System;
using MytechERP.domain.Enums;
using MytechERP.domain.Quotations;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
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
        private readonly ISubscriptionService _subscriptions;
        private readonly ISmsService _smsService;
        private readonly IGoogleReviewService _googleReviewService;
        private readonly IQuickBooksSyncService _quickBooksService;

        public MuseController(
            IMuseService muse,
            ApplicationDbContext context,
            ICurrentUserService currentUser,
            ISubscriptionService subscriptions,
            ISmsService smsService,
            IGoogleReviewService googleReviewService,
            IQuickBooksSyncService quickBooksService)
        {
            _muse = muse;
            _context = context;
            _currentUser = currentUser;
            _subscriptions = subscriptions;
            _smsService = smsService;
            _googleReviewService = googleReviewService;
            _quickBooksService = quickBooksService;
        }

        private bool IsSuperAdminCaller() =>
            User.IsInRole(Roles.SuperAdmin) ||
            User.HasClaim(c => c.Type == "ImpersonatedBySuperAdmin" && c.Value == "true") ||
            (_currentUser.TenantId ?? 0) == 0 && User.IsInRole(Roles.Admin);

        private bool IsOwnerOrManagerCaller() =>
            IsSuperAdminCaller() ||
            User.IsInRole(Roles.Admin) ||
            User.IsInRole(Roles.Manager);

        private sealed class MuseQuotaCheck
        {
            public bool Allowed { get; set; }
            public string? BlockCode { get; set; }
            public string? BlockMessage { get; set; }
            public string PlanTier { get; set; } = "Trial";
            public bool IsPaid { get; set; }
            public bool IsOwner { get; set; }
            public int MonthlyLimit { get; set; }
            public int UsedThisMonth { get; set; }
            public int RemainingThisMonth { get; set; }
            public string YearMonth { get; set; } = string.Empty;
        }

        private async Task<MuseQuotaCheck> EvaluateMuseQuotaAsync(bool incrementOnAllow)
        {
            await DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);
            var ym = DateTime.UtcNow.ToString("yyyy-MM", CultureInfo.InvariantCulture);
            bool isOwner = IsOwnerOrManagerCaller();

            if (IsSuperAdminCaller())
            {
                return new MuseQuotaCheck
                {
                    Allowed = true,
                    PlanTier = "SuperAdmin",
                    IsPaid = true,
                    IsOwner = true,
                    MonthlyLimit = 999999,
                    UsedThisMonth = 0,
                    RemainingThisMonth = 999999,
                    YearMonth = ym
                };
            }

            var tenantId = _currentUser.TenantId ?? 0;
            if (tenantId <= 0)
            {
                return new MuseQuotaCheck
                {
                    Allowed = false,
                    BlockCode = "muse_locked_on_try",
                    BlockMessage = "Muse AI is reserved for registered Trial and Paid accounts. Save your workspace to test Muse AI.",
                    PlanTier = "Guest",
                    IsPaid = false,
                    IsOwner = false,
                    MonthlyLimit = 0,
                    UsedThisMonth = 0,
                    RemainingThisMonth = 0,
                    YearMonth = ym
                };
            }

            var cfg = await _context.MuseGlobalConfigs.AsNoTracking().FirstOrDefaultAsync(c => c.Id == 1)
                      ?? new MuseGlobalConfig();

            var tenant = await _context.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenantId);
            var profile = await _context.TenantProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.TenantId == tenantId);
            var activeSub = await _subscriptions.GetByTenantIdAsync(tenantId);

            bool hasActiveStripePlan = activeSub != null &&
                                       activeSub.SubscriptionStatus == SubscriptionStatus.Active;

            string rawPlan = hasActiveStripePlan
                ? (activeSub!.Plan?.Name ?? "Pro")
                : (tenant?.SubscriptionPlan ?? "Trial").Trim();

            bool isPaidBySuperAdminAssign =
                !hasActiveStripePlan &&
                tenant != null &&
                tenant.IsActive &&
                tenant.SubscriptionExpiresAt >= DateTime.UtcNow &&
                (rawPlan.Equals("Basic", StringComparison.OrdinalIgnoreCase) ||
                 rawPlan.Equals("Starter", StringComparison.OrdinalIgnoreCase) ||
                 rawPlan.Equals("Pro", StringComparison.OrdinalIgnoreCase) ||
                 rawPlan.Equals("Growth", StringComparison.OrdinalIgnoreCase) ||
                 rawPlan.Equals("Enterprise", StringComparison.OrdinalIgnoreCase));

            bool isPaid = hasActiveStripePlan || isPaidBySuperAdminAssign;
            string planTier = isPaid ? rawPlan : "Trial";

            var usage = await _context.MuseTenantUsages
                .FirstOrDefaultAsync(u => u.TenantId == tenantId && u.YearMonth == ym);
            int used = usage?.RequestCount ?? 0;

            if (!cfg.MuseGlobalEnabled)
            {
                return new MuseQuotaCheck
                {
                    Allowed = false,
                    BlockCode = "muse_paused",
                    BlockMessage = "Muse AI Copilot is temporarily paused by platform administration.",
                    PlanTier = planTier,
                    IsPaid = isPaid,
                    IsOwner = isOwner,
                    MonthlyLimit = 0,
                    UsedThisMonth = used,
                    RemainingThisMonth = 0,
                    YearMonth = ym
                };
            }

            if (!isPaid && tenant != null)
            {
                var trialStart = tenant.TrialStartedAt ?? tenant.CreatedAt;
                var trialEnd = trialStart.AddDays(14);
                if (tenant.SubscriptionExpiresAt > trialEnd)
                    trialEnd = tenant.SubscriptionExpiresAt;

                if (DateTime.UtcNow > trialEnd)
                {
                    return new MuseQuotaCheck
                    {
                        Allowed = false,
                        BlockCode = "trial_expired",
                        BlockMessage = "Your 14-day free trial has ended. Upgrade to Starter ($49.99/mo), Pro ($149.99/mo), or Enterprise ($249.99/mo) to unlock Muse AI.",
                        PlanTier = "Trial",
                        IsPaid = false,
                        IsOwner = isOwner,
                        MonthlyLimit = 0,
                        UsedThisMonth = used,
                        RemainingThisMonth = 0,
                        YearMonth = ym
                    };
                }
            }

            int? customOverride = null;
            if (profile != null && !string.IsNullOrWhiteSpace(profile.CustomizationJson))
            {
                try
                {
                    using var doc = JsonDocument.Parse(profile.CustomizationJson);
                    if (doc.RootElement.TryGetProperty("museCustomMonthlyLimit", out var ml) &&
                        ml.ValueKind == JsonValueKind.Number && ml.TryGetInt32(out int parsed) && parsed >= 0)
                    {
                        customOverride = parsed;
                    }
                }
                catch { }
            }

            int baseLimit;
            if (customOverride.HasValue)
            {
                baseLimit = customOverride.Value;
            }
            else if (!isPaid)
            {
                baseLimit = cfg.TrialMonthlyLimit;
            }
            else
            {
                baseLimit = planTier.ToLowerInvariant() switch
                {
                    "basic" or "starter" => cfg.BasicMonthlyLimit,
                    "enterprise" => cfg.EnterpriseMonthlyLimit,
                    _ => cfg.ProMonthlyLimit
                };
            }

            int effectiveLimit = isOwner
                ? baseLimit
                : Math.Min(baseLimit, Math.Max(0, cfg.TechnicianMonthlyLimit));

            if (used >= effectiveLimit)
            {
                string code = !isPaid ? "trial_muse_limit_reached" : "paid_muse_limit_reached";
                string msg = !isPaid
                    ? $"You have used all {effectiveLimit} Trial Muse AI test commands. Upgrade to Starter ($49.99/mo), Pro ($149.99/mo), or Enterprise ($249.99/mo) to unlock full monthly Muse AI automation."
                    : (!isOwner
                        ? $"Your Technician monthly Muse AI limit ({effectiveLimit} commands/mo) has been reached. Contact your shop owner."
                        : $"Your {planTier} plan's monthly Muse AI limit ({effectiveLimit} commands/mo) has been reached. Upgrade your plan or contact support@fieldzenpro.com to increase your AI limit.");

                return new MuseQuotaCheck
                {
                    Allowed = false,
                    BlockCode = code,
                    BlockMessage = msg,
                    PlanTier = planTier,
                    IsPaid = isPaid,
                    IsOwner = isOwner,
                    MonthlyLimit = effectiveLimit,
                    UsedThisMonth = used,
                    RemainingThisMonth = 0,
                    YearMonth = ym
                };
            }

            if (incrementOnAllow)
            {
                if (usage == null)
                {
                    usage = new MuseTenantUsage
                    {
                        TenantId = tenantId,
                        YearMonth = ym,
                        RequestCount = 1,
                        ActionsExecuted = 0,
                        UpdatedAt = DateTime.UtcNow
                    };
                    _context.MuseTenantUsages.Add(usage);
                }
                else
                {
                    usage.RequestCount += 1;
                    usage.UpdatedAt = DateTime.UtcNow;
                }
                await _context.SaveChangesAsync();
                used = usage.RequestCount;
            }

            return new MuseQuotaCheck
            {
                Allowed = true,
                PlanTier = planTier,
                IsPaid = isPaid,
                IsOwner = isOwner,
                MonthlyLimit = effectiveLimit,
                UsedThisMonth = used,
                RemainingThisMonth = Math.Max(0, effectiveLimit - used),
                YearMonth = ym
            };
        }

        // ── GET /api/muse/status ───────────────────────────────────────────
        [HttpGet("status")]
        public async Task<IActionResult> GetStatus()
        {
            var q = await EvaluateMuseQuotaAsync(incrementOnAllow: false);
            return Ok(new
            {
                configured = true,
                llmConnected = _muse.IsConfigured,
                engine = _muse.IsConfigured ? "Muse Gemini 3.5 Flash-Lite + Full-Shop Action Copilot" : "FieldZenPro Action Copilot",
                allowed = q.Allowed,
                blockCode = q.BlockCode,
                blockMessage = q.BlockMessage,
                planTier = q.PlanTier,
                isPaid = q.IsPaid,
                isOwner = q.IsOwner,
                monthlyLimit = q.MonthlyLimit,
                usedThisMonth = q.UsedThisMonth,
                remainingThisMonth = q.RemainingThisMonth,
                yearMonth = q.YearMonth
            });
        }

        // ── POST /api/muse/chat ────────────────────────────────────────────
        [HttpPost("chat")]
        public async Task<IActionResult> Chat([FromBody] MuseChatRequest request)
        {
            if (string.IsNullOrWhiteSpace(request?.Message))
                return BadRequest(new { error = "Message is required." });

            var quota = await EvaluateMuseQuotaAsync(incrementOnAllow: true);
            if (!quota.Allowed)
            {
                return StatusCode(StatusCodes.Status429TooManyRequests, new
                {
                    error = quota.BlockMessage,
                    code = quota.BlockCode,
                    planTier = quota.PlanTier,
                    isPaid = quota.IsPaid,
                    monthlyLimit = quota.MonthlyLimit,
                    usedThisMonth = quota.UsedThisMonth,
                    remainingThisMonth = 0
                });
            }

            var cmdResult = await AnalyzeAndOptionallyExecuteAsync(request.Message, request.Context, autoExecute: false);
            return Ok(new
            {
                response = cmdResult.Reply,
                proposedActions = cmdResult.ProposedActions,
                planTier = quota.PlanTier,
                isPaid = quota.IsPaid,
                monthlyLimit = quota.MonthlyLimit,
                usedThisMonth = quota.UsedThisMonth,
                remainingThisMonth = quota.RemainingThisMonth,
                success = true
            });
        }

        // ── POST /api/muse/command ─────────────────────────────────────────
        [HttpPost("command")]
        public async Task<IActionResult> Command([FromBody] MuseCommandRequest request)
        {
            if (string.IsNullOrWhiteSpace(request?.Message))
                return BadRequest(new { error = "Command message is required." });

            var quota = await EvaluateMuseQuotaAsync(incrementOnAllow: true);
            if (!quota.Allowed)
            {
                return StatusCode(StatusCodes.Status429TooManyRequests, new
                {
                    error = quota.BlockMessage,
                    code = quota.BlockCode,
                    planTier = quota.PlanTier,
                    isPaid = quota.IsPaid,
                    monthlyLimit = quota.MonthlyLimit,
                    usedThisMonth = quota.UsedThisMonth,
                    remainingThisMonth = 0
                });
            }

            var res = await AnalyzeAndOptionallyExecuteAsync(request.Message, request.Context, request.AutoExecute);
            res.UsedThisMonth = quota.UsedThisMonth;
            res.RemainingThisMonth = quota.RemainingThisMonth;
            res.MonthlyLimit = quota.MonthlyLimit;
            res.PlanTier = quota.PlanTier;
            return Ok(res);
        }

        // ── POST /api/muse/execute-action ──────────────────────────────────
        [HttpPost("execute-action")]
        public async Task<IActionResult> ExecuteAction([FromBody] MuseActionDto action)
        {
            if (action == null || string.IsNullOrWhiteSpace(action.ActionType))
                return BadRequest(new { error = "ActionType is required." });

            await DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);
            var tenantId = _currentUser.TenantId ?? 0;
            var currentUserId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? _currentUser.UserId ?? "";
            bool isOwner = IsOwnerOrManagerCaller();
            var type = action.ActionType.Trim().ToLowerInvariant();

            // Strict RBAC: Technicians can ONLY update status on their own assigned work orders!
            if (!isOwner && type != "update_status")
            {
                return StatusCode(StatusCodes.Status403Forbidden, new
                {
                    error = "Permission denied: Only the shop owner or manager can execute cross-module dispatch, quoting, billing, SMS, or QuickBooks actions.",
                    code = "forbidden"
                });
            }

            async Task<Customer> ResolveOrCreateCustomerAsync(int? cid, string? cname, string? phone = null, string? addr = null, string? email = null)
            {
                if (cid.HasValue && cid.Value > 0)
                {
                    var byId = await _context.Customers.FirstOrDefaultAsync(c => c.Id == cid.Value && !c.IsDeleted);
                    if (byId != null) return byId;
                }

                var cleanName = string.IsNullOrWhiteSpace(cname) ? "Walk-In Service Client" : cname.Trim();
                var lowerName = cleanName.ToLowerInvariant();
                var existing = await _context.Customers
                    .FirstOrDefaultAsync(c => !c.IsDeleted && c.Name != null &&
                        (c.Name.ToLower() == lowerName || c.Name.ToLower().Contains(lowerName)));

                if (existing != null) return existing;

                var created = new Customer
                {
                    TenantId = tenantId,
                    Name = cleanName,
                    CompanyName = cleanName,
                    Phone = phone ?? "",
                    Address = addr ?? "",
                    Email = email ?? "",
                    IsActive = true,
                    UpdatedAt = DateTime.UtcNow
                };
                _context.Customers.Add(created);
                await _context.SaveChangesAsync();
                return created;
            }

            async Task<(string? Id, string? Name)> ResolveTechnicianAsync(string? techId, string? techName)
            {
                var users = await _context.Users.AsNoTracking()
                    .Where(u => u.TenantId == tenantId && u.IsActive)
                    .Select(u => new { u.Id, Name = u.FullName ?? u.Email ?? "Technician" })
                    .ToListAsync();

                if (!string.IsNullOrWhiteSpace(techId))
                {
                    var exact = users.FirstOrDefault(u => u.Id == techId);
                    if (exact != null) return (exact.Id, exact.Name);
                }
                if (!string.IsNullOrWhiteSpace(techName))
                {
                    var needle = techName.Trim().ToLowerInvariant();
                    var byName = users.FirstOrDefault(u => u.Name.ToLowerInvariant().Contains(needle));
                    if (byName != null) return (byName.Id, byName.Name);
                }
                var first = users.FirstOrDefault();
                return (first?.Id, first?.Name);
            }

            async Task RecordExecutedActionCountAsync()
            {
                if (tenantId <= 0) return;
                var ym = DateTime.UtcNow.ToString("yyyy-MM", CultureInfo.InvariantCulture);
                var usage = await _context.MuseTenantUsages.FirstOrDefaultAsync(u => u.TenantId == tenantId && u.YearMonth == ym);
                if (usage != null)
                {
                    usage.ActionsExecuted += 1;
                    usage.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                }
            }

            // 1. Assign Technician
            if (type == "assign_tech")
            {
                var wo = await _context.WorkOrders.FirstOrDefaultAsync(w => w.Id == action.WorkOrderId);
                if (wo == null) return NotFound(new { error = $"Work order WO-{action.WorkOrderId:D4} not found." });

                var (resolvedTechId, resolvedTechName) = await ResolveTechnicianAsync(action.TechnicianId, action.TechnicianName);
                wo.TechnicianId = resolvedTechId;
                if (wo.Status == WorkOrderStatus.Created || wo.Status == WorkOrderStatus.Unscheduled || wo.Status == WorkOrderStatus.NotDone)
                    wo.Status = WorkOrderStatus.Assigned;
                if (!string.IsNullOrWhiteSpace(action.TargetDate) && DateTime.TryParse(action.TargetDate, out var dt))
                    wo.ScheduledDate = dt;
                wo.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = wo.Id, navigationPath = "/work-orders", message = $"Assigned WO-{wo.Id:D4} to {resolvedTechName ?? "technician"}." });
            }

            // 2. Batch Dispatch
            if (type == "batch_dispatch")
            {
                var ids = action.WorkOrderIds ?? new List<int>();
                List<WorkOrder> wos;
                if (ids.Count > 0)
                {
                    wos = await _context.WorkOrders.Where(w => ids.Contains(w.Id)).ToListAsync();
                }
                else
                {
                    wos = await _context.WorkOrders
                        .Where(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Cancelled &&
                                    (string.IsNullOrEmpty(w.TechnicianId) || !w.ScheduledDate.HasValue || w.IsPriority || w.Status == WorkOrderStatus.WaitingForParts))
                        .Take(12)
                        .ToListAsync();
                }

                var (resolvedTechId, resolvedTechName) = await ResolveTechnicianAsync(action.TechnicianId, action.TechnicianName);
                DateTime? sched = (!string.IsNullOrWhiteSpace(action.TargetDate) && DateTime.TryParse(action.TargetDate, out var dt)) ? dt : DateTime.UtcNow.Date;
                foreach (var w in wos)
                {
                    if (!string.IsNullOrWhiteSpace(resolvedTechId))
                        w.TechnicianId = resolvedTechId;
                    if (w.Status == WorkOrderStatus.Created || w.Status == WorkOrderStatus.Unscheduled || w.Status == WorkOrderStatus.WaitingForParts || w.Status == WorkOrderStatus.NotDone)
                        w.Status = !string.IsNullOrWhiteSpace(w.TechnicianId) ? WorkOrderStatus.Assigned : WorkOrderStatus.Created;
                    w.ScheduledDate = sched;
                    w.UpdatedAt = DateTime.UtcNow;
                }
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, navigationPath = "/work-orders", message = $"Dispatched & scheduled {wos.Count} work order(s) for {sched:MMM dd}" + (!string.IsNullOrWhiteSpace(resolvedTechName) ? $" to {resolvedTechName}." : ".") });
            }

            // 3. Schedule / Reschedule Work Order
            if (type == "schedule_wo")
            {
                var wo = await _context.WorkOrders.FirstOrDefaultAsync(w => w.Id == action.WorkOrderId);
                if (wo == null) return NotFound(new { error = $"Work order WO-{action.WorkOrderId:D4} not found." });

                if (!DateTime.TryParse(action.TargetDate, out var dt))
                    dt = DateTime.UtcNow.Date.AddDays(1);

                wo.ScheduledDate = dt;
                if (wo.Status == WorkOrderStatus.Unscheduled || wo.Status == WorkOrderStatus.WaitingForParts)
                    wo.Status = !string.IsNullOrWhiteSpace(wo.TechnicianId) ? WorkOrderStatus.Assigned : WorkOrderStatus.Created;
                if (!string.IsNullOrWhiteSpace(action.TechnicianId) || !string.IsNullOrWhiteSpace(action.TechnicianName))
                {
                    var (tid, _) = await ResolveTechnicianAsync(action.TechnicianId, action.TechnicianName);
                    if (!string.IsNullOrWhiteSpace(tid))
                    {
                        wo.TechnicianId = tid;
                        wo.Status = WorkOrderStatus.Assigned;
                    }
                }
                wo.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = wo.Id, navigationPath = "/work-orders", message = $"Scheduled WO-{wo.Id:D4} for {dt:ddd, MMM dd}." });
            }

            // 4. Update Work Order Status (Owner OR Assigned Technician)
            if (type == "update_status")
            {
                var wo = await _context.WorkOrders.FirstOrDefaultAsync(w => w.Id == action.WorkOrderId);
                if (wo == null) return NotFound(new { error = $"Work order WO-{action.WorkOrderId:D4} not found." });

                if (!isOwner && !string.Equals(wo.TechnicianId, currentUserId, StringComparison.OrdinalIgnoreCase))
                {
                    return StatusCode(StatusCodes.Status403Forbidden, new { error = "Technicians can only update status on their own assigned jobs." });
                }

                if (!Enum.TryParse<WorkOrderStatus>(action.NewStatus ?? "InProgress", true, out var st))
                    st = WorkOrderStatus.InProgress;

                wo.Status = st;
                if (st == WorkOrderStatus.Completed) wo.CompletedDate = DateTime.UtcNow;
                wo.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();

                if (st == WorkOrderStatus.Completed)
                {
                    try { await _googleReviewService.TriggerOnJobCompletedAsync(wo.Id, forceManual: false); } catch { }
                }

                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = wo.Id, navigationPath = "/work-orders", message = $"Updated WO-{wo.Id:D4} status to {st}." });
            }

            // 5. Create CRM Customer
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
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = cust.Id, navigationPath = "/customers", message = $"Created customer '{cust.Name}'." });
            }

            // 6. Create Work Order / Service Call
            if (type == "create_wo")
            {
                var cust = await ResolveOrCreateCustomerAsync(action.CustomerId, action.CustomerName, action.CustomerPhone, action.CustomerAddress, action.CustomerEmail);
                DateTime? sched = (!string.IsNullOrWhiteSpace(action.TargetDate) && DateTime.TryParse(action.TargetDate, out var dt))
                    ? dt
                    : DateTime.UtcNow.Date;

                string? techId = null;
                string? techName = null;
                if (!string.IsNullOrWhiteSpace(action.TechnicianId) || !string.IsNullOrWhiteSpace(action.TechnicianName))
                {
                    (techId, techName) = await ResolveTechnicianAsync(action.TechnicianId, action.TechnicianName);
                }

                var desc = string.IsNullOrWhiteSpace(action.Description) ? "Field Service Inspection & Repair" : action.Description.Trim();
                if (desc.Length > 195) desc = desc.Substring(0, 195);

                var wo = new WorkOrder
                {
                    TenantId = tenantId,
                    CustomerId = cust.Id,
                    Description = desc,
                    TechnicianId = techId,
                    Status = !string.IsNullOrWhiteSpace(techId) ? WorkOrderStatus.Assigned : WorkOrderStatus.Created,
                    ScheduledDate = sched,
                    IsPriority = action.IsPriority ?? false,
                    CreatedAt = DateTime.UtcNow,
                    UpdatedAt = DateTime.UtcNow
                };
                _context.WorkOrders.Add(wo);
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new
                {
                    success = true,
                    entityId = wo.Id,
                    navigationPath = "/work-orders",
                    message = $"Created work order WO-{wo.Id:D4} for {cust.Name}" + (!string.IsNullOrWhiteSpace(techName) ? $" (assigned to {techName})." : ".")
                });
            }

            // 7. Create Estimate / Quote (Custom OR 3-Tier Good / Better / Best!)
            if (type == "create_estimate")
            {
                var cust = await ResolveOrCreateCustomerAsync(action.CustomerId, action.CustomerName, action.CustomerPhone, action.CustomerAddress, action.CustomerEmail);
                decimal baseAmt = action.Amount.HasValue && action.Amount.Value > 0 ? action.Amount.Value : 385m;
                bool isTiered = action.IsTiered ?? true;
                var scopeDesc = string.IsNullOrWhiteSpace(action.Description) ? "System Diagnostic, Repair & Preventive Service" : action.Description.Trim();
                var pubTok = Guid.NewGuid().ToString("N").Substring(0, 16);
                int existingCount = await _context.Quotations.CountAsync();
                var quoteNum = $"EST-{DateTime.UtcNow:yyyy}-{(existingCount + 1):D4}";

                decimal goodAmt = Math.Round(baseAmt * 0.75m, 2);
                decimal betterAmt = Math.Round(baseAmt, 2);
                decimal bestAmt = Math.Round(baseAmt * 1.45m, 2);

                string tiersJson = "";
                if (isTiered)
                {
                    var tiersObj = new object[]
                    {
                        new
                        {
                            key = "good",
                            name = "Good — Essential Repair",
                            subtitle = "Standard repair with 90-day workmanship warranty.",
                            recommended = false,
                            total = goodAmt,
                            items = new[] { new { description = $"{scopeDesc} (Standard)", quantity = 1, unitPrice = goodAmt } }
                        },
                        new
                        {
                            key = "better",
                            name = "Better — Complete Fix & Tune-Up",
                            subtitle = "Most popular: OEM components, full system check & 1-year warranty.",
                            recommended = true,
                            total = betterAmt,
                            items = new[] { new { description = $"{scopeDesc} (Complete + 1-Yr Warranty)", quantity = 1, unitPrice = betterAmt } }
                        },
                        new
                        {
                            key = "best",
                            name = "Best — Full Upgrade & Protection",
                            subtitle = "Complete overhaul, surge/wear protection & 3-year priority coverage.",
                            recommended = false,
                            total = bestAmt,
                            items = new[] { new { description = $"{scopeDesc} (Premium + 3-Yr Coverage)", quantity = 1, unitPrice = bestAmt } }
                        }
                    };
                    tiersJson = JsonSerializer.Serialize(tiersObj);
                }

                var quote = new Quotation
                {
                    TenantId = tenantId,
                    CustomerId = cust.Id,
                    QuoteNumber = quoteNum,
                    Status = QuotationStatus.Draft,
                    Currency = "USD",
                    ExchangeRate = 1.0m,
                    SubTotal = betterAmt,
                    GrandTotal = betterAmt,
                    IssueDate = DateTime.UtcNow,
                    ValidUntil = DateTime.UtcNow.AddDays(30),
                    ExpiryDate = DateTime.UtcNow.AddDays(30),
                    Notes = scopeDesc,
                    CreatedByUserId = currentUserId,
                    IsTiered = isTiered,
                    TiersJson = tiersJson,
                    SelectedTier = isTiered ? "better" : null,
                    PublicToken = pubTok,
                    CreatedAt = DateTime.UtcNow,
                    UpdatedAt = DateTime.UtcNow,
                    Items = new List<QuotationItem>
                    {
                        new QuotationItem
                        {
                            TenantId = tenantId,
                            Description = scopeDesc,
                            Quantity = 1,
                            UnitPrice = betterAmt,
                            LineTotal = betterAmt,
                            UpdatedAt = DateTime.UtcNow
                        }
                    }
                };
                _context.Quotations.Add(quote);
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new
                {
                    success = true,
                    entityId = quote.Id,
                    navigationPath = "/quotations",
                    message = isTiered
                        ? $"Created 3-Tier Good/Better/Best Estimate {quoteNum} for {cust.Name} (${goodAmt:N2} / ${betterAmt:N2} / ${bestAmt:N2})."
                        : $"Created Custom Estimate {quoteNum} for {cust.Name} (${betterAmt:N2})."
                });
            }

            // 8. Create Invoice (with Public Card/ACH Checkout Token!)
            if (type == "create_invoice")
            {
                Customer cust;
                string lineDesc = string.IsNullOrWhiteSpace(action.Description) ? "Field Service & Repair" : action.Description.Trim();
                if (action.WorkOrderId.HasValue && action.WorkOrderId.Value > 0)
                {
                    var wo = await _context.WorkOrders.Include(w => w.Customer).FirstOrDefaultAsync(w => w.Id == action.WorkOrderId.Value);
                    if (wo != null && wo.Customer != null)
                    {
                        cust = wo.Customer;
                        if (string.IsNullOrWhiteSpace(action.Description))
                            lineDesc = $"WO-{wo.Id:D4}: {wo.Description}";
                    }
                    else
                    {
                        cust = await ResolveOrCreateCustomerAsync(action.CustomerId, action.CustomerName, action.CustomerPhone, action.CustomerAddress, action.CustomerEmail);
                    }
                }
                else
                {
                    cust = await ResolveOrCreateCustomerAsync(action.CustomerId, action.CustomerName, action.CustomerPhone, action.CustomerAddress, action.CustomerEmail);
                }

                var tp = await _context.TenantProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.TenantId == tenantId);
                decimal taxRate = tp?.TaxRate ?? 0.055m;
                decimal subTotal = action.Amount.HasValue && action.Amount.Value > 0 ? Math.Round(action.Amount.Value, 2) : 285m;
                decimal taxAmt = (action.IsTaxable ?? false) ? Math.Round(subTotal * taxRate, 2) : 0m;
                decimal totalAmt = subTotal + taxAmt;
                int invCount = await _context.Invoices.CountAsync();
                string invNumber = $"INV-{DateTime.UtcNow:yyyy}-{(invCount + 1):D4}";

                var inv = new Invoice
                {
                    TenantId = tenantId,
                    CustomerId = cust.Id,
                    WorkOrderId = action.WorkOrderId,
                    InvoiceNumber = invNumber,
                    IssueDate = DateTime.UtcNow,
                    DueDate = DateTime.UtcNow.AddDays(14),
                    SubTotal = subTotal,
                    TaxAmount = taxAmt,
                    TotalAmount = totalAmt,
                    AmountPaid = 0m,
                    Status = InvoiceStatus.Issued,
                    PublicPayToken = Guid.NewGuid().ToString("N").Substring(0, 16),
                    UpdatedAt = DateTime.UtcNow,
                    Items = new List<InvoiceItem>
                    {
                        new InvoiceItem
                        {
                            TenantId = tenantId,
                            Description = lineDesc,
                            Quantity = 1m,
                            UnitPrice = subTotal,
                            TotalPrice = subTotal,
                            ItemCategory = (action.IsTaxable ?? false) ? ItemCategory.Material : ItemCategory.LaborOrService
                        }
                    }
                };
                _context.Invoices.Add(inv);
                await _context.SaveChangesAsync();
                try { await _quickBooksService.TryAutoSyncIfEnabledAsync(tenantId, $"Muse AI Invoice {invNumber}"); } catch { }
                await RecordExecutedActionCountAsync();
                return Ok(new
                {
                    success = true,
                    entityId = inv.Id,
                    navigationPath = "/invoices",
                    message = $"Issued Invoice {invNumber} for {cust.Name} (${totalAmt:N2}) with Card & ACH checkout ready."
                });
            }

            // 9. Mark Invoice Paid (ACH / Card / Cash / Check)
            if (type == "mark_invoice_paid")
            {
                Invoice? inv = null;
                if (action.InvoiceId.HasValue && action.InvoiceId.Value > 0)
                {
                    inv = await _context.Invoices.Include(i => i.Customer).FirstOrDefaultAsync(i => i.Id == action.InvoiceId.Value && !i.IsDeleted);
                }
                if (inv == null && !string.IsNullOrWhiteSpace(action.InvoiceNumber))
                {
                    var norm = action.InvoiceNumber.Trim().ToLowerInvariant();
                    inv = await _context.Invoices.Include(i => i.Customer)
                        .FirstOrDefaultAsync(i => !i.IsDeleted && i.InvoiceNumber.ToLower().Contains(norm));
                }
                if (inv == null && !string.IsNullOrWhiteSpace(action.CustomerName))
                {
                    var cname = action.CustomerName.Trim().ToLowerInvariant();
                    inv = await _context.Invoices.Include(i => i.Customer)
                        .Where(i => !i.IsDeleted && i.Status != InvoiceStatus.Paid && i.Customer != null && i.Customer.Name.ToLower().Contains(cname))
                        .OrderByDescending(i => i.Id)
                        .FirstOrDefaultAsync();
                }
                if (inv == null)
                {
                    inv = await _context.Invoices.Include(i => i.Customer)
                        .Where(i => !i.IsDeleted && i.Status != InvoiceStatus.Paid)
                        .OrderByDescending(i => i.Id)
                        .FirstOrDefaultAsync();
                }
                if (inv == null) return NotFound(new { error = "No matching unpaid invoice found." });

                var method = string.IsNullOrWhiteSpace(action.PaymentMethod) ? "ACH" : action.PaymentMethod.Trim();
                inv.Status = InvoiceStatus.Paid;
                inv.AmountPaid = inv.TotalAmount;
                inv.PaymentMethod = method;
                inv.PaymentReference = $"MUSE-{DateTime.UtcNow:MMddHHmm}";
                inv.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                try { await _quickBooksService.TryAutoSyncIfEnabledAsync(tenantId, $"Muse AI Payment {inv.InvoiceNumber}"); } catch { }
                await RecordExecutedActionCountAsync();
                return Ok(new
                {
                    success = true,
                    entityId = inv.Id,
                    navigationPath = "/invoices",
                    message = $"Marked {inv.InvoiceNumber} (${inv.TotalAmount:N2} — {inv.Customer?.Name}) Paid via {method}."
                });
            }

            // 10. Send 2-Way Customer SMS
            if (type == "send_customer_sms")
            {
                Customer? cust = null;
                if (action.CustomerId.HasValue && action.CustomerId.Value > 0)
                    cust = await _context.Customers.AsNoTracking().FirstOrDefaultAsync(c => c.Id == action.CustomerId.Value && !c.IsDeleted);
                if (cust == null && !string.IsNullOrWhiteSpace(action.CustomerName))
                {
                    var cname = action.CustomerName.Trim().ToLowerInvariant();
                    cust = await _context.Customers.AsNoTracking().FirstOrDefaultAsync(c => !c.IsDeleted && c.Name.ToLower().Contains(cname));
                }

                var toPhone = !string.IsNullOrWhiteSpace(action.CustomerPhone)
                    ? action.CustomerPhone!.Trim()
                    : (!string.IsNullOrWhiteSpace(cust?.Phone) ? cust!.Phone! : "(207) 555-0199");

                var body = string.IsNullOrWhiteSpace(action.SmsBody)
                    ? (string.IsNullOrWhiteSpace(action.Description)
                        ? $"Hi {cust?.Name ?? "there"}, our FieldZenPro technician is on the way and will arrive shortly!"
                        : action.Description.Trim())
                    : action.SmsBody.Trim();

                var sent = await _smsService.SendSmsAsync(new SendSmsRequestDto
                {
                    CustomerId = cust?.Id,
                    WorkOrderId = action.WorkOrderId,
                    ToNumber = toPhone,
                    Body = body,
                    Category = "Chat"
                });

                await RecordExecutedActionCountAsync();
                return Ok(new
                {
                    success = true,
                    entityId = sent.Id,
                    navigationPath = "/messages",
                    message = $"Sent 2-Way SMS to {cust?.Name ?? toPhone} ({sent.Status})."
                });
            }

            // 11. Trigger Google Review Request
            if (type == "send_google_review")
            {
                int woId = action.WorkOrderId ?? 0;
                if (woId <= 0 && !string.IsNullOrWhiteSpace(action.CustomerName))
                {
                    var cname = action.CustomerName.Trim().ToLowerInvariant();
                    var wo = await _context.WorkOrders.Include(w => w.Customer)
                        .Where(w => w.Customer != null && w.Customer.Name.ToLower().Contains(cname))
                        .OrderByDescending(w => w.Id)
                        .FirstOrDefaultAsync();
                    if (wo != null) woId = wo.Id;
                }
                if (woId <= 0)
                {
                    var latestWo = await _context.WorkOrders.OrderByDescending(w => w.Id).FirstOrDefaultAsync();
                    if (latestWo != null) woId = latestWo.Id;
                }
                if (woId <= 0) return NotFound(new { error = "No work order found to send a Google Review request." });

                var reviewReq = await _googleReviewService.TriggerOnJobCompletedAsync(woId, forceManual: true);
                if (reviewReq == null)
                {
                    var wo = await _context.WorkOrders.Include(w => w.Customer).FirstOrDefaultAsync(w => w.Id == woId);
                    var custName = wo?.Customer?.Name ?? action.CustomerName ?? "Valued Customer";
                    var custPhone = !string.IsNullOrWhiteSpace(wo?.Customer?.Phone) ? wo!.Customer!.Phone! : "(207) 555-0199";
                    await _smsService.SendSmsAsync(new SendSmsRequestDto
                    {
                        CustomerId = wo?.CustomerId,
                        WorkOrderId = woId,
                        ToNumber = custPhone,
                        Body = $"Hi {custName}, thank you for choosing us for WO-{woId:D4}! We'd appreciate your quick 5-star Google review.",
                        Category = "GoogleReview"
                    });
                }

                await RecordExecutedActionCountAsync();
                return Ok(new
                {
                    success = true,
                    entityId = woId,
                    navigationPath = "/messages",
                    message = $"Sent automated Google Review request for WO-{woId:D4}."
                });
            }

            // 12. Create Pricebook Part / Service Item
            if (type == "create_pricebook_item")
            {
                var itemName = string.IsNullOrWhiteSpace(action.ItemName)
                    ? (string.IsNullOrWhiteSpace(action.Description) ? "Field Service Item" : action.Description.Trim())
                    : action.ItemName.Trim();
                var itemType = string.Equals(action.ItemType, "Service", StringComparison.OrdinalIgnoreCase) ? "Service" : "Product";
                decimal price = action.Amount.HasValue && action.Amount.Value > 0 ? Math.Round(action.Amount.Value, 2) : 125m;

                var catName = itemType == "Service" ? "Labor & Services" : "Parts & Materials";
                var cat = await _context.Categories.FirstOrDefaultAsync(c => c.TenantId == tenantId && c.Name == catName)
                          ?? await _context.Categories.FirstOrDefaultAsync(c => c.TenantId == tenantId);
                if (cat == null)
                {
                    cat = new Category
                    {
                        TenantId = tenantId,
                        Name = catName,
                        Description = catName,
                        CategoryType = itemType == "Service" ? "Service" : "Material"
                    };
                    _context.Categories.Add(cat);
                    await _context.SaveChangesAsync();
                }

                var prod = new Product
                {
                    TenantId = tenantId,
                    CategoryId = cat.Id,
                    Name = itemName,
                    Description = action.Description ?? itemName,
                    ItemType = itemType,
                    Price = price,
                    IsTaxable = action.IsTaxable ?? (itemType == "Product"),
                    ItemCode = $"SKU-{DateTime.UtcNow:MMddHHmm}",
                    UpdatedAt = DateTime.UtcNow
                };
                _context.Products.Add(prod);
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new
                {
                    success = true,
                    entityId = prod.Id,
                    navigationPath = "/products",
                    message = $"Added {itemType} '{prod.Name}' (${prod.Price:N2}) to Pricebook."
                });
            }

            // 13. Create Preventive Maintenance Contract / AMC
            if (type == "create_contract")
            {
                var cust = await ResolveOrCreateCustomerAsync(action.CustomerId, action.CustomerName, action.CustomerPhone, action.CustomerAddress, action.CustomerEmail);
                var title = string.IsNullOrWhiteSpace(action.Description)
                    ? $"Annual Preventive Maintenance Plan — {cust.Name}"
                    : action.Description.Trim();
                int freq = action.FrequencyMonths.HasValue && action.FrequencyMonths.Value > 0 ? action.FrequencyMonths.Value : 3;
                decimal val = action.Amount.HasValue && action.Amount.Value > 0 ? Math.Round(action.Amount.Value, 2) : 1200m;

                var contract = new Contract
                {
                    TenantId = tenantId,
                    CustomerId = cust.Id,
                    Title = title,
                    StartDate = DateTime.UtcNow.Date,
                    EndDate = DateTime.UtcNow.Date.AddYears(1),
                    VisitFrequencyMonths = freq,
                    ContractValue = val,
                    IsActive = true,
                    UpdatedAt = DateTime.UtcNow
                };
                _context.Contracts.Add(contract);
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new
                {
                    success = true,
                    entityId = contract.Id,
                    navigationPath = "/contracts",
                    message = $"Created Maintenance Contract '{contract.Title}' (${val:N2}/yr, every {freq} mo)."
                });
            }

            // 14. Run 2-Way QuickBooks Sync
            if (type == "run_quickbooks_sync")
            {
                var qbStatus = await _quickBooksService.GetStatusAsync();
                if (!qbStatus.IsConnected)
                {
                    await _quickBooksService.ConnectAsync(new ConnectQuickBooksDto
                    {
                        Environment = "mirror",
                        TwoWayEnabled = true,
                        AutoSyncOnChange = true,
                        RunInitialSync = false
                    });
                }

                var syncLog = await _quickBooksService.RunSyncAsync("TwoWay", "Muse AI");
                await RecordExecutedActionCountAsync();
                return Ok(new
                {
                    success = true,
                    entityId = syncLog.Id,
                    navigationPath = "/quickbooks",
                    message = !string.IsNullOrWhiteSpace(syncLog.Summary)
                        ? syncLog.Summary
                        : $"2-Way QuickBooks Sync complete ({syncLog.CustomersPushed} customers, {syncLog.InvoicesPushed} invoices, {syncLog.PaymentsPushed + syncLog.PaymentsPulled} payments synced)."
                });
            }

            return BadRequest(new { error = $"Unsupported action type '{action.ActionType}'." });
        }

        private static string CleanPlainBusinessReply(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return string.Empty;

            var normalized = raw.Replace("\r\n", "\n").Replace('\r', '\n');
            // Collapse soft-wrapped multi-line bold labels (e.g. "**Assigned / In\n Progress:**") without merging separate bullets/paragraphs
            normalized = Regex.Replace(
                normalized,
                @"\*{2,3}([^*\n]+(?:\n(?!\s*(?:[\*\-#•]|\d+[\.\)]|$))[^*\n]+)?)\*{2,3}",
                m => Regex.Replace(m.Groups[1].Value, @"\s*\n\s*", " ").Trim());

            var rawLines = normalized.Split('\n');
            var cleanedLines = new List<string>(rawLines.Length);

            foreach (var originalLine in rawLines)
            {
                var line = originalLine.TrimEnd();

                // Drop markdown horizontal rule dividers (---, ***, ___)
                if (Regex.IsMatch(line, @"^\s*([-*_]\s*){3,}$"))
                    continue;

                // Convert markdown heading lines (### 📊 Shop Overview) -> clean section title ("Shop Overview")
                var headingMatch = Regex.Match(line, @"^\s*#{1,6}\s*(.+)$");
                if (headingMatch.Success)
                {
                    var title = StripInlineMarkdownNoise(headingMatch.Groups[1].Value).Trim();
                    // Strip leading decorative emojis / symbols from headings
                    title = Regex.Replace(title, @"^[\p{So}\p{Sk}\uFE0F\u200D\s]+", "").Trim();
                    if (!string.IsNullOrWhiteSpace(title))
                    {
                        if (cleanedLines.Count > 0 && !string.IsNullOrWhiteSpace(cleanedLines[^1]))
                            cleanedLines.Add(string.Empty);
                        cleanedLines.Add(title.EndsWith(':') ? title : title);
                    }
                    continue;
                }

                // Convert leading * or - markdown list bullets into clean "• " bullets
                line = Regex.Replace(line, @"^(\s*)[\*\-]\s+", "$1• ");

                // Strip bold/italic asterisks, underscores, and inline code backticks
                line = StripInlineMarkdownNoise(line);

                // Clean raw developer flag echoes if any slipped through
                line = Regex.Replace(line, @"\(\s*Connected\s*=\s*False\s*,\s*TwoWay\s*=\s*True\s*\)", "(2-way sync enabled)", RegexOptions.IgnoreCase);
                line = Regex.Replace(line, @"\(\s*Connected\s*=\s*True\s*,\s*TwoWay\s*=\s*True\s*\)", "(2-way sync active)", RegexOptions.IgnoreCase);
                line = Regex.Replace(line, @"\bConnected\s*=\s*False\b", "Not connected", RegexOptions.IgnoreCase);
                line = Regex.Replace(line, @"\bConnected\s*=\s*True\b", "Connected", RegexOptions.IgnoreCase);
                line = Regex.Replace(line, @"\bTwoWay\s*=\s*True\b", "2-way sync enabled", RegexOptions.IgnoreCase);
                line = Regex.Replace(line, @"\bTwoWay\s*=\s*False\b", "manual sync", RegexOptions.IgnoreCase);

                cleanedLines.Add(line);
            }

            // Collapse 3+ consecutive blank lines into at most one blank line
            var sb = new StringBuilder();
            bool prevBlank = true;
            foreach (var l in cleanedLines)
            {
                bool isBlank = string.IsNullOrWhiteSpace(l);
                if (isBlank)
                {
                    if (!prevBlank)
                    {
                        sb.AppendLine();
                        prevBlank = true;
                    }
                }
                else
                {
                    sb.AppendLine(l);
                    prevBlank = false;
                }
            }

            return sb.ToString().Trim();
        }

        private static string StripInlineMarkdownNoise(string text)
        {
            if (string.IsNullOrEmpty(text)) return string.Empty;

            // `code` -> code
            var s = Regex.Replace(text, @"`([^`]+)`", "$1");
            // ***bold italic*** or **bold** -> text
            s = Regex.Replace(s, @"\*{2,3}([^*\n]+?)\*{2,3}", "$1");
            // __bold__ -> text
            s = Regex.Replace(s, @"_{2}([^_\n]+?)_{2}", "$1");
            // *italic* -> text (only when hugging non-space characters so multiplication like 2 * 3 is untouched)
            s = Regex.Replace(s, @"(?<!\w)\*([^\s*](?:[^*\n]*?[^\s*])?)\*(?!\w)", "$1");
            // Remove any leftover non-math asterisks or inline markdown heading hashes
            s = Regex.Replace(s, @"(?<!\d\s*)\*(?!\s*\d)", "");
            s = Regex.Replace(s, @"(^|\s)#{1,6}(?=\s|$)", " ");
            return Regex.Replace(s, @" {2,}", " ").Trim();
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

        private static IReadOnlyList<object> BuildGeminiToolDeclarations(bool isOwner)
        {
            var tools = new List<object>
            {
                new
                {
                    name = "propose_update_job_status",
                    description = "Proposes updating the status of a specific work order (Created, Assigned, InProgress, WaitingForParts, Completed, Cancelled).",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            workOrderId = new { type = "integer", description = "Numeric ID of the work order (e.g. 12 for WO-0012)" },
                            newStatus = new { type = "string", description = "Created, Assigned, InProgress, WaitingForParts, Completed, or Cancelled" }
                        },
                        required = new[] { "workOrderId", "newStatus" }
                    }
                }
            };

            if (!isOwner) return tools;

            tools.AddRange(new object[]
            {
                new
                {
                    name = "propose_assign_or_schedule_job",
                    description = "Proposes dispatching/assigning a technician to a specific work order and/or scheduling it for a date.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            workOrderId = new { type = "integer", description = "Work order numeric ID" },
                            technicianId = new { type = "string", description = "Optional technician user ID from roster" },
                            technicianName = new { type = "string", description = "Technician full or first name" },
                            targetDate = new { type = "string", description = "ISO date YYYY-MM-DD" }
                        },
                        required = new[] { "workOrderId" }
                    }
                },
                new
                {
                    name = "propose_batch_dispatch",
                    description = "Proposes batch dispatching/scheduling multiple open, unassigned, priority, or parts-ready work orders to a technician.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            workOrderIds = new { type = "array", items = new { type = "integer" }, description = "List of work order IDs to dispatch" },
                            technicianId = new { type = "string" },
                            technicianName = new { type = "string" },
                            targetDate = new { type = "string", description = "ISO date YYYY-MM-DD" }
                        }
                    }
                },
                new
                {
                    name = "propose_create_work_order",
                    description = "Proposes creating a new field service job / work order for an existing or new customer.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            customerId = new { type = "integer" },
                            customerName = new { type = "string", description = "Customer name" },
                            customerPhone = new { type = "string" },
                            customerAddress = new { type = "string" },
                            description = new { type = "string", description = "Service issue or job scope" },
                            technicianName = new { type = "string", description = "Optional technician name to assign immediately" },
                            targetDate = new { type = "string", description = "Optional ISO date YYYY-MM-DD" },
                            isPriority = new { type = "boolean" }
                        },
                        required = new[] { "customerName", "description" }
                    }
                },
                new
                {
                    name = "propose_create_customer",
                    description = "Proposes creating a new CRM customer record.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            customerName = new { type = "string" },
                            customerPhone = new { type = "string" },
                            customerEmail = new { type = "string" },
                            customerAddress = new { type = "string" }
                        },
                        required = new[] { "customerName" }
                    }
                },
                new
                {
                    name = "propose_create_estimate",
                    description = "Proposes creating a 3-Tier Good/Better/Best estimate or custom single-option quote/estimate for a customer.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            customerId = new { type = "integer" },
                            customerName = new { type = "string" },
                            description = new { type = "string", description = "Estimate scope / service headline" },
                            amount = new { type = "number", description = "Recommended base/Better price in USD" },
                            isTiered = new { type = "boolean", description = "True for 3-tier Good/Better/Best estimate, false for single custom quote" }
                        },
                        required = new[] { "customerName", "description" }
                    }
                },
                new
                {
                    name = "propose_create_invoice",
                    description = "Proposes generating an invoice (with online Card & ACH checkout) for a customer or work order.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            workOrderId = new { type = "integer", description = "Optional source work order ID" },
                            customerId = new { type = "integer" },
                            customerName = new { type = "string" },
                            description = new { type = "string", description = "Invoice line item description" },
                            amount = new { type = "number", description = "Subtotal amount in USD" },
                            isTaxable = new { type = "boolean" }
                        },
                        required = new[] { "description" }
                    }
                },
                new
                {
                    name = "propose_mark_invoice_paid",
                    description = "Proposes recording payment and marking an invoice as Paid (via ACH, CreditCard, Cash, or Check).",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            invoiceId = new { type = "integer" },
                            invoiceNumber = new { type = "string" },
                            customerName = new { type = "string" },
                            paymentMethod = new { type = "string", description = "ACH, CreditCard, Cash, or Check" }
                        }
                    }
                },
                new
                {
                    name = "propose_send_customer_sms",
                    description = "Proposes sending a 2-way customer SMS text message (on-the-way alert, ETA, reminder, or custom message).",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            customerId = new { type = "integer" },
                            customerName = new { type = "string" },
                            customerPhone = new { type = "string" },
                            workOrderId = new { type = "integer" },
                            smsBody = new { type = "string", description = "Exact SMS message text to send" }
                        },
                        required = new[] { "smsBody" }
                    }
                },
                new
                {
                    name = "propose_send_google_review",
                    description = "Proposes sending an automated 5-star Google Review request SMS to a customer for a completed work order.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            workOrderId = new { type = "integer" },
                            customerName = new { type = "string" }
                        }
                    }
                },
                new
                {
                    name = "propose_create_pricebook_item",
                    description = "Proposes adding a new Part/Product or Labor Service item to the Pricebook.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            itemName = new { type = "string" },
                            itemType = new { type = "string", description = "Product or Service" },
                            amount = new { type = "number", description = "Unit price in USD" },
                            description = new { type = "string" },
                            isTaxable = new { type = "boolean" }
                        },
                        required = new[] { "itemName" }
                    }
                },
                new
                {
                    name = "propose_create_contract",
                    description = "Proposes creating a recurring Preventive Maintenance Contract / AMC for a customer.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            customerId = new { type = "integer" },
                            customerName = new { type = "string" },
                            description = new { type = "string", description = "Contract title / scope" },
                            amount = new { type = "number", description = "Annual contract value in USD" },
                            frequencyMonths = new { type = "integer", description = "Visit interval in months (e.g. 3 for quarterly, 6 for semi-annual)" }
                        },
                        required = new[] { "customerName" }
                    }
                },
                new
                {
                    name = "propose_run_quickbooks_sync",
                    description = "Proposes running a live 2-Way QuickBooks Online sync for customers, invoices, and payments.",
                    parameters = new
                    {
                        type = "object",
                        properties = new { }
                    }
                }
            });

            return tools;
        }

        private async Task<string> BuildLiveShopContextAsync(int tenantId, string currentUserId, bool isOwner)
        {
            var now = DateTime.UtcNow;
            var today = now.Date;
            var sb = new StringBuilder();

            var tenant = await _context.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenantId);
            sb.AppendLine($"=== FieldZenPro Live Shop SQL Snapshot ({tenant?.CompanyName ?? "Shop"}) — {now:yyyy-MM-dd HH:mm} UTC ===");
            sb.AppendLine($"Caller Role: {(isOwner ? "Shop Owner / Admin (Full Authority Across All Modules)" : "Field Technician (Assigned Jobs & Pricebook Parts Only)")}");

            var techs = await _context.Users.AsNoTracking()
                .Where(u => u.TenantId == tenantId && u.IsActive)
                .Select(u => new { u.Id, Name = u.FullName ?? u.Email ?? "Team Member" })
                .Take(25)
                .ToListAsync();
            if (isOwner)
            {
                sb.AppendLine($"TEAM ROSTER ({techs.Count}): " + string.Join(" | ", techs.Select(t => $"{t.Name} [id:{t.Id}]")));
            }

            var woQuery = _context.WorkOrders.AsNoTracking()
                .Include(w => w.Customer)
                .Include(w => w.Technician)
                .Where(w => !w.IsDeleted && w.Status != WorkOrderStatus.Cancelled);
            if (!isOwner)
            {
                woQuery = woQuery.Where(w => w.TechnicianId == currentUserId);
            }

            var recentWos = await woQuery
                .OrderByDescending(w => w.IsPriority)
                .ThenByDescending(w => w.Id)
                .Take(40)
                .ToListAsync();

            var openWos = recentWos.Where(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Approved).ToList();
            sb.AppendLine($"OPEN WORK ORDERS ({openWos.Count}):");
            foreach (var w in openWos.Take(25))
            {
                sb.AppendLine($"  WO-{w.Id:D4} (id={w.Id}) | Cust: {w.Customer?.Name ?? "Client"} (custId={w.CustomerId}, phone={w.Customer?.Phone}) | {w.Description} | Status: {w.Status} | Tech: {w.Technician?.FullName ?? "UNASSIGNED"} | Sched: {(w.ScheduledDate.HasValue ? w.ScheduledDate.Value.ToString("yyyy-MM-dd") : "unscheduled")}");
            }

            var products = await _context.Products.AsNoTracking()
                .Where(p => !p.IsDeleted)
                .OrderByDescending(p => p.Id)
                .Take(20)
                .Select(p => new { p.Id, p.Name, p.ItemType, p.Price })
                .ToListAsync();
            sb.AppendLine($"PRICEBOOK ITEMS ({products.Count} shown): " + string.Join(" | ", products.Select(p => $"{p.Name} ({p.ItemType} ${p.Price:N2})")));

            if (!isOwner)
            {
                return sb.ToString();
            }

            var customers = await _context.Customers.AsNoTracking()
                .Where(c => !c.IsDeleted)
                .OrderByDescending(c => c.Id)
                .Take(25)
                .Select(c => new { c.Id, c.Name, c.Phone, c.Address })
                .ToListAsync();
            sb.AppendLine($"CUSTOMERS ({customers.Count} recent): " + string.Join(" | ", customers.Select(c => $"#{c.Id} {c.Name} ({c.Phone})")));

            var quotes = await _context.Quotations.AsNoTracking()
                .Include(q => q.Customer)
                .Where(q => !q.IsDeleted)
                .OrderByDescending(q => q.Id)
                .Take(12)
                .Select(q => new { q.Id, q.QuoteNumber, Cust = q.Customer != null ? q.Customer.Name : "Client", q.GrandTotal, q.Status, q.IsTiered })
                .ToListAsync();
            sb.AppendLine($"ESTIMATES / QUOTES ({quotes.Count} recent): " + string.Join(" | ", quotes.Select(q => $"{q.QuoteNumber} ({q.Cust}, ${q.GrandTotal:N2}, {(q.IsTiered ? "3-Tier G/B/B" : "Custom")}, {q.Status})")));

            var invoices = await _context.Invoices.AsNoTracking()
                .Include(i => i.Customer)
                .Where(i => !i.IsDeleted)
                .OrderByDescending(i => i.Id)
                .Take(15)
                .Select(i => new { i.Id, i.InvoiceNumber, Cust = i.Customer != null ? i.Customer.Name : "Client", i.TotalAmount, i.AmountPaid, i.Status, i.DueDate })
                .ToListAsync();
            var unpaidTotal = invoices.Where(i => i.Status != InvoiceStatus.Paid).Sum(i => Math.Max(0, i.TotalAmount - i.AmountPaid));
            sb.AppendLine($"INVOICES ({invoices.Count} recent, Unpaid Due=${unpaidTotal:N2}): " + string.Join(" | ", invoices.Select(i => $"{i.InvoiceNumber} [id={i.Id}] ({i.Cust}, ${i.TotalAmount:N2}, {i.Status})")));

            var contracts = await _context.Contracts.AsNoTracking()
                .Include(c => c.Customer)
                .Where(c => !c.IsDeleted && c.IsActive)
                .OrderByDescending(c => c.Id)
                .Take(8)
                .Select(c => new { c.Id, c.Title, Cust = c.Customer != null ? c.Customer.Name : "Client", c.ContractValue, c.VisitFrequencyMonths })
                .ToListAsync();
            if (contracts.Count > 0)
            {
                sb.AppendLine($"ACTIVE CONTRACTS/AMCs ({contracts.Count}): " + string.Join(" | ", contracts.Select(c => $"{c.Title} ({c.Cust}, ${c.ContractValue:N2}/yr)")));
            }

            try
            {
                var smsThreads = await _smsService.GetThreadsAsync();
                sb.AppendLine($"RECENT 2-WAY SMS THREADS ({smsThreads.Count}): " + string.Join(" | ", smsThreads.Take(6).Select(t => $"{t.CustomerName} ({t.Phone}): \"{t.LastMessageBody}\"")));
            }
            catch { }

            try
            {
                var qb = await _quickBooksService.GetStatusAsync();
                sb.AppendLine($"QUICKBOOKS 2-WAY SYNC: {(qb.IsConnected ? "Connected" : "Disconnected")}, Mode={(qb.TwoWayEnabled ? "2-Way Sync Enabled" : "Manual Sync")}, SyncedCustomers={qb.MappedCustomersCount}, SyncedInvoices={qb.MappedInvoicesCount}, LastSync={qb.LastSyncStatus ?? "None"}");
            }
            catch { }

            return sb.ToString();
        }

        private static string GetJsonStr(JsonElement el, string prop)
        {
            if (el.ValueKind != JsonValueKind.Object) return "";
            foreach (var p in el.EnumerateObject())
            {
                if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase))
                {
                    return p.Value.ValueKind == JsonValueKind.String
                        ? (p.Value.GetString() ?? "")
                        : p.Value.GetRawText();
                }
            }
            return "";
        }

        private static int? GetJsonInt(JsonElement el, string prop)
        {
            if (el.ValueKind != JsonValueKind.Object) return null;
            foreach (var p in el.EnumerateObject())
            {
                if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase))
                {
                    if (p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetInt32(out int v)) return v;
                    if (p.Value.ValueKind == JsonValueKind.String && int.TryParse(p.Value.GetString(), out int sv)) return sv;
                }
            }
            return null;
        }

        private static decimal? GetJsonDec(JsonElement el, string prop)
        {
            if (el.ValueKind != JsonValueKind.Object) return null;
            foreach (var p in el.EnumerateObject())
            {
                if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase))
                {
                    if (p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetDecimal(out decimal v)) return v;
                    if (p.Value.ValueKind == JsonValueKind.String && decimal.TryParse(p.Value.GetString(), NumberStyles.Any, CultureInfo.InvariantCulture, out decimal sv)) return sv;
                }
            }
            return null;
        }

        private static bool? GetJsonBool(JsonElement el, string prop)
        {
            if (el.ValueKind != JsonValueKind.Object) return null;
            foreach (var p in el.EnumerateObject())
            {
                if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase))
                {
                    if (p.Value.ValueKind == JsonValueKind.True) return true;
                    if (p.Value.ValueKind == JsonValueKind.False) return false;
                }
            }
            return null;
        }

        private static MuseActionDto? MapGeminiToolToActionDto(MuseToolCallItem tc)
        {
            JsonElement args;
            try { args = JsonSerializer.Deserialize<JsonElement>(tc.ArgumentsJson); }
            catch { return null; }

            var id = Guid.NewGuid().ToString("N");
            switch (tc.Name)
            {
                case "propose_update_job_status":
                {
                    int woId = GetJsonInt(args, "workOrderId") ?? 0;
                    if (woId <= 0) return null;
                    var st = GetJsonStr(args, "newStatus");
                    if (string.IsNullOrWhiteSpace(st)) st = "InProgress";
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "update_status",
                        ModuleBadge = "DISPATCH",
                        Summary = $"Update WO-{woId:D4} status to {st}",
                        WorkOrderId = woId,
                        NewStatus = st
                    };
                }
                case "propose_assign_or_schedule_job":
                {
                    int woId = GetJsonInt(args, "workOrderId") ?? 0;
                    if (woId <= 0) return null;
                    var techId = GetJsonStr(args, "technicianId");
                    var techName = GetJsonStr(args, "technicianName");
                    var date = GetJsonStr(args, "targetDate");
                    bool hasTech = !string.IsNullOrWhiteSpace(techId) || !string.IsNullOrWhiteSpace(techName);
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = hasTech ? "assign_tech" : "schedule_wo",
                        ModuleBadge = "DISPATCH",
                        Summary = hasTech
                            ? $"Assign WO-{woId:D4} to {(string.IsNullOrWhiteSpace(techName) ? "technician" : techName)}" + (!string.IsNullOrWhiteSpace(date) ? $" on {date}" : "")
                            : $"Schedule WO-{woId:D4} for {(string.IsNullOrWhiteSpace(date) ? "tomorrow" : date)}",
                        WorkOrderId = woId,
                        TechnicianId = string.IsNullOrWhiteSpace(techId) ? null : techId,
                        TechnicianName = string.IsNullOrWhiteSpace(techName) ? null : techName,
                        TargetDate = string.IsNullOrWhiteSpace(date) ? null : date
                    };
                }
                case "propose_batch_dispatch":
                {
                    var ids = new List<int>();
                    if (args.TryGetProperty("workOrderIds", out var arr) && arr.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var item in arr.EnumerateArray())
                            if (item.ValueKind == JsonValueKind.Number && item.TryGetInt32(out int wid)) ids.Add(wid);
                    }
                    var techName = GetJsonStr(args, "technicianName");
                    var techId = GetJsonStr(args, "technicianId");
                    var date = GetJsonStr(args, "targetDate");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "batch_dispatch",
                        ModuleBadge = "BATCH DISPATCH",
                        Summary = $"Batch dispatch {(ids.Count > 0 ? $"{ids.Count} job(s)" : "open priority/unassigned jobs")}" +
                                  (!string.IsNullOrWhiteSpace(techName) ? $" to {techName}" : "") +
                                  (!string.IsNullOrWhiteSpace(date) ? $" for {date}" : ""),
                        WorkOrderIds = ids,
                        TechnicianId = string.IsNullOrWhiteSpace(techId) ? null : techId,
                        TechnicianName = string.IsNullOrWhiteSpace(techName) ? null : techName,
                        TargetDate = string.IsNullOrWhiteSpace(date) ? DateTime.UtcNow.ToString("yyyy-MM-dd") : date
                    };
                }
                case "propose_create_work_order":
                {
                    var cname = GetJsonStr(args, "customerName");
                    var desc = GetJsonStr(args, "description");
                    var tech = GetJsonStr(args, "technicianName");
                    var date = GetJsonStr(args, "targetDate");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "create_wo",
                        ModuleBadge = "JOBS & DISPATCH",
                        Summary = $"Create Job for {(string.IsNullOrWhiteSpace(cname) ? "Client" : cname)}: \"{desc}\"" + (!string.IsNullOrWhiteSpace(tech) ? $" (Assign {tech})" : ""),
                        CustomerId = GetJsonInt(args, "customerId"),
                        CustomerName = cname,
                        CustomerPhone = GetJsonStr(args, "customerPhone"),
                        CustomerAddress = GetJsonStr(args, "customerAddress"),
                        Description = desc,
                        TechnicianName = string.IsNullOrWhiteSpace(tech) ? null : tech,
                        TargetDate = string.IsNullOrWhiteSpace(date) ? DateTime.UtcNow.ToString("yyyy-MM-dd") : date,
                        IsPriority = GetJsonBool(args, "isPriority")
                    };
                }
                case "propose_create_customer":
                {
                    var cname = GetJsonStr(args, "customerName");
                    var phone = GetJsonStr(args, "customerPhone");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "create_customer",
                        ModuleBadge = "CRM CUSTOMERS",
                        Summary = $"Create Customer '{cname}'" + (!string.IsNullOrWhiteSpace(phone) ? $" ({phone})" : ""),
                        CustomerName = cname,
                        CustomerPhone = phone,
                        CustomerEmail = GetJsonStr(args, "customerEmail"),
                        CustomerAddress = GetJsonStr(args, "customerAddress")
                    };
                }
                case "propose_create_estimate":
                {
                    var cname = GetJsonStr(args, "customerName");
                    var desc = GetJsonStr(args, "description");
                    var amt = GetJsonDec(args, "amount") ?? 385m;
                    bool tiered = GetJsonBool(args, "isTiered") ?? true;
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "create_estimate",
                        ModuleBadge = tiered ? "3-TIER ESTIMATE" : "CUSTOM QUOTE",
                        Summary = tiered
                            ? $"Create Good/Better/Best Estimate for {cname}: \"{desc}\" (Better: ${amt:N2})"
                            : $"Create Custom Estimate for {cname}: \"{desc}\" (${amt:N2})",
                        CustomerId = GetJsonInt(args, "customerId"),
                        CustomerName = cname,
                        Description = desc,
                        Amount = amt,
                        IsTiered = tiered
                    };
                }
                case "propose_create_invoice":
                {
                    var cname = GetJsonStr(args, "customerName");
                    var desc = GetJsonStr(args, "description");
                    var amt = GetJsonDec(args, "amount") ?? 285m;
                    var woId = GetJsonInt(args, "workOrderId");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "create_invoice",
                        ModuleBadge = "INVOICING & ACH",
                        Summary = $"Issue Invoice (${amt:N2}) for {(string.IsNullOrWhiteSpace(cname) ? (woId.HasValue ? $"WO-{woId.Value:D4}" : "Customer") : cname)}: \"{desc}\"",
                        WorkOrderId = woId,
                        CustomerId = GetJsonInt(args, "customerId"),
                        CustomerName = cname,
                        Description = desc,
                        Amount = amt,
                        IsTaxable = GetJsonBool(args, "isTaxable")
                    };
                }
                case "propose_mark_invoice_paid":
                {
                    var invNum = GetJsonStr(args, "invoiceNumber");
                    var cname = GetJsonStr(args, "customerName");
                    var method = GetJsonStr(args, "paymentMethod");
                    if (string.IsNullOrWhiteSpace(method)) method = "ACH";
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "mark_invoice_paid",
                        ModuleBadge = "PAYMENTS",
                        Summary = $"Mark Invoice {(!string.IsNullOrWhiteSpace(invNum) ? invNum : cname)} Paid via {method}",
                        InvoiceId = GetJsonInt(args, "invoiceId"),
                        InvoiceNumber = invNum,
                        CustomerName = cname,
                        PaymentMethod = method
                    };
                }
                case "propose_send_customer_sms":
                {
                    var cname = GetJsonStr(args, "customerName");
                    var phone = GetJsonStr(args, "customerPhone");
                    var body = GetJsonStr(args, "smsBody");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "send_customer_sms",
                        ModuleBadge = "2-WAY SMS",
                        Summary = $"Send SMS to {(!string.IsNullOrWhiteSpace(cname) ? cname : phone)}: \"{(body.Length > 70 ? body.Substring(0, 67) + "..." : body)}\"",
                        CustomerId = GetJsonInt(args, "customerId"),
                        CustomerName = cname,
                        CustomerPhone = phone,
                        WorkOrderId = GetJsonInt(args, "workOrderId"),
                        SmsBody = body
                    };
                }
                case "propose_send_google_review":
                {
                    var woId = GetJsonInt(args, "workOrderId");
                    var cname = GetJsonStr(args, "customerName");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "send_google_review",
                        ModuleBadge = "GOOGLE REVIEWS",
                        Summary = $"Send 5-Star Google Review Request SMS" + (woId.HasValue ? $" for WO-{woId.Value:D4}" : (!string.IsNullOrWhiteSpace(cname) ? $" to {cname}" : "")),
                        WorkOrderId = woId,
                        CustomerName = cname
                    };
                }
                case "propose_create_pricebook_item":
                {
                    var itemName = GetJsonStr(args, "itemName");
                    var itemType = GetJsonStr(args, "itemType");
                    if (string.IsNullOrWhiteSpace(itemType)) itemType = "Product";
                    var amt = GetJsonDec(args, "amount") ?? 125m;
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "create_pricebook_item",
                        ModuleBadge = "PRICEBOOK",
                        Summary = $"Add {itemType} '{itemName}' (${amt:N2}) to Pricebook",
                        ItemName = itemName,
                        ItemType = itemType,
                        Amount = amt,
                        Description = GetJsonStr(args, "description"),
                        IsTaxable = GetJsonBool(args, "isTaxable")
                    };
                }
                case "propose_create_contract":
                {
                    var cname = GetJsonStr(args, "customerName");
                    var desc = GetJsonStr(args, "description");
                    var amt = GetJsonDec(args, "amount") ?? 1200m;
                    var freq = GetJsonInt(args, "frequencyMonths") ?? 3;
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "create_contract",
                        ModuleBadge = "CONTRACTS / AMC",
                        Summary = $"Create Preventive Maintenance Contract for {cname} (${amt:N2}/yr, every {freq} mo)",
                        CustomerId = GetJsonInt(args, "customerId"),
                        CustomerName = cname,
                        Description = desc,
                        Amount = amt,
                        FrequencyMonths = freq
                    };
                }
                case "propose_run_quickbooks_sync":
                {
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "run_quickbooks_sync",
                        ModuleBadge = "QUICKBOOKS 2-WAY",
                        Summary = "Run Live 2-Way QuickBooks Online Sync (Customers, Invoices & Payments)"
                    };
                }
                default:
                    return null;
            }
        }

        private async Task<MuseCommandResponse> AnalyzeAndOptionallyExecuteAsync(string message, string? contextText, bool autoExecute)
        {
            var tenantId = _currentUser.TenantId ?? 0;
            var currentUserId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? _currentUser.UserId ?? "";
            bool isOwner = IsOwnerOrManagerCaller();
            var text = message.Trim();
            var lower = text.ToLowerInvariant();
            var actions = new List<MuseActionDto>();
            var executed = new List<string>();
            string reply = "";

            // 1. Primary Path: Live Multi-Module Gemini 3.5 Flash-Lite Agentic Function-Calling!
            if (_muse.IsConfigured)
            {
                var liveSqlContext = await BuildLiveShopContextAsync(tenantId, currentUserId, isOwner);
                var systemPrompt =
                    "You are Muse, the Full-Product AI Operations Copilot built into FieldZenPro field service software. " +
                    (isOwner
                        ? "The current user is the Shop Owner / Admin with FULL authority to query or command EVERY module: Jobs & Dispatch, Technician Assignment, Batch Routing, CRM Customers, 3-Tier Good/Better/Best Estimates & Custom Quotes, Invoicing & Card/ACH Payments, 2-Way Customer SMS, Automated Google Review Requests, Pricebook Parts & Services, Preventive Maintenance Contracts/AMCs, and 2-Way QuickBooks Online Sync. "
                        : "The current user is a Field Technician. They may ONLY view their own assigned jobs, look up pricebook parts, and update the status of their own assigned work orders. Politely decline requests to view company invoices/revenue, dispatch other technicians, or access billing/QuickBooks. ") +
                    "Whenever the user asks to perform ANY action (dispatch, assign, schedule, update status, create job/customer/estimate/invoice/pricebook item/contract, mark invoice paid, send SMS, send Google review, or sync QuickBooks), call the matching propose_* tool function so FieldZenPro can render a 1-click confirmation card (or execute it immediately) AND include a concise confirmation summary in text. " +
                    "For factual questions, answer accurately using ONLY the real records in the live SQL snapshot below — never invent numbers or fake jobs. " +
                    "STRICT PLAIN-TEXT FORMATTING RULES: NEVER use markdown heading hashes (#, ##, ###), NEVER use asterisks (* or **), NEVER use horizontal dividers (---), NEVER wrap words or IDs in backticks (`), NEVER use emojis, and NEVER echo raw key=value flags like Connected=False or TwoWay=True. " +
                    "Instead, write clean plain English: put short section titles on their own line ending with a colon (for example, Shop Overview:), start list items with a clean bullet dot (• Label: Value), and translate statuses into natural business English.\n\n" +
                    liveSqlContext +
                    (!string.IsNullOrWhiteSpace(contextText) ? $"\nAdditional UI Context:\n{contextText}" : "");

                var toolDecls = BuildGeminiToolDeclarations(isOwner);
                var turn = await _muse.CompleteAgentTurnAsync(systemPrompt, text, toolDecls);
                if (turn.UsedLlm)
                {
                    foreach (var tc in turn.ToolCalls)
                    {
                        var mapped = MapGeminiToolToActionDto(tc);
                        if (mapped != null) actions.Add(mapped);
                    }
                    reply = turn.TextReply;
                }
            }

            // 2. Deterministic Fallback Matcher (if LLM wasn't configured or returned 0 tool calls on a clear command)
            if (actions.Count == 0)
            {
                await TryAppendDeterministicActionsAsync(tenantId, currentUserId, isOwner, text, lower, actions);
            }

            if (autoExecute && actions.Any())
            {
                foreach (var act in actions)
                {
                    var execRes = await ExecuteAction(act) as OkObjectResult;
                    if (execRes != null) executed.Add(act.Summary);
                }
            }

            if (string.IsNullOrWhiteSpace(reply))
            {
                if (actions.Any())
                {
                    reply = autoExecute
                        ? $"Done! Executed {executed.Count} action(s):\n• " + string.Join("\n• ", executed)
                        : $"I prepared the following action(s) across FieldZenPro. Click Confirm & Run Now below to execute immediately:\n• " + string.Join("\n• ", actions.Select(a => a.Summary));
                }
                else
                {
                    var openCount = await _context.WorkOrders.CountAsync(w => !w.IsDeleted && w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Cancelled);
                    reply = $"Live Shop Snapshot: You currently have {openCount} active work order(s) on your board. Ask me to dispatch technicians, create jobs, build Good/Better/Best estimates, issue invoices, send 2-way customer SMS, or sync QuickBooks.";
                }
            }

            reply = CleanPlainBusinessReply(reply);

            return new MuseCommandResponse
            {
                Reply = reply,
                ProposedActions = autoExecute ? new List<MuseActionDto>() : actions,
                ExecutedActions = executed
            };
        }

        private async Task TryAppendDeterministicActionsAsync(
            int tenantId,
            string currentUserId,
            bool isOwner,
            string text,
            string lower,
            List<MuseActionDto> actions)
        {
            var woMatch = Regex.Match(text, @"(?:wo[-#\s]*|#)(\d{1,6})\b", RegexOptions.IgnoreCase);
            int? mentionedWoId = woMatch.Success && int.TryParse(woMatch.Groups[1].Value, out int parsedWo) ? parsedWo : null;
            var targetDate = ParseNaturalDate(text);

            var tenantUsers = await _context.Users.AsNoTracking()
                .Where(u => u.TenantId == tenantId && u.IsActive)
                .Select(u => new { u.Id, Name = u.FullName ?? u.Email ?? "Technician" })
                .ToListAsync();

            var matchedTech = tenantUsers.FirstOrDefault(u =>
            {
                var first = u.Name.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "";
                return (!string.IsNullOrWhiteSpace(u.Name) && lower.Contains(u.Name.ToLowerInvariant()))
                    || (first.Length >= 3 && Regex.IsMatch(lower, $@"\b{Regex.Escape(first.ToLowerInvariant())}\b"));
            });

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
                            ModuleBadge = "DISPATCH",
                            Summary = $"Mark WO-{targetWo.Id:D4} ({targetWo.Customer?.Name}) as Waiting for Parts",
                            WorkOrderId = targetWo.Id,
                            NewStatus = "WaitingForParts"
                        });
                        return;
                    }
                    if (lower.Contains("complete") || lower.Contains("close") || lower.Contains("done"))
                    {
                        actions.Add(new MuseActionDto
                        {
                            ActionId = Guid.NewGuid().ToString("N"),
                            ActionType = "update_status",
                            ModuleBadge = "DISPATCH",
                            Summary = $"Mark WO-{targetWo.Id:D4} ({targetWo.Customer?.Name}) as Completed",
                            WorkOrderId = targetWo.Id,
                            NewStatus = "Completed"
                        });
                        return;
                    }
                    if (isOwner && (matchedTech != null || lower.Contains("assign") || lower.Contains("dispatch")))
                    {
                        var techToUse = matchedTech ?? tenantUsers.FirstOrDefault();
                        if (techToUse != null)
                        {
                            actions.Add(new MuseActionDto
                            {
                                ActionId = Guid.NewGuid().ToString("N"),
                                ActionType = "assign_tech",
                                ModuleBadge = "DISPATCH",
                                Summary = $"Assign WO-{targetWo.Id:D4} ({targetWo.Customer?.Name}) to {techToUse.Name} on {targetDate:ddd MMM dd}",
                                WorkOrderId = targetWo.Id,
                                TechnicianId = techToUse.Id,
                                TechnicianName = techToUse.Name,
                                TargetDate = targetDate.ToString("yyyy-MM-dd")
                            });
                            return;
                        }
                    }
                }
            }

            if (!isOwner) return;

            if (lower.Contains("quickbooks") && (lower.Contains("sync") || lower.Contains("run") || lower.Contains("push") || lower.Contains("pull")))
            {
                actions.Add(new MuseActionDto
                {
                    ActionId = Guid.NewGuid().ToString("N"),
                    ActionType = "run_quickbooks_sync",
                    ModuleBadge = "QUICKBOOKS 2-WAY",
                    Summary = "Run Live 2-Way QuickBooks Online Sync"
                });
            }
            else if (lower.Contains("google review") && (lower.Contains("send") || lower.Contains("request") || lower.Contains("trigger")))
            {
                actions.Add(new MuseActionDto
                {
                    ActionId = Guid.NewGuid().ToString("N"),
                    ActionType = "send_google_review",
                    ModuleBadge = "GOOGLE REVIEWS",
                    Summary = mentionedWoId.HasValue ? $"Send Google Review Request for WO-{mentionedWoId.Value:D4}" : "Send Google Review Request to Latest Completed Customer",
                    WorkOrderId = mentionedWoId
                });
            }
            else if ((lower.Contains("send sms") || lower.Contains("text customer") || lower.Contains("send text")) && text.Length > 10)
            {
                actions.Add(new MuseActionDto
                {
                    ActionId = Guid.NewGuid().ToString("N"),
                    ActionType = "send_customer_sms",
                    ModuleBadge = "2-WAY SMS",
                    Summary = "Send 2-Way Customer SMS Notification",
                    SmsBody = text
                });
            }
            else if ((lower.Contains("unassigned") || lower.Contains("unscheduled") || lower.Contains("priority") || lower.Contains("parts-ready") || lower.Contains("parts ready")) &&
                     (lower.Contains("assign") || lower.Contains("dispatch") || lower.Contains("schedule")))
            {
                var techToUse = matchedTech ?? tenantUsers.FirstOrDefault();
                actions.Add(new MuseActionDto
                {
                    ActionId = Guid.NewGuid().ToString("N"),
                    ActionType = "batch_dispatch",
                    ModuleBadge = "BATCH DISPATCH",
                    Summary = $"Dispatch open priority/parts-ready jobs for {targetDate:ddd MMM dd}" + (techToUse != null ? $" to {techToUse.Name}" : ""),
                    TechnicianId = techToUse?.Id,
                    TechnicianName = techToUse?.Name,
                    TargetDate = targetDate.ToString("yyyy-MM-dd")
                });
            }
        }

        // ── POST /api/muse/identify-outliers ──────────────────────────────
        [HttpPost("identify-outliers")]
        public async Task<IActionResult> IdentifyOutliers([FromBody] List<RoutingJobDto> jobs)
        {
            if (jobs == null || !jobs.Any())
                return BadRequest(new { Error = "No jobs provided." });

            var quota = await EvaluateMuseQuotaAsync(incrementOnAllow: true);
            if (!quota.Allowed)
            {
                return StatusCode(StatusCodes.Status429TooManyRequests, new
                {
                    error = quota.BlockMessage,
                    code = quota.BlockCode
                });
            }

            var result = await _muse.IdentifyOutliersAsync(jobs);
            return Ok(result);
        }

        // ── GET /api/muse/context ─────────────────────────────────────────
        [HttpGet("context")]
        public async Task<IActionResult> GetContext()
        {
            var currentUserId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? _currentUser.UserId ?? "";
            bool isOwner = IsOwnerOrManagerCaller();
            var tenantId = _currentUser.TenantId ?? 0;
            var snapshot = await BuildLiveShopContextAsync(tenantId, currentUserId, isOwner);
            return Ok(new { context = snapshot });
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
        public string? ModuleBadge { get; set; }
        public string Summary { get; set; } = string.Empty;
        public int? WorkOrderId { get; set; }
        public List<int>? WorkOrderIds { get; set; }
        public string? TechnicianId { get; set; }
        public string? TechnicianName { get; set; }
        public string? TargetDate { get; set; }
        public string? NewStatus { get; set; }
        public bool? IsPriority { get; set; }
        public int? CustomerId { get; set; }
        public string? CustomerName { get; set; }
        public string? CustomerPhone { get; set; }
        public string? CustomerAddress { get; set; }
        public string? CustomerEmail { get; set; }
        public string? Description { get; set; }
        public decimal? Amount { get; set; }
        public bool? IsTiered { get; set; }
        public bool? IsTaxable { get; set; }
        public int? InvoiceId { get; set; }
        public string? InvoiceNumber { get; set; }
        public string? PaymentMethod { get; set; }
        public string? SmsBody { get; set; }
        public string? ItemName { get; set; }
        public string? ItemType { get; set; }
        public int? FrequencyMonths { get; set; }
    }

    public class MuseCommandResponse
    {
        public string Reply { get; set; } = string.Empty;
        public List<MuseActionDto> ProposedActions { get; set; } = new();
        public List<string> ExecutedActions { get; set; } = new();
        public string? PlanTier { get; set; }
        public int? MonthlyLimit { get; set; }
        public int? UsedThisMonth { get; set; }
        public int? RemainingThisMonth { get; set; }
    }
}
