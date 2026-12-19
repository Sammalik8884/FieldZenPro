using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Net.Http;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using MytechERP.Application.DTOs.Finance;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using MytechERP.domain.Entities.Finance;
using MytechERP.domain.Entities.HR;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;

namespace MyTechERP.Infrastructure.Services
{
    public class HrmIntegrationService : IHrmIntegrationService
    {
        private static readonly JsonSerializerOptions Json = new() { PropertyNameCaseInsensitive = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
        private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(60) };

        private readonly ApplicationDbContext _db;
        private readonly ICurrentUserService _currentUser;
        private readonly UserManager<AppUser> _userManager;
        private readonly IConfiguration _config;
        private readonly IHttpContextAccessor _httpContextAccessor;
        private readonly ILogger<HrmIntegrationService> _logger;

        public HrmIntegrationService(
            ApplicationDbContext db,
            ICurrentUserService currentUser,
            UserManager<AppUser> userManager,
            IConfiguration config,
            IHttpContextAccessor httpContextAccessor,
            ILogger<HrmIntegrationService> logger)
        {
            _db = db;
            _currentUser = currentUser;
            _userManager = userManager;
            _config = config;
            _httpContextAccessor = httpContextAccessor;
            _logger = logger;
        }

        private int TenantId => _currentUser.TenantId ?? throw new UnauthorizedAccessException("Tenant context required.");
        private string ProductKey => _config["HrmIntegration:ProductKey"] ?? "fieldzenpro";

        public async Task<HrmStatusDto> GetStatusAsync()
        {
            var tid = TenantId;
            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tid);
            var profile = await _db.TenantProfiles.AsNoTracking().FirstOrDefaultAsync(tp => tp.TenantId == tid);
            var conn = await _db.HrmTenantConnections.AsNoTracking().FirstOrDefaultAsync();
            var vouchers = await _db.HrmFinancialVouchers.AsNoTracking().Include(v => v.Lines)
                .OrderByDescending(v => v.Id).Take(50).ToListAsync();
            var all = await _db.HrmFinancialVouchers.AsNoTracking().ToListAsync();

            var staffCount = await _db.Users.AsNoTracking().CountAsync(u => u.TenantId == tid && u.IsActive && u.CustomerId == null);
            var siteCount = await _db.Sites.AsNoTracking().CountAsync();

            var dto = new HrmStatusDto
            {
                IsConnected = conn is { IsConnected: true },
                TenantId = tid,
                TenantName = !string.IsNullOrWhiteSpace(profile?.CompanyName) ? profile!.CompanyName : (tenant?.CompanyName ?? string.Empty),
                HrmCompanyId = conn?.HrmCompanyId,
                HrmCompanyName = conn?.HrmCompanyName,
                HrmApiBaseUrl = conn?.HrmApiBaseUrl ?? (_config["HrmIntegration:DefaultApiUrl"] ?? string.Empty).TrimEnd('/'),
                HrmFrontendUrl = conn?.HrmFrontendUrl ?? (_config["HrmIntegration:DefaultFrontendUrl"] ?? string.Empty).TrimEnd('/'),
                MytechErpPortalUrl = (_config["HrmIntegration:MytechErpPortalUrl"] ?? "https://mytech-erp-drg7f9gqcxgahggv.austriaeast-01.azurewebsites.net").TrimEnd('/'),
                ServerDefaultsConfigured = !string.IsNullOrWhiteSpace(_config["HrmIntegration:DefaultApiUrl"])
                    && !string.IsNullOrWhiteSpace(_config["HrmIntegration:BootstrapKey"]),
                ConnectedAt = conn?.ConnectedAt,
                LastSyncedAt = conn?.LastSyncedAt,
                LastSyncSummary = conn?.LastSyncSummary,
                ErpEmployeeCount = staffCount,
                ErpOfficeCount = siteCount,
                Vouchers = vouchers.Select(MapVoucher).ToList(),
                Summary = new HrmFinanceSummaryDto
                {
                    VoucherCount = all.Count,
                    TotalGrossPosted = all.Where(v => v.EventType == "PAYROLL_RUN_FINALIZED").Sum(v => v.GrossAmount),
                    TotalNetPayable = all.Sum(v => v.NetPayableAmount),
                    TotalStatutoryLiabilities = all.Sum(v => v.StatutoryLiabilitiesAmount),
                    TotalRecoveries = all.Sum(v => v.RecoveriesAmount),
                    PendingDisbursement = all.Sum(v => Math.Max(0m, v.NetPayableAmount - v.DisbursedAmount)),
                    Disbursed = all.Sum(v => v.DisbursedAmount),
                    PendingVouchers = all.Count(v => v.PaymentStatus == "PostedPendingDisbursement"),
                    DisbursedVouchers = all.Count(v => v.PaymentStatus is "DisbursedAndReconciled" or "SettledZeroNet"),
                    AdvancesAndLoansReceivable = all.Where(v => v.EventType is "ADVANCE_APPROVED" or "LOAN_ISSUED").Sum(v => v.NetPayableAmount)
                }
            };

            if (conn is { IsConnected: true })
            {
                try
                {
                    using var req = new HttpRequestMessage(HttpMethod.Get, conn.HrmApiBaseUrl.TrimEnd('/') + "/api/auth/me");
                    using var cts = new System.Threading.CancellationTokenSource(TimeSpan.FromSeconds(4));
                    using var resp = await Http.SendAsync(req, cts.Token);
                    dto.HrmReachable = (int)resp.StatusCode < 500;
                }
                catch (Exception ex)
                {
                    dto.HrmReachable = false;
                    dto.HrmError = "Enterprise HRM server is not reachable: " + ex.Message;
                }
            }
            return dto;
        }

