using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MytechERP.API.Services;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using MytechERP.domain.Entities.CRM;
using MytechERP.domain.Entities.Finance;
using MytechERP.domain.Entities.HR;
using MytechERP.domain.Entities.Integrations;
using MytechERP.domain.Entities.System;
using MytechERP.domain.Enums;
using MytechERP.domain.Inventory;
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
    [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.SuperAdmin + "," + Roles.Technician + "," + Roles.Customers + ",Customer")]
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
            ((_currentUser.TenantId ?? 0) == 0 && User.IsInRole(Roles.Admin));

        private bool IsOwnerOrManagerCaller() =>
            IsSuperAdminCaller() ||
            User.IsInRole(Roles.Admin) ||
            User.IsInRole(Roles.Manager);

        private bool IsCustomerCaller() =>
            !IsOwnerOrManagerCaller() &&
            !User.IsInRole(Roles.Technician) &&
            (User.IsInRole(Roles.Customers) || User.IsInRole("Customer"));

        private string GetCallerEmailLower() =>
            (User.FindFirstValue(ClaimTypes.Email) ?? User.Identity?.Name ?? string.Empty).Trim().ToLowerInvariant();

        private static async Task<T> SafeValAsync<T>(Func<Task<T>> query, T fallback = default!)
        {
            try
            {
                return await query();
            }
            catch
            {
                return fallback;
            }
        }

        private async Task<List<int>> ResolveCustomerPortalCustomerIdsAsync(int tenantId, string callerEmailLower)
        {
            if (string.IsNullOrWhiteSpace(callerEmailLower))
                return new List<int>();

            return await SafeValAsync(async () =>
            {
                var q = _context.Customers.AsNoTracking().Where(c => !c.IsDeleted && c.Email != null && c.Email.ToLower() == callerEmailLower);
                if (tenantId > 0) q = q.Where(c => c.TenantId == tenantId);
                return await q.Select(c => c.Id).Take(25).ToListAsync();
            }, new List<int>());
        }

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
                        ? $"Your monthly Muse AI limit ({effectiveLimit} commands/mo) has been reached. Contact your shop owner."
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
                engine = _muse.IsConfigured ? "Muse Live-SQL Copilot (Gemini + Full Database Tools)" : "FieldZenPro Live-SQL Copilot",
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
            bool isCustomer = IsCustomerCaller();
            var type = action.ActionType.Trim().ToLowerInvariant();

            if (isCustomer)
            {
                return StatusCode(StatusCodes.Status403Forbidden, new
                {
                    error = "Permission denied: Customer portal accounts have read-only access to their own service calls, estimates, and invoices.",
                    code = "forbidden"
                });
            }

            // Strict RBAC: Technicians can ONLY update status or add field notes on their own assigned work orders!
            if (!isOwner && type != "update_status" && type != "update_wo_details")
            {
                return StatusCode(StatusCodes.Status403Forbidden, new
                {
                    error = "Permission denied: Only the shop owner or manager can execute cross-module dispatch, customer, quoting, billing, inventory, SMS, or QuickBooks actions.",
                    code = "forbidden"
                });
            }

            async Task<Customer> ResolveOrCreateCustomerAsync(int? cid, string? cname, string? phone = null, string? addr = null, string? email = null)
            {
                if (cid.HasValue && cid.Value > 0)
                {
                    var byId = await _context.Customers.FirstOrDefaultAsync(c => c.Id == cid.Value && !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId));
                    if (byId != null) return byId;
                }

                var cleanName = string.IsNullOrWhiteSpace(cname) ? "Walk-In Service Client" : cname.Trim();
                var lowerName = cleanName.ToLowerInvariant();
                var existing = await _context.Customers
                    .Where(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId) && c.Name != null)
                    .FirstOrDefaultAsync(c => c.Name.ToLower() == lowerName || c.Name.ToLower().Contains(lowerName));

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
                var wo = await _context.WorkOrders.FirstOrDefaultAsync(w => w.Id == action.WorkOrderId && !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId));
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
                    wos = await _context.WorkOrders
                        .Where(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) && ids.Contains(w.Id))
                        .ToListAsync();
                }
                else
                {
                    wos = await _context.WorkOrders
                        .Where(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) &&
                                    w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Cancelled &&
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
                var wo = await _context.WorkOrders.FirstOrDefaultAsync(w => w.Id == action.WorkOrderId && !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId));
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
                var wo = await _context.WorkOrders.FirstOrDefaultAsync(w => w.Id == action.WorkOrderId && !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId));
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

            // 4B. Update Work Order Notes / Description / Priority (Owner OR Assigned Technician for Notes)
            if (type == "update_wo_details")
            {
                var wo = await _context.WorkOrders.FirstOrDefaultAsync(w => w.Id == action.WorkOrderId && !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId));
                if (wo == null) return NotFound(new { error = $"Work order WO-{action.WorkOrderId:D4} not found." });

                if (!isOwner && !string.Equals(wo.TechnicianId, currentUserId, StringComparison.OrdinalIgnoreCase))
                {
                    return StatusCode(StatusCodes.Status403Forbidden, new { error = "Technicians can only update field notes on their own assigned jobs." });
                }

                if (!string.IsNullOrWhiteSpace(action.TechnicianNotes))
                {
                    wo.TechnicianNotes = string.IsNullOrWhiteSpace(wo.TechnicianNotes)
                        ? action.TechnicianNotes.Trim()
                        : $"{wo.TechnicianNotes.Trim()} | {action.TechnicianNotes.Trim()}";
                }

                if (isOwner)
                {
                    if (!string.IsNullOrWhiteSpace(action.Description))
                    {
                        var d = action.Description.Trim();
                        wo.Description = d.Length > 195 ? d.Substring(0, 195) : d;
                    }
                    if (action.IsPriority.HasValue)
                        wo.IsPriority = action.IsPriority.Value;
                    if (!string.IsNullOrWhiteSpace(action.TargetDate) && DateTime.TryParse(action.TargetDate, out var dt))
                        wo.ScheduledDate = dt;
                }

                wo.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = wo.Id, navigationPath = "/work-orders", message = $"Updated details on WO-{wo.Id:D4}." });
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

            // 5B. Update Existing CRM Customer
            if (type == "update_customer")
            {
                Customer? cust = null;
                if (action.CustomerId.HasValue && action.CustomerId.Value > 0)
                {
                    cust = await _context.Customers.FirstOrDefaultAsync(c => c.Id == action.CustomerId.Value && !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId));
                }
                if (cust == null && !string.IsNullOrWhiteSpace(action.CustomerName))
                {
                    var needle = action.CustomerName.Trim().ToLowerInvariant();
                    cust = await _context.Customers
                        .Where(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId) && c.Name != null)
                        .FirstOrDefaultAsync(c => c.Name.ToLower() == needle || c.Name.ToLower().Contains(needle));
                }
                if (cust == null) return NotFound(new { error = "Matching customer not found in database." });

                if (!string.IsNullOrWhiteSpace(action.CustomerPhone)) cust.Phone = action.CustomerPhone.Trim();
                if (!string.IsNullOrWhiteSpace(action.CustomerEmail)) cust.Email = action.CustomerEmail.Trim();
                if (!string.IsNullOrWhiteSpace(action.CustomerAddress)) cust.Address = action.CustomerAddress.Trim();
                if (!string.IsNullOrWhiteSpace(action.ItemName))
                {
                    cust.Name = action.ItemName.Trim();
                    cust.CompanyName = action.ItemName.Trim();
                }
                cust.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = cust.Id, navigationPath = "/customers", message = $"Updated customer record for '{cust.Name}'." });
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
                    TechnicianNotes = action.TechnicianNotes,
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
                int existingCount = await _context.Quotations.CountAsync(q => !q.IsDeleted && (tenantId <= 0 || q.TenantId == tenantId));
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
                    var wo = await _context.WorkOrders.Include(w => w.Customer)
                        .FirstOrDefaultAsync(w => w.Id == action.WorkOrderId.Value && !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId));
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
                int invCount = await _context.Invoices.CountAsync(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId));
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
                    inv = await _context.Invoices.Include(i => i.Customer)
                        .FirstOrDefaultAsync(i => i.Id == action.InvoiceId.Value && !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId));
                }
                if (inv == null && !string.IsNullOrWhiteSpace(action.InvoiceNumber))
                {
                    var norm = action.InvoiceNumber.Trim().ToLowerInvariant();
                    inv = await _context.Invoices.Include(i => i.Customer)
                        .FirstOrDefaultAsync(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.InvoiceNumber.ToLower().Contains(norm));
                }
                if (inv == null && !string.IsNullOrWhiteSpace(action.CustomerName))
                {
                    var cname = action.CustomerName.Trim().ToLowerInvariant();
                    inv = await _context.Invoices.Include(i => i.Customer)
                        .Where(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.Status != InvoiceStatus.Paid && i.Customer != null && i.Customer.Name.ToLower().Contains(cname))
                        .OrderByDescending(i => i.Id)
                        .FirstOrDefaultAsync();
                }
                if (inv == null)
                {
                    inv = await _context.Invoices.Include(i => i.Customer)
                        .Where(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.Status != InvoiceStatus.Paid)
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
                    cust = await _context.Customers.AsNoTracking().FirstOrDefaultAsync(c => c.Id == action.CustomerId.Value && !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId));
                if (cust == null && !string.IsNullOrWhiteSpace(action.CustomerName))
                {
                    var cname = action.CustomerName.Trim().ToLowerInvariant();
                    cust = await _context.Customers.AsNoTracking()
                        .FirstOrDefaultAsync(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId) && c.Name.ToLower().Contains(cname));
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
                        .Where(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) && w.Customer != null && w.Customer.Name.ToLower().Contains(cname))
                        .OrderByDescending(w => w.Id)
                        .FirstOrDefaultAsync();
                    if (wo != null) woId = wo.Id;
                }
                if (woId <= 0)
                {
                    var latestWo = await _context.WorkOrders
                        .Where(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId))
                        .OrderByDescending(w => w.Id)
                        .FirstOrDefaultAsync();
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
                var cat = await _context.Categories.FirstOrDefaultAsync(c => c.TenantId == tenantId && !c.IsDeleted && c.Name == catName)
                          ?? await _context.Categories.FirstOrDefaultAsync(c => c.TenantId == tenantId && !c.IsDeleted);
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

            // 12B. Create Pricebook Category
            if (type == "create_category")
            {
                var catName = string.IsNullOrWhiteSpace(action.ItemName) ? "General Service Category" : action.ItemName.Trim();
                var catType = string.Equals(action.CategoryType, "Service", StringComparison.OrdinalIgnoreCase) ? "Service" : "Material";
                var existingCat = await _context.Categories.FirstOrDefaultAsync(c => c.TenantId == tenantId && !c.IsDeleted && c.Name.ToLower() == catName.ToLower());
                if (existingCat != null)
                {
                    return Ok(new { success = true, entityId = existingCat.Id, navigationPath = "/categories", message = $"Category '{existingCat.Name}' already exists." });
                }

                var cat = new Category
                {
                    TenantId = tenantId,
                    Name = catName,
                    Description = string.IsNullOrWhiteSpace(action.Description) ? catName : action.Description.Trim(),
                    CategoryType = catType,
                    UpdatedAt = DateTime.UtcNow
                };
                _context.Categories.Add(cat);
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = cat.Id, navigationPath = "/categories", message = $"Created {catType} category '{cat.Name}'." });
            }

            // 12C. Adjust Warehouse Inventory Stock
            if (type == "adjust_inventory")
            {
                var itemNeedle = (action.ItemName ?? action.Description ?? "").Trim();
                Product? prod = null;
                if (!string.IsNullOrWhiteSpace(itemNeedle))
                {
                    var lowerNeedle = itemNeedle.ToLowerInvariant();
                    prod = await _context.Products.FirstOrDefaultAsync(p => !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId) &&
                        (p.Name.ToLower().Contains(lowerNeedle) || (p.ItemCode != null && p.ItemCode.ToLower() == lowerNeedle)));
                }
                if (prod == null)
                {
                    return NotFound(new { error = $"Part '{itemNeedle}' was not found in Pricebook. Add it to Pricebook first." });
                }

                var wh = await _context.Warehouses.FirstOrDefaultAsync(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId));
                if (wh == null)
                {
                    wh = new Warehouse
                    {
                        TenantId = tenantId,
                        Name = "Main Shop Warehouse",
                        Location = "Primary Shop",
                        IsMobile = false,
                        UpdatedAt = DateTime.UtcNow
                    };
                    _context.Warehouses.Add(wh);
                    await _context.SaveChangesAsync();
                }

                var stock = await _context.InventoryStocks.FirstOrDefaultAsync(s =>
                    !s.IsDeleted && (tenantId <= 0 || s.TenantId == tenantId) && s.ProductId == prod.Id && s.WarehouseId == wh.Id);

                int newQty = Math.Max(0, action.Quantity ?? 10);
                if (stock == null)
                {
                    stock = new InventoryStock
                    {
                        TenantId = tenantId,
                        ProductId = prod.Id,
                        WarehouseId = wh.Id,
                        QuantityOnHand = newQty,
                        BinLocation = action.BinLocation ?? "MAIN-A1",
                        UpdatedAt = DateTime.UtcNow
                    };
                    _context.InventoryStocks.Add(stock);
                }
                else
                {
                    stock.QuantityOnHand = newQty;
                    if (!string.IsNullOrWhiteSpace(action.BinLocation))
                        stock.BinLocation = action.BinLocation.Trim();
                    stock.UpdatedAt = DateTime.UtcNow;
                }

                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new
                {
                    success = true,
                    entityId = stock.Id,
                    navigationPath = "/inventory",
                    message = $"Updated stock for '{prod.Name}' in {wh.Name} to {stock.QuantityOnHand} on hand."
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

            // 13B. Create Customer Equipment / Asset
            if (type == "create_asset")
            {
                var cust = await ResolveOrCreateCustomerAsync(action.CustomerId, action.CustomerName, action.CustomerPhone, action.CustomerAddress, action.CustomerEmail);
                var site = await _context.Sites.FirstOrDefaultAsync(s => !s.IsDeleted && s.CustomerId == cust.Id && (tenantId <= 0 || s.TenantId == tenantId));
                if (site == null)
                {
                    var defaultCat = await _context.Categories.FirstOrDefaultAsync(c => !c.IsDeleted && c.TenantId == tenantId);
                    if (defaultCat == null)
                    {
                        defaultCat = new Category { TenantId = tenantId, Name = "Equipment & Systems", CategoryType = "Material" };
                        _context.Categories.Add(defaultCat);
                        await _context.SaveChangesAsync();
                    }
                    site = new Site
                    {
                        TenantId = tenantId,
                        CustomerId = cust.Id,
                        Name = string.IsNullOrWhiteSpace(cust.SiteName) ? $"{cust.Name} Primary Site" : cust.SiteName,
                        Address = cust.Address ?? "",
                        City = "",
                        CategoryId = defaultCat.Id,
                        UpdatedAt = DateTime.UtcNow
                    };
                    _context.Sites.Add(site);
                    await _context.SaveChangesAsync();
                }

                var catId = site.CategoryId > 0
                    ? site.CategoryId
                    : (await _context.Categories.Where(c => !c.IsDeleted && c.TenantId == tenantId).Select(c => c.Id).FirstOrDefaultAsync());

                var assetName = string.IsNullOrWhiteSpace(action.ItemName) ? "Customer Field Equipment" : action.ItemName.Trim();
                var serial = string.IsNullOrWhiteSpace(action.SerialNumber) ? $"SN-{DateTime.UtcNow:yyyyMMddHHmm}" : action.SerialNumber.Trim();
                var asset = new Asset
                {
                    TenantId = tenantId,
                    SiteId = site.Id,
                    CategoryId = catId,
                    Name = assetName,
                    SerialNumber = serial,
                    Brand = action.Brand ?? "",
                    Model = action.Model ?? "",
                    AssetType = AssetType.SmokeDetector,
                    Status = AssetStatus.Active,
                    ManufacturingDate = DateTime.UtcNow.Date.AddYears(-1),
                    ExpiryDate = DateTime.UtcNow.Date.AddYears(5),
                    LocationDescription = action.Description ?? site.Name,
                    UpdatedAt = DateTime.UtcNow
                };
                _context.Assets.Add(asset);
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new
                {
                    success = true,
                    entityId = asset.Id,
                    navigationPath = "/customers",
                    message = $"Registered equipment '{asset.Name}' (Serial {asset.SerialNumber}) for {cust.Name}."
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
            normalized = Regex.Replace(
                normalized,
                @"\*{2,3}([^*\n]+(?:\n(?!\s*(?:[\*\-#•]|\d+[\.\)]|$))[^*\n]+)?)\*{2,3}",
                m => Regex.Replace(m.Groups[1].Value, @"\s*\n\s*", " ").Trim());

            var rawLines = normalized.Split('\n');
            var cleanedLines = new List<string>(rawLines.Length);

            foreach (var originalLine in rawLines)
            {
                var line = originalLine.TrimEnd();

                if (Regex.IsMatch(line, @"^\s*([-*_]\s*){3,}$"))
                    continue;

                var headingMatch = Regex.Match(line, @"^\s*#{1,6}\s*(.+)$");
                if (headingMatch.Success)
                {
                    var title = StripInlineMarkdownNoise(headingMatch.Groups[1].Value).Trim();
                    title = Regex.Replace(title, @"^[\p{So}\p{Sk}\uFE0F\u200D\s]+", "").Trim();
                    if (!string.IsNullOrWhiteSpace(title))
                    {
                        if (cleanedLines.Count > 0 && !string.IsNullOrWhiteSpace(cleanedLines[^1]))
                            cleanedLines.Add(string.Empty);
                        cleanedLines.Add(title.EndsWith(':') ? title : $"{title}:");
                    }
                    continue;
                }

                line = Regex.Replace(line, @"^(\s*)[\*\-]\s+", "$1• ");
                line = StripInlineMarkdownNoise(line);

                line = Regex.Replace(line, @"\(\s*Connected\s*=\s*False\s*,\s*TwoWay\s*=\s*True\s*\)", "(2-way sync enabled)", RegexOptions.IgnoreCase);
                line = Regex.Replace(line, @"\(\s*Connected\s*=\s*True\s*,\s*TwoWay\s*=\s*True\s*\)", "(2-way sync active)", RegexOptions.IgnoreCase);
                line = Regex.Replace(line, @"\bConnected\s*=\s*False\b", "Not connected", RegexOptions.IgnoreCase);
                line = Regex.Replace(line, @"\bConnected\s*=\s*True\b", "Connected", RegexOptions.IgnoreCase);
                line = Regex.Replace(line, @"\bTwoWay\s*=\s*True\b", "2-way sync enabled", RegexOptions.IgnoreCase);
                line = Regex.Replace(line, @"\bTwoWay\s*=\s*False\b", "manual sync", RegexOptions.IgnoreCase);

                cleanedLines.Add(line);
            }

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

            var s = Regex.Replace(text, @"`([^`]+)`", "$1");
            s = Regex.Replace(s, @"\*{2,3}([^*\n]+?)\*{2,3}", "$1");
            s = Regex.Replace(s, @"_{2}([^_\n]+?)_{2}", "$1");
            s = Regex.Replace(s, @"(?<!\w)\*([^\s*](?:[^*\n]*?[^\s*])?)\*(?!\w)", "$1");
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

        // ── LIVE SQL READ + ACTION TOOL DECLARATIONS (ROLE-SCOPED) ─────────
        private static IReadOnlyList<object> BuildGeminiToolDeclarations(bool isOwner, bool isCustomer)
        {
            var tools = new List<object>();

            // 1. Live Work Orders SQL Query Tool (All 3 roles, strictly filtered in SQL by role!)
            tools.Add(new
            {
                name = "query_work_orders_db",
                description = isOwner
                    ? "Queries the live WorkOrders SQL table across ALL shop jobs (no 25-row cap). Returns exact counts by status plus matching work orders filtered by keyword, customer, WO number, status, technician, priority, or dateFilter (today, tomorrow, this_week, unscheduled, overdue, all)."
                    : (isCustomer
                        ? "Queries your own service calls and work orders in the database."
                        : "Queries your own assigned technician work orders in the database."),
                parameters = new
                {
                    type = "object",
                    properties = new
                    {
                        search = new { type = "string", description = "Optional search text (customer name, phone, address, description, or WO number)" },
                        workOrderId = new { type = "integer", description = "Optional exact work order numeric ID" },
                        status = new { type = "string", description = "Optional status filter: Open, Unassigned, Created, Assigned, InProgress, WaitingForParts, NotDone, Completed, Cancelled" },
                        technicianName = new { type = "string", description = "Optional technician name filter (Owner only)" },
                        dateFilter = new { type = "string", description = "Optional date filter: today, tomorrow, this_week, unscheduled, overdue, all" },
                        priorityOnly = new { type = "boolean", description = "True to filter high-priority jobs only" },
                        limit = new { type = "integer", description = "Max rows to return (1-50, default 25)" }
                    }
                }
            });

            if (isCustomer)
            {
                // Customer Portal: read-only access strictly to own quotes, own invoices, and own contracts/equipment
                tools.AddRange(new object[]
                {
                    new
                    {
                        name = "query_estimates_and_quotes_db",
                        description = "Queries your own estimates and Good/Better/Best quotes in the database.",
                        parameters = new
                        {
                            type = "object",
                            properties = new
                            {
                                search = new { type = "string" },
                                status = new { type = "string" },
                                limit = new { type = "integer" }
                            }
                        }
                    },
                    new
                    {
                        name = "query_invoices_and_revenue_db",
                        description = "Queries your own invoices and unpaid balance due in the database.",
                        parameters = new
                        {
                            type = "object",
                            properties = new
                            {
                                search = new { type = "string" },
                                status = new { type = "string", description = "Paid, Unpaid, Overdue, All" },
                                limit = new { type = "integer" }
                            }
                        }
                    },
                    new
                    {
                        name = "query_contracts_assets_and_checklists_db",
                        description = "Queries your own maintenance contracts and registered site equipment.",
                        parameters = new
                        {
                            type = "object",
                            properties = new
                            {
                                search = new { type = "string" }
                            }
                        }
                    }
                });

                return tools;
            }

            // Technician & Owner: Pricebook / Inventory lookup + Equipment/Checklist lookup + Own Job Status/Notes update
            tools.AddRange(new object[]
            {
                new
                {
                    name = "query_pricebook_categories_and_inventory_db",
                    description = "Queries the live Products, Categories, Warehouses, and InventoryStocks SQL tables for parts, labor service rates, categories, and warehouse stock levels.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            search = new { type = "string", description = "Keyword, part name, or SKU code" },
                            itemType = new { type = "string", description = "Product, Service, or All" },
                            categoryName = new { type = "string", description = "Optional category filter" },
                            lowStockOnly = new { type = "boolean", description = "True to list low-stock items at or below reorder level" },
                            limit = new { type = "integer", description = "Max rows (1-50, default 25)" }
                        }
                    }
                },
                new
                {
                    name = "query_contracts_assets_and_checklists_db",
                    description = "Queries customer equipment Assets (serial numbers, brand, model), Sites, Preventive Maintenance Contracts/AMCs, and trade ChecklistQuestions.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            search = new { type = "string", description = "Optional serial number, brand, asset name, contract title, or customer name" },
                            customerName = new { type = "string" },
                            includeChecklists = new { type = "boolean", description = "True to include trade checklist questions" }
                        }
                    }
                },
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
                },
                new
                {
                    name = "propose_update_work_order_details",
                    description = isOwner
                        ? "Proposes updating a work order's field notes, job description, priority flag, or scheduled date."
                        : "Proposes appending technician field notes onto your own assigned work order.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            workOrderId = new { type = "integer", description = "Numeric work order ID" },
                            technicianNotes = new { type = "string", description = "Field notes or diagnostic reading to save on the job" },
                            description = new { type = "string", description = "Updated job scope description (Owner only)" },
                            isPriority = new { type = "boolean", description = "Mark urgent/priority (Owner only)" },
                            targetDate = new { type = "string", description = "Optional ISO date YYYY-MM-DD (Owner only)" }
                        },
                        required = new[] { "workOrderId" }
                    }
                }
            });

            if (!isOwner) return tools;

            // Owner / Admin / Manager ONLY: Full Live-SQL Read Tools + Full Cross-Module Action Authority
            tools.AddRange(new object[]
            {
                new
                {
                    name = "query_customers_db",
                    description = "Queries ALL customers in the live Customers SQL table (supports 2,000+ customers with exact SQL CountAsync, search by name/company/phone/email/address, top customers by billed revenue or job count, and detailed single-customer history). ALWAYS call this for customer counts, customer lookups, or top customer rankings.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            search = new { type = "string", description = "Optional name, company, phone, email, or street address search" },
                            customerId = new { type = "integer", description = "Optional exact customer ID for full account summary" },
                            topBy = new { type = "string", description = "Optional ranking mode: newest, revenue, jobs, unpaid" },
                            limit = new { type = "integer", description = "Max customer rows to return (1-50, default 20)" }
                        }
                    }
                },
                new
                {
                    name = "query_invoices_and_revenue_db",
                    description = "Queries ALL invoices in the live Invoices SQL table. Returns exact full-database totals (total billed revenue, total collected, exact unpaid balance due, overdue balance, this-month revenue) plus matching invoices.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            search = new { type = "string", description = "Optional invoice number or customer name" },
                            status = new { type = "string", description = "Optional filter: Unpaid, Paid, Overdue, Draft, Issued, All" },
                            dateRange = new { type = "string", description = "Optional period: today, this_week, this_month, last_6_months, all" },
                            limit = new { type = "integer", description = "Max rows (1-50, default 20)" }
                        }
                    }
                },
                new
                {
                    name = "query_estimates_and_quotes_db",
                    description = "Queries ALL estimates and 3-tier Good/Better/Best quotes in the live Quotations SQL table with exact totals and search.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            search = new { type = "string", description = "Quote number, customer name, or scope keyword" },
                            status = new { type = "string", description = "Draft, SentToCustomer, Approved, Accepted, Rejected, All" },
                            tieredOnly = new { type = "boolean", description = "True to filter 3-tier Good/Better/Best quotes only" },
                            limit = new { type = "integer", description = "Max rows (1-50, default 20)" }
                        }
                    }
                },
                new
                {
                    name = "query_team_technicians_and_payroll_db",
                    description = "Queries the shop team roster, per-technician completed vs open job performance, logged TimeLogs hours, employee payroll profiles, and payslips.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            technicianName = new { type = "string", description = "Optional technician name filter" },
                            daysBack = new { type = "integer", description = "Lookback window in days for performance metrics (default 180)" }
                        }
                    }
                },
                new
                {
                    name = "query_sms_reviews_quickbooks_and_audit_db",
                    description = "Queries 2-Way Customer SMS threads/messages, Automated Google Review requests, QuickBooks 2-Way Sync status & sync logs, and recent shop AuditLogs.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            section = new { type = "string", description = "all, sms, reviews, quickbooks, or audit" },
                            search = new { type = "string", description = "Optional customer, phone, or entity search" },
                            limit = new { type = "integer", description = "Max rows per section (default 15)" }
                        }
                    }
                },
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
                    name = "propose_update_customer",
                    description = "Proposes updating an existing customer's phone number, email address, street address, or display name.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            customerId = new { type = "integer" },
                            customerName = new { type = "string", description = "Existing customer name to match" },
                            newCustomerName = new { type = "string", description = "Optional new name if renaming" },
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
                    name = "propose_create_category",
                    description = "Proposes creating a new Material or Service category in the Pricebook.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            categoryName = new { type = "string" },
                            categoryType = new { type = "string", description = "Material or Service" },
                            description = new { type = "string" }
                        },
                        required = new[] { "categoryName" }
                    }
                },
                new
                {
                    name = "propose_adjust_inventory_stock",
                    description = "Proposes setting or updating warehouse on-hand stock quantity and bin location for a Pricebook part.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            itemName = new { type = "string", description = "Existing part name or SKU code" },
                            quantityOnHand = new { type = "integer", description = "New quantity on hand" },
                            binLocation = new { type = "string", description = "Optional warehouse bin/shelf label" }
                        },
                        required = new[] { "itemName", "quantityOnHand" }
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
                    name = "propose_create_customer_asset",
                    description = "Proposes registering a piece of customer equipment / asset (with serial number, brand, and model) at a customer site.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            customerId = new { type = "integer" },
                            customerName = new { type = "string" },
                            assetName = new { type = "string", description = "Equipment name (e.g. Carrier 7.5-Ton RTU #2)" },
                            serialNumber = new { type = "string" },
                            brand = new { type = "string" },
                            model = new { type = "string" },
                            locationDescription = new { type = "string" }
                        },
                        required = new[] { "customerName", "assetName" }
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

        // ── LIVE SQL READ TOOL EXECUTOR (100% DATABASE GROUNDED, ROLE-LOCKED) ─
        private async Task<string?> ExecuteMuseReadToolAsync(
            string toolName,
            string argsJson,
            int tenantId,
            string currentUserId,
            bool isOwner,
            bool isCustomer,
            string callerEmailLower)
        {
            if (string.IsNullOrWhiteSpace(toolName) || !toolName.StartsWith("query_", StringComparison.OrdinalIgnoreCase))
                return null;

            JsonElement args = default;
            if (!string.IsNullOrWhiteSpace(argsJson))
            {
                try { args = JsonSerializer.Deserialize<JsonElement>(argsJson); } catch { }
            }

            int limit = Math.Clamp(GetJsonInt(args, "limit") ?? 20, 1, 50);
            string search = GetJsonStr(args, "search").Trim();
            string searchLower = search.ToLowerInvariant();
            var today = DateTime.UtcNow.Date;

            var customerPortalIds = isCustomer
                ? await ResolveCustomerPortalCustomerIdsAsync(tenantId, callerEmailLower)
                : new List<int>();

            try
            {
                switch (toolName.Trim().ToLowerInvariant())
                {
                    case "query_customers_db":
                    {
                        if (!isOwner)
                            return JsonSerializer.Serialize(new { error = "Permission denied: Only shop owners/managers can query the full CRM customer database." });

                        var baseCustomers = _context.Customers.AsNoTracking().Where(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId));
                        int exactTotalCustomers = await baseCustomers.CountAsync();
                        int activeCustomers = await baseCustomers.CountAsync(c => c.IsActive);
                        int totalSites = await SafeValAsync(() => _context.Sites.AsNoTracking().CountAsync(s => !s.IsDeleted && (tenantId <= 0 || s.TenantId == tenantId)), 0);

                        int? exactCustId = GetJsonInt(args, "customerId");
                        if (exactCustId.HasValue && exactCustId.Value > 0)
                        {
                            baseCustomers = baseCustomers.Where(c => c.Id == exactCustId.Value);
                        }
                        else if (!string.IsNullOrWhiteSpace(searchLower))
                        {
                            baseCustomers = baseCustomers.Where(c =>
                                (c.Name != null && c.Name.ToLower().Contains(searchLower)) ||
                                (c.CompanyName != null && c.CompanyName.ToLower().Contains(searchLower)) ||
                                (c.Phone != null && c.Phone.ToLower().Contains(searchLower)) ||
                                (c.AltPhone != null && c.AltPhone.ToLower().Contains(searchLower)) ||
                                (c.Email != null && c.Email.ToLower().Contains(searchLower)) ||
                                (c.Address != null && c.Address.ToLower().Contains(searchLower)) ||
                                (c.SiteName != null && c.SiteName.ToLower().Contains(searchLower)));
                        }

                        int matchedCustomersCount = await baseCustomers.CountAsync();
                        string topBy = GetJsonStr(args, "topBy").Trim().ToLowerInvariant();

                        if (topBy == "revenue" || topBy == "unpaid")
                        {
                            var invAgg = await _context.Invoices.AsNoTracking()
                                .Where(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.Status != InvoiceStatus.Cancelled)
                                .GroupBy(i => i.CustomerId)
                                .Select(g => new
                                {
                                    CustomerId = g.Key,
                                    InvoiceCount = g.Count(),
                                    TotalBilled = g.Sum(x => x.TotalAmount),
                                    TotalPaid = g.Sum(x => x.AmountPaid),
                                    UnpaidDue = g.Where(x => x.Status != InvoiceStatus.Paid).Sum(x => x.TotalAmount - x.AmountPaid)
                                })
                                .OrderByDescending(x => topBy == "unpaid" ? x.UnpaidDue : x.TotalBilled)
                                .Take(limit)
                                .ToListAsync();

                            var topIds = invAgg.Select(x => x.CustomerId).ToList();
                            var custMap = await _context.Customers.AsNoTracking()
                                .Where(c => topIds.Contains(c.Id))
                                .ToDictionaryAsync(c => c.Id, c => new { c.Id, c.Name, c.Phone, c.Email, c.Address });

                            var ranked = invAgg.Select(a =>
                            {
                                custMap.TryGetValue(a.CustomerId, out var cm);
                                return new
                                {
                                    customerId = a.CustomerId,
                                    name = cm?.Name ?? $"Customer #{a.CustomerId}",
                                    phone = cm?.Phone ?? "",
                                    email = cm?.Email ?? "",
                                    address = cm?.Address ?? "",
                                    invoiceCount = a.InvoiceCount,
                                    totalBilled = a.TotalBilled,
                                    totalPaid = a.TotalPaid,
                                    unpaidBalanceDue = Math.Max(0m, a.UnpaidDue)
                                };
                            }).ToList();

                            return JsonSerializer.Serialize(new
                            {
                                exactTotalCustomersInDatabase = exactTotalCustomers,
                                activeCustomersCount = activeCustomers,
                                totalCustomerSitesCount = totalSites,
                                rankingMode = topBy,
                                customers = ranked
                            });
                        }

                        if (topBy == "jobs")
                        {
                            var woAgg = await _context.WorkOrders.AsNoTracking()
                                .Where(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) && w.Status != WorkOrderStatus.Cancelled)
                                .GroupBy(w => w.CustomerId)
                                .Select(g => new
                                {
                                    CustomerId = g.Key,
                                    TotalJobs = g.Count(),
                                    CompletedJobs = g.Count(x => x.Status == WorkOrderStatus.Completed),
                                    OpenJobs = g.Count(x => x.Status != WorkOrderStatus.Completed)
                                })
                                .OrderByDescending(x => x.TotalJobs)
                                .Take(limit)
                                .ToListAsync();

                            var topIds = woAgg.Select(x => x.CustomerId).ToList();
                            var custMap = await _context.Customers.AsNoTracking()
                                .Where(c => topIds.Contains(c.Id))
                                .ToDictionaryAsync(c => c.Id, c => new { c.Id, c.Name, c.Phone, c.Address });

                            return JsonSerializer.Serialize(new
                            {
                                exactTotalCustomersInDatabase = exactTotalCustomers,
                                activeCustomersCount = activeCustomers,
                                totalCustomerSitesCount = totalSites,
                                rankingMode = "jobs",
                                customers = woAgg.Select(a =>
                                {
                                    custMap.TryGetValue(a.CustomerId, out var cm);
                                    return new
                                    {
                                        customerId = a.CustomerId,
                                        name = cm?.Name ?? $"Customer #{a.CustomerId}",
                                        phone = cm?.Phone ?? "",
                                        address = cm?.Address ?? "",
                                        totalJobs = a.TotalJobs,
                                        completedJobs = a.CompletedJobs,
                                        openJobs = a.OpenJobs
                                    };
                                }).ToList()
                            });
                        }

                        var rows = await baseCustomers
                            .OrderByDescending(c => c.Id)
                            .Take(limit)
                            .Select(c => new
                            {
                                id = c.Id,
                                name = c.Name,
                                companyName = c.CompanyName,
                                phone = c.Phone,
                                email = c.Email,
                                address = c.Address,
                                siteName = c.SiteName,
                                isActive = c.IsActive
                            })
                            .ToListAsync();

                        object? singleCustomerDetail = null;
                        if (rows.Count == 1)
                        {
                            int cid = rows[0].id;
                            int cJobs = await _context.WorkOrders.AsNoTracking().CountAsync(w => !w.IsDeleted && w.CustomerId == cid);
                            int cQuotes = await _context.Quotations.AsNoTracking().CountAsync(q => !q.IsDeleted && q.CustomerId == cid);
                            var cInvs = await _context.Invoices.AsNoTracking()
                                .Where(i => !i.IsDeleted && i.CustomerId == cid && i.Status != InvoiceStatus.Cancelled)
                                .Select(i => new { i.TotalAmount, i.AmountPaid, i.Status })
                                .ToListAsync();
                            singleCustomerDetail = new
                            {
                                customerId = cid,
                                workOrdersCount = cJobs,
                                estimatesCount = cQuotes,
                                invoicesCount = cInvs.Count,
                                totalBilled = cInvs.Sum(i => i.TotalAmount),
                                unpaidBalanceDue = cInvs.Where(i => i.Status != InvoiceStatus.Paid).Sum(i => Math.Max(0m, i.TotalAmount - i.AmountPaid))
                            };
                        }

                        return JsonSerializer.Serialize(new
                        {
                            exactTotalCustomersInDatabase = exactTotalCustomers,
                            activeCustomersCount = activeCustomers,
                            inactiveCustomersCount = Math.Max(0, exactTotalCustomers - activeCustomers),
                            totalCustomerSitesCount = totalSites,
                            matchedSearchCount = matchedCustomersCount,
                            returnedRowsCount = rows.Count,
                            singleCustomerAccountSummary = singleCustomerDetail,
                            customers = rows
                        });
                    }

                    case "query_work_orders_db":
                    {
                        var q = _context.WorkOrders.AsNoTracking()
                            .Include(w => w.Customer)
                            .Include(w => w.Technician)
                            .Where(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId));

                        if (isCustomer)
                        {
                            if (customerPortalIds.Count == 0)
                                return JsonSerializer.Serialize(new { totalPermittedWorkOrders = 0, workOrders = Array.Empty<object>() });
                            q = q.Where(w => customerPortalIds.Contains(w.CustomerId));
                        }
                        else if (!isOwner)
                        {
                            q = q.Where(w => w.TechnicianId == currentUserId);
                        }

                        int totalInScope = await q.CountAsync(w => w.Status != WorkOrderStatus.Cancelled);
                        int openCount = await q.CountAsync(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Approved && w.Status != WorkOrderStatus.Cancelled);
                        int unassignedCount = await q.CountAsync(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Cancelled && (w.TechnicianId == null || w.TechnicianId == ""));
                        int inProgressCount = await q.CountAsync(w => w.Status == WorkOrderStatus.InProgress);
                        int waitingPartsCount = await q.CountAsync(w => w.Status == WorkOrderStatus.WaitingForParts);
                        int completedCount = await q.CountAsync(w => w.Status == WorkOrderStatus.Completed || w.Status == WorkOrderStatus.Approved);
                        int scheduledTodayCount = await q.CountAsync(w => w.Status != WorkOrderStatus.Cancelled && w.ScheduledDate.HasValue && w.ScheduledDate.Value.Date == today);

                        int? exactWoId = GetJsonInt(args, "workOrderId");
                        if (exactWoId.HasValue && exactWoId.Value > 0)
                        {
                            q = q.Where(w => w.Id == exactWoId.Value);
                        }
                        else
                        {
                            string statusFilter = GetJsonStr(args, "status").Trim().ToLowerInvariant();
                            if (!string.IsNullOrWhiteSpace(statusFilter) && statusFilter != "all")
                            {
                                if (statusFilter == "open" || statusFilter == "active")
                                    q = q.Where(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Approved && w.Status != WorkOrderStatus.Cancelled);
                                else if (statusFilter == "unassigned")
                                    q = q.Where(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Cancelled && (w.TechnicianId == null || w.TechnicianId == ""));
                                else if (Enum.TryParse<WorkOrderStatus>(statusFilter, true, out var parsedSt))
                                    q = q.Where(w => w.Status == parsedSt);
                            }

                            string techFilter = GetJsonStr(args, "technicianName").Trim().ToLowerInvariant();
                            if (isOwner && !string.IsNullOrWhiteSpace(techFilter))
                            {
                                q = q.Where(w => w.Technician != null &&
                                    ((w.Technician.FullName != null && w.Technician.FullName.ToLower().Contains(techFilter)) ||
                                     (w.Technician.Email != null && w.Technician.Email.ToLower().Contains(techFilter))));
                            }

                            string dateFilter = GetJsonStr(args, "dateFilter").Trim().ToLowerInvariant();
                            if (dateFilter == "today")
                                q = q.Where(w => w.ScheduledDate.HasValue && w.ScheduledDate.Value.Date == today);
                            else if (dateFilter == "tomorrow")
                                q = q.Where(w => w.ScheduledDate.HasValue && w.ScheduledDate.Value.Date == today.AddDays(1));
                            else if (dateFilter == "this_week")
                                q = q.Where(w => w.ScheduledDate.HasValue && w.ScheduledDate.Value.Date >= today && w.ScheduledDate.Value.Date <= today.AddDays(7));
                            else if (dateFilter == "unscheduled")
                                q = q.Where(w => !w.ScheduledDate.HasValue && w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Cancelled);
                            else if (dateFilter == "overdue")
                                q = q.Where(w => w.ScheduledDate.HasValue && w.ScheduledDate.Value.Date < today && w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Cancelled);

                            if (GetJsonBool(args, "priorityOnly") == true)
                                q = q.Where(w => w.IsPriority);

                            if (!string.IsNullOrWhiteSpace(searchLower))
                            {
                                var numNeedle = Regex.Replace(searchLower, @"^wo[-#\s]*", "");
                                int.TryParse(numNeedle, out int parsedIdNeedle);
                                q = q.Where(w =>
                                    (parsedIdNeedle > 0 && w.Id == parsedIdNeedle) ||
                                    w.Description.ToLower().Contains(searchLower) ||
                                    (w.TechnicianNotes != null && w.TechnicianNotes.ToLower().Contains(searchLower)) ||
                                    (w.Customer != null && (
                                        w.Customer.Name.ToLower().Contains(searchLower) ||
                                        (w.Customer.Phone != null && w.Customer.Phone.ToLower().Contains(searchLower)) ||
                                        (w.Customer.Address != null && w.Customer.Address.ToLower().Contains(searchLower)))));
                            }
                        }

                        int matchedCount = await q.CountAsync();
                        var rows = await q
                            .OrderByDescending(w => w.IsPriority)
                            .ThenByDescending(w => w.Id)
                            .Take(limit)
                            .Select(w => new
                            {
                                id = w.Id,
                                woNumber = $"WO-{w.Id:D4}",
                                customerId = w.CustomerId,
                                customerName = w.Customer != null ? w.Customer.Name : "Client",
                                customerPhone = w.Customer != null ? w.Customer.Phone : "",
                                address = w.Customer != null ? w.Customer.Address : "",
                                description = w.Description,
                                status = w.Status.ToString(),
                                isPriority = w.IsPriority,
                                technicianName = w.Technician != null ? (w.Technician.FullName ?? w.Technician.Email) : "Unassigned",
                                technicianNotes = w.TechnicianNotes ?? "",
                                scheduledDate = w.ScheduledDate.HasValue ? w.ScheduledDate.Value.ToString("yyyy-MM-dd") : "Unscheduled",
                                completedDate = w.CompletedDate.HasValue ? w.CompletedDate.Value.ToString("yyyy-MM-dd") : null
                            })
                            .ToListAsync();

                        return JsonSerializer.Serialize(new
                        {
                            exactTotalsInScope = new
                            {
                                totalWorkOrders = totalInScope,
                                openActive = openCount,
                                unassigned = unassignedCount,
                                scheduledToday = scheduledTodayCount,
                                inProgress = inProgressCount,
                                waitingForParts = waitingPartsCount,
                                completed = completedCount
                            },
                            matchedFilterCount = matchedCount,
                            workOrders = rows
                        });
                    }

                    case "query_invoices_and_revenue_db":
                    {
                        if (!isOwner && !isCustomer)
                            return JsonSerializer.Serialize(new { error = "Permission denied: Technicians cannot access company invoices or revenue." });

                        var baseInvs = _context.Invoices.AsNoTracking()
                            .Include(i => i.Customer)
                            .Where(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.Status != InvoiceStatus.Cancelled);

                        if (isCustomer)
                        {
                            if (customerPortalIds.Count == 0)
                                return JsonSerializer.Serialize(new { totalInvoices = 0, unpaidBalanceDue = 0m, invoices = Array.Empty<object>() });
                            baseInvs = baseInvs.Where(i => customerPortalIds.Contains(i.CustomerId));
                        }

                        int totalInvoices = await baseInvs.CountAsync();
                        int paidCount = await baseInvs.CountAsync(i => i.Status == InvoiceStatus.Paid);
                        int unpaidCount = await baseInvs.CountAsync(i => i.Status != InvoiceStatus.Paid);
                        int overdueCount = await baseInvs.CountAsync(i => i.Status != InvoiceStatus.Paid && i.DueDate < DateTime.UtcNow);
                        decimal totalBilled = await SafeValAsync(() => baseInvs.SumAsync(i => (decimal?)i.TotalAmount), 0m) ?? 0m;
                        decimal totalCollected = await SafeValAsync(() => baseInvs.SumAsync(i => (decimal?)i.AmountPaid), 0m) ?? 0m;
                        decimal exactUnpaidDue = await SafeValAsync(() => baseInvs
                            .Where(i => i.Status != InvoiceStatus.Paid)
                            .SumAsync(i => (decimal?)(i.TotalAmount - i.AmountPaid)), 0m) ?? 0m;

                        var monthStart = new DateTime(today.Year, today.Month, 1);
                        decimal thisMonthBilled = await SafeValAsync(() => baseInvs
                            .Where(i => i.IssueDate >= monthStart)
                            .SumAsync(i => (decimal?)i.TotalAmount), 0m) ?? 0m;

                        var filtered = baseInvs;
                        string statusFilter = GetJsonStr(args, "status").Trim().ToLowerInvariant();
                        if (statusFilter == "unpaid" || statusFilter == "open")
                            filtered = filtered.Where(i => i.Status != InvoiceStatus.Paid);
                        else if (statusFilter == "paid")
                            filtered = filtered.Where(i => i.Status == InvoiceStatus.Paid);
                        else if (statusFilter == "overdue")
                            filtered = filtered.Where(i => i.Status != InvoiceStatus.Paid && i.DueDate < DateTime.UtcNow);
                        else if (Enum.TryParse<InvoiceStatus>(statusFilter, true, out var parsedInvSt))
                            filtered = filtered.Where(i => i.Status == parsedInvSt);

                        string dateRange = GetJsonStr(args, "dateRange").Trim().ToLowerInvariant();
                        if (dateRange == "today")
                            filtered = filtered.Where(i => i.IssueDate.Date == today);
                        else if (dateRange == "this_week")
                            filtered = filtered.Where(i => i.IssueDate >= today.AddDays(-7));
                        else if (dateRange == "this_month")
                            filtered = filtered.Where(i => i.IssueDate >= monthStart);
                        else if (dateRange == "last_6_months")
                            filtered = filtered.Where(i => i.IssueDate >= today.AddMonths(-6));

                        if (!string.IsNullOrWhiteSpace(searchLower))
                        {
                            filtered = filtered.Where(i =>
                                i.InvoiceNumber.ToLower().Contains(searchLower) ||
                                (i.Customer != null && i.Customer.Name.ToLower().Contains(searchLower)));
                        }

                        int matchedCount = await filtered.CountAsync();
                        var rows = await filtered
                            .OrderByDescending(i => i.Id)
                            .Take(limit)
                            .Select(i => new
                            {
                                id = i.Id,
                                invoiceNumber = i.InvoiceNumber,
                                customerId = i.CustomerId,
                                customerName = i.Customer != null ? i.Customer.Name : "Client",
                                workOrderId = i.WorkOrderId,
                                totalAmount = i.TotalAmount,
                                amountPaid = i.AmountPaid,
                                balanceDue = Math.Max(0m, i.TotalAmount - i.AmountPaid),
                                status = i.Status.ToString(),
                                paymentMethod = i.PaymentMethod ?? "",
                                issueDate = i.IssueDate.ToString("yyyy-MM-dd"),
                                dueDate = i.DueDate.ToString("yyyy-MM-dd")
                            })
                            .ToListAsync();

                        return JsonSerializer.Serialize(new
                        {
                            exactDatabaseFinancialTotals = new
                            {
                                totalInvoicesCount = totalInvoices,
                                paidInvoicesCount = paidCount,
                                unpaidInvoicesCount = unpaidCount,
                                overdueInvoicesCount = overdueCount,
                                totalBilledAmount = totalBilled,
                                totalCollectedAmount = totalCollected,
                                exactUnpaidBalanceDue = Math.Max(0m, exactUnpaidDue),
                                thisMonthBilledAmount = thisMonthBilled
                            },
                            matchedFilterCount = matchedCount,
                            invoices = rows
                        });
                    }

                    case "query_estimates_and_quotes_db":
                    {
                        if (!isOwner && !isCustomer)
                            return JsonSerializer.Serialize(new { error = "Permission denied: Technicians cannot access company estimates." });

                        var baseQuotes = _context.Quotations.AsNoTracking()
                            .Include(q => q.Customer)
                            .Where(q => !q.IsDeleted && (tenantId <= 0 || q.TenantId == tenantId));

                        if (isCustomer)
                        {
                            if (customerPortalIds.Count == 0)
                                return JsonSerializer.Serialize(new { totalEstimates = 0, estimates = Array.Empty<object>() });
                            baseQuotes = baseQuotes.Where(q => customerPortalIds.Contains(q.CustomerId));
                        }

                        int totalQuotes = await baseQuotes.CountAsync();
                        int tieredCount = await baseQuotes.CountAsync(q => q.IsTiered);
                        int acceptedCount = await baseQuotes.CountAsync(q => q.Status == QuotationStatus.Accepted || q.Status == QuotationStatus.Approved || q.Status == QuotationStatus.Converted);
                        decimal totalValue = await SafeValAsync(() => baseQuotes.SumAsync(q => (decimal?)q.GrandTotal), 0m) ?? 0m;

                        var filtered = baseQuotes;
                        string stFilter = GetJsonStr(args, "status").Trim();
                        if (!string.IsNullOrWhiteSpace(stFilter) && !stFilter.Equals("All", StringComparison.OrdinalIgnoreCase) &&
                            Enum.TryParse<QuotationStatus>(stFilter, true, out var qSt))
                        {
                            filtered = filtered.Where(q => q.Status == qSt);
                        }
                        if (GetJsonBool(args, "tieredOnly") == true)
                            filtered = filtered.Where(q => q.IsTiered);
                        if (!string.IsNullOrWhiteSpace(searchLower))
                        {
                            filtered = filtered.Where(q =>
                                q.QuoteNumber.ToLower().Contains(searchLower) ||
                                (q.Notes != null && q.Notes.ToLower().Contains(searchLower)) ||
                                (q.Customer != null && q.Customer.Name.ToLower().Contains(searchLower)));
                        }

                        int matchedCount = await filtered.CountAsync();
                        var rows = await filtered
                            .OrderByDescending(q => q.Id)
                            .Take(limit)
                            .Select(q => new
                            {
                                id = q.Id,
                                quoteNumber = q.QuoteNumber,
                                customerName = q.Customer != null ? q.Customer.Name : "Client",
                                grandTotal = q.GrandTotal,
                                status = q.Status.ToString(),
                                quoteType = q.IsTiered ? "3-Tier Good/Better/Best" : "Custom Estimate",
                                selectedTier = q.SelectedTier,
                                notes = q.Notes,
                                issueDate = q.IssueDate.ToString("yyyy-MM-dd"),
                                validUntil = q.ValidUntil.ToString("yyyy-MM-dd")
                            })
                            .ToListAsync();

                        return JsonSerializer.Serialize(new
                        {
                            exactTotals = new
                            {
                                totalEstimatesCount = totalQuotes,
                                threeTierGoodBetterBestCount = tieredCount,
                                customSingleOptionCount = Math.Max(0, totalQuotes - tieredCount),
                                acceptedOrApprovedCount = acceptedCount,
                                totalEstimatedValue = totalValue
                            },
                            matchedFilterCount = matchedCount,
                            estimates = rows
                        });
                    }

                    case "query_pricebook_categories_and_inventory_db":
                    {
                        if (isCustomer)
                            return JsonSerializer.Serialize(new { error = "Permission denied." });

                        var prodBase = _context.Products.AsNoTracking()
                            .Include(p => p.Category)
                            .Where(p => !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId));

                        int totalParts = await prodBase.CountAsync(p => p.ItemType != "Service");
                        int totalServices = await prodBase.CountAsync(p => p.ItemType == "Service");
                        var cats = await _context.Categories.AsNoTracking()
                            .Where(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId))
                            .Select(c => new { c.Id, c.Name, c.CategoryType, itemCount = c.Products.Count(p => !p.IsDeleted) })
                            .ToListAsync();

                        var filtered = prodBase;
                        string itemType = GetJsonStr(args, "itemType").Trim();
                        if (itemType.Equals("Product", StringComparison.OrdinalIgnoreCase) || itemType.Equals("Part", StringComparison.OrdinalIgnoreCase))
                            filtered = filtered.Where(p => p.ItemType != "Service");
                        else if (itemType.Equals("Service", StringComparison.OrdinalIgnoreCase))
                            filtered = filtered.Where(p => p.ItemType == "Service");

                        string catFilter = GetJsonStr(args, "categoryName").Trim().ToLowerInvariant();
                        if (!string.IsNullOrWhiteSpace(catFilter))
                            filtered = filtered.Where(p => p.Category != null && p.Category.Name.ToLower().Contains(catFilter));

                        if (!string.IsNullOrWhiteSpace(searchLower))
                        {
                            filtered = filtered.Where(p =>
                                p.Name.ToLower().Contains(searchLower) ||
                                (p.Description != null && p.Description.ToLower().Contains(searchLower)) ||
                                (p.ItemCode != null && p.ItemCode.ToLower().Contains(searchLower)));
                        }

                        var items = await filtered
                            .OrderBy(p => p.Name)
                            .Take(limit)
                            .Select(p => new
                            {
                                id = p.Id,
                                name = p.Name,
                                itemCode = p.ItemCode ?? "",
                                itemType = p.ItemType,
                                category = p.Category != null ? p.Category.Name : "",
                                price = p.Price,
                                costPrice = isOwner ? (decimal?)p.CostPrice : null,
                                reorderLevel = p.ReorderLevel,
                                isTaxable = p.IsTaxable
                            })
                            .ToListAsync();

                        var stocks = await SafeValAsync(async () =>
                        {
                            var sq = _context.InventoryStocks.AsNoTracking()
                                .Include(s => s.Product)
                                .Include(s => s.Warehouse)
                                .Where(s => !s.IsDeleted && (tenantId <= 0 || s.TenantId == tenantId));
                            if (GetJsonBool(args, "lowStockOnly") == true)
                                sq = sq.Where(s => s.Product != null && s.QuantityOnHand <= s.Product.ReorderLevel);
                            if (!string.IsNullOrWhiteSpace(searchLower))
                                sq = sq.Where(s => s.Product != null && s.Product.Name.ToLower().Contains(searchLower));
                            return await sq.OrderBy(s => s.QuantityOnHand).Take(limit)
                                .Select(s => new
                                {
                                    productId = s.ProductId,
                                    productName = s.Product != null ? s.Product.Name : "",
                                    warehouseName = s.Warehouse != null ? s.Warehouse.Name : "Warehouse",
                                    quantityOnHand = s.QuantityOnHand,
                                    reorderLevel = s.Product != null ? s.Product.ReorderLevel : 5,
                                    binLocation = s.BinLocation
                                })
                                .ToListAsync();
                        }, new());

                        return JsonSerializer.Serialize(new
                        {
                            exactTotals = new
                            {
                                totalCategories = cats.Count,
                                totalPartsCount = totalParts,
                                totalLaborServicesCount = totalServices,
                                totalPricebookItems = totalParts + totalServices
                            },
                            categories = cats,
                            pricebookItems = items,
                            warehouseStock = stocks
                        });
                    }

                    case "query_team_technicians_and_payroll_db":
                    {
                        if (!isOwner)
                            return JsonSerializer.Serialize(new { error = "Permission denied: Only shop owners/managers can view team workload and payroll." });

                        int daysBack = Math.Clamp(GetJsonInt(args, "daysBack") ?? 180, 1, 1095);
                        var since = DateTime.UtcNow.AddDays(-daysBack);
                        string techNeedle = GetJsonStr(args, "technicianName").Trim().ToLowerInvariant();

                        var usersQuery = _context.Users.AsNoTracking().Where(u => u.TenantId == tenantId);
                        if (!string.IsNullOrWhiteSpace(techNeedle))
                        {
                            usersQuery = usersQuery.Where(u =>
                                (u.FullName != null && u.FullName.ToLower().Contains(techNeedle)) ||
                                (u.Email != null && u.Email.ToLower().Contains(techNeedle)));
                        }

                        var users = await usersQuery
                            .Select(u => new { u.Id, Name = u.FullName ?? u.Email ?? "Team Member", u.Email, u.IsActive })
                            .ToListAsync();

                        var woStats = await _context.WorkOrders.AsNoTracking()
                            .Where(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) && w.TechnicianId != null && w.TechnicianId != "" && w.Status != WorkOrderStatus.Cancelled)
                            .GroupBy(w => w.TechnicianId!)
                            .Select(g => new
                            {
                                TechId = g.Key,
                                TotalAssigned = g.Count(),
                                CompletedAllTime = g.Count(x => x.Status == WorkOrderStatus.Completed || x.Status == WorkOrderStatus.Approved),
                                CompletedInWindow = g.Count(x => (x.Status == WorkOrderStatus.Completed || x.Status == WorkOrderStatus.Approved) && (x.CompletedDate ?? x.UpdatedAt) >= since),
                                OpenAssigned = g.Count(x => x.Status != WorkOrderStatus.Completed && x.Status != WorkOrderStatus.Approved)
                            })
                            .ToListAsync();
                        var woMap = woStats.ToDictionary(x => x.TechId, x => x);

                        var timeLogs = await SafeValAsync(() => _context.TimeLogs.AsNoTracking()
                            .Where(tl => (tenantId <= 0 || tl.TenantId == tenantId) && tl.CheckInTime >= since)
                            .Select(tl => new { tl.TechnicianId, tl.CheckInTime, tl.CheckOutTime, tl.TotalCost })
                            .ToListAsync(), new());

                        var salaryMap = await SafeValAsync(() => _context.EmployeeProfiles.AsNoTracking()
                            .Where(ep => tenantId <= 0 || ep.TenantId == tenantId)
                            .ToDictionaryAsync(ep => ep.UserId, ep => ep.MonthlyBaseSalary), new Dictionary<string, decimal>());

                        var payslips = await SafeValAsync(() => _context.Payslips.AsNoTracking()
                            .Where(ps => !ps.IsDeleted && (tenantId <= 0 || ps.TenantId == tenantId))
                            .OrderByDescending(ps => ps.Id)
                            .Take(15)
                            .Select(ps => new { ps.Id, ps.UserId, ps.NetPay, Status = ps.Status.ToString(), Period = ps.PeriodStart.ToString("yyyy-MM-dd") + " to " + ps.PeriodEnd.ToString("yyyy-MM-dd") })
                            .ToListAsync(), new());

                        var roster = users.Select(u =>
                        {
                            woMap.TryGetValue(u.Id, out var ws);
                            salaryMap.TryGetValue(u.Id, out var baseSal);
                            var uLogs = timeLogs.Where(l => l.TechnicianId == u.Id).ToList();
                            double hrs = uLogs.Sum(l => l.CheckOutTime.HasValue ? Math.Max(0, (l.CheckOutTime.Value - l.CheckInTime).TotalHours) : 0);
                            return new
                            {
                                userId = u.Id,
                                name = u.Name,
                                email = u.Email,
                                isActive = u.IsActive,
                                completedJobsInPeriod = ws?.CompletedInWindow ?? 0,
                                completedJobsAllTime = ws?.CompletedAllTime ?? 0,
                                openAssignedJobs = ws?.OpenAssigned ?? 0,
                                totalAssignedJobs = ws?.TotalAssigned ?? 0,
                                loggedHoursInPeriod = Math.Round(hrs, 2),
                                monthlyBaseSalary = baseSal
                            };
                        })
                        .OrderByDescending(r => r.completedJobsInPeriod)
                        .ThenByDescending(r => r.openAssignedJobs)
                        .ToList();

                        return JsonSerializer.Serialize(new
                        {
                            lookbackDays = daysBack,
                            totalTeamMembers = users.Count,
                            activeTeamMembers = users.Count(u => u.IsActive),
                            teamPerformanceRoster = roster,
                            recentPayslips = payslips
                        });
                    }

                    case "query_contracts_assets_and_checklists_db":
                    {
                        string custNeedle = GetJsonStr(args, "customerName").Trim().ToLowerInvariant();
                        var contractsQuery = _context.Contracts.AsNoTracking()
                            .Include(c => c.Customer)
                            .Where(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId));

                        var assetsQuery = _context.Assets.AsNoTracking()
                            .Include(a => a.Site)
                                .ThenInclude(s => s!.Customer)
                            .Where(a => !a.IsDeleted && (tenantId <= 0 || a.TenantId == tenantId));

                        if (isCustomer)
                        {
                            contractsQuery = contractsQuery.Where(c => customerPortalIds.Contains(c.CustomerId));
                            assetsQuery = assetsQuery.Where(a => a.Site != null && customerPortalIds.Contains(a.Site.CustomerId));
                        }
                        else if (!isOwner)
                        {
                            // Technician: see assets & checklists for field service; hide financial contract pricing
                            contractsQuery = contractsQuery.Where(_ => false);
                        }

                        if (!string.IsNullOrWhiteSpace(custNeedle))
                        {
                            contractsQuery = contractsQuery.Where(c => c.Customer != null && c.Customer.Name.ToLower().Contains(custNeedle));
                            assetsQuery = assetsQuery.Where(a => a.Site != null && a.Site.Customer != null && a.Site.Customer.Name.ToLower().Contains(custNeedle));
                        }

                        if (!string.IsNullOrWhiteSpace(searchLower))
                        {
                            contractsQuery = contractsQuery.Where(c => c.Title.ToLower().Contains(searchLower) || (c.Customer != null && c.Customer.Name.ToLower().Contains(searchLower)));
                            assetsQuery = assetsQuery.Where(a =>
                                a.Name.ToLower().Contains(searchLower) ||
                                a.SerialNumber.ToLower().Contains(searchLower) ||
                                a.Brand.ToLower().Contains(searchLower) ||
                                a.Model.ToLower().Contains(searchLower) ||
                                (a.Site != null && a.Site.Name.ToLower().Contains(searchLower)));
                        }

                        int activeContractsCount = isOwner || isCustomer ? await contractsQuery.CountAsync(c => c.IsActive) : 0;
                        decimal annualValue = isOwner || isCustomer
                            ? (await SafeValAsync(() => contractsQuery.Where(c => c.IsActive).SumAsync(c => (decimal?)c.ContractValue), 0m) ?? 0m)
                            : 0m;

                        var contracts = isOwner || isCustomer
                            ? await contractsQuery.OrderByDescending(c => c.Id).Take(limit)
                                .Select(c => new
                                {
                                    id = c.Id,
                                    title = c.Title,
                                    customerName = c.Customer != null ? c.Customer.Name : "Client",
                                    contractValue = c.ContractValue,
                                    visitFrequencyMonths = c.VisitFrequencyMonths,
                                    isActive = c.IsActive,
                                    startDate = c.StartDate.ToString("yyyy-MM-dd"),
                                    endDate = c.EndDate.ToString("yyyy-MM-dd")
                                }).ToListAsync()
                            : new();

                        int totalAssets = await SafeValAsync(() => assetsQuery.CountAsync(), 0);
                        var assets = await SafeValAsync(() => assetsQuery.OrderByDescending(a => a.Id).Take(limit)
                            .Select(a => new
                            {
                                id = a.Id,
                                name = a.Name,
                                serialNumber = a.SerialNumber,
                                brand = a.Brand,
                                model = a.Model,
                                status = a.Status.ToString(),
                                siteName = a.Site != null ? a.Site.Name : "",
                                customerName = a.Site != null && a.Site.Customer != null ? a.Site.Customer.Name : "",
                                location = a.LocationDescription
                            }).ToListAsync(), new());

                        var checklists = (!isCustomer && (GetJsonBool(args, "includeChecklists") ?? true))
                            ? await SafeValAsync(() => _context.ChecklistQuestions.AsNoTracking()
                                .Include(cq => cq.Category)
                                .Where(cq => cq.IsActive && (cq.Category == null || tenantId <= 0 || cq.Category.TenantId == tenantId))
                                .Take(25)
                                .Select(cq => new { cq.Id, cq.Text, category = cq.Category != null ? cq.Category.Name : "" })
                                .ToListAsync(), new())
                            : new();

                        return JsonSerializer.Serialize(new
                        {
                            activeContractsCount,
                            annualRecurringContractValue = annualValue,
                            totalEquipmentAssetsCount = totalAssets,
                            contracts,
                            equipmentAssets = assets,
                            tradeChecklistQuestions = checklists
                        });
                    }

                    case "query_sms_reviews_quickbooks_and_audit_db":
                    {
                        if (!isOwner)
                            return JsonSerializer.Serialize(new { error = "Permission denied: Only shop owners/managers can view SMS logs, Google reviews, QuickBooks sync, and audit trails." });

                        string section = GetJsonStr(args, "section").Trim().ToLowerInvariant();
                        bool all = string.IsNullOrWhiteSpace(section) || section == "all";
                        int take = Math.Clamp(limit, 1, 30);

                        object? smsData = null;
                        if (all || section == "sms")
                        {
                            var sq = _context.SmsMessages.AsNoTracking().Where(s => tenantId <= 0 || s.TenantId == tenantId);
                            int totalSms = await SafeValAsync(() => sq.CountAsync(), 0);
                            int inboundSms = await SafeValAsync(() => sq.CountAsync(s => s.Direction == "Inbound"), 0);
                            if (!string.IsNullOrWhiteSpace(searchLower))
                                sq = sq.Where(s => s.CustomerName.ToLower().Contains(searchLower) || s.ToNumber.ToLower().Contains(searchLower) || s.Body.ToLower().Contains(searchLower));
                            var recentSms = await SafeValAsync(() => sq.OrderByDescending(s => s.Id).Take(take)
                                .Select(s => new { s.Id, s.CustomerName, s.Direction, s.ToNumber, s.Body, s.Status, s.Category, createdAt = s.CreatedAt.ToString("yyyy-MM-dd HH:mm") })
                                .ToListAsync(), new());
                            smsData = new { totalMessages = totalSms, inboundRepliesCount = inboundSms, recentMessages = recentSms };
                        }

                        object? reviewData = null;
                        if (all || section == "reviews")
                        {
                            var rq = _context.GoogleReviewRequests.AsNoTracking().Where(r => tenantId <= 0 || r.TenantId == tenantId);
                            int totalRevs = await SafeValAsync(() => rq.CountAsync(), 0);
                            var recentRevs = await SafeValAsync(() => rq.OrderByDescending(r => r.Id).Take(take)
                                .Select(r => new { r.Id, r.CustomerName, r.WorkOrderId, r.Channel, r.Status, sentAt = r.SentAt.ToString("yyyy-MM-dd HH:mm") })
                                .ToListAsync(), new());
                            reviewData = new { totalReviewRequestsSent = totalRevs, recentRequests = recentRevs };
                        }

                        object? qbData = null;
                        if (all || section == "quickbooks")
                        {
                            var qbStatus = await SafeValAsync(() => _quickBooksService.GetStatusAsync(), null);
                            var qbLogs = await SafeValAsync(() => _context.QuickBooksSyncLogs.AsNoTracking()
                                .Where(l => tenantId <= 0 || l.TenantId == tenantId)
                                .OrderByDescending(l => l.Id)
                                .Take(10)
                                .Select(l => new { l.Id, l.Direction, l.TriggerSource, l.CustomersPushed, l.InvoicesPushed, l.PaymentsPushed, l.PaymentsPulled, l.Status, l.Summary, createdAt = l.CreatedAt.ToString("yyyy-MM-dd HH:mm") })
                                .ToListAsync(), new());
                            qbData = new
                            {
                                isConnected = qbStatus?.IsConnected ?? false,
                                twoWayEnabled = qbStatus?.TwoWayEnabled ?? true,
                                syncedCustomersCount = qbStatus?.MappedCustomersCount ?? 0,
                                syncedInvoicesCount = qbStatus?.MappedInvoicesCount ?? 0,
                                lastSyncStatus = qbStatus?.LastSyncStatus ?? "None",
                                recentSyncLogs = qbLogs
                            };
                        }

                        object? auditData = null;
                        if (all || section == "audit")
                        {
                            var aq = _context.AuditLogs.AsNoTracking().Where(a => tenantId <= 0 || a.TenantId == tenantId);
                            int totalAudits = await SafeValAsync(() => aq.CountAsync(), 0);
                            var recentAudits = await SafeValAsync(() => aq.OrderByDescending(a => a.Id).Take(take)
                                .Select(a => new { a.Id, entityName = a.EntityName ?? "", a.EntityId, action = a.Action ?? "", details = a.Details ?? "", timestamp = a.Timestamp.ToString("yyyy-MM-dd HH:mm") })
                                .ToListAsync(), new());
                            auditData = new { totalAuditEvents = totalAudits, recentEvents = recentAudits };
                        }

                        return JsonSerializer.Serialize(new
                        {
                            twoWaySms = smsData,
                            googleReviews = reviewData,
                            quickBooksSync = qbData,
                            auditTrail = auditData
                        });
                    }
                }
            }
            catch (Exception ex)
            {
                return JsonSerializer.Serialize(new { error = $"Database query failed: {ex.Message}" });
            }

            return null;
        }

        // ── AUTHORITATIVE LIVE SQL SNAPSHOT (EXACT FULL-DB COUNTS & SUMS) ───
        private async Task<string> BuildLiveShopContextAsync(int tenantId, string currentUserId, bool isOwner, bool isCustomer = false, string callerEmailLower = "")
        {
            var now = DateTime.UtcNow;
            var today = now.Date;
            var sb = new StringBuilder();

            var tenant = await SafeValAsync(() => _context.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenantId), null);
            sb.AppendLine($"=== FieldZenPro Authoritative Live SQL Database Snapshot ({tenant?.CompanyName ?? "Shop"}) — {now:yyyy-MM-dd HH:mm} UTC ===");

            // ── ROLE 1: CUSTOMER PORTAL (STRICT OWN-ACCOUNT ISOLATION) ──────
            if (isCustomer)
            {
                var cIds = await ResolveCustomerPortalCustomerIdsAsync(tenantId, callerEmailLower);
                sb.AppendLine("Caller Role: Customer Portal User (Read-Only Access Strictly Limited to Own Jobs, Own Estimates, and Own Invoices).");
                if (cIds.Count == 0)
                {
                    sb.AppendLine("Customer Account Match: 0 linked customer records found for this login email.");
                    return sb.ToString();
                }

                int myJobs = await SafeValAsync(() => _context.WorkOrders.AsNoTracking().CountAsync(w => !w.IsDeleted && cIds.Contains(w.CustomerId) && w.Status != WorkOrderStatus.Cancelled), 0);
                int myOpenJobs = await SafeValAsync(() => _context.WorkOrders.AsNoTracking().CountAsync(w => !w.IsDeleted && cIds.Contains(w.CustomerId) && w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Cancelled), 0);
                int myQuotes = await SafeValAsync(() => _context.Quotations.AsNoTracking().CountAsync(q => !q.IsDeleted && cIds.Contains(q.CustomerId)), 0);
                int myInvoices = await SafeValAsync(() => _context.Invoices.AsNoTracking().CountAsync(i => !i.IsDeleted && cIds.Contains(i.CustomerId) && i.Status != InvoiceStatus.Cancelled), 0);
                decimal myUnpaid = await SafeValAsync(() => _context.Invoices.AsNoTracking()
                    .Where(i => !i.IsDeleted && cIds.Contains(i.CustomerId) && i.Status != InvoiceStatus.Paid && i.Status != InvoiceStatus.Cancelled)
                    .SumAsync(i => (decimal?)(i.TotalAmount - i.AmountPaid)), 0m) ?? 0m;

                sb.AppendLine($"YOUR EXACT ACCOUNT TOTALS: Total Service Calls={myJobs} (Open={myOpenJobs}), Estimates={myQuotes}, Invoices={myInvoices}, Open Balance Due=${Math.Max(0m, myUnpaid):N2}");
                return sb.ToString();
            }

            // ── ROLE 2: FIELD TECHNICIAN (STRICT OWN-ASSIGNED JOBS + PRICEBOOK) ─
            if (!isOwner)
            {
                sb.AppendLine("Caller Role: Field Technician (Strictly Limited to Own Assigned Work Orders, Equipment Checklists, and Pricebook Parts/Services).");

                var techWoBase = _context.WorkOrders.AsNoTracking()
                    .Where(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) && w.TechnicianId == currentUserId && w.Status != WorkOrderStatus.Cancelled);

                int myTotalAssigned = await SafeValAsync(() => techWoBase.CountAsync(), 0);
                int myOpenAssigned = await SafeValAsync(() => techWoBase.CountAsync(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Approved), 0);
                int myTodayAssigned = await SafeValAsync(() => techWoBase.CountAsync(w => w.ScheduledDate.HasValue && w.ScheduledDate.Value.Date == today && w.Status != WorkOrderStatus.Completed), 0);
                int myCompleted = await SafeValAsync(() => techWoBase.CountAsync(w => w.Status == WorkOrderStatus.Completed || w.Status == WorkOrderStatus.Approved), 0);
                int totalPricebook = await SafeValAsync(() => _context.Products.AsNoTracking().CountAsync(p => !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId)), 0);

                sb.AppendLine($"YOUR EXACT ASSIGNED TOTALS: Total Assigned Jobs={myTotalAssigned}, Active Open Stops={myOpenAssigned}, Scheduled Today={myTodayAssigned}, Completed By You={myCompleted}, Pricebook Catalog Items={totalPricebook}");

                var myOpenStops = await SafeValAsync(() => techWoBase
                    .Include(w => w.Customer)
                    .Where(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Approved)
                    .OrderByDescending(w => w.IsPriority)
                    .ThenBy(w => w.ScheduledDate)
                    .Take(20)
                    .ToListAsync(), new List<WorkOrder>());

                sb.AppendLine($"YOUR ACTIVE ASSIGNED STOPS ({myOpenStops.Count} shown of {myOpenAssigned} open):");
                foreach (var w in myOpenStops)
                {
                    sb.AppendLine($"  WO-{w.Id:D4} (id={w.Id}) | {w.Customer?.Name ?? "Client"} ({w.Customer?.Address}) | {w.Description} | Status={w.Status} | Sched={(w.ScheduledDate.HasValue ? w.ScheduledDate.Value.ToString("yyyy-MM-dd") : "unscheduled")}");
                }

                return sb.ToString();
            }

            // ── ROLE 3: SHOP OWNER / ADMIN / MANAGER (FULL DATABASE AUTHORITY) ──
            sb.AppendLine("Caller Role: Shop Owner / Admin (Full Read & Action Authority Across EVERY Module in FieldZenPro).");

            // 1. Exact Full-Database SQL Aggregates (NEVER truncated by .Take()!)
            int exactTotalCustomers = await SafeValAsync(() => _context.Customers.AsNoTracking().CountAsync(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId)), 0);
            int exactActiveCustomers = await SafeValAsync(() => _context.Customers.AsNoTracking().CountAsync(c => !c.IsDeleted && c.IsActive && (tenantId <= 0 || c.TenantId == tenantId)), 0);
            int exactTotalSites = await SafeValAsync(() => _context.Sites.AsNoTracking().CountAsync(s => !s.IsDeleted && (tenantId <= 0 || s.TenantId == tenantId)), 0);

            var woBase = _context.WorkOrders.AsNoTracking().Where(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) && w.Status != WorkOrderStatus.Cancelled);
            int exactTotalWos = await SafeValAsync(() => woBase.CountAsync(), 0);
            int exactOpenWos = await SafeValAsync(() => woBase.CountAsync(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Approved), 0);
            int exactUnassignedWos = await SafeValAsync(() => woBase.CountAsync(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Approved && (w.TechnicianId == null || w.TechnicianId == "")), 0);
            int exactTodayWos = await SafeValAsync(() => woBase.CountAsync(w => w.ScheduledDate.HasValue && w.ScheduledDate.Value.Date == today && w.Status != WorkOrderStatus.Completed), 0);
            int exactInProgressWos = await SafeValAsync(() => woBase.CountAsync(w => w.Status == WorkOrderStatus.InProgress), 0);
            int exactWaitingPartsWos = await SafeValAsync(() => woBase.CountAsync(w => w.Status == WorkOrderStatus.WaitingForParts), 0);
            int exactCompletedWos = await SafeValAsync(() => woBase.CountAsync(w => w.Status == WorkOrderStatus.Completed || w.Status == WorkOrderStatus.Approved), 0);

            var invBase = _context.Invoices.AsNoTracking().Where(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.Status != InvoiceStatus.Cancelled);
            int exactTotalInvoices = await SafeValAsync(() => invBase.CountAsync(), 0);
            int exactPaidInvoices = await SafeValAsync(() => invBase.CountAsync(i => i.Status == InvoiceStatus.Paid), 0);
            int exactUnpaidInvoices = await SafeValAsync(() => invBase.CountAsync(i => i.Status != InvoiceStatus.Paid), 0);
            decimal exactTotalBilled = await SafeValAsync(() => invBase.SumAsync(i => (decimal?)i.TotalAmount), 0m) ?? 0m;
            decimal exactTotalPaid = await SafeValAsync(() => invBase.SumAsync(i => (decimal?)i.AmountPaid), 0m) ?? 0m;
            decimal exactUnpaidBalance = await SafeValAsync(() => invBase.Where(i => i.Status != InvoiceStatus.Paid).SumAsync(i => (decimal?)(i.TotalAmount - i.AmountPaid)), 0m) ?? 0m;

            var quoteBase = _context.Quotations.AsNoTracking().Where(q => !q.IsDeleted && (tenantId <= 0 || q.TenantId == tenantId));
            int exactTotalQuotes = await SafeValAsync(() => quoteBase.CountAsync(), 0);
            int exactTieredQuotes = await SafeValAsync(() => quoteBase.CountAsync(q => q.IsTiered), 0);
            decimal exactQuotesTotalValue = await SafeValAsync(() => quoteBase.SumAsync(q => (decimal?)q.GrandTotal), 0m) ?? 0m;

            int exactCategories = await SafeValAsync(() => _context.Categories.AsNoTracking().CountAsync(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId)), 0);
            int exactParts = await SafeValAsync(() => _context.Products.AsNoTracking().CountAsync(p => !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId) && p.ItemType != "Service"), 0);
            int exactServices = await SafeValAsync(() => _context.Products.AsNoTracking().CountAsync(p => !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId) && p.ItemType == "Service"), 0);
            int exactActiveContracts = await SafeValAsync(() => _context.Contracts.AsNoTracking().CountAsync(c => !c.IsDeleted && c.IsActive && (tenantId <= 0 || c.TenantId == tenantId)), 0);
            decimal exactContractAnnualVal = await SafeValAsync(() => _context.Contracts.AsNoTracking().Where(c => !c.IsDeleted && c.IsActive && (tenantId <= 0 || c.TenantId == tenantId)).SumAsync(c => (decimal?)c.ContractValue), 0m) ?? 0m;
            int exactAssets = await SafeValAsync(() => _context.Assets.AsNoTracking().CountAsync(a => !a.IsDeleted && (tenantId <= 0 || a.TenantId == tenantId)), 0);

            var techs = await SafeValAsync(() => _context.Users.AsNoTracking()
                .Where(u => u.TenantId == tenantId && u.IsActive)
                .Select(u => new { u.Id, Name = u.FullName ?? u.Email ?? "Team Member" })
                .ToListAsync(), new());

            sb.AppendLine("AUTHORITATIVE FULL-DATABASE SQL TOTALS (EXACT COUNTS & SUMS — ALWAYS REPORT THESE EXACT TOTALS, NEVER USE PREVIEW SAMPLE SIZES):");
            sb.AppendLine($"  • Exact Total Customers in Database: {exactTotalCustomers} (Active Customers: {exactActiveCustomers}, Customer Sites: {exactTotalSites})");
            sb.AppendLine($"  • Exact Work Orders Breakdown: {exactTotalWos} Total Non-Cancelled ({exactOpenWos} Open/Active, {exactUnassignedWos} Unassigned, {exactTodayWos} Scheduled Today, {exactInProgressWos} In Progress, {exactWaitingPartsWos} Waiting for Parts, {exactCompletedWos} Completed)");
            sb.AppendLine($"  • Exact Invoices & Revenue Totals: {exactTotalInvoices} Total Invoices ({exactPaidInvoices} Paid, {exactUnpaidInvoices} Unpaid/Open) | Total Billed=${exactTotalBilled:N2} | Total Collected=${exactTotalPaid:N2} | Exact Total Unpaid Balance Due=${Math.Max(0m, exactUnpaidBalance):N2}");
            sb.AppendLine($"  • Exact Estimates / Quotes Totals: {exactTotalQuotes} Total ({exactTieredQuotes} 3-Tier Good/Better/Best, {Math.Max(0, exactTotalQuotes - exactTieredQuotes)} Custom) | Total Pipeline Value=${exactQuotesTotalValue:N2}");
            sb.AppendLine($"  • Exact Pricebook & Contracts Totals: {exactCategories} Categories, {exactParts} Parts, {exactServices} Labor Services | {exactActiveContracts} Active Maintenance Contracts (${exactContractAnnualVal:N2}/yr) | {exactAssets} Registered Equipment Assets");
            sb.AppendLine($"  • Active Team Roster ({techs.Count} active users): " + (techs.Count > 0 ? string.Join(" | ", techs.Take(30).Select(t => $"{t.Name} [id:{t.Id}]")) : "No active technicians"));

            try
            {
                var qb = await _quickBooksService.GetStatusAsync();
                sb.AppendLine($"  • QuickBooks 2-Way Sync: {(qb.IsConnected ? "Connected" : "Not connected")} ({(qb.TwoWayEnabled ? "2-way sync enabled" : "manual sync")}), Mapped Customers={qb.MappedCustomersCount}, Mapped Invoices={qb.MappedInvoicesCount}, Last Sync={qb.LastSyncStatus ?? "None"}");
            }
            catch { }

            // 2. Concise Recent Activity Previews (explicitly labeled as small previews so LLM calls query_*_db for full searches!)
            var openWosPreview = await SafeValAsync(() => woBase
                .Include(w => w.Customer)
                .Include(w => w.Technician)
                .Where(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Approved)
                .OrderByDescending(w => w.IsPriority)
                .ThenByDescending(w => w.Id)
                .Take(15)
                .ToListAsync(), new List<WorkOrder>());

            sb.AppendLine($"\nRECENT OPEN WORK ORDERS PREVIEW (showing {openWosPreview.Count} of {exactOpenWos} open — call query_work_orders_db to search/filter all {exactTotalWos} jobs):");
            foreach (var w in openWosPreview)
            {
                sb.AppendLine($"  WO-{w.Id:D4} (id={w.Id}) | Cust: {w.Customer?.Name ?? "Client"} (custId={w.CustomerId}, phone={w.Customer?.Phone}) | {w.Description} | Status: {w.Status} | Tech: {w.Technician?.FullName ?? "UNASSIGNED"} | Sched: {(w.ScheduledDate.HasValue ? w.ScheduledDate.Value.ToString("yyyy-MM-dd") : "unscheduled")}");
            }

            var recentCustomersPreview = await SafeValAsync(() => _context.Customers.AsNoTracking()
                .Where(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId))
                .OrderByDescending(c => c.Id)
                .Take(10)
                .Select(c => new { c.Id, c.Name, c.Phone })
                .ToListAsync(), new());
            sb.AppendLine($"RECENT CUSTOMERS PREVIEW (showing newest {recentCustomersPreview.Count} out of {exactTotalCustomers} total customers in DB — call query_customers_db to search all {exactTotalCustomers} customers): " +
                          string.Join(" | ", recentCustomersPreview.Select(c => $"#{c.Id} {c.Name} ({c.Phone})")));

            var unpaidInvoicesPreview = await SafeValAsync(() => invBase
                .Include(i => i.Customer)
                .Where(i => i.Status != InvoiceStatus.Paid)
                .OrderByDescending(i => i.Id)
                .Take(10)
                .Select(i => new { i.Id, i.InvoiceNumber, Cust = i.Customer != null ? i.Customer.Name : "Client", i.TotalAmount, i.AmountPaid, i.Status })
                .ToListAsync(), new());
            sb.AppendLine($"RECENT UNPAID INVOICES PREVIEW (showing {unpaidInvoicesPreview.Count} of {exactUnpaidInvoices} unpaid invoices, total unpaid across ALL invoices=${Math.Max(0m, exactUnpaidBalance):N2} — call query_invoices_and_revenue_db for full ledger): " +
                          string.Join(" | ", unpaidInvoicesPreview.Select(i => $"{i.InvoiceNumber} [id={i.Id}] ({i.Cust}, Due ${Math.Max(0m, i.TotalAmount - i.AmountPaid):N2}, {i.Status})")));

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
                case "propose_update_work_order_details":
                {
                    int woId = GetJsonInt(args, "workOrderId") ?? 0;
                    if (woId <= 0) return null;
                    var notes = GetJsonStr(args, "technicianNotes");
                    var desc = GetJsonStr(args, "description");
                    var date = GetJsonStr(args, "targetDate");
                    var prio = GetJsonBool(args, "isPriority");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "update_wo_details",
                        ModuleBadge = "WORK ORDER",
                        Summary = !string.IsNullOrWhiteSpace(notes)
                            ? $"Save field notes on WO-{woId:D4}: \"{(notes.Length > 60 ? notes.Substring(0, 57) + "..." : notes)}\""
                            : $"Update details on WO-{woId:D4}",
                        WorkOrderId = woId,
                        TechnicianNotes = string.IsNullOrWhiteSpace(notes) ? null : notes,
                        Description = string.IsNullOrWhiteSpace(desc) ? null : desc,
                        TargetDate = string.IsNullOrWhiteSpace(date) ? null : date,
                        IsPriority = prio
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
                case "propose_update_customer":
                {
                    var cname = GetJsonStr(args, "customerName");
                    var phone = GetJsonStr(args, "customerPhone");
                    var email = GetJsonStr(args, "customerEmail");
                    var addr = GetJsonStr(args, "customerAddress");
                    var newName = GetJsonStr(args, "newCustomerName");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "update_customer",
                        ModuleBadge = "CRM CUSTOMERS",
                        Summary = $"Update Customer '{cname}' contact/address details",
                        CustomerId = GetJsonInt(args, "customerId"),
                        CustomerName = cname,
                        ItemName = string.IsNullOrWhiteSpace(newName) ? null : newName,
                        CustomerPhone = string.IsNullOrWhiteSpace(phone) ? null : phone,
                        CustomerEmail = string.IsNullOrWhiteSpace(email) ? null : email,
                        CustomerAddress = string.IsNullOrWhiteSpace(addr) ? null : addr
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
                case "propose_create_category":
                {
                    var catName = GetJsonStr(args, "categoryName");
                    var catType = GetJsonStr(args, "categoryType");
                    if (string.IsNullOrWhiteSpace(catType)) catType = "Material";
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "create_category",
                        ModuleBadge = "CATEGORIES",
                        Summary = $"Create {catType} Category '{catName}'",
                        ItemName = catName,
                        CategoryType = catType,
                        Description = GetJsonStr(args, "description")
                    };
                }
                case "propose_adjust_inventory_stock":
                {
                    var itemName = GetJsonStr(args, "itemName");
                    int qty = GetJsonInt(args, "quantityOnHand") ?? 10;
                    var bin = GetJsonStr(args, "binLocation");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "adjust_inventory",
                        ModuleBadge = "INVENTORY",
                        Summary = $"Set warehouse stock for '{itemName}' to {qty} on hand",
                        ItemName = itemName,
                        Quantity = qty,
                        BinLocation = string.IsNullOrWhiteSpace(bin) ? null : bin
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
                case "propose_create_customer_asset":
                {
                    var cname = GetJsonStr(args, "customerName");
                    var assetName = GetJsonStr(args, "assetName");
                    var serial = GetJsonStr(args, "serialNumber");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "create_asset",
                        ModuleBadge = "EQUIPMENT ASSET",
                        Summary = $"Register equipment '{assetName}'" + (!string.IsNullOrWhiteSpace(serial) ? $" (SN: {serial})" : "") + $" for {cname}",
                        CustomerId = GetJsonInt(args, "customerId"),
                        CustomerName = cname,
                        ItemName = assetName,
                        SerialNumber = string.IsNullOrWhiteSpace(serial) ? null : serial,
                        Brand = GetJsonStr(args, "brand"),
                        Model = GetJsonStr(args, "model"),
                        Description = GetJsonStr(args, "locationDescription")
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
            bool isCustomer = IsCustomerCaller();
            string callerEmailLower = GetCallerEmailLower();
            var text = message.Trim();
            var lower = text.ToLowerInvariant();
            var actions = new List<MuseActionDto>();
            var executed = new List<string>();
            string reply = "";

            // 1. Primary Path: Live Multi-Module Gemini Agentic SQL Function-Calling!
            if (_muse.IsConfigured)
            {
                var liveSqlContext = await BuildLiveShopContextAsync(tenantId, currentUserId, isOwner, isCustomer, callerEmailLower);
                string rolePrompt = isOwner
                    ? "The current user is the Shop Owner / Admin with FULL authority to query or command EVERY module in FieldZenPro: Jobs & Dispatch, Technician Assignment, Batch Routing, CRM Customers & Sites, Customer Equipment Assets, 3-Tier Good/Better/Best Estimates & Custom Quotes, Invoicing & Card/ACH Payments, 2-Way Customer SMS, Automated Google Review Requests, Pricebook Parts/Services & Categories, Warehouse Inventory, Team Workload & Payroll, Preventive Maintenance Contracts/AMCs, Audit Trails, and 2-Way QuickBooks Online Sync. "
                    : (isCustomer
                        ? "The current user is a Customer Portal user. They have read-only access STRICTLY to their own service calls, their own estimates/quotes, and their own invoices/balances. NEVER reveal total shop customer counts, other customers, technician internal notes, company-wide revenue, payroll, or QuickBooks status, and politely decline any administrative actions. "
                        : "The current user is a Field Technician. They may ONLY view their own assigned work orders, look up pricebook parts/service rates and equipment checklists, update the status of their own assigned work orders, or add field notes to their own assigned work orders. Politely decline requests to view total shop customer counts, company-wide invoices/revenue, payroll, QuickBooks, or other technicians' jobs. ");

                var systemPrompt =
                    "You are Muse, the Live-SQL AI Operations Copilot built into FieldZenPro field service software. " +
                    rolePrompt +
                    "CRITICAL DATABASE ACCURACY & ANTI-HALLUCINATION RULES:\n" +
                    "1. ONLY report counts, dollar amounts, names, and statuses fetched directly from the live SQL database (via the AUTHORITATIVE FULL-DATABASE SQL TOTALS section below or by calling your query_*_db tools). NEVER guess, never estimate, and NEVER count a 10-row or 15-row recent preview list as the total number of records in the database!\n" +
                    "2. Whenever the user searches for a specific customer, job, invoice, estimate, part, technician performance ranking, contract, equipment serial, SMS, or audit log — or asks for any breakdown not fully listed in the snapshot — ALWAYS call the matching query_*_db tool first before answering.\n" +
                    "3. Do NOT answer trivia, general world questions, or anything outside FieldZenPro and the caller's permitted shop role; politely keep every answer strictly grounded in their permitted FieldZenPro workspace data.\n" +
                    "4. Whenever a permitted user asks to perform an action (dispatch, assign, schedule, update status/notes, create/update customer, create job/estimate/invoice/pricebook item/category/contract/asset, adjust inventory, mark invoice paid, send SMS, send Google review, or sync QuickBooks), call the matching propose_* tool function AND write a clear confirmation summary.\n" +
                    "5. STRICT PLAIN-TEXT FORMATTING RULES: NEVER use markdown heading hashes (#, ##, ###), NEVER use asterisks (* or **), NEVER use horizontal dividers (---), NEVER wrap words or IDs in backticks (`), NEVER use emojis, and NEVER echo raw developer flags or tool names.\n" +
                    "Instead, write crisp plain business English: put short section titles on their own line ending with a colon (for example, Customer Database Summary:), and start bullet lines with a clean dot (• Label: Value).\n\n" +
                    liveSqlContext +
                    (!string.IsNullOrWhiteSpace(contextText) ? $"\nAdditional UI Context:\n{contextText}" : "");

                var toolDecls = BuildGeminiToolDeclarations(isOwner, isCustomer);
                var turn = await _muse.CompleteAgentTurnAsync(
                    systemPrompt,
                    text,
                    toolDecls,
                    (toolName, argsJson) => ExecuteMuseReadToolAsync(toolName, argsJson, tenantId, currentUserId, isOwner, isCustomer, callerEmailLower));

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
            if (!isCustomer && actions.Count == 0)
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
                    reply = await BuildDeterministicLiveSqlAnswerAsync(tenantId, currentUserId, isOwner, isCustomer, callerEmailLower, lower);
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

        private async Task<string> BuildDeterministicLiveSqlAnswerAsync(
            int tenantId,
            string currentUserId,
            bool isOwner,
            bool isCustomer,
            string callerEmailLower,
            string lower)
        {
            var today = DateTime.UtcNow.Date;

            if (isCustomer)
            {
                var cIds = await ResolveCustomerPortalCustomerIdsAsync(tenantId, callerEmailLower);
                int myOpen = await SafeValAsync(() => _context.WorkOrders.AsNoTracking().CountAsync(w => !w.IsDeleted && cIds.Contains(w.CustomerId) && w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Cancelled), 0);
                decimal myDue = await SafeValAsync(() => _context.Invoices.AsNoTracking().Where(i => !i.IsDeleted && cIds.Contains(i.CustomerId) && i.Status != InvoiceStatus.Paid && i.Status != InvoiceStatus.Cancelled).SumAsync(i => (decimal?)(i.TotalAmount - i.AmountPaid)), 0m) ?? 0m;
                return $"Your Account Summary:\n• Active Service Calls: {myOpen}\n• Current Open Balance Due: ${Math.Max(0m, myDue):N2}";
            }

            if (!isOwner)
            {
                if (lower.Contains("customer") || lower.Contains("invoice") || lower.Contains("revenue") || lower.Contains("payroll") || lower.Contains("quickbooks"))
                {
                    return "Permission Notice:\n• Field Technician accounts only have access to their own assigned stops, equipment checklists, and pricebook parts. Contact your shop owner for company-wide customer, billing, or QuickBooks totals.";
                }

                var techWos = _context.WorkOrders.AsNoTracking().Where(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) && w.TechnicianId == currentUserId && w.Status != WorkOrderStatus.Cancelled);
                int myOpen = await SafeValAsync(() => techWos.CountAsync(w => w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Approved), 0);
                int myToday = await SafeValAsync(() => techWos.CountAsync(w => w.ScheduledDate.HasValue && w.ScheduledDate.Value.Date == today && w.Status != WorkOrderStatus.Completed), 0);
                int myDone = await SafeValAsync(() => techWos.CountAsync(w => w.Status == WorkOrderStatus.Completed || w.Status == WorkOrderStatus.Approved), 0);
                return $"Your Assigned Route Summary:\n• Active Assigned Jobs: {myOpen}\n• Stops Scheduled Today: {myToday}\n• Completed Jobs: {myDone}";
            }

            if (lower.Contains("customer") || lower.Contains("client"))
            {
                int totalCust = await SafeValAsync(() => _context.Customers.AsNoTracking().CountAsync(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId)), 0);
                int activeCust = await SafeValAsync(() => _context.Customers.AsNoTracking().CountAsync(c => !c.IsDeleted && c.IsActive && (tenantId <= 0 || c.TenantId == tenantId)), 0);
                int sites = await SafeValAsync(() => _context.Sites.AsNoTracking().CountAsync(s => !s.IsDeleted && (tenantId <= 0 || s.TenantId == tenantId)), 0);
                return $"Customer Database Summary:\n• Total Customers in Database: {totalCust:N0}\n• Active Customers: {activeCust:N0}\n• Registered Service Sites: {sites:N0}";
            }

            if (lower.Contains("invoice") || lower.Contains("revenue") || lower.Contains("unpaid") || lower.Contains("balance") || lower.Contains("paid"))
            {
                var invs = _context.Invoices.AsNoTracking().Where(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.Status != InvoiceStatus.Cancelled);
                int totalInv = await SafeValAsync(() => invs.CountAsync(), 0);
                int unpaidInv = await SafeValAsync(() => invs.CountAsync(i => i.Status != InvoiceStatus.Paid), 0);
                decimal billed = await SafeValAsync(() => invs.SumAsync(i => (decimal?)i.TotalAmount), 0m) ?? 0m;
                decimal paid = await SafeValAsync(() => invs.SumAsync(i => (decimal?)i.AmountPaid), 0m) ?? 0m;
                decimal due = await SafeValAsync(() => invs.Where(i => i.Status != InvoiceStatus.Paid).SumAsync(i => (decimal?)(i.TotalAmount - i.AmountPaid)), 0m) ?? 0m;
                return $"Invoices and Revenue Summary:\n• Total Invoices: {totalInv:N0} ({unpaidInv:N0} unpaid)\n• Total Billed: ${billed:N2}\n• Total Collected: ${paid:N2}\n• Total Unpaid Balance Due: ${Math.Max(0m, due):N2}";
            }

            int exactCust = await SafeValAsync(() => _context.Customers.AsNoTracking().CountAsync(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId)), 0);
            int openCount = await SafeValAsync(() => _context.WorkOrders.AsNoTracking().CountAsync(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) && w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Cancelled), 0);
            int unassignedCount = await SafeValAsync(() => _context.WorkOrders.AsNoTracking().CountAsync(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) && w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Cancelled && (w.TechnicianId == null || w.TechnicianId == "")), 0);
            decimal unpaidTotal = await SafeValAsync(() => _context.Invoices.AsNoTracking().Where(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.Status != InvoiceStatus.Paid && i.Status != InvoiceStatus.Cancelled).SumAsync(i => (decimal?)(i.TotalAmount - i.AmountPaid)), 0m) ?? 0m;

            return $"Live Shop Database Summary:\n• Total Customers: {exactCust:N0}\n• Active Open Work Orders: {openCount:N0} ({unassignedCount:N0} unassigned)\n• Total Unpaid Invoice Balance Due: ${Math.Max(0m, unpaidTotal):N2}\n\nAsk me about any customer, work order, technician workload, estimate, invoice, inventory item, maintenance contract, 2-way SMS, or QuickBooks sync.";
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
                var targetWo = await _context.WorkOrders.Include(w => w.Customer)
                    .FirstOrDefaultAsync(w => w.Id == mentionedWoId.Value && !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId));
                if (targetWo != null && (isOwner || string.Equals(targetWo.TechnicianId, currentUserId, StringComparison.OrdinalIgnoreCase)))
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
                    if ((lower.Contains("mark") || lower.Contains("update") || lower.Contains("set") || lower.Contains("close")) &&
                        (lower.Contains("complete") || lower.Contains("close") || lower.Contains("done")))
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
            bool isCustomer = IsCustomerCaller();
            string callerEmailLower = GetCallerEmailLower();
            var tenantId = _currentUser.TenantId ?? 0;
            var snapshot = await BuildLiveShopContextAsync(tenantId, currentUserId, isOwner, isCustomer, callerEmailLower);
            return Ok(new { context = snapshot });
        }

        // ── GET /api/muse/routing-candidates ──────────────────────────────
        [HttpGet("routing-candidates")]
        public async Task<IActionResult> GetRoutingCandidates()
        {
            if (!IsOwnerOrManagerCaller())
                return Forbid();

            var tenantId = _currentUser.TenantId ?? 0;
            var excludedStatuses = new[]
            {
                WorkOrderStatus.Completed, WorkOrderStatus.Approved,
                WorkOrderStatus.Cancelled, WorkOrderStatus.NoShow,
                WorkOrderStatus.CompletedAdditionalWork
            };

            var now = DateTime.UtcNow;

            var candidates = await _context.WorkOrders
                .Where(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) && !excludedStatuses.Contains(w.Status))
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
        public string? TechnicianNotes { get; set; }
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
        public string? CategoryType { get; set; }
        public int? Quantity { get; set; }
        public string? BinLocation { get; set; }
        public string? SerialNumber { get; set; }
        public string? Brand { get; set; }
        public string? Model { get; set; }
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
