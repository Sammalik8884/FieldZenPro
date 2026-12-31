using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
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
using System.Text.Json.Nodes;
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
        private readonly UserManager<AppUser> _userManager;
        private readonly RoleManager<IdentityRole> _roleManager;
        private readonly IEmailService _emailService;

        public MuseController(
            IMuseService muse,
            ApplicationDbContext context,
            ICurrentUserService currentUser,
            ISubscriptionService subscriptions,
            ISmsService smsService,
            IGoogleReviewService googleReviewService,
            IQuickBooksSyncService quickBooksService,
            UserManager<AppUser> userManager,
            RoleManager<IdentityRole> roleManager,
            IEmailService emailService)
        {
            _muse = muse;
            _context = context;
            _currentUser = currentUser;
            _subscriptions = subscriptions;
            _smsService = smsService;
            _googleReviewService = googleReviewService;
            _quickBooksService = quickBooksService;
            _userManager = userManager;
            _roleManager = roleManager;
            _emailService = emailService;
        }

        private async Task<TenantProfile> GetOrCreateTenantProfileAsync(int tenantId)
        {
            var profile = await _context.TenantProfiles.FirstOrDefaultAsync(tp => tp.TenantId == tenantId);
            if (profile != null) return profile;

            var tenant = await _context.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenantId);
            profile = new TenantProfile
            {
                TenantId = tenantId,
                CompanyName = tenant?.CompanyName ?? (tenantId == 0 ? "FieldZenPro Master HQ" : $"Workspace #{tenantId}"),
                CompanyEmail = tenant?.WeeklyReportEmail ?? string.Empty,
                TradePreset = "general",
                UiMode = "simple",
                BrandColor = "#1E3A8A",
                CustomizationJson = "{}",
                UpdatedAt = DateTime.UtcNow
            };
            _context.TenantProfiles.Add(profile);
            await _context.SaveChangesAsync();
            return profile;
        }

        private async Task EnsureOptionalModulesEnabledAsync(int tenantId, IEnumerable<string>? enableKeys, IEnumerable<string>? disableKeys = null)
        {
            var profile = await GetOrCreateTenantProfileAsync(tenantId);
            JsonObject root;
            try
            {
                root = (!string.IsNullOrWhiteSpace(profile.CustomizationJson) && profile.CustomizationJson != "{}"
                    ? JsonNode.Parse(profile.CustomizationJson) as JsonObject
                    : null) ?? new JsonObject();
            }
            catch
            {
                root = new JsonObject();
            }

            var mods = root["enabledModules"] as JsonObject ?? new JsonObject();
            string[] allKnown = { "quotes", "contracts", "inventory", "procurement", "assets", "checklists", "payroll", "chaseList", "museAi" };

            bool changed = false;
            if (enableKeys != null)
            {
                foreach (var raw in enableKeys)
                {
                    var k = (raw ?? "").Trim();
                    if (string.IsNullOrWhiteSpace(k)) continue;
                    if (k.Equals("all", StringComparison.OrdinalIgnoreCase))
                    {
                        foreach (var ak in allKnown) mods[ak] = true;
                        changed = true;
                        continue;
                    }
                    var matched = allKnown.FirstOrDefault(a => a.Equals(k, StringComparison.OrdinalIgnoreCase)) ?? k;
                    mods[matched] = true;
                    changed = true;
                }
            }

            if (disableKeys != null)
            {
                foreach (var raw in disableKeys)
                {
                    var k = (raw ?? "").Trim();
                    if (string.IsNullOrWhiteSpace(k)) continue;
                    var matched = allKnown.FirstOrDefault(a => a.Equals(k, StringComparison.OrdinalIgnoreCase)) ?? k;
                    mods[matched] = false;
                    changed = true;
                }
            }

            if (changed)
            {
                root["customExplicit"] = true;
                root["enabledModules"] = mods;
                profile.CustomizationJson = root.ToJsonString();
                profile.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
            }
        }

        private static JsonElement ParsePayload(MuseActionDto action)
        {
            if (!string.IsNullOrWhiteSpace(action.PayloadJson))
            {
                try { return JsonSerializer.Deserialize<JsonElement>(action.PayloadJson); } catch { }
            }
            return default;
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
                else if (st == WorkOrderStatus.NoShow && isOwner)
                {
                    var existingInv = await _context.Invoices.FirstOrDefaultAsync(i => !i.IsDeleted && i.WorkOrderId == wo.Id);
                    if (existingInv == null)
                    {
                        var tp = await GetOrCreateTenantProfileAsync(tenantId);
                        decimal laborFee = tp.NoShowLaborFee > 0 ? tp.NoShowLaborFee : 45m;
                        decimal truckFee = tp.NoShowTruckFee > 0 ? tp.NoShowTruckFee : 40m;
                        decimal sub = laborFee + truckFee;
                        decimal tax = Math.Round(sub * (tp.TaxRate > 1m ? tp.TaxRate / 100m : tp.TaxRate), 2);
                        int cnt = await _context.Invoices.CountAsync(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId));
                        _context.Invoices.Add(new Invoice
                        {
                            TenantId = tenantId,
                            CustomerId = wo.CustomerId,
                            WorkOrderId = wo.Id,
                            InvoiceNumber = $"NS-{DateTime.UtcNow:yyyyMMdd}-{(cnt + 1):D3}",
                            IssueDate = DateTime.UtcNow,
                            DueDate = DateTime.UtcNow.AddDays(7),
                            SubTotal = sub,
                            TaxAmount = tax,
                            TotalAmount = sub + tax,
                            AmountPaid = 0m,
                            Status = InvoiceStatus.Issued,
                            PublicPayToken = Guid.NewGuid().ToString("N").Substring(0, 16),
                            UpdatedAt = DateTime.UtcNow,
                            Items = new List<InvoiceItem>
                            {
                                new InvoiceItem { TenantId = tenantId, Description = "No-Show Dispatch & Labor Fee", Quantity = 1m, UnitPrice = laborFee, TotalPrice = laborFee, ItemCategory = ItemCategory.LaborOrService },
                                new InvoiceItem { TenantId = tenantId, Description = "No-Show Service Truck Fee", Quantity = 1m, UnitPrice = truckFee, TotalPrice = truckFee, ItemCategory = ItemCategory.LaborOrService }
                            }
                        });
                        await _context.SaveChangesAsync();
                    }
                }

                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = wo.Id, navigationPath = "/work-orders", message = $"Updated WO-{wo.Id:D4} status to {st}." });
            }

            // 4B. Update Work Order Notes / Description / Priority / Unassign / Delete (Owner OR Assigned Technician for Notes)
            if (type == "update_wo_details")
            {
                var wo = await _context.WorkOrders.FirstOrDefaultAsync(w => w.Id == action.WorkOrderId && !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId));
                if (wo == null) return NotFound(new { error = $"Work order WO-{action.WorkOrderId:D4} not found." });

                if (!isOwner && !string.Equals(wo.TechnicianId, currentUserId, StringComparison.OrdinalIgnoreCase))
                {
                    return StatusCode(StatusCodes.Status403Forbidden, new { error = "Technicians can only update field notes on their own assigned jobs." });
                }

                var payload = ParsePayload(action);
                if (isOwner && GetJsonBool(payload, "deleteWorkOrder") == true)
                {
                    wo.IsDeleted = true;
                    wo.Status = WorkOrderStatus.Cancelled;
                    wo.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = wo.Id, navigationPath = "/work-orders", message = $"Deleted work order WO-{wo.Id:D4}." });
                }

                if (!string.IsNullOrWhiteSpace(action.TechnicianNotes))
                {
                    wo.TechnicianNotes = string.IsNullOrWhiteSpace(wo.TechnicianNotes)
                        ? action.TechnicianNotes.Trim()
                        : $"{wo.TechnicianNotes.Trim()} | {action.TechnicianNotes.Trim()}";
                }

                if (isOwner)
                {
                    if (GetJsonBool(payload, "unassignTechnician") == true)
                    {
                        wo.TechnicianId = null;
                        if (wo.Status == WorkOrderStatus.Assigned) wo.Status = WorkOrderStatus.Created;
                    }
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

            // 5B. Update / Activate / Deactivate / Delete Existing CRM Customer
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

                var payload = ParsePayload(action);
                if (GetJsonBool(payload, "deleteCustomer") == true)
                {
                    cust.IsDeleted = true;
                    cust.IsActive = false;
                    cust.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = cust.Id, navigationPath = "/customers", message = $"Deleted customer '{cust.Name}'." });
                }

                if (!string.IsNullOrWhiteSpace(action.CustomerPhone)) cust.Phone = action.CustomerPhone.Trim();
                if (!string.IsNullOrWhiteSpace(action.CustomerEmail)) cust.Email = action.CustomerEmail.Trim();
                if (!string.IsNullOrWhiteSpace(action.CustomerAddress)) cust.Address = action.CustomerAddress.Trim();
                var altPh = GetJsonStr(payload, "altPhone");
                if (!string.IsNullOrWhiteSpace(altPh)) cust.AltPhone = altPh.Trim();
                var siteNm = GetJsonStr(payload, "siteName");
                if (!string.IsNullOrWhiteSpace(siteNm)) cust.SiteName = siteNm.Trim();
                var isAct = GetJsonBool(payload, "isActive");
                if (isAct.HasValue) cust.IsActive = isAct.Value;
                if (!string.IsNullOrWhiteSpace(action.ItemName))
                {
                    cust.Name = action.ItemName.Trim();
                    cust.CompanyName = action.ItemName.Trim();
                }
                var compNm = GetJsonStr(payload, "companyName");
                if (!string.IsNullOrWhiteSpace(compNm)) cust.CompanyName = compNm.Trim();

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
                    navigationPath = "/invoices",
                    message = !string.IsNullOrWhiteSpace(syncLog.Summary)
                        ? syncLog.Summary
                        : $"2-Way QuickBooks Sync complete ({syncLog.CustomersPushed} customers, {syncLog.InvoicesPushed} invoices, {syncLog.PaymentsPushed + syncLog.PaymentsPulled} payments synced)."
                });
            }

            // 15. Update Company Setup & Workspace Settings (Company Email, Name, Phone, Address, Tax, Chase List, No-Show Fees, Reviews, SMS, ACH, UI Mode, Modules)
            if (type == "update_company_settings")
            {
                var profile = await GetOrCreateTenantProfileAsync(tenantId);
                var payload = ParsePayload(action);
                var changes = new List<string>();

                var companyName = GetJsonStr(payload, "companyName");
                if (!string.IsNullOrWhiteSpace(companyName))
                {
                    profile.CompanyName = companyName.Trim();
                    if (tenantId > 0)
                    {
                        var tenant = await _context.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId);
                        if (tenant != null) tenant.CompanyName = companyName.Trim();
                    }
                    changes.Add($"Company Name -> '{profile.CompanyName}'");
                }

                var companyEmail = !string.IsNullOrWhiteSpace(action.CustomerEmail) ? action.CustomerEmail : GetJsonStr(payload, "companyEmail");
                if (!string.IsNullOrWhiteSpace(companyEmail))
                {
                    profile.CompanyEmail = companyEmail.Trim();
                    if (tenantId > 0)
                    {
                        var tenant = await _context.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId);
                        if (tenant != null) tenant.WeeklyReportEmail = companyEmail.Trim();
                    }
                    changes.Add($"Company Email -> '{profile.CompanyEmail}'");
                }

                var contactPerson = GetJsonStr(payload, "contactPerson");
                if (!string.IsNullOrWhiteSpace(contactPerson))
                {
                    profile.ContactPerson = contactPerson.Trim();
                    changes.Add($"Contact Person -> '{profile.ContactPerson}'");
                }

                var phone = !string.IsNullOrWhiteSpace(action.CustomerPhone) ? action.CustomerPhone : GetJsonStr(payload, "phone");
                if (!string.IsNullOrWhiteSpace(phone))
                {
                    profile.Phone = phone.Trim();
                    changes.Add($"Phone -> '{profile.Phone}'");
                }

                var address = !string.IsNullOrWhiteSpace(action.CustomerAddress) ? action.CustomerAddress : GetJsonStr(payload, "address");
                if (!string.IsNullOrWhiteSpace(address))
                {
                    profile.Address = address.Trim();
                    changes.Add($"Address -> '{profile.Address}'");
                }

                var city = GetJsonStr(payload, "city");
                if (!string.IsNullOrWhiteSpace(city)) { profile.City = city.Trim(); changes.Add($"City -> '{profile.City}'"); }

                var state = GetJsonStr(payload, "state");
                if (!string.IsNullOrWhiteSpace(state)) { profile.State = state.Trim(); changes.Add($"State -> '{profile.State}'"); }

                var zip = GetJsonStr(payload, "zip");
                if (!string.IsNullOrWhiteSpace(zip)) { profile.Zip = zip.Trim(); changes.Add($"ZIP -> '{profile.Zip}'"); }

                var chaseEmail = GetJsonStr(payload, "chaseListEmail");
                if (!string.IsNullOrWhiteSpace(chaseEmail))
                {
                    profile.ChaseListEmail = chaseEmail.Trim();
                    changes.Add($"Chase List Email -> '{profile.ChaseListEmail}'");
                }

                var taxRate = GetJsonDec(payload, "taxRate");
                if (taxRate.HasValue && taxRate.Value >= 0m)
                {
                    decimal normalizedTax = taxRate.Value > 1m ? taxRate.Value / 100m : taxRate.Value;
                    profile.TaxRate = normalizedTax;
                    changes.Add($"Tax Rate -> {Math.Round(normalizedTax * 100m, 2)}%");
                }

                var laborFee = GetJsonDec(payload, "noShowLaborFee");
                if (laborFee.HasValue && laborFee.Value >= 0m)
                {
                    profile.NoShowLaborFee = laborFee.Value;
                    changes.Add($"No-Show Labor Fee -> ${laborFee.Value:N2}");
                }

                var truckFee = GetJsonDec(payload, "noShowTruckFee");
                if (truckFee.HasValue && truckFee.Value >= 0m)
                {
                    profile.NoShowTruckFee = truckFee.Value;
                    changes.Add($"No-Show Truck Fee -> ${truckFee.Value:N2}");
                }

                var sumUpUrl = GetJsonStr(payload, "sumUpPaymentUrl");
                if (!string.IsNullOrWhiteSpace(sumUpUrl))
                {
                    profile.SumUpPaymentUrl = sumUpUrl.Trim();
                    changes.Add("Payment Link URL updated");
                }

                var reviewUrl = GetJsonStr(payload, "googleReviewUrl");
                if (!string.IsNullOrWhiteSpace(reviewUrl))
                {
                    profile.GoogleReviewUrl = reviewUrl.Trim();
                    changes.Add($"Google Review Link -> '{profile.GoogleReviewUrl}'");
                }

                var autoReview = GetJsonBool(payload, "autoGoogleReviewOnComplete");
                if (autoReview.HasValue)
                {
                    profile.AutoGoogleReviewOnComplete = autoReview.Value;
                    changes.Add($"Auto Google Review -> {(autoReview.Value ? "Enabled" : "Disabled")}");
                }

                var reviewTpl = GetJsonStr(payload, "googleReviewSmsTemplate");
                if (!string.IsNullOrWhiteSpace(reviewTpl))
                {
                    profile.GoogleReviewSmsTemplate = reviewTpl.Trim();
                    changes.Add("Google Review SMS Template updated");
                }

                var smsEnabled = GetJsonBool(payload, "smsEnabled");
                if (smsEnabled.HasValue)
                {
                    profile.SmsEnabled = smsEnabled.Value;
                    changes.Add($"2-Way SMS -> {(smsEnabled.Value ? "Enabled" : "Disabled")}");
                }

                var twilioFrom = GetJsonStr(payload, "twilioFromNumber");
                if (!string.IsNullOrWhiteSpace(twilioFrom))
                {
                    profile.TwilioFromNumber = twilioFrom.Trim();
                    changes.Add($"SMS Number -> '{profile.TwilioFromNumber}'");
                }

                var achEnabled = GetJsonBool(payload, "achEnabled");
                if (achEnabled.HasValue)
                {
                    profile.AchEnabled = achEnabled.Value;
                    changes.Add($"ACH Bank Transfers -> {(achEnabled.Value ? "Enabled" : "Disabled")}");
                }

                var tradePreset = GetJsonStr(payload, "tradePreset");
                if (!string.IsNullOrWhiteSpace(tradePreset))
                {
                    profile.TradePreset = tradePreset.Trim().ToLowerInvariant();
                    changes.Add($"Trade Preset -> '{profile.TradePreset}'");
                }

                var uiMode = GetJsonStr(payload, "uiMode");
                if (!string.IsNullOrWhiteSpace(uiMode))
                {
                    var normMode = uiMode.Trim().ToLowerInvariant() == "full" ? "full" : "simple";
                    profile.UiMode = normMode;
                    changes.Add($"UI Mode -> '{normMode}'");
                }

                var brandColor = GetJsonStr(payload, "brandColor");
                if (!string.IsNullOrWhiteSpace(brandColor))
                {
                    profile.BrandColor = brandColor.Trim();
                    changes.Add($"Brand Color -> '{profile.BrandColor}'");
                }

                profile.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();

                var enableModsRaw = GetJsonStr(payload, "enableModules");
                var disableModsRaw = GetJsonStr(payload, "disableModules");
                var enableList = !string.IsNullOrWhiteSpace(enableModsRaw)
                    ? enableModsRaw.Split(new[] { ',', ';', ' ' }, StringSplitOptions.RemoveEmptyEntries)
                    : Array.Empty<string>();
                var disableList = !string.IsNullOrWhiteSpace(disableModsRaw)
                    ? disableModsRaw.Split(new[] { ',', ';', ' ' }, StringSplitOptions.RemoveEmptyEntries)
                    : Array.Empty<string>();

                if (enableList.Length > 0 || disableList.Length > 0)
                {
                    await EnsureOptionalModulesEnabledAsync(tenantId, enableList, disableList);
                    if (enableList.Length > 0) changes.Add($"Enabled modules: {string.Join(", ", enableList)}");
                    if (disableList.Length > 0) changes.Add($"Disabled modules: {string.Join(", ", disableList)}");
                }

                await RecordExecutedActionCountAsync();
                return Ok(new
                {
                    success = true,
                    entityId = profile.Id,
                    refreshSettings = true,
                    navigationPath = "/company-setup",
                    message = changes.Count > 0
                        ? $"Updated Company Setup ({string.Join("; ", changes)})."
                        : "Company settings saved."
                });
            }

            // 16. Manage Team Users & Roles (Create, Update, Activate, Deactivate, Delete)
            if (type == "manage_team_user")
            {
                var payload = ParsePayload(action);
                var op = GetJsonStr(payload, "operation").Trim().ToLowerInvariant();
                if (string.IsNullOrWhiteSpace(op)) op = "create";

                var fullName = GetJsonStr(payload, "fullName").Trim();
                var email = GetJsonStr(payload, "email").Trim();
                var newEmail = GetJsonStr(payload, "newEmail").Trim();
                var role = GetJsonStr(payload, "role").Trim();
                var password = GetJsonStr(payload, "password").Trim();

                string[] allRoles = { "SuperAdmin", "Admin", "Manager", "Engineer", "Technician", "Customer", "PhotoUpload" };
                foreach (var rName in allRoles)
                {
                    if (!await _roleManager.RoleExistsAsync(rName))
                        await _roleManager.CreateAsync(new IdentityRole(rName));
                }

                if (op == "create")
                {
                    if (string.IsNullOrWhiteSpace(email))
                        return BadRequest(new { error = "Email is required to create a team user." });
                    if (string.IsNullOrWhiteSpace(fullName))
                        fullName = email.Split('@')[0];

                    var existing = await _context.Users.FirstOrDefaultAsync(u => u.TenantId == tenantId && u.Email != null && u.Email.ToLower() == email.ToLower());
                    if (existing != null)
                        return BadRequest(new { error = $"A team user with email '{email}' already exists in your company." });

                    var tempPass = !string.IsNullOrWhiteSpace(password) && password.Length >= 6
                        ? password
                        : $"Fzp!{Guid.NewGuid().ToString("N")[..8]}9Aa";

                    var targetRole = !string.IsNullOrWhiteSpace(role) && await _roleManager.RoleExistsAsync(role) ? role : "Technician";
                    var newUser = new AppUser
                    {
                        UserName = $"{email}_{tenantId}",
                        Email = email,
                        FullName = fullName,
                        TenantId = tenantId,
                        IsActive = true,
                        EmailConfirmed = true
                    };
                    var createRes = await _userManager.CreateAsync(newUser, tempPass);
                    if (!createRes.Succeeded)
                        return BadRequest(new { error = string.Join(", ", createRes.Errors.Select(e => e.Description)) });

                    await _userManager.AddToRoleAsync(newUser, targetRole);
                    if (targetRole == "Technician")
                        await _userManager.AddToRoleAsync(newUser, "PhotoUpload");

                    await RecordExecutedActionCountAsync();
                    return Ok(new
                    {
                        success = true,
                        navigationPath = "/users",
                        message = string.IsNullOrWhiteSpace(password)
                            ? $"Created {targetRole} '{fullName}' ({email}) — Temporary Password: {tempPass}"
                            : $"Created {targetRole} '{fullName}' ({email})."
                    });
                }

                var needle = (!string.IsNullOrWhiteSpace(email) ? email : fullName).ToLowerInvariant();
                var targetUser = await _context.Users
                    .Where(u => u.TenantId == tenantId)
                    .FirstOrDefaultAsync(u =>
                        (u.Email != null && u.Email.ToLower() == needle) ||
                        (u.FullName != null && u.FullName.ToLower().Contains(needle)));

                if (targetUser == null)
                    return NotFound(new { error = $"Team member '{(!string.IsNullOrWhiteSpace(email) ? email : fullName)}' not found." });

                if (op == "delete")
                {
                    var uRoles = await _userManager.GetRolesAsync(targetUser);
                    if (uRoles.Contains(Roles.Admin))
                    {
                        var admins = await _userManager.GetUsersInRoleAsync(Roles.Admin);
                        if (admins.Count(a => a.TenantId == tenantId) <= 1)
                            return BadRequest(new { error = "Cannot delete the only Admin in your company." });
                    }

                    var assignedWos = await _context.WorkOrders.IgnoreQueryFilters().Where(w => w.TechnicianId == targetUser.Id).ToListAsync();
                    foreach (var w in assignedWos) w.TechnicianId = null;
                    if (assignedWos.Count > 0) await _context.SaveChangesAsync();

                    var delRes = await _userManager.DeleteAsync(targetUser);
                    if (!delRes.Succeeded)
                        return BadRequest(new { error = string.Join(", ", delRes.Errors.Select(e => e.Description)) });

                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, navigationPath = "/users", message = $"Removed user '{targetUser.FullName ?? targetUser.Email}'." });
                }

                if (op == "deactivate" || op == "activate")
                {
                    targetUser.IsActive = op == "activate";
                    await _userManager.UpdateAsync(targetUser);
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, navigationPath = "/users", message = $"{(targetUser.IsActive ? "Activated" : "Deactivated")} '{targetUser.FullName ?? targetUser.Email}'." });
                }

                if (!string.IsNullOrWhiteSpace(fullName) && !string.Equals(fullName, email, StringComparison.OrdinalIgnoreCase))
                    targetUser.FullName = fullName;
                if (!string.IsNullOrWhiteSpace(newEmail))
                {
                    targetUser.Email = newEmail;
                    targetUser.UserName = $"{newEmail}_{tenantId}";
                }
                var isAct = GetJsonBool(payload, "isActive");
                if (isAct.HasValue) targetUser.IsActive = isAct.Value;

                var updRes = await _userManager.UpdateAsync(targetUser);
                if (!updRes.Succeeded)
                    return BadRequest(new { error = string.Join(", ", updRes.Errors.Select(e => e.Description)) });

                if (!string.IsNullOrWhiteSpace(role) && await _roleManager.RoleExistsAsync(role))
                {
                    var curRoles = await _userManager.GetRolesAsync(targetUser);
                    if (!curRoles.Contains(role))
                    {
                        await _userManager.RemoveFromRolesAsync(targetUser, curRoles);
                        await _userManager.AddToRoleAsync(targetUser, role);
                        if (role == "Technician") await _userManager.AddToRoleAsync(targetUser, "PhotoUpload");
                    }
                }

                if (!string.IsNullOrWhiteSpace(password) && password.Length >= 6)
                {
                    var resetTok = await _userManager.GeneratePasswordResetTokenAsync(targetUser);
                    await _userManager.ResetPasswordAsync(targetUser, resetTok, password);
                }

                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, navigationPath = "/users", message = $"Updated team member '{targetUser.FullName ?? targetUser.Email}'." });
            }

            // 17. Manage Customer Service Sites (Create, Update, Delete)
            if (type == "manage_site")
            {
                var payload = ParsePayload(action);
                var op = GetJsonStr(payload, "operation").Trim().ToLowerInvariant();
                if (string.IsNullOrWhiteSpace(op)) op = "create";
                var siteName = GetJsonStr(payload, "siteName").Trim();
                var addr = !string.IsNullOrWhiteSpace(action.CustomerAddress) ? action.CustomerAddress.Trim() : GetJsonStr(payload, "address").Trim();
                var city = GetJsonStr(payload, "city").Trim();

                if (op == "create")
                {
                    var cust = await ResolveOrCreateCustomerAsync(action.CustomerId, action.CustomerName, action.CustomerPhone, addr, action.CustomerEmail);
                    var cat = await _context.Categories.FirstOrDefaultAsync(c => !c.IsDeleted && c.TenantId == tenantId);
                    if (cat == null)
                    {
                        cat = new Category { TenantId = tenantId, Name = "Service Sites", CategoryType = "Service" };
                        _context.Categories.Add(cat);
                        await _context.SaveChangesAsync();
                    }

                    var site = new Site
                    {
                        TenantId = tenantId,
                        CustomerId = cust.Id,
                        Name = string.IsNullOrWhiteSpace(siteName) ? $"{cust.Name} Site" : siteName,
                        Address = string.IsNullOrWhiteSpace(addr) ? (cust.Address ?? "") : addr,
                        City = city,
                        CategoryId = cat.Id,
                        UpdatedAt = DateTime.UtcNow
                    };
                    _context.Sites.Add(site);
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = site.Id, navigationPath = "/customers", message = $"Created site '{site.Name}' for {cust.Name}." });
                }

                int? siteId = GetJsonInt(payload, "siteId");
                Site? existingSite = null;
                if (siteId.HasValue && siteId.Value > 0)
                    existingSite = await _context.Sites.FirstOrDefaultAsync(s => s.Id == siteId.Value && !s.IsDeleted && (tenantId <= 0 || s.TenantId == tenantId));
                if (existingSite == null && !string.IsNullOrWhiteSpace(siteName))
                    existingSite = await _context.Sites.FirstOrDefaultAsync(s => !s.IsDeleted && (tenantId <= 0 || s.TenantId == tenantId) && s.Name.ToLower().Contains(siteName.ToLower()));

                if (existingSite == null) return NotFound(new { error = "Matching customer site not found." });

                if (op == "delete")
                {
                    existingSite.IsDeleted = true;
                    existingSite.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = existingSite.Id, navigationPath = "/customers", message = $"Deleted site '{existingSite.Name}'." });
                }

                var newSiteName = GetJsonStr(payload, "newSiteName").Trim();
                if (!string.IsNullOrWhiteSpace(newSiteName)) existingSite.Name = newSiteName;
                if (!string.IsNullOrWhiteSpace(addr)) existingSite.Address = addr;
                if (!string.IsNullOrWhiteSpace(city)) existingSite.City = city;
                existingSite.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = existingSite.Id, navigationPath = "/customers", message = $"Updated site '{existingSite.Name}'." });
            }

            // 18. Manage Estimates / Quotes (Update, Send Link via SMS/Email, Convert to Work Order or Invoice, Delete)
            if (type == "manage_estimate")
            {
                var payload = ParsePayload(action);
                var op = GetJsonStr(payload, "operation").Trim().ToLowerInvariant();
                if (string.IsNullOrWhiteSpace(op)) op = "update";

                int? qId = GetJsonInt(payload, "quoteId");
                var qNum = GetJsonStr(payload, "quoteNumber").Trim().ToLowerInvariant();
                var cname = (action.CustomerName ?? GetJsonStr(payload, "customerName")).Trim().ToLowerInvariant();

                Quotation? quote = null;
                if (qId.HasValue && qId.Value > 0)
                    quote = await _context.Quotations.Include(q => q.Customer).Include(q => q.Items).FirstOrDefaultAsync(q => q.Id == qId.Value && !q.IsDeleted && (tenantId <= 0 || q.TenantId == tenantId));
                if (quote == null && !string.IsNullOrWhiteSpace(qNum))
                    quote = await _context.Quotations.Include(q => q.Customer).Include(q => q.Items).FirstOrDefaultAsync(q => !q.IsDeleted && (tenantId <= 0 || q.TenantId == tenantId) && q.QuoteNumber.ToLower().Contains(qNum));
                if (quote == null && !string.IsNullOrWhiteSpace(cname))
                    quote = await _context.Quotations.Include(q => q.Customer).Include(q => q.Items).Where(q => !q.IsDeleted && (tenantId <= 0 || q.TenantId == tenantId) && q.Customer != null && q.Customer.Name.ToLower().Contains(cname)).OrderByDescending(q => q.Id).FirstOrDefaultAsync();
                if (quote == null)
                    quote = await _context.Quotations.Include(q => q.Customer).Include(q => q.Items).Where(q => !q.IsDeleted && (tenantId <= 0 || q.TenantId == tenantId)).OrderByDescending(q => q.Id).FirstOrDefaultAsync();

                if (quote == null) return NotFound(new { error = "Matching estimate/quote not found." });

                if (string.IsNullOrWhiteSpace(quote.PublicToken))
                {
                    quote.PublicToken = Guid.NewGuid().ToString("N")[..16];
                    await _context.SaveChangesAsync();
                }

                if (op == "delete")
                {
                    quote.IsDeleted = true;
                    quote.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = quote.Id, navigationPath = "/quotations", message = $"Deleted estimate {quote.QuoteNumber}." });
                }

                if (op == "send_to_customer" || op == "send")
                {
                    var profile = await GetOrCreateTenantProfileAsync(tenantId);
                    var estUrl = $"https://fieldzenpro.com/estimate/{quote.PublicToken}";
                    var custPhone = !string.IsNullOrWhiteSpace(action.CustomerPhone) ? action.CustomerPhone : (quote.Customer?.Phone ?? "");
                    var custEmail = !string.IsNullOrWhiteSpace(action.CustomerEmail) ? action.CustomerEmail : (quote.Customer?.Email ?? "");
                    var channels = new List<string>();

                    if (!string.IsNullOrWhiteSpace(custPhone))
                    {
                        await _smsService.SendSmsAsync(new SendSmsRequestDto
                        {
                            CustomerId = quote.CustomerId,
                            ToNumber = custPhone,
                            Body = $"Hi {quote.Customer?.Name ?? "there"}, your estimate {quote.QuoteNumber} (${quote.GrandTotal:N2}) from {profile.CompanyName} is ready to review & approve: {estUrl}",
                            Category = "Estimate"
                        });
                        channels.Add($"SMS ({custPhone})");
                    }
                    if (!string.IsNullOrWhiteSpace(custEmail))
                    {
                        try
                        {
                            await _emailService.SendEmailAsync(
                                custEmail,
                                $"Estimate {quote.QuoteNumber} from {profile.CompanyName}",
                                $"<div style='font-family:Arial,sans-serif;max-width:560px'><h2>Estimate {System.Net.WebUtility.HtmlEncode(quote.QuoteNumber)}</h2><p>Hi {System.Net.WebUtility.HtmlEncode(quote.Customer?.Name ?? "there")},</p><p>Your estimate (<strong>${quote.GrandTotal:N2}</strong>) is ready to review and approve online:</p><p><a href='{estUrl}' style='display:inline-block;padding:12px 20px;background:#1E3A8A;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold'>Review &amp; Approve Estimate</a></p></div>",
                                true);
                            channels.Add($"Email ({custEmail})");
                        }
                        catch { }
                    }

                    quote.Status = QuotationStatus.SentToCustomer;
                    quote.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new
                    {
                        success = true,
                        entityId = quote.Id,
                        navigationPath = "/quotations",
                        message = channels.Count > 0
                            ? $"Sent estimate {quote.QuoteNumber} approval link via {string.Join(" & ", channels)}."
                            : $"Marked {quote.QuoteNumber} Sent. Public link: {estUrl}"
                    });
                }

                if (op == "convert_to_work_order")
                {
                    var desc = !string.IsNullOrWhiteSpace(quote.Notes) ? quote.Notes : $"Approved Estimate {quote.QuoteNumber}";
                    if (desc.Length > 195) desc = desc[..195];
                    var wo = new WorkOrder
                    {
                        TenantId = tenantId,
                        CustomerId = quote.CustomerId,
                        Description = desc,
                        Status = WorkOrderStatus.Created,
                        ScheduledDate = DateTime.UtcNow.Date.AddDays(1),
                        CreatedAt = DateTime.UtcNow,
                        UpdatedAt = DateTime.UtcNow
                    };
                    _context.WorkOrders.Add(wo);
                    quote.Status = QuotationStatus.Converted;
                    quote.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = wo.Id, navigationPath = "/work-orders", message = $"Converted {quote.QuoteNumber} into Work Order WO-{wo.Id:D4}." });
                }

                if (op == "convert_to_invoice")
                {
                    int invCnt = await _context.Invoices.CountAsync(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId));
                    var invNum = $"INV-{DateTime.UtcNow:yyyy}-{(invCnt + 1):D4}";
                    var inv = new Invoice
                    {
                        TenantId = tenantId,
                        CustomerId = quote.CustomerId,
                        InvoiceNumber = invNum,
                        IssueDate = DateTime.UtcNow,
                        DueDate = DateTime.UtcNow.AddDays(14),
                        SubTotal = quote.SubTotal > 0 ? quote.SubTotal : quote.GrandTotal,
                        TaxAmount = quote.SubTotal > 0 && quote.GrandTotal > quote.SubTotal ? (quote.GrandTotal - quote.SubTotal) : 0m,
                        TotalAmount = quote.GrandTotal,
                        AmountPaid = 0m,
                        Status = InvoiceStatus.Issued,
                        PublicPayToken = Guid.NewGuid().ToString("N")[..16],
                        UpdatedAt = DateTime.UtcNow,
                        Items = new List<InvoiceItem>
                        {
                            new InvoiceItem
                            {
                                TenantId = tenantId,
                                Description = !string.IsNullOrWhiteSpace(quote.Notes) ? quote.Notes : $"Estimate {quote.QuoteNumber}",
                                Quantity = 1m,
                                UnitPrice = quote.GrandTotal,
                                TotalPrice = quote.GrandTotal,
                                ItemCategory = ItemCategory.LaborOrService
                            }
                        }
                    };
                    _context.Invoices.Add(inv);
                    quote.Status = QuotationStatus.Converted;
                    quote.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = inv.Id, navigationPath = "/invoices", message = $"Converted {quote.QuoteNumber} into Invoice {invNum} (${inv.TotalAmount:N2})." });
                }

                var newSt = !string.IsNullOrWhiteSpace(action.NewStatus) ? action.NewStatus : GetJsonStr(payload, "status");
                if (!string.IsNullOrWhiteSpace(newSt) && Enum.TryParse<QuotationStatus>(newSt, true, out var parsedQSt))
                    quote.Status = parsedQSt;

                var newAmt = action.Amount ?? GetJsonDec(payload, "amount");
                if (newAmt.HasValue && newAmt.Value > 0)
                {
                    quote.SubTotal = Math.Round(newAmt.Value, 2);
                    quote.GrandTotal = Math.Round(newAmt.Value, 2);
                }

                var newDesc = !string.IsNullOrWhiteSpace(action.Description) ? action.Description : GetJsonStr(payload, "description");
                if (!string.IsNullOrWhiteSpace(newDesc)) quote.Notes = newDesc.Trim();

                var selTier = GetJsonStr(payload, "selectedTier");
                if (!string.IsNullOrWhiteSpace(selTier)) quote.SelectedTier = selTier.Trim().ToLowerInvariant();

                quote.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = quote.Id, navigationPath = "/quotations", message = $"Updated estimate {quote.QuoteNumber} (Status: {quote.Status}, Total: ${quote.GrandTotal:N2})." });
            }

            // 19. Manage Invoices, Send Payment Links, Email Overdue Chase List & Weekly Report
            if (type == "manage_invoice")
            {
                var payload = ParsePayload(action);
                var op = GetJsonStr(payload, "operation").Trim().ToLowerInvariant();
                if (string.IsNullOrWhiteSpace(op)) op = "send_pay_link_sms";

                var profile = await GetOrCreateTenantProfileAsync(tenantId);
                var targetEmail = (!string.IsNullOrWhiteSpace(action.CustomerEmail) ? action.CustomerEmail : GetJsonStr(payload, "targetEmail")).Trim();

                if (op == "email_chase_list")
                {
                    var recipient = !string.IsNullOrWhiteSpace(targetEmail)
                        ? targetEmail
                        : (!string.IsNullOrWhiteSpace(profile.ChaseListEmail)
                            ? profile.ChaseListEmail
                            : (!string.IsNullOrWhiteSpace(profile.CompanyEmail) ? profile.CompanyEmail : GetCallerEmailLower()));

                    if (string.IsNullOrWhiteSpace(recipient))
                        return BadRequest(new { error = "No Chase List email is configured. Tell me what email to set for your Chase List." });

                    var overdueInvs = await _context.Invoices.Include(i => i.Customer)
                        .Where(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.Status != InvoiceStatus.Paid && i.Status != InvoiceStatus.Cancelled && i.DueDate < DateTime.UtcNow)
                        .OrderBy(i => i.DueDate)
                        .ToListAsync();

                    if (overdueInvs.Count == 0)
                        return Ok(new { success = true, navigationPath = "/chase-list", message = "Good news — you currently have 0 overdue invoices on the Chase List." });

                    var html = new StringBuilder();
                    html.AppendLine($"<h2>Overdue Invoice Chase List — {profile.CompanyName} ({DateTime.UtcNow:MMM d, yyyy})</h2>");
                    html.AppendLine("<table border='1' cellpadding='6' cellspacing='0' style='border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px'>");
                    html.AppendLine("<tr style='background:#1E3A8A;color:#fff'><th>Invoice</th><th>Customer</th><th>Phone</th><th>Balance Due</th><th>Days Overdue</th></tr>");
                    foreach (var oi in overdueInvs)
                    {
                        int days = Math.Max(1, (DateTime.UtcNow.Date - oi.DueDate.Date).Days);
                        decimal bal = Math.Max(0m, oi.TotalAmount - oi.AmountPaid);
                        html.AppendLine($"<tr><td>{System.Net.WebUtility.HtmlEncode(oi.InvoiceNumber)}</td><td>{System.Net.WebUtility.HtmlEncode(oi.Customer?.Name ?? "Client")}</td><td>{System.Net.WebUtility.HtmlEncode(oi.Customer?.Phone ?? "")}</td><td><strong>${bal:N2}</strong></td><td>{days}d</td></tr>");
                    }
                    html.AppendLine("</table>");

                    try
                    {
                        await _emailService.SendEmailAsync(recipient, $"Chase List — {overdueInvs.Count} Overdue Invoice(s) ({profile.CompanyName})", html.ToString(), true);
                    }
                    catch (Exception ex)
                    {
                        return BadRequest(new { error = $"Could not send Chase List email: {ex.Message}" });
                    }

                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, navigationPath = "/chase-list", message = $"Emailed Overdue Chase List ({overdueInvs.Count} invoice(s)) to {recipient}." });
                }

                if (op == "email_weekly_report")
                {
                    var recipient = !string.IsNullOrWhiteSpace(targetEmail)
                        ? targetEmail
                        : (!string.IsNullOrWhiteSpace(profile.CompanyEmail) ? profile.CompanyEmail : GetCallerEmailLower());

                    if (string.IsNullOrWhiteSpace(recipient))
                        return BadRequest(new { error = "No recipient email found. Set your company email first." });

                    var weekAgo = DateTime.UtcNow.Date.AddDays(-7);
                    int completedWeek = await _context.WorkOrders.CountAsync(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) && w.Status == WorkOrderStatus.Completed && (w.CompletedDate ?? w.UpdatedAt) >= weekAgo);
                    var weekInvs = await _context.Invoices.AsNoTracking()
                        .Where(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.Status != InvoiceStatus.Cancelled && i.IssueDate >= weekAgo)
                        .Select(i => new { i.TotalAmount, i.AmountPaid })
                        .ToListAsync();
                    decimal billedWeek = weekInvs.Sum(x => x.TotalAmount);
                    decimal collectedWeek = weekInvs.Sum(x => x.AmountPaid);

                    var body = $"<div style='font-family:Arial,sans-serif'><h2>Weekly Operations Report — {System.Net.WebUtility.HtmlEncode(profile.CompanyName)}</h2>" +
                               $"<ul><li><strong>Completed Jobs (Last 7 Days):</strong> {completedWeek}</li>" +
                               $"<li><strong>Invoices Billed (Last 7 Days):</strong> ${billedWeek:N2}</li>" +
                               $"<li><strong>Payments Collected (Last 7 Days):</strong> ${collectedWeek:N2}</li></ul></div>";

                    try
                    {
                        await _emailService.SendEmailAsync(recipient, $"Weekly Report — {profile.CompanyName} ({DateTime.UtcNow:MMM d, yyyy})", body, true);
                    }
                    catch (Exception ex)
                    {
                        return BadRequest(new { error = $"Could not send Weekly Report email: {ex.Message}" });
                    }

                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, navigationPath = "/weekly-report", message = $"Emailed 7-day Weekly Report ({completedWeek} completed jobs, ${billedWeek:N2} billed) to {recipient}." });
                }

                Invoice? inv = null;
                if (action.InvoiceId.HasValue && action.InvoiceId.Value > 0)
                    inv = await _context.Invoices.Include(i => i.Customer).FirstOrDefaultAsync(i => i.Id == action.InvoiceId.Value && !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId));
                if (inv == null && !string.IsNullOrWhiteSpace(action.InvoiceNumber))
                {
                    var norm = action.InvoiceNumber.Trim().ToLowerInvariant();
                    inv = await _context.Invoices.Include(i => i.Customer).FirstOrDefaultAsync(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.InvoiceNumber.ToLower().Contains(norm));
                }
                if (inv == null && !string.IsNullOrWhiteSpace(action.CustomerName))
                {
                    var cname = action.CustomerName.Trim().ToLowerInvariant();
                    inv = await _context.Invoices.Include(i => i.Customer).Where(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.Customer != null && i.Customer.Name.ToLower().Contains(cname)).OrderByDescending(i => i.Id).FirstOrDefaultAsync();
                }
                if (inv == null)
                    inv = await _context.Invoices.Include(i => i.Customer).Where(i => !i.IsDeleted && (tenantId <= 0 || i.TenantId == tenantId) && i.Status != InvoiceStatus.Paid).OrderByDescending(i => i.Id).FirstOrDefaultAsync();

                if (inv == null) return NotFound(new { error = "Matching invoice not found." });

                if (string.IsNullOrWhiteSpace(inv.PublicPayToken))
                {
                    inv.PublicPayToken = Guid.NewGuid().ToString("N")[..16];
                    await _context.SaveChangesAsync();
                }

                var payUrl = $"https://fieldzenpro.com/pay/{inv.PublicPayToken}";

                if (op == "delete" || op == "void")
                {
                    inv.IsDeleted = op == "delete";
                    inv.Status = InvoiceStatus.Cancelled;
                    inv.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = inv.Id, navigationPath = "/invoices", message = $"{(op == "delete" ? "Deleted" : "Voided")} invoice {inv.InvoiceNumber}." });
                }

                if (op == "send_pay_link_sms")
                {
                    var toPhone = !string.IsNullOrWhiteSpace(action.CustomerPhone) ? action.CustomerPhone.Trim() : (inv.Customer?.Phone ?? "(207) 555-0199");
                    await _smsService.SendSmsAsync(new SendSmsRequestDto
                    {
                        CustomerId = inv.CustomerId,
                        WorkOrderId = inv.WorkOrderId,
                        ToNumber = toPhone,
                        Body = $"Hi {inv.Customer?.Name ?? "there"}, your invoice {inv.InvoiceNumber} (${Math.Max(0m, inv.TotalAmount - inv.AmountPaid):N2}) from {profile.CompanyName} is ready. Pay securely by Card or ACH Bank Transfer: {payUrl}",
                        Category = "Invoice"
                    });
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = inv.Id, navigationPath = "/invoices", message = $"Texted Card & ACH payment link for {inv.InvoiceNumber} to {toPhone}." });
                }

                if (op == "send_invoice_email")
                {
                    var toEmail = !string.IsNullOrWhiteSpace(targetEmail) ? targetEmail : (inv.Customer?.Email ?? "");
                    if (string.IsNullOrWhiteSpace(toEmail))
                        return BadRequest(new { error = $"Customer '{inv.Customer?.Name}' has no email address on file." });

                    await _emailService.SendEmailAsync(
                        toEmail,
                        $"Invoice {inv.InvoiceNumber} from {profile.CompanyName}",
                        $"<div style='font-family:Arial,sans-serif;max-width:560px'><h2>Invoice {System.Net.WebUtility.HtmlEncode(inv.InvoiceNumber)}</h2><p>Amount Due: <strong>${Math.Max(0m, inv.TotalAmount - inv.AmountPaid):N2}</strong></p><p><a href='{payUrl}' style='display:inline-block;padding:12px 20px;background:#1E3A8A;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold'>Pay Online (Card or ACH)</a></p></div>",
                        true);
                    if (inv.Status == InvoiceStatus.Draft) inv.Status = InvoiceStatus.Issued;
                    inv.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = inv.Id, navigationPath = "/invoices", message = $"Emailed Invoice {inv.InvoiceNumber} & payment link to {toEmail}." });
                }

                var newInvSt = !string.IsNullOrWhiteSpace(action.NewStatus) ? action.NewStatus : GetJsonStr(payload, "status");
                if (!string.IsNullOrWhiteSpace(newInvSt) && Enum.TryParse<InvoiceStatus>(newInvSt, true, out var parsedISt))
                    inv.Status = parsedISt;
                var newDue = !string.IsNullOrWhiteSpace(action.TargetDate) ? action.TargetDate : GetJsonStr(payload, "dueDate");
                if (!string.IsNullOrWhiteSpace(newDue) && DateTime.TryParse(newDue, out var parsedDue))
                    inv.DueDate = parsedDue;
                if (action.Amount.HasValue && action.Amount.Value > 0)
                {
                    inv.SubTotal = Math.Round(action.Amount.Value, 2);
                    inv.TotalAmount = inv.SubTotal + inv.TaxAmount;
                }
                inv.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = inv.Id, navigationPath = "/invoices", message = $"Updated invoice {inv.InvoiceNumber} (Status: {inv.Status}, Total: ${inv.TotalAmount:N2})." });
            }

            // 20. Manage Pricebook Items & Categories (Update Price/Cost/Reorder/Name or Delete)
            if (type == "manage_pricebook")
            {
                var payload = ParsePayload(action);
                var op = GetJsonStr(payload, "operation").Trim().ToLowerInvariant();
                if (string.IsNullOrWhiteSpace(op)) op = "update_item";
                var needle = (action.ItemName ?? GetJsonStr(payload, "itemName")).Trim();

                if (op == "update_category" || op == "delete_category")
                {
                    var cat = await _context.Categories.FirstOrDefaultAsync(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId) && c.Name.ToLower().Contains(needle.ToLower()));
                    if (cat == null) return NotFound(new { error = $"Category '{needle}' not found." });

                    if (op == "delete_category")
                    {
                        cat.IsDeleted = true;
                        cat.UpdatedAt = DateTime.UtcNow;
                        await _context.SaveChangesAsync();
                        await RecordExecutedActionCountAsync();
                        return Ok(new { success = true, entityId = cat.Id, navigationPath = "/categories", message = $"Deleted category '{cat.Name}'." });
                    }

                    var newName = GetJsonStr(payload, "newName").Trim();
                    if (!string.IsNullOrWhiteSpace(newName)) cat.Name = newName;
                    if (!string.IsNullOrWhiteSpace(action.Description)) cat.Description = action.Description.Trim();
                    if (!string.IsNullOrWhiteSpace(action.CategoryType)) cat.CategoryType = action.CategoryType.Trim();
                    cat.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = cat.Id, navigationPath = "/categories", message = $"Updated category '{cat.Name}'." });
                }

                var prod = await _context.Products.FirstOrDefaultAsync(p => !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId) &&
                    (p.Name.ToLower().Contains(needle.ToLower()) || (p.ItemCode != null && p.ItemCode.ToLower() == needle.ToLower())));
                if (prod == null) return NotFound(new { error = $"Pricebook item '{needle}' not found." });

                if (op == "delete_item")
                {
                    prod.IsDeleted = true;
                    prod.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = prod.Id, navigationPath = "/products", message = $"Deleted '{prod.Name}' from Pricebook." });
                }

                var newItemName = GetJsonStr(payload, "newName").Trim();
                if (!string.IsNullOrWhiteSpace(newItemName)) prod.Name = newItemName;
                if (action.Amount.HasValue && action.Amount.Value >= 0m) prod.Price = Math.Round(action.Amount.Value, 2);
                var cost = GetJsonDec(payload, "costPrice");
                if (cost.HasValue && cost.Value >= 0m) prod.CostPrice = Math.Round(cost.Value, 2);
                var reorder = GetJsonInt(payload, "reorderLevel");
                if (reorder.HasValue && reorder.Value >= 0) prod.ReorderLevel = reorder.Value;
                if (action.IsTaxable.HasValue) prod.IsTaxable = action.IsTaxable.Value;
                if (!string.IsNullOrWhiteSpace(action.Description)) prod.Description = action.Description.Trim();
                prod.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = prod.Id, navigationPath = "/products", message = $"Updated Pricebook item '{prod.Name}' (${prod.Price:N2})." });
            }

            // 21. Manage Warehouses / Service Vans & Stock Transfers
            if (type == "manage_warehouse")
            {
                await EnsureOptionalModulesEnabledAsync(tenantId, new[] { "inventory" });
                var payload = ParsePayload(action);
                var op = GetJsonStr(payload, "operation").Trim().ToLowerInvariant();
                if (string.IsNullOrWhiteSpace(op)) op = "create_warehouse";

                var whName = GetJsonStr(payload, "warehouseName").Trim();
                var location = GetJsonStr(payload, "location").Trim();
                bool isMobile = GetJsonBool(payload, "isMobile") ?? whName.Contains("van", StringComparison.OrdinalIgnoreCase) || whName.Contains("truck", StringComparison.OrdinalIgnoreCase);

                if (op == "create_warehouse")
                {
                    if (string.IsNullOrWhiteSpace(whName)) whName = "Service Van #1";
                    var wh = new Warehouse
                    {
                        TenantId = tenantId,
                        Name = whName,
                        Location = string.IsNullOrWhiteSpace(location) ? (isMobile ? "Mobile Fleet" : "Shop") : location,
                        IsMobile = isMobile,
                        UpdatedAt = DateTime.UtcNow
                    };
                    _context.Warehouses.Add(wh);
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = wh.Id, refreshSettings = true, navigationPath = "/inventory", message = $"Created {(isMobile ? "mobile truck/van warehouse" : "warehouse")} '{wh.Name}'." });
                }

                if (op == "transfer_stock")
                {
                    var itemNeedle = (action.ItemName ?? GetJsonStr(payload, "itemName")).Trim().ToLowerInvariant();
                    int qty = Math.Max(1, action.Quantity ?? GetJsonInt(payload, "quantity") ?? 1);
                    var fromName = GetJsonStr(payload, "fromWarehouseName").Trim().ToLowerInvariant();
                    var toName = GetJsonStr(payload, "toWarehouseName").Trim().ToLowerInvariant();

                    var prod = await _context.Products.FirstOrDefaultAsync(p => !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId) && p.Name.ToLower().Contains(itemNeedle));
                    if (prod == null) return NotFound(new { error = $"Part '{itemNeedle}' not found in Pricebook." });

                    var warehouses = await _context.Warehouses.Where(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId)).ToListAsync();
                    var fromWh = warehouses.FirstOrDefault(w => !string.IsNullOrWhiteSpace(fromName) && w.Name.ToLower().Contains(fromName)) ?? warehouses.FirstOrDefault();
                    var toWh = warehouses.FirstOrDefault(w => !string.IsNullOrWhiteSpace(toName) && w.Name.ToLower().Contains(toName));

                    if (fromWh == null)
                    {
                        fromWh = new Warehouse { TenantId = tenantId, Name = "Main Shop Warehouse", Location = "Primary Shop", IsMobile = false, UpdatedAt = DateTime.UtcNow };
                        _context.Warehouses.Add(fromWh);
                        await _context.SaveChangesAsync();
                    }
                    if (toWh == null || toWh.Id == fromWh.Id)
                    {
                        var newToLabel = !string.IsNullOrWhiteSpace(toName) ? GetJsonStr(payload, "toWarehouseName").Trim() : "Service Van #1";
                        toWh = new Warehouse { TenantId = tenantId, Name = newToLabel, Location = "Mobile Fleet", IsMobile = true, UpdatedAt = DateTime.UtcNow };
                        _context.Warehouses.Add(toWh);
                        await _context.SaveChangesAsync();
                    }

                    var srcStock = await _context.InventoryStocks.FirstOrDefaultAsync(s => !s.IsDeleted && s.ProductId == prod.Id && s.WarehouseId == fromWh.Id);
                    if (srcStock != null)
                    {
                        srcStock.QuantityOnHand = Math.Max(0, srcStock.QuantityOnHand - qty);
                        srcStock.UpdatedAt = DateTime.UtcNow;
                    }

                    var dstStock = await _context.InventoryStocks.FirstOrDefaultAsync(s => !s.IsDeleted && s.ProductId == prod.Id && s.WarehouseId == toWh.Id);
                    if (dstStock == null)
                    {
                        _context.InventoryStocks.Add(new InventoryStock
                        {
                            TenantId = tenantId,
                            ProductId = prod.Id,
                            WarehouseId = toWh.Id,
                            QuantityOnHand = qty,
                            BinLocation = "VAN-BIN",
                            UpdatedAt = DateTime.UtcNow
                        });
                    }
                    else
                    {
                        dstStock.QuantityOnHand += qty;
                        dstStock.UpdatedAt = DateTime.UtcNow;
                    }

                    _context.stockTransfers.Add(new StockTransfer
                    {
                        TenantId = tenantId,
                        TransferNumber = $"TRF-{DateTime.UtcNow:yyyyMMddHHmm}",
                        FromWarehouseId = fromWh.Id,
                        ToWarehouseId = toWh.Id,
                        TransferDate = DateTime.UtcNow,
                        Status = StockTransfer.TransferStatus.Completed,
                        Notes = $"Transferred {qty}x {prod.Name} via Muse AI",
                        UpdatedAt = DateTime.UtcNow
                    });

                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, refreshSettings = true, navigationPath = "/inventory", message = $"Transferred {qty}x '{prod.Name}' from {fromWh.Name} to {toWh.Name}." });
                }

                var existingWh = await _context.Warehouses.FirstOrDefaultAsync(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId) && w.Name.ToLower().Contains(whName.ToLower()));
                if (existingWh == null) return NotFound(new { error = $"Warehouse '{whName}' not found." });

                if (op == "delete_warehouse")
                {
                    existingWh.IsDeleted = true;
                    existingWh.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, refreshSettings = true, navigationPath = "/inventory", message = $"Deleted warehouse '{existingWh.Name}'." });
                }

                var newWhName = GetJsonStr(payload, "newName").Trim();
                if (!string.IsNullOrWhiteSpace(newWhName)) existingWh.Name = newWhName;
                if (!string.IsNullOrWhiteSpace(location)) existingWh.Location = location;
                existingWh.IsMobile = isMobile;
                existingWh.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = existingWh.Id, refreshSettings = true, navigationPath = "/inventory", message = $"Updated warehouse '{existingWh.Name}'." });
            }

            // 22. Manage Procurement: Vendors & Purchase Orders (Create/Update/Delete Vendor, Create PO, Mark Sent, Receive PO Stock, Cancel PO)
            if (type == "manage_procurement")
            {
                await EnsureOptionalModulesEnabledAsync(tenantId, new[] { "procurement", "inventory" });
                var payload = ParsePayload(action);
                var op = GetJsonStr(payload, "operation").Trim().ToLowerInvariant();
                if (string.IsNullOrWhiteSpace(op)) op = "create_po";

                var vendorName = GetJsonStr(payload, "vendorName").Trim();
                var vendorEmail = GetJsonStr(payload, "vendorEmail").Trim();
                var vendorPhone = GetJsonStr(payload, "vendorPhone").Trim();
                var vendorAddress = GetJsonStr(payload, "vendorAddress").Trim();
                var contactPerson = GetJsonStr(payload, "contactPerson").Trim();

                if (op == "create_vendor" || op == "update_vendor" || op == "delete_vendor")
                {
                    if (op == "create_vendor")
                    {
                        var v = new Vendor
                        {
                            TenantId = tenantId,
                            Name = string.IsNullOrWhiteSpace(vendorName) ? "Parts Supply Vendor" : vendorName,
                            ContactPerson = contactPerson,
                            Email = vendorEmail,
                            Phone = vendorPhone,
                            Address = vendorAddress,
                            PaymentTerms = GetJsonStr(payload, "paymentTerms").Trim() is { Length: > 0 } pt ? pt : "Net 30",
                            UpdatedAt = DateTime.UtcNow
                        };
                        _context.Vendors.Add(v);
                        await _context.SaveChangesAsync();
                        await RecordExecutedActionCountAsync();
                        return Ok(new { success = true, entityId = v.Id, refreshSettings = true, navigationPath = "/procurement", message = $"Added vendor '{v.Name}'." });
                    }

                    var existingV = await _context.Vendors.FirstOrDefaultAsync(v => !v.IsDeleted && (tenantId <= 0 || v.TenantId == tenantId) && v.Name.ToLower().Contains(vendorName.ToLower()));
                    if (existingV == null) return NotFound(new { error = $"Vendor '{vendorName}' not found." });

                    if (op == "delete_vendor")
                    {
                        existingV.IsDeleted = true;
                        existingV.UpdatedAt = DateTime.UtcNow;
                        await _context.SaveChangesAsync();
                        await RecordExecutedActionCountAsync();
                        return Ok(new { success = true, refreshSettings = true, navigationPath = "/procurement", message = $"Deleted vendor '{existingV.Name}'." });
                    }

                    if (!string.IsNullOrWhiteSpace(contactPerson)) existingV.ContactPerson = contactPerson;
                    if (!string.IsNullOrWhiteSpace(vendorEmail)) existingV.Email = vendorEmail;
                    if (!string.IsNullOrWhiteSpace(vendorPhone)) existingV.Phone = vendorPhone;
                    if (!string.IsNullOrWhiteSpace(vendorAddress)) existingV.Address = vendorAddress;
                    existingV.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = existingV.Id, refreshSettings = true, navigationPath = "/procurement", message = $"Updated vendor '{existingV.Name}'." });
                }

                if (op == "create_po")
                {
                    var vName = string.IsNullOrWhiteSpace(vendorName) ? "Primary Parts Distributor" : vendorName;
                    var vendor = await _context.Vendors.FirstOrDefaultAsync(v => !v.IsDeleted && (tenantId <= 0 || v.TenantId == tenantId) && v.Name.ToLower().Contains(vName.ToLower()));
                    if (vendor == null)
                    {
                        vendor = new Vendor { TenantId = tenantId, Name = vName, Email = vendorEmail, Phone = vendorPhone, PaymentTerms = "Net 30", UpdatedAt = DateTime.UtcNow };
                        _context.Vendors.Add(vendor);
                        await _context.SaveChangesAsync();
                    }

                    var wh = await _context.Warehouses.FirstOrDefaultAsync(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId));
                    if (wh == null)
                    {
                        wh = new Warehouse { TenantId = tenantId, Name = "Main Shop Warehouse", Location = "Primary Shop", IsMobile = false, UpdatedAt = DateTime.UtcNow };
                        _context.Warehouses.Add(wh);
                        await _context.SaveChangesAsync();
                    }

                    var itemName = (action.ItemName ?? GetJsonStr(payload, "itemName")).Trim();
                    if (string.IsNullOrWhiteSpace(itemName)) itemName = "HVAC / Field Replacement Part";
                    int qty = Math.Max(1, action.Quantity ?? GetJsonInt(payload, "quantity") ?? 5);
                    decimal unitCost = action.Amount ?? GetJsonDec(payload, "unitCost") ?? 45m;

                    var prod = await _context.Products.FirstOrDefaultAsync(p => !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId) && p.Name.ToLower().Contains(itemName.ToLower()));
                    if (prod == null)
                    {
                        var cat = await _context.Categories.FirstOrDefaultAsync(c => !c.IsDeleted && c.TenantId == tenantId);
                        if (cat == null)
                        {
                            cat = new Category { TenantId = tenantId, Name = "Parts & Materials", CategoryType = "Material" };
                            _context.Categories.Add(cat);
                            await _context.SaveChangesAsync();
                        }
                        prod = new Product
                        {
                            TenantId = tenantId,
                            CategoryId = cat.Id,
                            Name = itemName,
                            Description = itemName,
                            ItemType = "Product",
                            CostPrice = unitCost,
                            Price = Math.Round(unitCost * 1.45m, 2),
                            IsTaxable = true,
                            ItemCode = $"SKU-{DateTime.UtcNow:MMddHHmm}",
                            UpdatedAt = DateTime.UtcNow
                        };
                        _context.Products.Add(prod);
                        await _context.SaveChangesAsync();
                    }

                    int poCnt = await _context.PurchaseOrders.CountAsync(po => !po.IsDeleted && (tenantId <= 0 || po.TenantId == tenantId));
                    var poNum = $"PO-{DateTime.UtcNow:yyyy}-{(poCnt + 1):D4}";
                    decimal totalAmt = Math.Round(qty * unitCost, 2);

                    var po = new PurchaseOrder
                    {
                        TenantId = tenantId,
                        PONumber = poNum,
                        VendorId = vendor.Id,
                        TargetWarehouseId = wh.Id,
                        OrderDate = DateTime.UtcNow,
                        ExpectedDeliveryDate = DateTime.UtcNow.AddDays(5),
                        Status = PurchaseOrder.POStatus.Draft,
                        TotalAmount = totalAmt,
                        UpdatedAt = DateTime.UtcNow,
                        Items = new List<PurchaseOrderItem>
                        {
                            new PurchaseOrderItem
                            {
                                TenantId = tenantId,
                                ProductId = prod.Id,
                                QuantityOrdered = qty,
                                QuantityReceived = 0,
                                UnitCost = unitCost,
                                UpdatedAt = DateTime.UtcNow
                            }
                        }
                    };
                    _context.PurchaseOrders.Add(po);
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = po.Id, refreshSettings = true, navigationPath = "/procurement", message = $"Created Purchase Order {poNum} with {vendor.Name} ({qty}x {prod.Name} — ${totalAmt:N2})." });
                }

                int? poId = GetJsonInt(payload, "poId");
                var poNumNeedle = GetJsonStr(payload, "poNumber").Trim().ToLowerInvariant();
                PurchaseOrder? targetPo = null;
                if (poId.HasValue && poId.Value > 0)
                    targetPo = await _context.PurchaseOrders.Include(p => p.Items).Include(p => p.Vendor).FirstOrDefaultAsync(p => p.Id == poId.Value && !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId));
                if (targetPo == null && !string.IsNullOrWhiteSpace(poNumNeedle))
                    targetPo = await _context.PurchaseOrders.Include(p => p.Items).Include(p => p.Vendor).FirstOrDefaultAsync(p => !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId) && p.PONumber.ToLower().Contains(poNumNeedle));
                if (targetPo == null)
                    targetPo = await _context.PurchaseOrders.Include(p => p.Items).Include(p => p.Vendor).Where(p => !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId)).OrderByDescending(p => p.Id).FirstOrDefaultAsync();

                if (targetPo == null) return NotFound(new { error = "Matching Purchase Order not found." });

                if (op == "receive_po")
                {
                    targetPo.Status = PurchaseOrder.POStatus.Received;
                    targetPo.UpdatedAt = DateTime.UtcNow;
                    foreach (var item in targetPo.Items)
                    {
                        int addQty = Math.Max(0, item.QuantityOrdered - item.QuantityReceived);
                        item.QuantityReceived = item.QuantityOrdered;
                        if (addQty > 0)
                        {
                            var stock = await _context.InventoryStocks.FirstOrDefaultAsync(s => !s.IsDeleted && s.ProductId == item.ProductId && s.WarehouseId == targetPo.TargetWarehouseId);
                            if (stock == null)
                            {
                                _context.InventoryStocks.Add(new InventoryStock
                                {
                                    TenantId = tenantId,
                                    ProductId = item.ProductId,
                                    WarehouseId = targetPo.TargetWarehouseId,
                                    QuantityOnHand = addQty,
                                    BinLocation = "RECV-A1",
                                    UpdatedAt = DateTime.UtcNow
                                });
                            }
                            else
                            {
                                stock.QuantityOnHand += addQty;
                                stock.UpdatedAt = DateTime.UtcNow;
                            }
                        }
                    }
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = targetPo.Id, refreshSettings = true, navigationPath = "/procurement", message = $"Received {targetPo.PONumber} and added received items into warehouse inventory." });
                }

                if (op == "cancel_po" || op == "delete_po")
                {
                    targetPo.Status = PurchaseOrder.POStatus.Cancelled;
                    if (op == "delete_po") targetPo.IsDeleted = true;
                    targetPo.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = targetPo.Id, refreshSettings = true, navigationPath = "/procurement", message = $"Cancelled Purchase Order {targetPo.PONumber}." });
                }

                targetPo.Status = PurchaseOrder.POStatus.Sent;
                targetPo.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = targetPo.Id, refreshSettings = true, navigationPath = "/procurement", message = $"Marked Purchase Order {targetPo.PONumber} as Sent to {targetPo.Vendor?.Name ?? "vendor"}." });
            }

            // 23. Manage Contracts, Equipment Assets & Trade Checklists (Update, Pause, Delete, Add Checklist Questions)
            if (type == "manage_contracts_assets_checklists")
            {
                var payload = ParsePayload(action);
                var op = GetJsonStr(payload, "operation").Trim().ToLowerInvariant();

                if (op.Contains("checklist"))
                {
                    await EnsureOptionalModulesEnabledAsync(tenantId, new[] { "checklists" });
                    var qText = (!string.IsNullOrWhiteSpace(action.Description) ? action.Description : GetJsonStr(payload, "questionText")).Trim();
                    var catName = GetJsonStr(payload, "categoryName").Trim();

                    if (op == "delete_checklist")
                    {
                        var cqDel = await _context.ChecklistQuestions.Include(q => q.Category)
                            .FirstOrDefaultAsync(q => q.IsActive && (q.Category == null || q.Category.TenantId == tenantId) && q.Text.ToLower().Contains(qText.ToLower()));
                        if (cqDel == null) return NotFound(new { error = "Matching checklist item not found." });
                        cqDel.IsActive = false;
                        await _context.SaveChangesAsync();
                        await RecordExecutedActionCountAsync();
                        return Ok(new { success = true, entityId = cqDel.Id, refreshSettings = true, navigationPath = "/checklists", message = $"Removed checklist item '{cqDel.Text}'." });
                    }

                    var cat = !string.IsNullOrWhiteSpace(catName)
                        ? await _context.Categories.FirstOrDefaultAsync(c => !c.IsDeleted && c.TenantId == tenantId && c.Name.ToLower().Contains(catName.ToLower()))
                        : null;
                    cat ??= await _context.Categories.FirstOrDefaultAsync(c => !c.IsDeleted && c.TenantId == tenantId);
                    if (cat == null)
                    {
                        cat = new Category { TenantId = tenantId, Name = string.IsNullOrWhiteSpace(catName) ? "Field Inspection" : catName, CategoryType = "Service" };
                        _context.Categories.Add(cat);
                        await _context.SaveChangesAsync();
                    }

                    var cq = new ChecklistQuestion
                    {
                        CategoryId = cat.Id,
                        Text = string.IsNullOrWhiteSpace(qText) ? "Verify equipment safety & operational parameters" : qText,
                        ConfigJson = "{\"required\":true,\"type\":\"pass_fail\"}",
                        Version = "1.0",
                        IsActive = true
                    };
                    _context.ChecklistQuestions.Add(cq);
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = cq.Id, refreshSettings = true, navigationPath = "/checklists", message = $"Added trade checklist question '{cq.Text}' under {cat.Name}." });
                }

                if (op.Contains("asset"))
                {
                    await EnsureOptionalModulesEnabledAsync(tenantId, new[] { "assets" });
                    var needle = (action.ItemName ?? action.SerialNumber ?? GetJsonStr(payload, "assetName")).Trim().ToLowerInvariant();
                    var asset = await _context.Assets.FirstOrDefaultAsync(a => !a.IsDeleted && (tenantId <= 0 || a.TenantId == tenantId) &&
                        (a.Name.ToLower().Contains(needle) || a.SerialNumber.ToLower().Contains(needle)));
                    if (asset == null) return NotFound(new { error = $"Equipment asset '{needle}' not found." });

                    if (op == "delete_asset")
                    {
                        asset.IsDeleted = true;
                        asset.UpdatedAt = DateTime.UtcNow;
                        await _context.SaveChangesAsync();
                        await RecordExecutedActionCountAsync();
                        return Ok(new { success = true, refreshSettings = true, navigationPath = "/assets", message = $"Deleted equipment asset '{asset.Name}'." });
                    }

                    if (!string.IsNullOrWhiteSpace(action.SerialNumber)) asset.SerialNumber = action.SerialNumber.Trim();
                    if (!string.IsNullOrWhiteSpace(action.Brand)) asset.Brand = action.Brand.Trim();
                    if (!string.IsNullOrWhiteSpace(action.Model)) asset.Model = action.Model.Trim();
                    if (!string.IsNullOrWhiteSpace(action.Description)) asset.LocationDescription = action.Description.Trim();
                    if (!string.IsNullOrWhiteSpace(action.NewStatus) && Enum.TryParse<AssetStatus>(action.NewStatus, true, out var ast))
                        asset.Status = ast;
                    asset.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = asset.Id, refreshSettings = true, navigationPath = "/assets", message = $"Updated equipment asset '{asset.Name}' ({asset.SerialNumber})." });
                }

                await EnsureOptionalModulesEnabledAsync(tenantId, new[] { "contracts" });
                var cNeedle = (action.CustomerName ?? action.Description ?? GetJsonStr(payload, "contractTitle")).Trim().ToLowerInvariant();
                var contract = await _context.Contracts.Include(c => c.Customer)
                    .Where(c => !c.IsDeleted && (tenantId <= 0 || c.TenantId == tenantId))
                    .FirstOrDefaultAsync(c => c.Title.ToLower().Contains(cNeedle) || (c.Customer != null && c.Customer.Name.ToLower().Contains(cNeedle)));
                if (contract == null) return NotFound(new { error = "Matching maintenance contract not found." });

                if (op == "delete_contract")
                {
                    contract.IsDeleted = true;
                    contract.IsActive = false;
                    contract.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, refreshSettings = true, navigationPath = "/contracts", message = $"Deleted contract '{contract.Title}'." });
                }

                if (action.Amount.HasValue && action.Amount.Value > 0) contract.ContractValue = Math.Round(action.Amount.Value, 2);
                if (action.FrequencyMonths.HasValue && action.FrequencyMonths.Value > 0) contract.VisitFrequencyMonths = action.FrequencyMonths.Value;
                var isActContract = GetJsonBool(payload, "isActive");
                if (isActContract.HasValue) contract.IsActive = isActContract.Value;
                if (op == "renew_contract") contract.EndDate = contract.EndDate.AddYears(1);
                contract.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = contract.Id, refreshSettings = true, navigationPath = "/contracts", message = $"Updated contract '{contract.Title}' (${contract.ContractValue:N2}/yr, {(contract.IsActive ? "Active" : "Paused")})." });
            }

            // 24. Manage Payroll: Set Salary Profile, Add Bonus / Deduction, Generate Payslip, Approve & Pay Payslip
            if (type == "manage_payroll")
            {
                await EnsureOptionalModulesEnabledAsync(tenantId, new[] { "payroll" });
                var payload = ParsePayload(action);
                var op = GetJsonStr(payload, "operation").Trim().ToLowerInvariant();
                if (string.IsNullOrWhiteSpace(op)) op = "set_salary";

                var empName = (!string.IsNullOrWhiteSpace(action.TechnicianName) ? action.TechnicianName : GetJsonStr(payload, "employeeName")).Trim();
                var (userId, resolvedName) = await ResolveTechnicianAsync(action.TechnicianId, empName);
                if (string.IsNullOrWhiteSpace(userId))
                    return NotFound(new { error = $"Team member '{empName}' not found." });

                decimal amt = action.Amount ?? GetJsonDec(payload, "amount") ?? 0m;

                if (op == "set_salary")
                {
                    var prof = await _context.EmployeeProfiles.FirstOrDefaultAsync(ep => ep.UserId == userId && (tenantId <= 0 || ep.TenantId == tenantId));
                    if (prof == null)
                    {
                        prof = new EmployeePayrollProfile
                        {
                            TenantId = tenantId,
                            UserId = userId,
                            MonthlyBaseSalary = amt > 0 ? amt : 3500m,
                            BankName = GetJsonStr(payload, "bankName").Trim(),
                            BankAccountNumber = GetJsonStr(payload, "bankAccountNumber").Trim()
                        };
                        _context.EmployeeProfiles.Add(prof);
                    }
                    else
                    {
                        if (amt > 0) prof.MonthlyBaseSalary = amt;
                        var bName = GetJsonStr(payload, "bankName").Trim();
                        if (!string.IsNullOrWhiteSpace(bName)) prof.BankName = bName;
                        var bAcc = GetJsonStr(payload, "bankAccountNumber").Trim();
                        if (!string.IsNullOrWhiteSpace(bAcc)) prof.BankAccountNumber = bAcc;
                    }
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = prof.Id, refreshSettings = true, navigationPath = "/payroll", message = $"Set monthly base salary for {resolvedName} to ${prof.MonthlyBaseSalary:N2}." });
                }

                if (op == "add_bonus" || op == "add_deduction")
                {
                    var entry = new PayrollEntry
                    {
                        TenantId = tenantId,
                        UserId = userId,
                        Type = op == "add_deduction" ? PayrollEntryType.Penalty : PayrollEntryType.Bonus,
                        Amount = Math.Max(0m, amt),
                        Description = !string.IsNullOrWhiteSpace(action.Description) ? action.Description.Trim() : (op == "add_deduction" ? "Payroll Deduction" : "Performance Bonus"),
                        DateIncurred = DateTime.UtcNow,
                        UpdatedAt = DateTime.UtcNow
                    };
                    _context.PayrollEntries.Add(entry);
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = entry.Id, refreshSettings = true, navigationPath = "/payroll", message = $"Recorded ${(entry.Amount):N2} {(op == "add_deduction" ? "deduction" : "bonus")} for {resolvedName}." });
                }

                if (op == "pay_payslip")
                {
                    int? psId = GetJsonInt(payload, "payslipId");
                    Payslip? ps = psId.HasValue && psId.Value > 0
                        ? await _context.Payslips.FirstOrDefaultAsync(p => p.Id == psId.Value && !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId))
                        : await _context.Payslips.Where(p => !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId) && p.UserId == userId && p.Status != PayslipStatus.Paid).OrderByDescending(p => p.Id).FirstOrDefaultAsync();

                    if (ps == null) return NotFound(new { error = $"No unpaid payslip found for {resolvedName}." });
                    ps.Status = PayslipStatus.Paid;
                    ps.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, entityId = ps.Id, refreshSettings = true, navigationPath = "/payroll", message = $"Approved and marked Payslip #{ps.Id} (${ps.NetPay:N2}) Paid for {resolvedName}." });
                }

                var empProf = await _context.EmployeeProfiles.FirstOrDefaultAsync(ep => ep.UserId == userId && (tenantId <= 0 || ep.TenantId == tenantId));
                decimal baseSalary = empProf?.MonthlyBaseSalary ?? (amt > 0 ? amt : 3500m);
                var periodStart = new DateTime(DateTime.UtcNow.Year, DateTime.UtcNow.Month, 1);
                var periodEnd = periodStart.AddMonths(1).AddDays(-1);

                var openEntries = await _context.PayrollEntries
                    .Where(e => !e.IsDeleted && (tenantId <= 0 || e.TenantId == tenantId) && e.UserId == userId && e.PayslipId == null)
                    .ToListAsync();
                decimal bonuses = openEntries.Where(e => e.Type == PayrollEntryType.Bonus).Sum(e => e.Amount);
                decimal penalties = openEntries.Where(e => e.Type == PayrollEntryType.Penalty).Sum(e => e.Amount);
                decimal net = Math.Max(0m, baseSalary + bonuses - penalties);

                var payslip = new Payslip
                {
                    TenantId = tenantId,
                    UserId = userId,
                    PeriodStart = periodStart,
                    PeriodEnd = periodEnd,
                    BaseSalaryAmount = baseSalary,
                    TotalBonuses = bonuses,
                    TotalPenalties = penalties,
                    NetPay = net,
                    Status = PayslipStatus.Approved,
                    UpdatedAt = DateTime.UtcNow
                };
                _context.Payslips.Add(payslip);
                await _context.SaveChangesAsync();
                foreach (var oe in openEntries) oe.PayslipId = payslip.Id;
                if (openEntries.Count > 0) await _context.SaveChangesAsync();

                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, entityId = payslip.Id, refreshSettings = true, navigationPath = "/payroll", message = $"Generated Payslip #{payslip.Id} for {resolvedName} (Net Pay: ${net:N2})." });
            }

            // 25. Manage System, QuickBooks Preferences, Notifications & Support Tickets
            if (type == "manage_system")
            {
                var payload = ParsePayload(action);
                var op = GetJsonStr(payload, "operation").Trim().ToLowerInvariant();

                if (op == "disconnect_quickbooks")
                {
                    await _quickBooksService.DisconnectAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, navigationPath = "/invoices", message = "Disconnected QuickBooks Online." });
                }

                if (op == "update_quickbooks_settings")
                {
                    await _quickBooksService.UpdateSettingsAsync(new UpdateQuickBooksSettingsDto
                    {
                        TwoWayEnabled = GetJsonBool(payload, "twoWayEnabled"),
                        AutoSyncOnChange = GetJsonBool(payload, "autoSyncOnChange")
                    });
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, navigationPath = "/invoices", message = "Updated QuickBooks 2-Way Sync preferences." });
                }

                if (op == "mark_notifications_read")
                {
                    var unread = await _context.Notifications.Where(n => n.UserId == currentUserId && !n.IsRead).ToListAsync();
                    foreach (var n in unread) n.IsRead = true;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, navigationPath = "/dashboard", message = $"Marked {unread.Count} notification(s) as read." });
                }

                if (op == "mark_sms_read")
                {
                    var unreadSms = await _context.SmsMessages.Where(m => m.TenantId == tenantId && !m.IsRead).ToListAsync();
                    foreach (var m in unreadSms) m.IsRead = true;
                    await _context.SaveChangesAsync();
                    await RecordExecutedActionCountAsync();
                    return Ok(new { success = true, navigationPath = "/messages", message = $"Marked {unreadSms.Count} SMS message(s) as read." });
                }

                var profile = await GetOrCreateTenantProfileAsync(tenantId);
                var desc = !string.IsNullOrWhiteSpace(action.Description) ? action.Description.Trim() : GetJsonStr(payload, "description").Trim();
                var supportType = GetJsonStr(payload, "supportType").Trim();
                if (string.IsNullOrWhiteSpace(supportType)) supportType = "Custom Workflow / Support";

                try
                {
                    await _emailService.SendEmailAsync(
                        "fieldzenpro@gmail.com",
                        $"[Muse Support Ticket] {supportType} — {profile.CompanyName} (Tenant #{tenantId})",
                        $"<p><strong>Company:</strong> {System.Net.WebUtility.HtmlEncode(profile.CompanyName)}</p><p><strong>User:</strong> {System.Net.WebUtility.HtmlEncode(GetCallerEmailLower())}</p><p><strong>Request:</strong> {System.Net.WebUtility.HtmlEncode(desc)}</p>",
                        true);
                }
                catch { }

                await RecordExecutedActionCountAsync();
                return Ok(new { success = true, navigationPath = "/support", message = $"Submitted support ticket ('{supportType}') to FieldZenPro engineering." });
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
                            targetDate = new { type = "string", description = "Optional ISO date YYYY-MM-DD (Owner only)" },
                            unassignTechnician = new { type = "boolean", description = "True to unassign current technician (Owner only)" },
                            deleteWorkOrder = new { type = "boolean", description = "True to cancel & delete a duplicate/mistaken work order (Owner only)" }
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
                },
                new
                {
                    name = "query_company_settings_and_subscription_db",
                    description = "Queries the shop's live Company Setup & Workspace Settings (CompanyName, CompanyEmail, ContactPerson, Phone, Street Address, City/State/ZIP, TaxRate %, ChaseListEmail, NoShowLaborFee, NoShowTruckFee, PaymentLink, GoogleReviewUrl, AutoGoogleReviewOnComplete, GoogleReviewSmsTemplate, SmsEnabled, TwilioFromNumber, AchEnabled, TradePreset, UiMode, BrandColor, EnabledModules) plus SaaS Subscription/Trial status and Muse AI quota.",
                    parameters = new
                    {
                        type = "object",
                        properties = new { }
                    }
                },
                new
                {
                    name = "query_procurement_vendors_and_pos_db",
                    description = "Queries all supply Vendors and Purchase Orders (PO numbers, vendor contacts, target warehouse, ordered items, unit costs, total amount, and Draft/Sent/Received status).",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            search = new { type = "string", description = "Optional vendor name, PO number, or part search" },
                            status = new { type = "string", description = "Optional PO status: Draft, Sent, Received, Cancelled, All" },
                            limit = new { type = "integer" }
                        }
                    }
                },
                new
                {
                    name = "propose_update_company_settings",
                    description = "Proposes updating ANY Company Setup & Workspace configuration field: companyName, companyEmail, contactPerson, phone, address, city, state, zip, chaseListEmail, taxRate (percentage e.g. 7.5), noShowLaborFee, noShowTruckFee, sumUpPaymentUrl, googleReviewUrl, autoGoogleReviewOnComplete, googleReviewSmsTemplate, smsEnabled, twilioFromNumber, achEnabled, tradePreset, uiMode (simple or full), brandColor, enableModules (comma-separated module names or 'all': quotes, contracts, inventory, procurement, assets, checklists, payroll, chaseList), or disableModules.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            companyName = new { type = "string" },
                            companyEmail = new { type = "string", description = "New company email address" },
                            contactPerson = new { type = "string" },
                            phone = new { type = "string" },
                            address = new { type = "string" },
                            city = new { type = "string" },
                            state = new { type = "string" },
                            zip = new { type = "string" },
                            chaseListEmail = new { type = "string" },
                            taxRate = new { type = "number", description = "Sales tax percentage (e.g. 7.5 for 7.5%)" },
                            noShowLaborFee = new { type = "number" },
                            noShowTruckFee = new { type = "number" },
                            sumUpPaymentUrl = new { type = "string" },
                            googleReviewUrl = new { type = "string" },
                            autoGoogleReviewOnComplete = new { type = "boolean" },
                            googleReviewSmsTemplate = new { type = "string" },
                            smsEnabled = new { type = "boolean" },
                            twilioFromNumber = new { type = "string" },
                            achEnabled = new { type = "boolean" },
                            tradePreset = new { type = "string", description = "general, hvac, plumbing, electrical, small_engine, garage_door, appliance, pest_control, fire_protection" },
                            uiMode = new { type = "string", description = "simple or full" },
                            brandColor = new { type = "string" },
                            enableModules = new { type = "string", description = "Comma-separated modules to turn ON (or 'all'): contracts, inventory, procurement, assets, checklists, payroll, quotes, chaseList" },
                            disableModules = new { type = "string", description = "Comma-separated modules to turn OFF" }
                        }
                    }
                },
                new
                {
                    name = "propose_manage_team_user",
                    description = "Proposes managing Users & Roles (/users): create a new team member (Technician, Manager, Engineer, Admin, Customer, PhotoUpload), update name/email/role/password, activate/deactivate, or delete a user.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            operation = new { type = "string", description = "create, update, activate, deactivate, or delete" },
                            fullName = new { type = "string" },
                            email = new { type = "string", description = "User email (required for create, or to match existing user)" },
                            newEmail = new { type = "string", description = "Optional new email when changing an existing user's email" },
                            role = new { type = "string", description = "Technician, Manager, Engineer, Admin, Customer, or PhotoUpload" },
                            password = new { type = "string", description = "Optional password (auto-generated if omitted on create)" },
                            isActive = new { type = "boolean" }
                        },
                        required = new[] { "operation" }
                    }
                },
                new
                {
                    name = "propose_manage_customer_site",
                    description = "Proposes creating, updating, or deleting a service Site/Location for a customer.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            operation = new { type = "string", description = "create, update, or delete" },
                            customerName = new { type = "string" },
                            customerId = new { type = "integer" },
                            siteId = new { type = "integer" },
                            siteName = new { type = "string" },
                            newSiteName = new { type = "string" },
                            address = new { type = "string" },
                            city = new { type = "string" }
                        },
                        required = new[] { "operation" }
                    }
                },
                new
                {
                    name = "propose_manage_estimate",
                    description = "Proposes updating an existing Estimate/Quote, texting & emailing its online approval link to the customer (send_to_customer), converting it into a Work Order (convert_to_work_order) or Invoice (convert_to_invoice), or deleting it.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            operation = new { type = "string", description = "update, send_to_customer, convert_to_work_order, convert_to_invoice, or delete" },
                            quoteId = new { type = "integer" },
                            quoteNumber = new { type = "string" },
                            customerName = new { type = "string" },
                            customerPhone = new { type = "string" },
                            customerEmail = new { type = "string" },
                            status = new { type = "string", description = "Draft, SentToCustomer, Approved, Accepted, Rejected" },
                            amount = new { type = "number" },
                            description = new { type = "string" },
                            selectedTier = new { type = "string", description = "good, better, or best" }
                        },
                        required = new[] { "operation" }
                    }
                },
                new
                {
                    name = "propose_manage_invoice_and_chase_list",
                    description = "Proposes texting a Card & ACH /pay link for an invoice (send_pay_link_sms), emailing an invoice (send_invoice_email), updating/voiding/deleting an invoice, emailing the Overdue Invoice Chase List (email_chase_list), or emailing the 7-day Weekly Report (email_weekly_report).",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            operation = new { type = "string", description = "send_pay_link_sms, send_invoice_email, update, void, delete, email_chase_list, or email_weekly_report" },
                            invoiceId = new { type = "integer" },
                            invoiceNumber = new { type = "string" },
                            customerName = new { type = "string" },
                            customerPhone = new { type = "string" },
                            targetEmail = new { type = "string", description = "Optional target email override" },
                            amount = new { type = "number" },
                            dueDate = new { type = "string", description = "ISO date YYYY-MM-DD" },
                            status = new { type = "string", description = "Draft, Issued, Overdue, Paid, Cancelled" }
                        },
                        required = new[] { "operation" }
                    }
                },
                new
                {
                    name = "propose_manage_pricebook_and_categories",
                    description = "Proposes updating or deleting an existing Pricebook Part/Service item (price, costPrice, reorderLevel, name, taxable) or updating/deleting a Pricebook Category.",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            operation = new { type = "string", description = "update_item, delete_item, update_category, or delete_category" },
                            itemName = new { type = "string", description = "Existing part, service, or category name (or SKU)" },
                            newName = new { type = "string" },
                            amount = new { type = "number", description = "New selling price" },
                            costPrice = new { type = "number" },
                            reorderLevel = new { type = "integer" },
                            isTaxable = new { type = "boolean" },
                            categoryType = new { type = "string", description = "Material or Service" },
                            description = new { type = "string" }
                        },
                        required = new[] { "operation", "itemName" }
                    }
                },
                new
                {
                    name = "propose_manage_warehouse_and_transfers",
                    description = "Proposes creating/updating/deleting a shop Warehouse or Mobile Service Van/Truck, or transferring part stock between warehouses/vans (transfer_stock).",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            operation = new { type = "string", description = "create_warehouse, update_warehouse, delete_warehouse, or transfer_stock" },
                            warehouseName = new { type = "string" },
                            newName = new { type = "string" },
                            location = new { type = "string" },
                            isMobile = new { type = "boolean", description = "True for a service van/truck" },
                            itemName = new { type = "string", description = "Part name for transfer_stock" },
                            quantity = new { type = "integer", description = "Quantity to transfer" },
                            fromWarehouseName = new { type = "string" },
                            toWarehouseName = new { type = "string" }
                        },
                        required = new[] { "operation" }
                    }
                },
                new
                {
                    name = "propose_manage_procurement",
                    description = "Proposes managing Procurement (/procurement): create/update/delete a supply Vendor, create a Purchase Order (create_po), mark a PO sent (mark_po_sent), receive a PO into warehouse inventory (receive_po), or cancel a PO (cancel_po).",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            operation = new { type = "string", description = "create_vendor, update_vendor, delete_vendor, create_po, mark_po_sent, receive_po, or cancel_po" },
                            vendorName = new { type = "string" },
                            contactPerson = new { type = "string" },
                            vendorEmail = new { type = "string" },
                            vendorPhone = new { type = "string" },
                            vendorAddress = new { type = "string" },
                            paymentTerms = new { type = "string" },
                            poId = new { type = "integer" },
                            poNumber = new { type = "string" },
                            itemName = new { type = "string", description = "Part name to order on create_po" },
                            quantity = new { type = "integer" },
                            unitCost = new { type = "number" }
                        },
                        required = new[] { "operation" }
                    }
                },
                new
                {
                    name = "propose_manage_contracts_assets_checklists",
                    description = "Proposes updating/renewing/pausing/deleting a Maintenance Contract, updating/deleting a customer Equipment Asset, or creating/deleting a custom Trade Checklist question (/checklists).",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            operation = new { type = "string", description = "update_contract, renew_contract, delete_contract, update_asset, delete_asset, create_checklist, or delete_checklist" },
                            customerName = new { type = "string" },
                            contractTitle = new { type = "string" },
                            amount = new { type = "number" },
                            frequencyMonths = new { type = "integer" },
                            isActive = new { type = "boolean" },
                            assetName = new { type = "string" },
                            serialNumber = new { type = "string" },
                            brand = new { type = "string" },
                            model = new { type = "string" },
                            status = new { type = "string" },
                            questionText = new { type = "string", description = "Checklist inspection question text" },
                            categoryName = new { type = "string" }
                        },
                        required = new[] { "operation" }
                    }
                },
                new
                {
                    name = "propose_manage_payroll",
                    description = "Proposes managing Team Payroll (/payroll): set an employee's monthly base salary (set_salary), add a bonus (add_bonus) or deduction (add_deduction), generate a monthly payslip (generate_payslip), or mark a payslip Paid (pay_payslip).",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            operation = new { type = "string", description = "set_salary, add_bonus, add_deduction, generate_payslip, or pay_payslip" },
                            employeeName = new { type = "string", description = "Team member / technician name" },
                            amount = new { type = "number", description = "Monthly base salary, bonus, or deduction amount in USD" },
                            description = new { type = "string" },
                            bankName = new { type = "string" },
                            bankAccountNumber = new { type = "string" },
                            payslipId = new { type = "integer" }
                        },
                        required = new[] { "operation", "employeeName" }
                    }
                },
                new
                {
                    name = "propose_manage_system_and_support",
                    description = "Proposes updating QuickBooks sync preferences (update_quickbooks_settings, disconnect_quickbooks), marking notifications or SMS read (mark_notifications_read, mark_sms_read), or submitting a custom workflow / engineering Support Ticket (submit_support_ticket).",
                    parameters = new
                    {
                        type = "object",
                        properties = new
                        {
                            operation = new { type = "string", description = "update_quickbooks_settings, disconnect_quickbooks, mark_notifications_read, mark_sms_read, or submit_support_ticket" },
                            twoWayEnabled = new { type = "boolean" },
                            autoSyncOnChange = new { type = "boolean" },
                            supportType = new { type = "string" },
                            description = new { type = "string", description = "Support ticket or custom workflow request details" }
                        },
                        required = new[] { "operation" }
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

                        var userEntities = await usersQuery.ToListAsync();
                        var userRolesMap = new Dictionary<string, IList<string>>();
                        foreach (var ue in userEntities)
                        {
                            userRolesMap[ue.Id] = await SafeValAsync(() => _userManager.GetRolesAsync(ue), new List<string>());
                        }

                        var users = userEntities
                            .Select(u => new
                            {
                                u.Id,
                                Name = u.FullName ?? u.Email ?? "Team Member",
                                u.Email,
                                u.IsActive,
                                Roles = userRolesMap.TryGetValue(u.Id, out var rList) ? rList.ToArray() : Array.Empty<string>()
                            })
                            .ToList();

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

                        var payrollEntries = await SafeValAsync(() => _context.PayrollEntries.AsNoTracking()
                            .Where(pe => !pe.IsDeleted && (tenantId <= 0 || pe.TenantId == tenantId))
                            .OrderByDescending(pe => pe.Id)
                            .Take(15)
                            .Select(pe => new { pe.Id, pe.UserId, Type = pe.Type.ToString(), pe.Amount, pe.Description, Date = pe.DateIncurred.ToString("yyyy-MM-dd") })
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
                                roles = u.Roles,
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
                            recentPayslips = payslips,
                            recentPayrollEntries = payrollEntries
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

                        var unreadNotifs = await SafeValAsync(() => _context.Notifications.AsNoTracking()
                            .Where(n => n.UserId == currentUserId && !n.IsRead)
                            .OrderByDescending(n => n.Id)
                            .Take(10)
                            .Select(n => new { n.Id, n.Title, n.Message, n.Type, createdAt = n.CreatedAt.ToString("yyyy-MM-dd HH:mm") })
                            .ToListAsync(), new());

                        int syncConflicts = await SafeValAsync(() => _context.SyncConflicts.AsNoTracking().CountAsync(sc => tenantId <= 0 || sc.TenantId == tenantId), 0);

                        return JsonSerializer.Serialize(new
                        {
                            twoWaySms = smsData,
                            googleReviews = reviewData,
                            quickBooksSync = qbData,
                            auditTrail = auditData,
                            unreadNotifications = unreadNotifs,
                            offlineSyncConflictsCount = syncConflicts
                        });
                    }

                    case "query_company_settings_and_subscription_db":
                    {
                        if (!isOwner)
                            return JsonSerializer.Serialize(new { error = "Permission denied: Only shop owners/managers can view Company Setup & Subscription settings." });

                        var profile = await GetOrCreateTenantProfileAsync(tenantId);
                        var tenant = await SafeValAsync(() => _context.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenantId), null);
                        var sub = await SafeValAsync(() => _subscriptions.GetByTenantIdAsync(tenantId), null);
                        var quota = await EvaluateMuseQuotaAsync(incrementOnAllow: false);
                        decimal taxPct = Math.Round((profile.TaxRate > 1m ? profile.TaxRate : profile.TaxRate * 100m), 2);

                        return JsonSerializer.Serialize(new
                        {
                            companyProfile = new
                            {
                                tenantId,
                                companyName = profile.CompanyName,
                                companyEmail = profile.CompanyEmail,
                                contactPerson = profile.ContactPerson,
                                phone = profile.Phone,
                                address = profile.Address,
                                city = profile.City,
                                state = profile.State,
                                zip = profile.Zip,
                                chaseListEmail = profile.ChaseListEmail,
                                taxRatePercent = taxPct,
                                noShowLaborFee = profile.NoShowLaborFee,
                                noShowTruckFee = profile.NoShowTruckFee,
                                totalNoShowChargeBeforeTax = profile.NoShowLaborFee + profile.NoShowTruckFee,
                                sumUpPaymentUrl = profile.SumUpPaymentUrl,
                                googleReviewUrl = profile.GoogleReviewUrl,
                                autoGoogleReviewOnComplete = profile.AutoGoogleReviewOnComplete,
                                googleReviewSmsTemplate = profile.GoogleReviewSmsTemplate,
                                smsEnabled = profile.SmsEnabled,
                                dedicatedSmsNumber = profile.TwilioFromNumber,
                                achEnabled = profile.AchEnabled,
                                tradePreset = profile.TradePreset,
                                uiMode = profile.UiMode,
                                brandColor = profile.BrandColor,
                                customizationJson = profile.CustomizationJson
                            },
                            subscription = new
                            {
                                planTier = quota.PlanTier,
                                isPaid = quota.IsPaid,
                                subscriptionStatus = sub?.SubscriptionStatus.ToString() ?? (quota.IsPaid ? "Active" : "Trial"),
                                expiresAt = (sub?.CurrentPeriodEnd ?? tenant?.SubscriptionExpiresAt)?.ToString("yyyy-MM-dd")
                            },
                            museAiQuota = new
                            {
                                monthlyLimit = quota.MonthlyLimit,
                                usedThisMonth = quota.UsedThisMonth,
                                remainingThisMonth = quota.RemainingThisMonth
                            }
                        });
                    }

                    case "query_procurement_vendors_and_pos_db":
                    {
                        if (!isOwner)
                            return JsonSerializer.Serialize(new { error = "Permission denied: Only shop owners/managers can view Vendors and Purchase Orders." });

                        var vBase = _context.Vendors.AsNoTracking().Where(v => !v.IsDeleted && (tenantId <= 0 || v.TenantId == tenantId));
                        int totalVendors = await SafeValAsync(() => vBase.CountAsync(), 0);
                        if (!string.IsNullOrWhiteSpace(searchLower))
                            vBase = vBase.Where(v => v.Name.ToLower().Contains(searchLower) || v.Email.ToLower().Contains(searchLower) || v.Phone.ToLower().Contains(searchLower));

                        var vendors = await SafeValAsync(() => vBase.OrderBy(v => v.Name).Take(limit)
                            .Select(v => new { v.Id, v.Name, v.ContactPerson, v.Email, v.Phone, v.Address, v.PaymentTerms })
                            .ToListAsync(), new());

                        var poBase = _context.PurchaseOrders.AsNoTracking()
                            .Include(p => p.Vendor)
                            .Include(p => p.TargetWarehouse)
                            .Include(p => p.Items)
                                .ThenInclude(i => i.Product)
                            .Where(p => !p.IsDeleted && (tenantId <= 0 || p.TenantId == tenantId));

                        int totalPos = await SafeValAsync(() => poBase.CountAsync(), 0);
                        decimal totalPoSpend = await SafeValAsync(() => poBase.Where(p => p.Status != PurchaseOrder.POStatus.Cancelled).SumAsync(p => (decimal?)p.TotalAmount), 0m) ?? 0m;

                        string poStFilter = GetJsonStr(args, "status").Trim();
                        if (!string.IsNullOrWhiteSpace(poStFilter) && !poStFilter.Equals("All", StringComparison.OrdinalIgnoreCase) &&
                            Enum.TryParse<PurchaseOrder.POStatus>(poStFilter, true, out var parsedPoSt))
                        {
                            poBase = poBase.Where(p => p.Status == parsedPoSt);
                        }

                        if (!string.IsNullOrWhiteSpace(searchLower))
                        {
                            poBase = poBase.Where(p => p.PONumber.ToLower().Contains(searchLower) || (p.Vendor != null && p.Vendor.Name.ToLower().Contains(searchLower)));
                        }

                        var pos = await SafeValAsync(() => poBase.OrderByDescending(p => p.Id).Take(limit)
                            .Select(p => new
                            {
                                id = p.Id,
                                poNumber = p.PONumber,
                                vendorName = p.Vendor != null ? p.Vendor.Name : "",
                                warehouseName = p.TargetWarehouse != null ? p.TargetWarehouse.Name : "",
                                status = p.Status.ToString(),
                                totalAmount = p.TotalAmount,
                                orderDate = p.OrderDate.ToString("yyyy-MM-dd"),
                                items = p.Items.Select(it => new
                                {
                                    productName = it.Product != null ? it.Product.Name : $"Part #{it.ProductId}",
                                    it.QuantityOrdered,
                                    it.QuantityReceived,
                                    it.UnitCost
                                }).ToList()
                            }).ToListAsync(), new());

                        return JsonSerializer.Serialize(new
                        {
                            exactTotals = new { totalVendorsCount = totalVendors, totalPurchaseOrdersCount = totalPos, totalPoSpend },
                            vendors,
                            purchaseOrders = pos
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
            sb.AppendLine("Caller Role: Shop Owner / Admin (Full Read & Write/Configuration Authority Across EVERY Single Module and Company Setting in FieldZenPro).");

            var ownerProfile = await SafeValAsync(() => GetOrCreateTenantProfileAsync(tenantId), null);
            if (ownerProfile != null)
            {
                decimal taxPct = Math.Round((ownerProfile.TaxRate > 1m ? ownerProfile.TaxRate : ownerProfile.TaxRate * 100m), 2);
                sb.AppendLine("COMPANY SETUP & WORKSPACE PROFILE (LIVE SQL — Owner can update any of these via propose_update_company_settings):");
                sb.AppendLine($"  • Company Name: {ownerProfile.CompanyName} | Company Email: {(string.IsNullOrWhiteSpace(ownerProfile.CompanyEmail) ? "(not set)" : ownerProfile.CompanyEmail)} | Phone: {(string.IsNullOrWhiteSpace(ownerProfile.Phone) ? "(not set)" : ownerProfile.Phone)}");
                sb.AppendLine($"  • Address: {ownerProfile.Address} {ownerProfile.City} {ownerProfile.State} {ownerProfile.Zip} | Contact Person: {ownerProfile.ContactPerson}");
                sb.AppendLine($"  • Tax Rate: {taxPct}% | Chase List Email: {(string.IsNullOrWhiteSpace(ownerProfile.ChaseListEmail) ? "(not set)" : ownerProfile.ChaseListEmail)} | No-Show Fees: Labor ${ownerProfile.NoShowLaborFee:N2} + Truck ${ownerProfile.NoShowTruckFee:N2}");
                sb.AppendLine($"  • 2-Way SMS: {(ownerProfile.SmsEnabled ? "Enabled" : "Disabled")} | ACH Bank Pay: {(ownerProfile.AchEnabled ? "Enabled" : "Disabled")} | Auto Google Review: {(ownerProfile.AutoGoogleReviewOnComplete ? "Enabled" : "Disabled")} (Link: {(string.IsNullOrWhiteSpace(ownerProfile.GoogleReviewUrl) ? "not set" : ownerProfile.GoogleReviewUrl)}) | Trade: {ownerProfile.TradePreset} | UI Mode: {ownerProfile.UiMode}");
            }

            // 1. Exact Full-Database SQL Aggregates (NEVER truncated by .Take()!)
            int exactVendors = await SafeValAsync(() => _context.Vendors.AsNoTracking().CountAsync(v => !v.IsDeleted && (tenantId <= 0 || v.TenantId == tenantId)), 0);
            int exactPos = await SafeValAsync(() => _context.PurchaseOrders.AsNoTracking().CountAsync(po => !po.IsDeleted && (tenantId <= 0 || po.TenantId == tenantId)), 0);
            int exactWarehouses = await SafeValAsync(() => _context.Warehouses.AsNoTracking().CountAsync(w => !w.IsDeleted && (tenantId <= 0 || w.TenantId == tenantId)), 0);
            int exactPayslips = await SafeValAsync(() => _context.Payslips.AsNoTracking().CountAsync(ps => !ps.IsDeleted && (tenantId <= 0 || ps.TenantId == tenantId)), 0);
            int exactChecklists = await SafeValAsync(() => _context.ChecklistQuestions.AsNoTracking().Include(cq => cq.Category).CountAsync(cq => cq.IsActive && (cq.Category == null || tenantId <= 0 || cq.Category.TenantId == tenantId)), 0);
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
            sb.AppendLine($"  • Exact Pricebook & Contracts Totals: {exactCategories} Categories, {exactParts} Parts, {exactServices} Labor Services | {exactWarehouses} Warehouses/Vans | {exactVendors} Vendors & {exactPos} Purchase Orders | {exactActiveContracts} Active Maintenance Contracts (${exactContractAnnualVal:N2}/yr) | {exactAssets} Registered Equipment Assets | {exactChecklists} Checklist Questions | {exactPayslips} Payslips");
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
                    bool delWo = GetJsonBool(args, "deleteWorkOrder") == true;
                    bool unassign = GetJsonBool(args, "unassignTechnician") == true;
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "update_wo_details",
                        ModuleBadge = "WORK ORDER",
                        Summary = delWo
                            ? $"Delete Work Order WO-{woId:D4}"
                            : (unassign
                                ? $"Unassign technician from WO-{woId:D4}"
                                : (!string.IsNullOrWhiteSpace(notes)
                                    ? $"Save field notes on WO-{woId:D4}: \"{(notes.Length > 60 ? notes.Substring(0, 57) + "..." : notes)}\""
                                    : $"Update details on WO-{woId:D4}")),
                        WorkOrderId = woId,
                        TechnicianNotes = string.IsNullOrWhiteSpace(notes) ? null : notes,
                        Description = string.IsNullOrWhiteSpace(desc) ? null : desc,
                        TargetDate = string.IsNullOrWhiteSpace(date) ? null : date,
                        IsPriority = prio,
                        PayloadJson = tc.ArgumentsJson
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
                        CustomerAddress = string.IsNullOrWhiteSpace(addr) ? null : addr,
                        PayloadJson = tc.ArgumentsJson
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
                case "propose_update_company_settings":
                {
                    var parts = new List<string>();
                    var cEmail = GetJsonStr(args, "companyEmail");
                    var cName = GetJsonStr(args, "companyName");
                    var cPhone = GetJsonStr(args, "phone");
                    var cAddr = GetJsonStr(args, "address");
                    var chase = GetJsonStr(args, "chaseListEmail");
                    var tax = GetJsonDec(args, "taxRate");
                    var rev = GetJsonStr(args, "googleReviewUrl");
                    var enMods = GetJsonStr(args, "enableModules");
                    var disMods = GetJsonStr(args, "disableModules");
                    var uiMode = GetJsonStr(args, "uiMode");
                    if (!string.IsNullOrWhiteSpace(cEmail)) parts.Add($"Company Email -> {cEmail}");
                    if (!string.IsNullOrWhiteSpace(cName)) parts.Add($"Company Name -> {cName}");
                    if (!string.IsNullOrWhiteSpace(cPhone)) parts.Add($"Phone -> {cPhone}");
                    if (!string.IsNullOrWhiteSpace(cAddr)) parts.Add($"Address -> {cAddr}");
                    if (!string.IsNullOrWhiteSpace(chase)) parts.Add($"Chase List Email -> {chase}");
                    if (tax.HasValue) parts.Add($"Tax Rate -> {tax.Value}%");
                    if (!string.IsNullOrWhiteSpace(rev)) parts.Add("Google Review Link");
                    if (!string.IsNullOrWhiteSpace(uiMode)) parts.Add($"UI Mode -> {uiMode}");
                    if (!string.IsNullOrWhiteSpace(enMods)) parts.Add($"Enable Modules ({enMods})");
                    if (!string.IsNullOrWhiteSpace(disMods)) parts.Add($"Disable Modules ({disMods})");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "update_company_settings",
                        ModuleBadge = "COMPANY SETUP",
                        Summary = parts.Count > 0 ? $"Update Company Setup: {string.Join(", ", parts)}" : "Update Company Setup & Workspace Settings",
                        CustomerEmail = string.IsNullOrWhiteSpace(cEmail) ? null : cEmail,
                        CustomerPhone = string.IsNullOrWhiteSpace(cPhone) ? null : cPhone,
                        CustomerAddress = string.IsNullOrWhiteSpace(cAddr) ? null : cAddr,
                        PayloadJson = tc.ArgumentsJson
                    };
                }
                case "propose_manage_team_user":
                {
                    var op = GetJsonStr(args, "operation");
                    var fn = GetJsonStr(args, "fullName");
                    var em = GetJsonStr(args, "email");
                    var rl = GetJsonStr(args, "role");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "manage_team_user",
                        ModuleBadge = "USERS & ROLES",
                        Summary = $"{CultureInfo.InvariantCulture.TextInfo.ToTitleCase(string.IsNullOrWhiteSpace(op) ? "create" : op)} Team User '{(!string.IsNullOrWhiteSpace(fn) ? fn : em)}'" + (!string.IsNullOrWhiteSpace(rl) ? $" ({rl})" : ""),
                        PayloadJson = tc.ArgumentsJson
                    };
                }
                case "propose_manage_customer_site":
                {
                    var op = GetJsonStr(args, "operation");
                    var sName = GetJsonStr(args, "siteName");
                    var cName = GetJsonStr(args, "customerName");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "manage_site",
                        ModuleBadge = "CUSTOMER SITES",
                        Summary = $"{CultureInfo.InvariantCulture.TextInfo.ToTitleCase(string.IsNullOrWhiteSpace(op) ? "create" : op)} Site '{sName}' for {cName}",
                        CustomerId = GetJsonInt(args, "customerId"),
                        CustomerName = cName,
                        CustomerAddress = GetJsonStr(args, "address"),
                        PayloadJson = tc.ArgumentsJson
                    };
                }
                case "propose_manage_estimate":
                {
                    var op = GetJsonStr(args, "operation");
                    var qNum = GetJsonStr(args, "quoteNumber");
                    var cName = GetJsonStr(args, "customerName");
                    var target = !string.IsNullOrWhiteSpace(qNum) ? qNum : (!string.IsNullOrWhiteSpace(cName) ? cName : "Latest Estimate");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "manage_estimate",
                        ModuleBadge = "ESTIMATES & QUOTES",
                        Summary = $"Estimate ({op}): {target}",
                        CustomerName = cName,
                        CustomerPhone = GetJsonStr(args, "customerPhone"),
                        CustomerEmail = GetJsonStr(args, "customerEmail"),
                        NewStatus = GetJsonStr(args, "status"),
                        Amount = GetJsonDec(args, "amount"),
                        Description = GetJsonStr(args, "description"),
                        PayloadJson = tc.ArgumentsJson
                    };
                }
                case "propose_manage_invoice_and_chase_list":
                {
                    var op = GetJsonStr(args, "operation");
                    var invNum = GetJsonStr(args, "invoiceNumber");
                    var cName = GetJsonStr(args, "customerName");
                    var summary = op switch
                    {
                        "email_chase_list" => "Email Overdue Invoice Chase List Now",
                        "email_weekly_report" => "Email 7-Day Completed Jobs & Revenue Weekly Report",
                        "send_pay_link_sms" => $"Text Card & ACH Payment Link for {(!string.IsNullOrWhiteSpace(invNum) ? invNum : cName)}",
                        "send_invoice_email" => $"Email Invoice & Online Payment Link for {(!string.IsNullOrWhiteSpace(invNum) ? invNum : cName)}",
                        _ => $"Invoice ({op}): {(!string.IsNullOrWhiteSpace(invNum) ? invNum : cName)}"
                    };
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "manage_invoice",
                        ModuleBadge = op.Contains("chase") ? "CHASE LIST" : (op.Contains("weekly") ? "WEEKLY REPORT" : "INVOICING"),
                        Summary = summary,
                        InvoiceId = GetJsonInt(args, "invoiceId"),
                        InvoiceNumber = invNum,
                        CustomerName = cName,
                        CustomerPhone = GetJsonStr(args, "customerPhone"),
                        CustomerEmail = GetJsonStr(args, "targetEmail"),
                        Amount = GetJsonDec(args, "amount"),
                        TargetDate = GetJsonStr(args, "dueDate"),
                        NewStatus = GetJsonStr(args, "status"),
                        PayloadJson = tc.ArgumentsJson
                    };
                }
                case "propose_manage_pricebook_and_categories":
                {
                    var op = GetJsonStr(args, "operation");
                    var iName = GetJsonStr(args, "itemName");
                    var amt = GetJsonDec(args, "amount");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "manage_pricebook",
                        ModuleBadge = "PRICEBOOK & CATALOG",
                        Summary = $"Pricebook ({op}): '{iName}'" + (amt.HasValue ? $" (${amt.Value:N2})" : ""),
                        ItemName = iName,
                        Amount = amt,
                        IsTaxable = GetJsonBool(args, "isTaxable"),
                        CategoryType = GetJsonStr(args, "categoryType"),
                        Description = GetJsonStr(args, "description"),
                        PayloadJson = tc.ArgumentsJson
                    };
                }
                case "propose_manage_warehouse_and_transfers":
                {
                    var op = GetJsonStr(args, "operation");
                    var whName = GetJsonStr(args, "warehouseName");
                    var itemName = GetJsonStr(args, "itemName");
                    int? qty = GetJsonInt(args, "quantity");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "manage_warehouse",
                        ModuleBadge = "WAREHOUSES & VANS",
                        Summary = op == "transfer_stock"
                            ? $"Transfer {qty ?? 1}x '{itemName}' to {GetJsonStr(args, "toWarehouseName")}"
                            : $"Warehouse ({op}): '{whName}'",
                        ItemName = itemName,
                        Quantity = qty,
                        PayloadJson = tc.ArgumentsJson
                    };
                }
                case "propose_manage_procurement":
                {
                    var op = GetJsonStr(args, "operation");
                    var vName = GetJsonStr(args, "vendorName");
                    var poNum = GetJsonStr(args, "poNumber");
                    var iName = GetJsonStr(args, "itemName");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "manage_procurement",
                        ModuleBadge = "PROCUREMENT & POs",
                        Summary = op == "create_po"
                            ? $"Create Purchase Order with {(string.IsNullOrWhiteSpace(vName) ? "Vendor" : vName)} for '{iName}'"
                            : $"Procurement ({op}): {(!string.IsNullOrWhiteSpace(poNum) ? poNum : vName)}",
                        ItemName = iName,
                        Quantity = GetJsonInt(args, "quantity"),
                        Amount = GetJsonDec(args, "unitCost"),
                        PayloadJson = tc.ArgumentsJson
                    };
                }
                case "propose_manage_contracts_assets_checklists":
                {
                    var op = GetJsonStr(args, "operation");
                    var qTxt = GetJsonStr(args, "questionText");
                    var aName = GetJsonStr(args, "assetName");
                    var cName = GetJsonStr(args, "customerName");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "manage_contracts_assets_checklists",
                        ModuleBadge = op.Contains("checklist") ? "CHECKLISTS" : (op.Contains("asset") ? "EQUIPMENT ASSET" : "CONTRACTS / AMC"),
                        Summary = op.Contains("checklist")
                            ? $"Checklist ({op}): \"{qTxt}\""
                            : $"{op.Replace('_', ' ')} ({(!string.IsNullOrWhiteSpace(aName) ? aName : cName)})",
                        CustomerName = cName,
                        ItemName = aName,
                        SerialNumber = GetJsonStr(args, "serialNumber"),
                        Brand = GetJsonStr(args, "brand"),
                        Model = GetJsonStr(args, "model"),
                        NewStatus = GetJsonStr(args, "status"),
                        Amount = GetJsonDec(args, "amount"),
                        FrequencyMonths = GetJsonInt(args, "frequencyMonths"),
                        Description = qTxt,
                        PayloadJson = tc.ArgumentsJson
                    };
                }
                case "propose_manage_payroll":
                {
                    var op = GetJsonStr(args, "operation");
                    var emp = GetJsonStr(args, "employeeName");
                    var amt = GetJsonDec(args, "amount");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "manage_payroll",
                        ModuleBadge = "PAYROLL",
                        Summary = $"Payroll ({op}) for {emp}" + (amt.HasValue ? $": ${amt.Value:N2}" : ""),
                        TechnicianName = emp,
                        Amount = amt,
                        Description = GetJsonStr(args, "description"),
                        PayloadJson = tc.ArgumentsJson
                    };
                }
                case "propose_manage_system_and_support":
                {
                    var op = GetJsonStr(args, "operation");
                    var desc = GetJsonStr(args, "description");
                    return new MuseActionDto
                    {
                        ActionId = id,
                        ActionType = "manage_system",
                        ModuleBadge = op.Contains("support") ? "SUPPORT" : "WORKSPACE SYSTEM",
                        Summary = op == "submit_support_ticket"
                            ? $"Submit Support Ticket: \"{(desc.Length > 60 ? desc[..57] + "..." : desc)}\""
                            : $"System Action: {op.Replace('_', ' ')}",
                        Description = desc,
                        PayloadJson = tc.ArgumentsJson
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
                    ? "The current user is the Shop Owner / Admin with UNRESTRICTED FULL READ AND WRITE/CONFIGURATION AUTHORITY across EVERY SINGLE MODULE and SETTING in FieldZenPro: Company Setup & Workspace Settings (changing company email, company name, contact person, phone, street address, city/state/zip, tax rate %, chase list email, no-show labor & truck fees, payment URL, Google review link/template/auto-send, 2-way SMS & ACH toggles, trade preset, UI mode simple/full, brand color, and enabling/disabling sidebar modules), Users & Team Roles (creating, updating, changing roles, activating, deactivating, or removing team users), Jobs & Dispatch Board, Technician Assignment & Unassignment, Batch Routing, CRM Customers & Service Sites, Customer Equipment Assets, Trade Checklists Builder, 3-Tier Good/Better/Best Estimates & Custom Quotes (creating, updating, sending approval links, converting to jobs or invoices), Invoicing & Card/ACH Payment Links, Overdue Invoice Chase List & 7-Day Weekly Reports, 2-Way Customer SMS, Automated Google Review Requests, Pricebook Parts/Services & Categories, Warehouses/Service Vans & Stock Transfers, Procurement Vendors & Purchase Orders, Team Workload & Payroll/Salaries/Bonuses/Payslips, Preventive Maintenance Contracts/AMCs, Offline Sync & Audit Trails, Notifications, Engineering Support Tickets, and 2-Way QuickBooks Online Sync. NEVER tell the Shop Owner that any FieldZenPro module, company setting, or workspace configuration (such as changing company email) is outside your scope — ALWAYS call the matching query_*_db or propose_* tool! "
                    : (isCustomer
                        ? "The current user is a Customer Portal user. They have read-only access STRICTLY to their own service calls, their own estimates/quotes, and their own invoices/balances. NEVER reveal total shop customer counts, other customers, technician internal notes, company-wide revenue, payroll, or QuickBooks status, and politely decline any administrative actions. "
                        : "The current user is a Field Technician. They may ONLY view their own assigned work orders, look up pricebook parts/service rates and equipment checklists, update the status of their own assigned work orders, or add field notes to their own assigned work orders. Politely decline requests to view total shop customer counts, company-wide invoices/revenue, payroll, QuickBooks, company setup, or other technicians' jobs. ");

                var systemPrompt =
                    "You are Muse, the Live-SQL AI Operations Copilot built into FieldZenPro field service software. " +
                    rolePrompt +
                    "CRITICAL DATABASE ACCURACY & ANTI-HALLUCINATION RULES:\n" +
                    "1. ONLY report counts, dollar amounts, names, emails, settings, and statuses fetched directly from the live SQL database (via the snapshot below or by calling your query_*_db tools). NEVER guess, never estimate, and NEVER count a 10-row or 15-row recent preview list as the total number of records in the database!\n" +
                    "2. Whenever the user asks about company setup/email/settings, procurement/vendors/POs, specific customers, sites, jobs, invoices, chase list, weekly reports, estimates, pricebook parts, warehouses, team users/roles/payroll, contracts, equipment serials, checklists, SMS, QuickBooks, or audit logs — ALWAYS call the matching query_*_db tool first if full details are needed.\n" +
                    "3. Do NOT answer non-business trivia or general world questions unrelated to operating the shop in FieldZenPro; HOWEVER, for the Shop Owner, EVERY module, record, user, and Company Setup field inside FieldZenPro IS 100% within your scope and authority.\n" +
                    "4. Whenever a permitted user asks to perform an action across ANY module (including changing company email, company name, phone, tax rate, chase list email, Google review link, enabling modules, managing team users/roles, dispatching/creating/updating/deleting jobs, customers, sites, estimates, invoices, sending payment/estimate links, emailing chase list or weekly report, SMS, Google reviews, pricebook, categories, warehouses/transfers, vendors/POs, contracts, assets, checklists, payroll/salaries/payslips, QuickBooks, or support tickets), ALWAYS call the matching propose_* tool function AND write a clear confirmation summary.\n" +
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

            if (lower.Contains("company email") || lower.Contains("company setup") || lower.Contains("company setting") || lower.Contains("tax rate"))
            {
                var tp = await GetOrCreateTenantProfileAsync(tenantId);
                decimal taxPct = Math.Round((tp.TaxRate > 1m ? tp.TaxRate : tp.TaxRate * 100m), 2);
                return $"Company Setup Summary:\n• Company Name: {tp.CompanyName}\n• Company Email: {(string.IsNullOrWhiteSpace(tp.CompanyEmail) ? "(not set)" : tp.CompanyEmail)}\n• Phone: {(string.IsNullOrWhiteSpace(tp.Phone) ? "(not set)" : tp.Phone)}\n• Tax Rate: {taxPct}%\n• Chase List Email: {(string.IsNullOrWhiteSpace(tp.ChaseListEmail) ? "(not set)" : tp.ChaseListEmail)}";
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

            var emailMatch = Regex.Match(text, @"\b([A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})\b");
            if (emailMatch.Success &&
                (lower.Contains("company email") || lower.Contains("business email") || lower.Contains("workspace email") || lower.Contains("our email") || lower.Contains("shop email") || lower.Contains("chase list email")) &&
                (lower.Contains("change") || lower.Contains("set") || lower.Contains("update") || lower.Contains("make")))
            {
                var extractedEmail = emailMatch.Groups[1].Value.Trim();
                bool isChase = lower.Contains("chase list");
                var payloadObj = isChase
                    ? JsonSerializer.Serialize(new { chaseListEmail = extractedEmail })
                    : JsonSerializer.Serialize(new { companyEmail = extractedEmail });
                actions.Add(new MuseActionDto
                {
                    ActionId = Guid.NewGuid().ToString("N"),
                    ActionType = "update_company_settings",
                    ModuleBadge = "COMPANY SETUP",
                    Summary = isChase ? $"Update Chase List Email -> {extractedEmail}" : $"Update Company Email -> {extractedEmail}",
                    CustomerEmail = isChase ? null : extractedEmail,
                    PayloadJson = payloadObj
                });
                return;
            }

            if ((lower.Contains("enable all modules") || lower.Contains("turn on all modules") || lower.Contains("unlock all modules") || lower.Contains("show all modules")))
            {
                actions.Add(new MuseActionDto
                {
                    ActionId = Guid.NewGuid().ToString("N"),
                    ActionType = "update_company_settings",
                    ModuleBadge = "COMPANY SETUP",
                    Summary = "Enable All FieldZenPro Modules in Workspace Sidebar",
                    PayloadJson = JsonSerializer.Serialize(new { enableModules = "all" })
                });
                return;
            }

            if (lower.Contains("chase list") && (lower.Contains("email") || lower.Contains("send")))
            {
                actions.Add(new MuseActionDto
                {
                    ActionId = Guid.NewGuid().ToString("N"),
                    ActionType = "manage_invoice",
                    ModuleBadge = "CHASE LIST",
                    Summary = "Email Overdue Invoice Chase List Now",
                    CustomerEmail = emailMatch.Success ? emailMatch.Groups[1].Value.Trim() : null,
                    PayloadJson = JsonSerializer.Serialize(new { operation = "email_chase_list", targetEmail = emailMatch.Success ? emailMatch.Groups[1].Value.Trim() : "" })
                });
                return;
            }

            if (lower.Contains("weekly report") && (lower.Contains("email") || lower.Contains("send")))
            {
                actions.Add(new MuseActionDto
                {
                    ActionId = Guid.NewGuid().ToString("N"),
                    ActionType = "manage_invoice",
                    ModuleBadge = "WEEKLY REPORT",
                    Summary = "Email 7-Day Completed Jobs & Revenue Weekly Report",
                    CustomerEmail = emailMatch.Success ? emailMatch.Groups[1].Value.Trim() : null,
                    PayloadJson = JsonSerializer.Serialize(new { operation = "email_weekly_report", targetEmail = emailMatch.Success ? emailMatch.Groups[1].Value.Trim() : "" })
                });
                return;
            }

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
        public string? PayloadJson { get; set; }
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