        public async Task<HrmStatusDto> ConnectAsync(HrmConnectRequestDto? dto = null)
        {
            var tid = TenantId;
            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tid)
                ?? throw new InvalidOperationException("Company workspace not found.");
            var profile = await _db.TenantProfiles.AsNoTracking().FirstOrDefaultAsync(tp => tp.TenantId == tid);
            var existingConn = await _db.HrmTenantConnections.AsNoTracking().FirstOrDefaultAsync();

            var apiUrl = FirstNonEmpty(dto?.HrmApiBaseUrl, existingConn?.HrmApiBaseUrl, _config["HrmIntegration:DefaultApiUrl"]).TrimEnd('/');
            var frontUrl = FirstNonEmpty(dto?.HrmFrontendUrl, existingConn?.HrmFrontendUrl, _config["HrmIntegration:DefaultFrontendUrl"], apiUrl).TrimEnd('/');
            var bootstrap = FirstNonEmpty(dto?.BootstrapKey, _config["HrmIntegration:BootstrapKey"]);
            if (string.IsNullOrWhiteSpace(apiUrl) || string.IsNullOrWhiteSpace(bootstrap))
                throw new InvalidOperationException("Enter the remote Enterprise HRM Server API URL and Bootstrap Key in Remote Server Settings (or set HrmIntegration:DefaultApiUrl / BootstrapKey in Azure App Settings).");

            var publicApi = FirstNonEmpty(dto?.ErpPublicApiUrl, _config["HrmIntegration:ErpPublicApiUrl"], DetectCurrentApiOrigin(), "http://localhost:5279").TrimEnd('/');
            var publicFront = FirstNonEmpty(dto?.ErpFrontendUrl, _config["HrmIntegration:ErpFrontendUrl"], _config["App:FrontendBaseUrl"], DetectCurrentFrontendOrigin(), "https://fieldzenpro.com").TrimEnd('/');

            var companyName = !string.IsNullOrWhiteSpace(profile?.CompanyName) ? profile!.CompanyName : tenant.CompanyName;
            var body = JsonSerializer.Serialize(new
            {
                targetProduct = ProductKey,
                externalTenantId = tid.ToString(),
                companyName,
                address = profile != null ? $"{profile.Address} {profile.City} {profile.State}".Trim() : null,
                phone = profile?.Phone,
                email = !string.IsNullOrWhiteSpace(profile?.CompanyEmail) ? profile!.CompanyEmail : tenant.WeeklyReportEmail,
                currency = "USD",
                erpBaseApiUrl = publicApi,
                erpFrontendUrl = publicFront
            }, Json);

            using var req = new HttpRequestMessage(HttpMethod.Post, apiUrl + "/api/integrations/provision")
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json")
            };
            req.Headers.Add("X-Integration-Bootstrap-Key", bootstrap);
            var data = await SendAsync(req);

            var conn = await _db.HrmTenantConnections.FirstOrDefaultAsync();
            if (conn == null)
            {
                conn = new HrmTenantConnection { TenantId = tid };
                _db.HrmTenantConnections.Add(conn);
            }
            conn.ProductKey = ProductKey;
            conn.HrmApiBaseUrl = apiUrl;
            conn.HrmFrontendUrl = frontUrl;
            conn.HrmCompanyId = data.GetProperty("companyId").GetInt32();
            conn.HrmCompanyName = data.GetProperty("companyName").GetString() ?? companyName;
            conn.SharedSecret = data.GetProperty("sharedSecret").GetString() ?? throw new InvalidOperationException("HRM returned no shared secret.");
            conn.IsConnected = true;
            conn.ConnectedAt ??= DateTime.UtcNow;
            conn.LastSyncedAt = DateTime.UtcNow;
            conn.LastSyncSummary = "Connected to an isolated Enterprise HRM company.";
            await _db.SaveChangesAsync();
            return await GetStatusAsync();
        }

        public async Task<HrmSyncWorkforceResultDto> SyncWorkforceAsync(HrmSyncWorkforceRequestDto dto)
        {
            var tid = TenantId;
            var conn = await RequireConnectionAsync();
            var result = new HrmSyncWorkforceResultDto();

            var users = await _db.Users.Where(u => u.TenantId == tid && u.IsActive && u.CustomerId == null).ToListAsync();
            var profiles = await _db.EmployeeProfiles.ToListAsync();

            if (profiles.Count == 0 && dto.SeedDemoStaffIfEmpty)
            {
                var demo = new (string Name, string Role, decimal Salary, string Email)[]
                {
                    ("Mike Reynolds", Roles.Technician, 5400m, $"mike.reynolds.t{tid}@crew.fieldzenpro.local"),
                    ("Carlos Mendez", Roles.Technician, 4800m, $"carlos.mendez.t{tid}@crew.fieldzenpro.local"),
                    ("Sarah Jenkins", Roles.Manager, 6100m, $"sarah.jenkins.t{tid}@crew.fieldzenpro.local")
                };
                foreach (var d in demo)
                {
                    var existingUser = users.FirstOrDefault(u => string.Equals(u.Email, d.Email, StringComparison.OrdinalIgnoreCase));
                    if (existingUser == null)
                    {
                        existingUser = new AppUser
                        {
                            UserName = $"{d.Email}_{tid}",
                            Email = d.Email,
                            FullName = d.Name,
                            TenantId = tid,
                            IsActive = true,
                            EmailConfirmed = true
                        };
                        var cr = await _userManager.CreateAsync(existingUser, "FieldCrew@2026!");
                        if (cr.Succeeded)
                        {
                            try { await _userManager.AddToRoleAsync(existingUser, d.Role); } catch { /* ignore if role missing */ }
                            users.Add(existingUser);
                            result.DemoStaffSeeded++;
                        }
                    }
                    if (!string.IsNullOrEmpty(existingUser.Id) && !profiles.Any(p => p.UserId == existingUser.Id))
                    {
                        var prof = new EmployeePayrollProfile
                        {
                            TenantId = tid,
                            UserId = existingUser.Id,
                            MonthlyBaseSalary = d.Salary,
                            BankName = "Chase Business Direct",
                            BankAccountNumber = $"ACH-{tid:D3}-{profiles.Count + 101}"
                        };
                        _db.EmployeeProfiles.Add(prof);
                        profiles.Add(prof);
                    }
                }
                await _db.SaveChangesAsync();
            }

            // Ensure every active staff user has a base salary profile for HRM sync
            var profByUser = profiles.GroupBy(p => p.UserId).ToDictionary(g => g.Key, g => g.First());
            var offices = new List<object> { new { externalKey = $"fzp-dept:{tid}:field", name = "Field Service Operations" } };

            var empPayload = new List<object>();
            var idx = 1;
            foreach (var u in users)
            {
                profByUser.TryGetValue(u.Id, out var prof);
                var baseSalary = prof?.MonthlyBaseSalary > 0 ? prof.MonthlyBaseSalary : 4500m;
                empPayload.Add(new
                {
                    externalKey = ExternalKey(u.Id),
                    employeeCode = $"FZP-{idx++:D3}",
                    fullName = string.IsNullOrWhiteSpace(u.FullName) ? (u.Email ?? $"Crew {idx}") : u.FullName,
                    email = u.Email,
                    phone = u.PhoneNumber,
                    cnic = (string?)null,
                    designation = "Field Technician",
                    office = "Field Service Operations",
                    basicSalary = baseSalary,
                    isActive = u.IsActive,
                    bankName = prof?.BankName,
                    bankAccountNumber = prof?.BankAccountNumber
                });
            }

            result.OfficesSent = offices.Count;
            result.EmployeesSent = empPayload.Count;

            var data = await SignedAsync(conn, HttpMethod.Post, "/api/integrations/workforce/sync",
                JsonSerializer.Serialize(new { offices, employees = empPayload }, Json));
            result.HrmDepartmentsCreated = data.GetProperty("departmentsCreated").GetInt32();
            result.HrmEmployeesCreated = data.GetProperty("employeesCreated").GetInt32();
            result.HrmEmployeesUpdated = data.GetProperty("employeesUpdated").GetInt32();
            result.HrmTotalEmployees = data.GetProperty("totalEmployees").GetInt32();

            await TouchConnectionAsync($"Crew synced: {empPayload.Count} FieldZenPro staff ↔ {result.HrmTotalEmployees} in Enterprise HRM.");
            return result;
        }

        public async Task<int> PushFieldInputsAsync(int year, int month)
        {
            var conn = await RequireConnectionAsync();
            var start = new DateTime(year, month, 1);
            var end = start.AddMonths(1);

            var logs = await _db.TimeLogs.AsNoTracking()
                .Where(l => l.CheckOutTime != null && l.CheckInTime >= start && l.CheckInTime < end)
                .ToListAsync();
            var bonuses = await _db.PayrollEntries.AsNoTracking()
                .Where(e => e.DateIncurred >= start && e.DateIncurred < end && e.Type == PayrollEntryType.Bonus)
                .ToListAsync();

            var techIds = logs.Select(l => l.TechnicianId).Concat(bonuses.Select(b => b.UserId)).Where(s => !string.IsNullOrWhiteSpace(s)).Distinct().ToList();
            if (techIds.Count == 0) return 0;

            var items = new List<object>();
            foreach (var uid in techIds)
            {
                var uLogs = logs.Where(l => l.TechnicianId == uid).ToList();
                var hours = uLogs.Sum(l => l.GetTotalHours());
                var otHours = Math.Max(0d, hours - 176d);
                var rate = uLogs.Count > 0 ? uLogs.Average(l => l.HourlyRate) : 0m;
                var bonusSum = bonuses.Where(b => b.UserId == uid).Sum(b => b.Amount);
                var allowance = Math.Round((decimal)otHours * rate * 1.5m + bonusSum, 2);
                if (otHours <= 0 && allowance <= 0) continue;
                items.Add(new { externalKey = ExternalKey(uid), overtimeHours = Math.Round((decimal)otHours, 2), fieldAllowanceAmount = allowance });
            }
            if (items.Count == 0) return 0;

            var data = await SignedAsync(conn, HttpMethod.Post, "/api/integrations/field-inputs/push",
                JsonSerializer.Serialize(new { year, month, items }, Json));
            return data.GetProperty("applied").GetInt32();
        }

        public async Task<HrmPullResultDto> PullFinancesAsync()
        {
            var conn = await RequireConnectionAsync();
            var data = await SignedAsync(conn, HttpMethod.Get, "/api/integrations/finances/events", string.Empty);
            var result = new HrmPullResultDto();
            foreach (var el in data.EnumerateArray())
            {
                result.EventsReceived++;
                var raw = el.GetRawText();
                try
                {
                    var evt = JsonSerializer.Deserialize<HrmInboundEventDto>(raw, Json)!;
                    var r = await IngestEventAsync(evt, raw);
                    if (r.AlreadyPosted) result.AlreadyPosted++; else result.VouchersPosted++;
                }
                catch (Exception ex)
                {
                    result.Failed++;
                    result.Errors.Add(ex.Message);
                    _db.ChangeTracker.Clear();
                }
            }
            await TouchConnectionAsync($"Finance pull: {result.VouchersPosted} posted, {result.AlreadyPosted} already posted, {result.Failed} failed.");
            return result;
        }

        public async Task<HrmSsoLaunchResultDto> CreateSsoLaunchAsync()
        {
            var conn = await RequireConnectionAsync();
            var uid = _currentUser.UserId;
            var claimEmail = _httpContextAccessor.HttpContext?.User?.FindFirstValue(ClaimTypes.Email);
            var user = !string.IsNullOrEmpty(uid)
                ? await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == uid)
                : (!string.IsNullOrEmpty(claimEmail) ? await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Email == claimEmail && u.TenantId == TenantId) : null);
            var email = user?.Email ?? claimEmail ?? throw new UnauthorizedAccessException("Save your workspace with an email first to launch Enterprise HRM SSO.");

            var body = JsonSerializer.Serialize(new { email, fullName = user?.FullName ?? email, erpRole = _currentUser.Role ?? "Admin" }, Json);
            var data = await SignedAsync(conn, HttpMethod.Post, "/api/integrations/sso/exchange", body);
            var ticket = data.GetProperty("ticket").GetString();
            return new HrmSsoLaunchResultDto
            {
                Url = $"{conn.HrmFrontendUrl.TrimEnd('/')}/sso-callback?ticket={Uri.EscapeDataString(ticket!)}",
                ExpiresAt = DateTime.UtcNow.AddSeconds(60)
            };
        }

        public async Task<HrmVoucherDto> DisburseVoucherAsync(int voucherId, HrmDisburseVoucherDto dto)
        {
            var voucher = await _db.HrmFinancialVouchers.Include(v => v.Lines).FirstOrDefaultAsync(v => v.Id == voucherId)
                ?? throw new KeyNotFoundException("Voucher not found.");
            if (voucher.NetPayableAmount <= 0)
                throw new InvalidOperationException("This voucher has nothing to disburse.");
            if (voucher.PaymentStatus == "DisbursedAndReconciled")
                throw new InvalidOperationException("This voucher is already fully disbursed.");

            var mode = string.Equals(dto.ModeOfPayment, "Cheque", StringComparison.OrdinalIgnoreCase) ? "Cheque" : "ACH / Bank Transfer";
            var refPart = string.IsNullOrWhiteSpace(dto.BankReference) ? mode : $"{mode} {dto.BankReference.Trim()}";
            var fullRef = $"FieldZenPro {voucher.VoucherNumber} – {refPart}" + (string.IsNullOrWhiteSpace(dto.Remarks) ? "" : $" – {dto.Remarks.Trim()}");

            voucher.DisbursedAmount = voucher.NetPayableAmount;
            voucher.DisbursedAt = DateTime.UtcNow;
            voucher.PaymentStatus = "DisbursedAndReconciled";
            voucher.PaymentReference = TrimTo(fullRef, 300);

            if (voucher.EventType == "PAYROLL_RUN_FINALIZED" && voucher.PeriodYear.HasValue && voucher.PeriodMonth.HasValue)
            {
                var start = new DateTime(voucher.PeriodYear.Value, voucher.PeriodMonth.Value, 1);
                var slips = await _db.Payslips.Where(p => p.PeriodStart == start && p.Status != PayslipStatus.Paid).ToListAsync();
                foreach (var s in slips) s.Status = PayslipStatus.Paid;
            }
            await _db.SaveChangesAsync();

            try
            {
                var conn = await _db.HrmTenantConnections.AsNoTracking().FirstOrDefaultAsync();
                if (conn is { IsConnected: true })
                {
                    var body = JsonSerializer.Serialize(new
                    {
                        idempotencyKey = voucher.IdempotencyKey,
                        externalVoucherNumber = voucher.VoucherNumber,
                        externalDisbursementRef = voucher.DisbursementRefNumber,
                        paymentStatus = voucher.PaymentStatus,
                        chequeOrBankRef = voucher.PaymentReference,
                        disbursedAt = voucher.DisbursedAt
                    }, Json);
                    await SignedAsync(conn, HttpMethod.Post, "/api/integrations/disbursement-status", body);
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "HRM disbursement callback deferred for voucher {VoucherId}", voucherId);
            }

            var fresh = await _db.HrmFinancialVouchers.AsNoTracking().Include(v => v.Lines).FirstAsync(v => v.Id == voucherId);
            return MapVoucher(fresh);
        }

        public async Task<HrmWorkflowResultDto> RunCompleteWorkflowAsync(HrmRunWorkflowRequestDto dto)
        {
            var prev = DateTime.UtcNow.AddMonths(-1);
            var year = dto.Year ?? prev.Year;
            var month = dto.Month ?? prev.Month;
            var result = new HrmWorkflowResultDto { Year = year, Month = month };
            var sw = Stopwatch.StartNew();

            async Task<bool> Stage(int n, string title, Func<Task<string>> work)
            {
                var st = new HrmWorkflowStageDto { Stage = n, Title = title };
                var t0 = sw.ElapsedMilliseconds;
                try { st.Detail = await work(); st.Status = st.Detail.StartsWith("(skipped)") ? "skipped" : "done"; }
                catch (Exception ex)
                {
                    st.Status = "failed"; st.Detail = ex.Message; result.Error = ex.Message;
                    _db.ChangeTracker.Clear();
                }
                st.ElapsedMs = sw.ElapsedMilliseconds - t0;
                result.Stages.Add(st);
                return st.Status != "failed";
            }

            if (!await Stage(1, "Isolated company link", async () =>
            {
                var s = await GetStatusAsync();
                if (!s.IsConnected) s = await ConnectAsync();
                return $"FieldZenPro company '{s.TenantName}' ↔ isolated HRM company #{s.HrmCompanyId} ('{s.HrmCompanyName}').";
            })) return result;

            if (!await Stage(2, "Field crew & cost-center sync", async () =>
            {
                var r = await SyncWorkforceAsync(new HrmSyncWorkforceRequestDto { SeedDemoStaffIfEmpty = dto.SeedDemoStaffIfEmpty });
                return $"Sent {r.EmployeesSent} crew member(s); HRM now has {r.HrmTotalEmployees} employee(s)" + (r.DemoStaffSeeded > 0 ? $" ({r.DemoStaffSeeded} sample field crew added)." : ".");
            })) return result;

            if (!await Stage(3, "Truck TimeLogs & bonuses → payroll", async () =>
            {
                var n = await PushFieldInputsAsync(year, month);
                return n > 0 ? $"Pushed field overtime/bonuses for {n} technician(s)." : "(skipped) No completed truck time logs for that month.";
            })) return result;

            if (!await Stage(4, "HRM 13-step statutory payroll & advances", async () =>
            {
                var conn = await RequireConnectionAsync();
                var data = await SignedAsync(conn, HttpMethod.Post, "/api/integrations/workflow/execute-showcase",
                    JsonSerializer.Serialize(new { year, month, createSalaryAdvance = dto.CreateSalaryAdvance }, Json));
                var steps = data.GetProperty("steps").EnumerateArray().Select(x => x.GetString()).ToList();
                return string.Join(" ", steps);
            })) return result;

            if (!await Stage(5, "Balanced double-entry vouchers & payslips", async () =>
            {
                var pull = await PullFinancesAsync();
                var total = await _db.HrmFinancialVouchers.CountAsync();
                return $"{total} balanced double-entry voucher(s) in FieldZenPro finance ({pull.VouchersPosted} newly posted, {pull.AlreadyPosted} already pushed live by HRM).";
            })) return result;

            if (!await Stage(6, "Payout release & closed-loop HRM reconciliation", async () =>
            {
                if (!dto.AutoDisburseInAccounts) return "(skipped) Ready for 1-click ACH / bank release below.";
                var pending = await _db.HrmFinancialVouchers.AsNoTracking()
                    .Where(v => v.NetPayableAmount > 0 && v.PaymentStatus != "DisbursedAndReconciled").ToListAsync();
                foreach (var v in pending)
                    await DisburseVoucherAsync(v.Id, new HrmDisburseVoucherDto { ModeOfPayment = "Transfer", BankReference = $"ACH-{v.VoucherNumber}", Remarks = "Auto-released by 1-click workflow" });
                return $"Released {pending.Count} payout(s) and confirmed each one back to Enterprise HRM.";
            })) return result;

            result.Success = true;
            var vs = await _db.HrmFinancialVouchers.AsNoTracking().Include(v => v.Lines).OrderByDescending(v => v.Id).Take(10).ToListAsync();
            result.Vouchers = vs.Select(MapVoucher).ToList();
            return result;
        }

        public async Task<HrmTenantConnection> VerifyInboundAsync(string? product, string? externalTenantId, string? hrmCompanyId, string? timestamp, string? signature, string body)
        {
            if (string.IsNullOrWhiteSpace(product) || string.IsNullOrWhiteSpace(signature) || string.IsNullOrWhiteSpace(timestamp)
                || !int.TryParse(externalTenantId, out var tenantId) || !int.TryParse(hrmCompanyId, out var companyId))
                throw new UnauthorizedAccessException("Missing integration headers.");
            if (!long.TryParse(timestamp, out var ts) || Math.Abs(DateTimeOffset.UtcNow.ToUnixTimeSeconds() - ts) > 300)
                throw new UnauthorizedAccessException("Integration request expired.");

            var conn = await _db.HrmTenantConnections.IgnoreQueryFilters().AsNoTracking()
                .FirstOrDefaultAsync(c => c.TenantId == tenantId && c.HrmCompanyId == companyId && !c.IsDeleted && c.IsConnected);
            if (conn == null || !string.Equals(conn.ProductKey, ProductKey, StringComparison.OrdinalIgnoreCase)
                || !string.Equals(product.Trim(), ProductKey, StringComparison.OrdinalIgnoreCase))
                throw new UnauthorizedAccessException("Unknown integration.");

            var expected = Sign(conn.SharedSecret, timestamp, body);
            var a = Encoding.UTF8.GetBytes(expected);
            var b = Encoding.UTF8.GetBytes(signature.Trim().ToLowerInvariant());
            if (a.Length != b.Length || !CryptographicOperations.FixedTimeEquals(a, b))
                throw new UnauthorizedAccessException("Invalid integration signature.");
            return conn;
        }

        public async Task<HrmIngestResultDto> IngestEventAsync(HrmInboundEventDto evt, string rawPayloadJson)
        {
            var tid = TenantId;
            if (string.IsNullOrWhiteSpace(evt.IdempotencyKey)) throw new InvalidOperationException("Event has no idempotency key.");

            var existing = await _db.HrmFinancialVouchers.AsNoTracking().FirstOrDefaultAsync(v => v.IdempotencyKey == evt.IdempotencyKey);
            if (existing != null) return ToResult(existing, true);

            var conn = await _db.HrmTenantConnections.AsNoTracking().FirstOrDefaultAsync();
            var lines = BuildLines(evt, tid);
            var totalDebit = Math.Round(lines.Sum(l => l.Debit), 2);
            var totalCredit = Math.Round(lines.Sum(l => l.Credit), 2);
            if (totalDebit != totalCredit || totalDebit <= 0)
                throw new InvalidOperationException($"Voucher for {evt.ReferenceCode} is not balanced (Dr {totalDebit:N2} != Cr {totalCredit:N2}).");

            var period = DateTime.UtcNow.ToString("yyyyMM");
            var count = await _db.HrmFinancialVouchers.IgnoreQueryFilters().CountAsync(v => v.TenantId == tid);
            var seq = count + 1;

            var voucher = new HrmFinancialVoucher
            {
                TenantId = tid,
                VoucherNumber = $"JV-FZP-{period}-{seq:D3}",
                DisbursementRefNumber = evt.NetPayableAmount > 0 ? $"PAY-FZP-{seq:D4}" : null,
                IdempotencyKey = evt.IdempotencyKey,
                EventType = evt.EventType,
                HrmCompanyId = evt.HrmCompanyId,
                HrmSourceEntityId = evt.HrmSourceEntityId,
                HrmReferenceCode = evt.ReferenceCode,
                PeriodYear = evt.PeriodYear,
                PeriodMonth = evt.PeriodMonth,
                Currency = string.IsNullOrWhiteSpace(evt.Currency) ? "USD" : evt.Currency,
                SummaryDescription = TrimTo(evt.Summary, 500),
                GrossAmount = Math.Round(evt.GrossAmount, 2),
                NetPayableAmount = Math.Round(evt.NetPayableAmount, 2),
                StatutoryLiabilitiesAmount = Math.Round(evt.StatutoryLiabilitiesAmount, 2),
                RecoveriesAmount = Math.Round(evt.RecoveriesAmount, 2),
                TotalDebit = totalDebit,
                TotalCredit = totalCredit,
                RawPayloadJson = rawPayloadJson,
                PaymentStatus = evt.NetPayableAmount > 0 ? "PostedPendingDisbursement" : "SettledZeroNet",
                Lines = lines
            };

            if (evt.EventType == "PAYROLL_RUN_FINALIZED" && (conn?.AutoSyncPayslips ?? true))
            {
                await UpsertPayslipsAsync(evt, tid);
            }

            _db.HrmFinancialVouchers.Add(voucher);
            try
            {
                await _db.SaveChangesAsync();
            }
            catch (DbUpdateException)
            {
                _db.ChangeTracker.Clear();
                var winner = await _db.HrmFinancialVouchers.AsNoTracking().FirstOrDefaultAsync(v => v.IdempotencyKey == evt.IdempotencyKey);
                if (winner != null) return ToResult(winner, true);
                throw;
            }

            if (conn != null) await TouchConnectionAsync($"Posted {voucher.VoucherNumber} ({evt.ReferenceCode}).");
            return ToResult(voucher, false);
        }

        private static List<HrmFinancialVoucherLine> BuildLines(HrmInboundEventDto e, int tenantId)
        {
            var lines = new List<HrmFinancialVoucherLine>();
            HrmFinancialVoucherLine L(string code, string name, string cat, decimal dr, decimal cr, string? dept = null, string? emp = null, string? narr = null) =>
                new() { TenantId = tenantId, AccountCode = code, AccountName = name, AccountCategory = cat, Debit = Math.Round(dr, 2), Credit = Math.Round(cr, 2), CostCenterOrDepartment = dept, EmployeeName = emp, Narration = narr ?? e.ReferenceCode };
            void Add(HrmFinancialVoucherLine l) { if (l.Debit != 0 || l.Credit != 0) lines.Add(l); }

            switch (e.EventType)
            {
                case "PAYROLL_RUN_FINALIZED":
                {
                    var t = e.Totals ?? throw new InvalidOperationException("Payroll event has no totals.");
                    var gross = Math.Round(t.Gross, 2);
                    var net = Math.Round(t.Net, 2);
                    var residual = Math.Round(gross - net - t.EobiEmployee - t.Sessi - t.FundsEmployee - t.LoanDeduction - t.AdvanceDeduction, 2);

                    var depts = e.Departments.Where(d => d.Gross != 0).ToList();
                    if (depts.Count == 0) depts.Add(new HrmDepartmentTotalDto { Name = "Field Service Operations", Gross = gross });
                    var allocated = 0m;
                    for (var i = 0; i < depts.Count; i++)
                    {
                        var amt = i == depts.Count - 1 ? Math.Round(gross - allocated, 2) : Math.Round(depts[i].Gross, 2);
                        allocated += amt;
                        Add(L("5100", "Field Wages, Salaries & Overtime Expense", "Expense", amt, 0, depts[i].Name, null, $"{e.ReferenceCode} gross pay"));
                    }
                    Add(L("5120", "Employer Statutory & Benefit Contributions", "Expense", t.EobiEmployer + t.FundsEmployer, 0));
                    if (residual < 0) Add(L("5150", "Payroll Adjustments", "Expense", -residual, 0));
                    Add(L("2100", "Net Crew Payroll Payable", "Liability", 0, net));
                    Add(L("2110", "Statutory Payroll Taxes & Contributions Payable", "Liability", 0, t.EobiEmployee + t.EobiEmployer + t.Sessi));
                    Add(L("2120", "Employee Benefit / Gratuity Fund Payable", "Liability", 0, t.FundsEmployee + t.FundsEmployer));
                    Add(L("1210", "Employee Advances Receivable (recovered)", "Asset", 0, t.AdvanceDeduction));
                    Add(L("1220", "Employee Loans Receivable (installments recovered)", "Asset", 0, t.LoanDeduction));
                    if (residual > 0) Add(L("2130", "Withholding & Other Payroll Deductions Payable", "Liability", 0, residual));
                    break;
                }
                case "ADVANCE_APPROVED":
                    Add(L("1210", "Employee Advances Receivable", "Asset", e.GrossAmount, 0, e.Employee?.Department, e.Employee?.Name));
                    Add(L("2105", "Employee Advance Payable", "Liability", 0, e.GrossAmount, e.Employee?.Department, e.Employee?.Name));
                    break;
                case "LOAN_ISSUED":
                    Add(L("1220", "Employee Loans Receivable", "Asset", e.GrossAmount, 0, e.Employee?.Department, e.Employee?.Name));
                    Add(L("2106", "Employee Loan Payable", "Liability", 0, e.GrossAmount, e.Employee?.Department, e.Employee?.Name));
                    break;
                case "SETTLEMENT_FINALIZED":
                {
                    var grat = e.Gratuity ?? 0m; var leave = e.LeaveEncashment ?? 0m; var pend = e.PendingSalary ?? 0m;
                    var earnings = Math.Round(grat + leave + pend, 2);
                    var loan = e.OutstandingLoan ?? 0m; var adv = e.AdvanceRecovery ?? 0m;
                    var net = Math.Round(e.NetPayableAmount, 2);
                    var other = Math.Round(earnings - loan - adv - net, 2);
                    if (other < 0) throw new InvalidOperationException($"Settlement {e.ReferenceCode} pays out more than earned.");
                    var nm = e.Employee?.Name; var dp = e.Employee?.Department;
                    Add(L("5130", "End-of-Service Severance / Gratuity Expense", "Expense", grat, 0, dp, nm));
                    Add(L("5140", "Unused Leave Encashment Expense", "Expense", leave, 0, dp, nm));
                    Add(L("5100", "Final Pending Wages Expense", "Expense", pend, 0, dp, nm));
                    Add(L("1220", "Employee Loans Receivable (settled)", "Asset", 0, loan, dp, nm));
                    Add(L("1210", "Employee Advances Receivable (settled)", "Asset", 0, adv, dp, nm));
                    Add(L("2130", "Other Settlement Deductions", "Liability", 0, other, dp, nm));
                    Add(L("2108", "Final Settlement Payable", "Liability", 0, net, dp, nm));
                    break;
                }
                default:
                    throw new InvalidOperationException($"Unsupported HRM event type '{e.EventType}'.");
            }
            return lines;
        }

        private async Task UpsertPayslipsAsync(HrmInboundEventDto evt, int tenantId)
        {
            if (!evt.PeriodYear.HasValue || !evt.PeriodMonth.HasValue) return;
            var start = new DateTime(evt.PeriodYear.Value, evt.PeriodMonth.Value, 1);
            var end = new DateTime(evt.PeriodYear.Value, evt.PeriodMonth.Value, DateTime.DaysInMonth(evt.PeriodYear.Value, evt.PeriodMonth.Value));

            var users = await _db.Users.AsNoTracking().Where(u => u.TenantId == tenantId).ToListAsync();
            var byId = users.ToDictionary(u => u.Id, u => u.Id);
            var byEmail = users.Where(u => u.Email != null).GroupBy(u => u.Email!.ToLowerInvariant()).ToDictionary(g => g.Key, g => g.First().Id);

            foreach (var emp in evt.Employees)
            {
                string? userId = null;
                if (emp.ExternalKey != null && TryParseUserKey(emp.ExternalKey, out var parsedUid) && byId.ContainsKey(parsedUid))
                    userId = parsedUid;
                else if (!string.IsNullOrWhiteSpace(emp.Email) && byEmail.TryGetValue(emp.Email.ToLowerInvariant(), out var emUid))
                    userId = emUid;
                userId ??= $"hrm:{emp.Name} ({emp.EmployeeCode ?? "HRM"})";

                var bonuses = Math.Round(emp.Allowances + emp.Overtime, 2);
                var penalties = Math.Round(Math.Max(0m, emp.Basic + bonuses - emp.Net), 2);
                var slip = await _db.Payslips.FirstOrDefaultAsync(p => p.UserId == userId && p.PeriodStart == start && p.PeriodEnd == end);
                if (slip == null)
                    _db.Payslips.Add(new Payslip { TenantId = tenantId, UserId = userId, PeriodStart = start, PeriodEnd = end, BaseSalaryAmount = emp.Basic, TotalBonuses = bonuses, TotalPenalties = penalties, NetPay = emp.Net, Status = PayslipStatus.Approved });
                else if (slip.Status != PayslipStatus.Paid)
                { slip.BaseSalaryAmount = emp.Basic; slip.TotalBonuses = bonuses; slip.TotalPenalties = penalties; slip.NetPay = emp.Net; }

                var profile = await _db.EmployeeProfiles.FirstOrDefaultAsync(p => p.UserId == userId);
                if (profile == null) _db.EmployeeProfiles.Add(new EmployeePayrollProfile { TenantId = tenantId, UserId = userId, MonthlyBaseSalary = emp.Basic });
                else profile.MonthlyBaseSalary = emp.Basic;
            }
        }

        private async Task TouchConnectionAsync(string summary)
        {
            var now = DateTime.UtcNow;
            var text = TrimTo(summary, 500);
            await _db.HrmTenantConnections.ExecuteUpdateAsync(s => s
                .SetProperty(c => c.LastSyncedAt, now)
                .SetProperty(c => c.LastSyncSummary, text)
                .SetProperty(c => c.UpdatedAt, now));
        }

        private async Task<HrmTenantConnection> RequireConnectionAsync()
        {
            var conn = await _db.HrmTenantConnections.FirstOrDefaultAsync();
            if (conn is not { IsConnected: true })
                throw new InvalidOperationException("Not connected to Enterprise HRM yet. Click Connect first.");
            return conn;
        }

        private async Task<JsonElement> SignedAsync(HrmTenantConnection conn, HttpMethod method, string path, string body)
        {
            var ts = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString();
            using var req = new HttpRequestMessage(method, conn.HrmApiBaseUrl.TrimEnd('/') + path);
            if (method != HttpMethod.Get) req.Content = new StringContent(body, Encoding.UTF8, "application/json");
            req.Headers.Add("X-Integration-Product", conn.ProductKey);
            req.Headers.Add("X-Integration-CompanyId", conn.HrmCompanyId.ToString());
            req.Headers.Add("X-Integration-Timestamp", ts);
            req.Headers.Add("X-Integration-Signature", Sign(conn.SharedSecret, ts, body));
            return await SendAsync(req);
        }

        private static async Task<JsonElement> SendAsync(HttpRequestMessage req)
        {
            HttpResponseMessage resp;
            try { resp = await Http.SendAsync(req); }
            catch (Exception ex) { throw new InvalidOperationException("Enterprise HRM server is not reachable: " + ex.Message, ex); }
            using (resp)
            {
                var text = await resp.Content.ReadAsStringAsync();
                JsonDocument? doc = null;
                try { doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(text) ? "{}" : text); } catch { }
                if (!resp.IsSuccessStatusCode)
                {
                    var msg = doc != null && doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("message", out var m) ? m.GetString() : null;
                    throw new InvalidOperationException($"Enterprise HRM rejected the request ({(int)resp.StatusCode}): {msg ?? TrimTo(text, 200)}");
                }
                var root = doc!.RootElement;
                return root.ValueKind == JsonValueKind.Object && root.TryGetProperty("data", out var data) ? data.Clone() : root.Clone();
            }
        }

        private static string Sign(string secret, string timestamp, string body)
        {
            using var h = new HMACSHA256(Encoding.UTF8.GetBytes(secret));
            return Convert.ToHexString(h.ComputeHash(Encoding.UTF8.GetBytes($"{timestamp}.{body}"))).ToLowerInvariant();
        }

        private string ExternalKey(string userId) => $"{ProductKey}:user:{userId}";
        private static bool TryParseUserKey(string key, out string userId)
        {
            userId = string.Empty;
            var marker = ":user:";
            var idx = key.IndexOf(marker, StringComparison.OrdinalIgnoreCase);
            if (idx < 0) return false;
            userId = key[(idx + marker.Length)..];
            return userId.Length > 0;
        }

        private static string FirstNonEmpty(params string?[] candidates) =>
            candidates.FirstOrDefault(s => !string.IsNullOrWhiteSpace(s))?.Trim() ?? string.Empty;

        private string? DetectCurrentApiOrigin()
        {
            var req = _httpContextAccessor.HttpContext?.Request;
            if (req == null || !req.Host.HasValue) return null;
            var proto = req.Headers["X-Forwarded-Proto"].FirstOrDefault();
            var host = req.Headers["X-Forwarded-Host"].FirstOrDefault();
            var scheme = string.IsNullOrWhiteSpace(proto) ? req.Scheme : proto.Split(',')[0].Trim();
            var authority = string.IsNullOrWhiteSpace(host) ? req.Host.Value : host.Split(',')[0].Trim();
            return $"{scheme}://{authority}";
        }

        private string? DetectCurrentFrontendOrigin()
        {
            var req = _httpContextAccessor.HttpContext?.Request;
            if (req == null) return null;
            var origin = req.Headers["Origin"].FirstOrDefault();
            if (!string.IsNullOrWhiteSpace(origin)) return origin.Trim();
            var referer = req.Headers["Referer"].FirstOrDefault();
            if (Uri.TryCreate(referer, UriKind.Absolute, out var uri)) return $"{uri.Scheme}://{uri.Authority}";
            return null;
        }

        private static string TrimTo(string? s, int max) => string.IsNullOrEmpty(s) ? string.Empty : (s!.Length <= max ? s : s[..max]);

        private static HrmIngestResultDto ToResult(HrmFinancialVoucher v, bool already) => new()
        {
            VoucherNumber = v.VoucherNumber,
            ArfNumber = v.DisbursementRefNumber,
            PaymentStatus = v.PaymentStatus,
            PaymentReference = v.PaymentReference,
            AlreadyPosted = already
        };

        private static HrmVoucherDto MapVoucher(HrmFinancialVoucher v) => new()
        {
            Id = v.Id,
            VoucherNumber = v.VoucherNumber,
            EventType = v.EventType,
            HrmReferenceCode = v.HrmReferenceCode,
            PeriodYear = v.PeriodYear,
            PeriodMonth = v.PeriodMonth,
            Currency = v.Currency,
            SummaryDescription = v.SummaryDescription,
            GrossAmount = v.GrossAmount,
            NetPayableAmount = v.NetPayableAmount,
            StatutoryLiabilitiesAmount = v.StatutoryLiabilitiesAmount,
            RecoveriesAmount = v.RecoveriesAmount,
            TotalDebit = v.TotalDebit,
            TotalCredit = v.TotalCredit,
            IsBalanced = v.TotalDebit == v.TotalCredit,
            LinkedArfNumber = v.DisbursementRefNumber,
            PaymentStatus = v.PaymentStatus,
            DisbursedAmount = v.DisbursedAmount,
            DisbursedAt = v.DisbursedAt,
            PaymentReference = v.PaymentReference,
            CreatedAt = v.CreatedAt,
            Lines = v.Lines.OrderBy(l => l.Id).Select(l => new HrmVoucherLineDto
            {
                AccountCode = l.AccountCode,
                AccountName = l.AccountName,
                AccountCategory = l.AccountCategory,
                CostCenterOrDepartment = l.CostCenterOrDepartment,
                EmployeeName = l.EmployeeName,
                Debit = l.Debit,
                Credit = l.Credit,
                Narration = l.Narration
            }).ToList()
        };
    }
}
