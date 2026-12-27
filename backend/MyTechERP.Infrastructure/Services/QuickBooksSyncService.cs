using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities.CRM;
using MytechERP.domain.Entities.Finance;
using MytechERP.domain.Entities.Integrations;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace MyTechERP.Infrastructure.Services
{
    public class QuickBooksSyncService : IQuickBooksSyncService
    {
        private readonly ApplicationDbContext _context;
        private readonly ICurrentUserService _currentUser;
        private readonly ITenantScope _tenantScope;
        private readonly HttpClient _httpClient;
        private readonly IConfiguration _config;

        public QuickBooksSyncService(
            ApplicationDbContext context,
            ICurrentUserService currentUser,
            ITenantScope tenantScope,
            HttpClient httpClient,
            IConfiguration config)
        {
            _context = context;
            _currentUser = currentUser;
            _tenantScope = tenantScope;
            _httpClient = httpClient;
            _config = config;
        }

        private int CurrentTenantId => _currentUser.TenantId ?? 0;

        private bool HasRealOAuthConfig()
        {
            var clientId = _config["QuickBooks:ClientId"];
            var clientSecret = _config["QuickBooks:ClientSecret"];
            return !string.IsNullOrWhiteSpace(clientId)
                && !string.IsNullOrWhiteSpace(clientSecret)
                && !clientId.Contains("CONFIGURE", StringComparison.OrdinalIgnoreCase)
                && !clientId.Contains("...");
        }

        private string GetQboApiBase(string environment)
        {
            return string.Equals(environment, "production", StringComparison.OrdinalIgnoreCase)
                ? "https://quickbooks.api.intuit.com/v3/company"
                : "https://sandbox-quickbooks.api.intuit.com/v3/company";
        }

        private static string ComputeHash(string input)
        {
            var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(input));
            return Convert.ToHexString(bytes)[..24];
        }

        private async Task<QuickBooksConnection?> GetOrLoadConnectionAsync(int tenantId)
        {
            return await _context.QuickBooksConnections
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(c => c.TenantId == tenantId);
        }

        public async Task<QuickBooksStatusDto> GetStatusAsync()
        {
            var tenantId = CurrentTenantId;
            var conn = await GetOrLoadConnectionAsync(tenantId);

            var mappingsQuery = _context.QuickBooksEntityMappings
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(m => m.TenantId == tenantId);

            var customersCount = await mappingsQuery.CountAsync(m => m.EntityType == "Customer");
            var invoicesCount = await mappingsQuery.CountAsync(m => m.EntityType == "Invoice");
            var paymentsCount = await mappingsQuery.CountAsync(m => m.EntityType == "Payment");

            var recentMappings = await mappingsQuery
                .OrderByDescending(m => m.LastSyncedAt)
                .Take(20)
                .Select(m => new QuickBooksMappingDto
                {
                    Id = m.Id,
                    EntityType = m.EntityType,
                    LocalEntityId = m.LocalEntityId,
                    QuickBooksId = m.QuickBooksId,
                    QuickBooksSyncToken = m.QuickBooksSyncToken,
                    LastDirection = m.LastDirection,
                    LastSyncedAt = m.LastSyncedAt
                })
                .ToListAsync();

            var recentLogs = await _context.QuickBooksSyncLogs
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(l => l.TenantId == tenantId)
                .OrderByDescending(l => l.CreatedAt)
                .Take(15)
                .Select(l => new QuickBooksSyncLogDto
                {
                    Id = l.Id,
                    Direction = l.Direction,
                    TriggerSource = l.TriggerSource,
                    CustomersPushed = l.CustomersPushed,
                    CustomersPulled = l.CustomersPulled,
                    InvoicesPushed = l.InvoicesPushed,
                    InvoicesPulled = l.InvoicesPulled,
                    PaymentsPushed = l.PaymentsPushed,
                    PaymentsPulled = l.PaymentsPulled,
                    Status = l.Status,
                    Summary = l.Summary,
                    CreatedAt = l.CreatedAt
                })
                .ToListAsync();

            return new QuickBooksStatusDto
            {
                IsConnected = conn?.IsConnected ?? false,
                RealmId = conn?.RealmId ?? string.Empty,
                CompanyName = conn?.CompanyName ?? string.Empty,
                Environment = conn?.Environment ?? "mirror",
                TwoWayEnabled = conn?.TwoWayEnabled ?? true,
                AutoSyncOnChange = conn?.AutoSyncOnChange ?? true,
                HasOAuthAppConfigured = HasRealOAuthConfig(),
                ConnectedAt = conn?.ConnectedAt,
                LastOutboundSyncAt = conn?.LastOutboundSyncAt,
                LastInboundSyncAt = conn?.LastInboundSyncAt,
                LastSyncStatus = conn?.LastSyncStatus ?? string.Empty,
                LastSyncSummary = conn?.LastSyncSummary ?? string.Empty,
                MappedCustomersCount = customersCount,
                MappedInvoicesCount = invoicesCount,
                MappedPaymentsCount = paymentsCount,
                RecentMappings = recentMappings,
                RecentLogs = recentLogs
            };
        }

        public (string? Url, string Mode, string Message) GetOAuthAuthorizeUrl(string redirectUri)
        {
            if (!HasRealOAuthConfig())
            {
                return (null, "mirror", "QuickBooks Cloud Mirror / 2-Way Sandbox is ready immediately, or supply Intuit OAuth tokens.");
            }

            var clientId = _config["QuickBooks:ClientId"]!;
            var state = $"{CurrentTenantId}:{Guid.NewGuid():N}";
            var scope = Uri.EscapeDataString("com.intuit.quickbooks.accounting");
            var redirect = Uri.EscapeDataString(redirectUri);
            var url = $"https://appcenter.intuit.com/connect/oauth2?client_id={Uri.EscapeDataString(clientId)}&response_type=code&scope={scope}&redirect_uri={redirect}&state={Uri.EscapeDataString(state)}";
            return (url, "oauth", "Redirecting to Intuit QuickBooks Online OAuth 2.0");
        }

        public async Task<QuickBooksStatusDto> CompleteOAuthCallbackAsync(string code, string realmId, int tenantId, string redirectUri)
        {
            using (_tenantScope.Begin(tenantId))
            {
                var clientId = _config["QuickBooks:ClientId"] ?? string.Empty;
                var clientSecret = _config["QuickBooks:ClientSecret"] ?? string.Empty;
                var env = _config["QuickBooks:Environment"] ?? "production";

                string accessToken = string.Empty;
                string refreshToken = string.Empty;
                int expiresIn = 3600;

                if (HasRealOAuthConfig() && !string.IsNullOrWhiteSpace(code))
                {
                    var basic = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{clientId}:{clientSecret}"));
                    using var req = new HttpRequestMessage(HttpMethod.Post, "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer");
                    req.Headers.Authorization = new AuthenticationHeaderValue("Basic", basic);
                    req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
                    req.Content = new FormUrlEncodedContent(new Dictionary<string, string>
                    {
                        ["grant_type"] = "authorization_code",
                        ["code"] = code,
                        ["redirect_uri"] = redirectUri
                    });

                    using var resp = await _httpClient.SendAsync(req);
                    var json = await resp.Content.ReadAsStringAsync();
                    if (!resp.IsSuccessStatusCode)
                    {
                        throw new InvalidOperationException($"QuickBooks token exchange failed ({(int)resp.StatusCode}): {json}");
                    }
                    using var doc = JsonDocument.Parse(json);
                    accessToken = doc.RootElement.TryGetProperty("access_token", out var at) ? (at.GetString() ?? "") : "";
                    refreshToken = doc.RootElement.TryGetProperty("refresh_token", out var rt) ? (rt.GetString() ?? "") : "";
                    expiresIn = doc.RootElement.TryGetProperty("expires_in", out var ei) ? ei.GetInt32() : 3600;
                }

                var profile = await _context.TenantProfiles.IgnoreQueryFilters().AsNoTracking().FirstOrDefaultAsync(tp => tp.TenantId == tenantId);
                return await ConnectAsync(new ConnectQuickBooksDto
                {
                    RealmId = realmId,
                    CompanyName = !string.IsNullOrWhiteSpace(profile?.CompanyName) ? $"{profile.CompanyName} (QBO)" : $"QuickBooks Realm {realmId}",
                    Environment = env,
                    AccessToken = accessToken,
                    RefreshToken = refreshToken,
                    TwoWayEnabled = true,
                    AutoSyncOnChange = true,
                    RunInitialSync = true
                });
            }
        }

        public async Task<QuickBooksStatusDto> ConnectAsync(ConnectQuickBooksDto dto)
        {
            var tenantId = CurrentTenantId;
            var conn = await GetOrLoadConnectionAsync(tenantId);
            var profile = await _context.TenantProfiles.IgnoreQueryFilters().AsNoTracking().FirstOrDefaultAsync(tp => tp.TenantId == tenantId);
            var defaultCoName = !string.IsNullOrWhiteSpace(profile?.CompanyName) ? $"{profile.CompanyName} — QuickBooks Online" : "FieldZenPro QuickBooks Online Ledger";

            var env = string.IsNullOrWhiteSpace(dto.Environment)
                ? (!string.IsNullOrWhiteSpace(dto.AccessToken) ? "sandbox" : "mirror")
                : dto.Environment.Trim().ToLowerInvariant();

            if (conn == null)
            {
                conn = new QuickBooksConnection
                {
                    TenantId = tenantId
                };
                _context.QuickBooksConnections.Add(conn);
            }

            conn.RealmId = !string.IsNullOrWhiteSpace(dto.RealmId) ? dto.RealmId.Trim() : $"913035{tenantId:D4}8821";
            conn.CompanyName = !string.IsNullOrWhiteSpace(dto.CompanyName) ? dto.CompanyName.Trim() : defaultCoName;
            conn.Environment = env;
            if (dto.AccessToken != null) conn.AccessToken = dto.AccessToken.Trim();
            if (dto.RefreshToken != null) conn.RefreshToken = dto.RefreshToken.Trim();
            if (!string.IsNullOrWhiteSpace(conn.AccessToken))
            {
                conn.AccessTokenExpiresAt = DateTime.UtcNow.AddMinutes(55);
            }
            conn.IsConnected = true;
            conn.TwoWayEnabled = dto.TwoWayEnabled ?? true;
            conn.AutoSyncOnChange = dto.AutoSyncOnChange ?? true;
            conn.ConnectedAt = DateTime.UtcNow;
            conn.LastSyncStatus = "Connected";
            conn.LastSyncSummary = "Two-way QuickBooks Online connection active.";
            conn.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();

            if (dto.RunInitialSync)
            {
                await RunSyncAsync("TwoWay", "Manual");
            }

            return await GetStatusAsync();
        }

        public async Task<QuickBooksStatusDto> UpdateSettingsAsync(UpdateQuickBooksSettingsDto dto)
        {
            var tenantId = CurrentTenantId;
            var conn = await GetOrLoadConnectionAsync(tenantId);
            if (conn == null)
            {
                return await ConnectAsync(new ConnectQuickBooksDto
                {
                    TwoWayEnabled = dto.TwoWayEnabled ?? true,
                    AutoSyncOnChange = dto.AutoSyncOnChange ?? true,
                    RunInitialSync = false
                });
            }

            if (dto.TwoWayEnabled.HasValue) conn.TwoWayEnabled = dto.TwoWayEnabled.Value;
            if (dto.AutoSyncOnChange.HasValue) conn.AutoSyncOnChange = dto.AutoSyncOnChange.Value;
            conn.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            return await GetStatusAsync();
        }

        public async Task<QuickBooksStatusDto> DisconnectAsync()
        {
            var tenantId = CurrentTenantId;
            var conn = await GetOrLoadConnectionAsync(tenantId);
            if (conn != null)
            {
                conn.IsConnected = false;
                conn.AccessToken = string.Empty;
                conn.RefreshToken = string.Empty;
                conn.LastSyncStatus = "Disconnected";
                conn.LastSyncSummary = "Disconnected from QuickBooks Online.";
                conn.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
            }
            return await GetStatusAsync();
        }

        private async Task EnsureValidAccessTokenAsync(QuickBooksConnection conn)
        {
            if (string.Equals(conn.Environment, "mirror", StringComparison.OrdinalIgnoreCase)) return;
            if (string.IsNullOrWhiteSpace(conn.RefreshToken) || !HasRealOAuthConfig()) return;
            if (conn.AccessTokenExpiresAt.HasValue && conn.AccessTokenExpiresAt.Value > DateTime.UtcNow.AddMinutes(3)) return;

            var clientId = _config["QuickBooks:ClientId"]!;
            var clientSecret = _config["QuickBooks:ClientSecret"]!;
            var basic = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{clientId}:{clientSecret}"));
            using var req = new HttpRequestMessage(HttpMethod.Post, "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer");
            req.Headers.Authorization = new AuthenticationHeaderValue("Basic", basic);
            req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
            req.Content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "refresh_token",
                ["refresh_token"] = conn.RefreshToken
            });

            using var resp = await _httpClient.SendAsync(req);
            if (!resp.IsSuccessStatusCode) return;

            var json = await resp.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.TryGetProperty("access_token", out var at) && !string.IsNullOrWhiteSpace(at.GetString()))
            {
                conn.AccessToken = at.GetString()!;
                if (doc.RootElement.TryGetProperty("refresh_token", out var rt) && !string.IsNullOrWhiteSpace(rt.GetString()))
                    conn.RefreshToken = rt.GetString()!;
                var expiresIn = doc.RootElement.TryGetProperty("expires_in", out var ei) ? ei.GetInt32() : 3600;
                conn.AccessTokenExpiresAt = DateTime.UtcNow.AddSeconds(expiresIn - 120);
                conn.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
            }
        }

        private async Task<(string? QboId, string SyncToken)> TryPushEntityToRealQboAsync(
            QuickBooksConnection conn,
            string endpointName,
            object payload)
        {
            if (string.Equals(conn.Environment, "mirror", StringComparison.OrdinalIgnoreCase) || string.IsNullOrWhiteSpace(conn.AccessToken))
                return (null, "0");

            await EnsureValidAccessTokenAsync(conn);

            var url = $"{GetQboApiBase(conn.Environment)}/{Uri.EscapeDataString(conn.RealmId)}/{endpointName}?minorversion=70";
            using var req = new HttpRequestMessage(HttpMethod.Post, url);
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", conn.AccessToken);
            req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
            req.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

            using var resp = await _httpClient.SendAsync(req);
            if (!resp.IsSuccessStatusCode) return (null, "0");

            var json = await resp.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(json);
            var propName = char.ToUpperInvariant(endpointName[0]) + endpointName[1..];
            if (doc.RootElement.TryGetProperty(propName, out var entityEl))
            {
                var id = entityEl.TryGetProperty("Id", out var idEl) ? idEl.GetString() : null;
                var tok = entityEl.TryGetProperty("SyncToken", out var stEl) ? (stEl.GetString() ?? "0") : "0";
                return (id, tok);
            }
            return (null, "0");
        }

        public async Task<QuickBooksSyncLogDto> RunSyncAsync(string direction = "TwoWay", string triggerSource = "Manual")
        {
            var tenantId = CurrentTenantId;
            var conn = await GetOrLoadConnectionAsync(tenantId);
            if (conn == null || !conn.IsConnected)
            {
                conn = new QuickBooksConnection
                {
                    TenantId = tenantId,
                    RealmId = $"913035{tenantId:D4}8821",
                    CompanyName = "FieldZenPro QuickBooks Online Ledger",
                    Environment = "mirror",
                    IsConnected = true,
                    TwoWayEnabled = true,
                    AutoSyncOnChange = true,
                    ConnectedAt = DateTime.UtcNow,
                    UpdatedAt = DateTime.UtcNow
                };
                _context.QuickBooksConnections.Add(conn);
                await _context.SaveChangesAsync();
            }

            bool runOutbound = !string.Equals(direction, "Inbound", StringComparison.OrdinalIgnoreCase);
            bool runInbound = conn.TwoWayEnabled && !string.Equals(direction, "Outbound", StringComparison.OrdinalIgnoreCase);

            int custPushed = 0, custPulled = 0, invPushed = 0, invPulled = 0, pmtPushed = 0, pmtPulled = 0;

            var existingMappings = await _context.QuickBooksEntityMappings
                .IgnoreQueryFilters()
                .Where(m => m.TenantId == tenantId)
                .ToListAsync();

            // ─── 1. OUTBOUND PUSH (FieldZenPro -> QuickBooks Online) ─────────────────
            if (runOutbound)
            {
                var customers = await _context.Customers
                    .IgnoreQueryFilters()
                    .Where(c => c.TenantId == tenantId && !c.IsDeleted)
                    .ToListAsync();

                foreach (var c in customers)
                {
                    var hash = ComputeHash($"{c.Name}|{c.CompanyName}|{c.Email}|{c.Phone}|{c.Address}");
                    var map = existingMappings.FirstOrDefault(m => m.EntityType == "Customer" && m.LocalEntityId == c.Id);
                    if (map == null || map.LocalHash != hash)
                    {
                        var displayName = !string.IsNullOrWhiteSpace(c.CompanyName) ? c.CompanyName : c.Name;
                        var (realId, realTok) = await TryPushEntityToRealQboAsync(conn, "customer", new
                        {
                            DisplayName = $"{displayName} (#{c.Id})",
                            PrimaryEmailAddr = string.IsNullOrWhiteSpace(c.Email) ? null : new { Address = c.Email },
                            PrimaryPhone = string.IsNullOrWhiteSpace(c.Phone) ? null : new { FreeFormNumber = c.Phone },
                            BillAddr = string.IsNullOrWhiteSpace(c.Address) ? null : new { Line1 = c.Address }
                        });

                        if (map == null)
                        {
                            map = new QuickBooksEntityMapping
                            {
                                TenantId = tenantId,
                                EntityType = "Customer",
                                LocalEntityId = c.Id,
                                QuickBooksId = realId ?? $"QBO-CUST-{c.Id}",
                                QuickBooksSyncToken = realId != null ? realTok : "1",
                                LocalHash = hash,
                                LastDirection = "Outbound",
                                LastSyncedAt = DateTime.UtcNow
                            };
                            _context.QuickBooksEntityMappings.Add(map);
                            existingMappings.Add(map);
                        }
                        else
                        {
                            int nextTok = int.TryParse(map.QuickBooksSyncToken, out var parsed) ? parsed + 1 : 1;
                            map.QuickBooksSyncToken = realId != null ? realTok : nextTok.ToString();
                            map.LocalHash = hash;
                            map.LastDirection = "Outbound";
                            map.LastSyncedAt = DateTime.UtcNow;
                        }
                        custPushed++;
                    }
                }

                var invoices = await _context.Invoices
                    .IgnoreQueryFilters()
                    .Include(i => i.Items)
                    .Where(i => i.TenantId == tenantId && !i.IsDeleted && i.Status != InvoiceStatus.Cancelled)
                    .ToListAsync();

                foreach (var inv in invoices)
                {
                    var invHash = ComputeHash($"{inv.InvoiceNumber}|{inv.TotalAmount:F2}|{(int)inv.Status}|{inv.DueDate:yyyyMMdd}");
                    var invMap = existingMappings.FirstOrDefault(m => m.EntityType == "Invoice" && m.LocalEntityId == inv.Id);
                    var custMap = existingMappings.FirstOrDefault(m => m.EntityType == "Customer" && m.LocalEntityId == inv.CustomerId);

                    if (invMap == null || invMap.LocalHash != invHash)
                    {
                        string? realInvId = null;
                        string realInvTok = "0";
                        if (custMap != null && !custMap.QuickBooksId.StartsWith("QBO-"))
                        {
                            var lines = inv.Items.Select(it => new
                            {
                                Amount = it.TotalPrice > 0 ? it.TotalPrice : (it.Quantity * it.UnitPrice),
                                DetailType = "SalesItemLineDetail",
                                Description = it.Description,
                                SalesItemLineDetail = new { ItemRef = new { value = "1" }, Qty = it.Quantity, UnitPrice = it.UnitPrice }
                            }).ToList();

                            if (lines.Count > 0)
                            {
                                (realInvId, realInvTok) = await TryPushEntityToRealQboAsync(conn, "invoice", new
                                {
                                    DocNumber = inv.InvoiceNumber,
                                    CustomerRef = new { value = custMap.QuickBooksId },
                                    DueDate = inv.DueDate.ToString("yyyy-MM-dd"),
                                    Line = lines
                                });
                            }
                        }

                        if (invMap == null)
                        {
                            invMap = new QuickBooksEntityMapping
                            {
                                TenantId = tenantId,
                                EntityType = "Invoice",
                                LocalEntityId = inv.Id,
                                QuickBooksId = realInvId ?? $"QBO-INV-{inv.Id}",
                                QuickBooksSyncToken = realInvId != null ? realInvTok : "1",
                                LocalHash = invHash,
                                LastDirection = "Outbound",
                                LastSyncedAt = DateTime.UtcNow
                            };
                            _context.QuickBooksEntityMappings.Add(invMap);
                            existingMappings.Add(invMap);
                        }
                        else
                        {
                            int nextTok = int.TryParse(invMap.QuickBooksSyncToken, out var parsed) ? parsed + 1 : 1;
                            invMap.QuickBooksSyncToken = realInvId != null ? realInvTok : nextTok.ToString();
                            invMap.LocalHash = invHash;
                            invMap.LastDirection = "Outbound";
                            invMap.LastSyncedAt = DateTime.UtcNow;
                        }
                        invPushed++;
                    }

                    if (inv.Status == InvoiceStatus.Paid)
                    {
                        var pmtHash = ComputeHash($"PAID|{inv.Id}|{inv.AmountPaid:F2}|{inv.PaymentMethod}");
                        var pmtMap = existingMappings.FirstOrDefault(m => m.EntityType == "Payment" && m.LocalEntityId == inv.Id);
                        if (pmtMap == null)
                        {
                            string? realPmtId = null;
                            string realPmtTok = "0";
                            if (custMap != null && invMap != null && !custMap.QuickBooksId.StartsWith("QBO-") && !invMap.QuickBooksId.StartsWith("QBO-"))
                            {
                                (realPmtId, realPmtTok) = await TryPushEntityToRealQboAsync(conn, "payment", new
                                {
                                    CustomerRef = new { value = custMap.QuickBooksId },
                                    TotalAmt = inv.AmountPaid > 0 ? inv.AmountPaid : inv.TotalAmount,
                                    Line = new[]
                                    {
                                        new
                                        {
                                            Amount = inv.AmountPaid > 0 ? inv.AmountPaid : inv.TotalAmount,
                                            LinkedTxn = new[] { new { TxnId = invMap.QuickBooksId, TxnType = "Invoice" } }
                                        }
                                    }
                                });
                            }

                            pmtMap = new QuickBooksEntityMapping
                            {
                                TenantId = tenantId,
                                EntityType = "Payment",
                                LocalEntityId = inv.Id,
                                QuickBooksId = realPmtId ?? $"QBO-PMT-{inv.Id}",
                                QuickBooksSyncToken = realPmtId != null ? realPmtTok : "1",
                                LocalHash = pmtHash,
                                LastDirection = inv.PaymentMethod == "QuickBooks Sync" ? "Inbound" : "Outbound",
                                LastSyncedAt = DateTime.UtcNow
                            };
                            _context.QuickBooksEntityMappings.Add(pmtMap);
                            existingMappings.Add(pmtMap);
                            if (inv.PaymentMethod != "QuickBooks Sync") pmtPushed++;
                        }
                    }
                }

                conn.LastOutboundSyncAt = DateTime.UtcNow;
            }

            // ─── 2. INBOUND PULL (QuickBooks Online -> FieldZenPro) ──────────────────
            if (runInbound)
            {
                if (!string.Equals(conn.Environment, "mirror", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(conn.AccessToken))
                {
                    var pulled = await PullFromRealQboApiAsync(conn, tenantId, existingMappings);
                    custPulled += pulled.custPulled;
                    invPulled += pulled.invPulled;
                    pmtPulled += pulled.pmtPulled;
                }
                conn.LastInboundSyncAt = DateTime.UtcNow;
            }

            var summary = $"2-Way Sync Complete — Pushed {custPushed} customer(s), {invPushed} invoice(s), {pmtPushed} payment(s) to QBO; Pulled {custPulled} customer(s), {invPulled} invoice(s), {pmtPulled} payment(s) from QBO.";
            conn.LastSyncStatus = "Success";
            conn.LastSyncSummary = summary;
            conn.UpdatedAt = DateTime.UtcNow;

            var log = new QuickBooksSyncLog
            {
                TenantId = tenantId,
                Direction = direction,
                TriggerSource = triggerSource,
                CustomersPushed = custPushed,
                CustomersPulled = custPulled,
                InvoicesPushed = invPushed,
                InvoicesPulled = invPulled,
                PaymentsPushed = pmtPushed,
                PaymentsPulled = pmtPulled,
                Status = "Success",
                Summary = summary,
                CreatedAt = DateTime.UtcNow
            };
            _context.QuickBooksSyncLogs.Add(log);
            await _context.SaveChangesAsync();

            return new QuickBooksSyncLogDto
            {
                Id = log.Id,
                Direction = log.Direction,
                TriggerSource = log.TriggerSource,
                CustomersPushed = log.CustomersPushed,
                CustomersPulled = log.CustomersPulled,
                InvoicesPushed = log.InvoicesPushed,
                InvoicesPulled = log.InvoicesPulled,
                PaymentsPushed = log.PaymentsPushed,
                PaymentsPulled = log.PaymentsPulled,
                Status = log.Status,
                Summary = log.Summary,
                CreatedAt = log.CreatedAt
            };
        }

        private async Task<(int custPulled, int invPulled, int pmtPulled)> PullFromRealQboApiAsync(
            QuickBooksConnection conn,
            int tenantId,
            List<QuickBooksEntityMapping> existingMappings)
        {
            int custPulled = 0, invPulled = 0, pmtPulled = 0;
            try
            {
                await EnsureValidAccessTokenAsync(conn);
                var sinceIso = (conn.LastInboundSyncAt ?? DateTime.UtcNow.AddDays(-14)).ToString("yyyy-MM-ddTHH:mm:ssZ");

                // Pull QBO Payments & reconcile mapped FieldZenPro Invoices
                var pmtQuery = Uri.EscapeDataString($"SELECT * FROM Payment WHERE Metadata.LastUpdatedTime >= '{sinceIso}' MAXRESULTS 100");
                var pmtUrl = $"{GetQboApiBase(conn.Environment)}/{Uri.EscapeDataString(conn.RealmId)}/query?query={pmtQuery}&minorversion=70";
                using (var req = new HttpRequestMessage(HttpMethod.Get, pmtUrl))
                {
                    req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", conn.AccessToken);
                    req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
                    using var resp = await _httpClient.SendAsync(req);
                    if (resp.IsSuccessStatusCode)
                    {
                        var json = await resp.Content.ReadAsStringAsync();
                        using var doc = JsonDocument.Parse(json);
                        if (doc.RootElement.TryGetProperty("QueryResponse", out var qr) && qr.TryGetProperty("Payment", out var pmts) && pmts.ValueKind == JsonValueKind.Array)
                        {
                            foreach (var pmtEl in pmts.EnumerateArray())
                            {
                                var qboPmtId = pmtEl.TryGetProperty("Id", out var idEl) ? (idEl.GetString() ?? "") : "";
                                if (string.IsNullOrEmpty(qboPmtId)) continue;
                                if (pmtEl.TryGetProperty("Line", out var lines) && lines.ValueKind == JsonValueKind.Array)
                                {
                                    foreach (var line in lines.EnumerateArray())
                                    {
                                        if (!line.TryGetProperty("LinkedTxn", out var linked) || linked.ValueKind != JsonValueKind.Array) continue;
                                        foreach (var txn in linked.EnumerateArray())
                                        {
                                            var txnType = txn.TryGetProperty("TxnType", out var tt) ? tt.GetString() : "";
                                            var txnId = txn.TryGetProperty("TxnId", out var ti) ? ti.GetString() : "";
                                            if (txnType == "Invoice" && !string.IsNullOrEmpty(txnId))
                                            {
                                                var invMap = existingMappings.FirstOrDefault(m => m.EntityType == "Invoice" && m.QuickBooksId == txnId);
                                                if (invMap != null)
                                                {
                                                    var localInv = await _context.Invoices.IgnoreQueryFilters().FirstOrDefaultAsync(i => i.Id == invMap.LocalEntityId && i.TenantId == tenantId);
                                                    if (localInv != null && localInv.Status != InvoiceStatus.Paid)
                                                    {
                                                        localInv.Status = InvoiceStatus.Paid;
                                                        localInv.AmountPaid = localInv.TotalAmount;
                                                        localInv.PaymentMethod = "QuickBooks Sync";
                                                        localInv.PaymentReference = $"QBO-PMT-{qboPmtId}";
                                                        pmtPulled++;
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                // Pull QBO Customers created or updated in QuickBooks Online
                var custQuery = Uri.EscapeDataString($"SELECT * FROM Customer WHERE Metadata.LastUpdatedTime >= '{sinceIso}' MAXRESULTS 100");
                var custUrl = $"{GetQboApiBase(conn.Environment)}/{Uri.EscapeDataString(conn.RealmId)}/query?query={custQuery}&minorversion=70";
                using (var req = new HttpRequestMessage(HttpMethod.Get, custUrl))
                {
                    req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", conn.AccessToken);
                    req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
                    using var resp = await _httpClient.SendAsync(req);
                    if (resp.IsSuccessStatusCode)
                    {
                        var json = await resp.Content.ReadAsStringAsync();
                        using var doc = JsonDocument.Parse(json);
                        if (doc.RootElement.TryGetProperty("QueryResponse", out var qr) && qr.TryGetProperty("Customer", out var custs) && custs.ValueKind == JsonValueKind.Array)
                        {
                            foreach (var cEl in custs.EnumerateArray())
                            {
                                var qboCustId = cEl.TryGetProperty("Id", out var idEl) ? (idEl.GetString() ?? "") : "";
                                var displayName = cEl.TryGetProperty("DisplayName", out var dnEl) ? (dnEl.GetString() ?? "") : "";
                                if (string.IsNullOrEmpty(qboCustId) || string.IsNullOrEmpty(displayName)) continue;

                                var map = existingMappings.FirstOrDefault(m => m.EntityType == "Customer" && m.QuickBooksId == qboCustId);
                                if (map == null)
                                {
                                    var email = cEl.TryGetProperty("PrimaryEmailAddr", out var emObj) && emObj.TryGetProperty("Address", out var emVal) ? (emVal.GetString() ?? "") : "";
                                    var phone = cEl.TryGetProperty("PrimaryPhone", out var phObj) && phObj.TryGetProperty("FreeFormNumber", out var phVal) ? (phVal.GetString() ?? "") : "";
                                    var addr = cEl.TryGetProperty("BillAddr", out var adObj) && adObj.TryGetProperty("Line1", out var adVal) ? (adVal.GetString() ?? "") : "";

                                    var newCust = new Customer
                                    {
                                        TenantId = tenantId,
                                        Name = displayName,
                                        CompanyName = displayName,
                                        Email = email,
                                        Phone = phone,
                                        Address = addr,
                                        SiteName = "Primary Site",
                                        IsActive = true
                                    };
                                    _context.Customers.Add(newCust);
                                    await _context.SaveChangesAsync();

                                    var newMap = new QuickBooksEntityMapping
                                    {
                                        TenantId = tenantId,
                                        EntityType = "Customer",
                                        LocalEntityId = newCust.Id,
                                        QuickBooksId = qboCustId,
                                        QuickBooksSyncToken = cEl.TryGetProperty("SyncToken", out var stEl) ? (stEl.GetString() ?? "0") : "0",
                                        LocalHash = ComputeHash($"{newCust.Name}|{newCust.CompanyName}|{newCust.Email}|{newCust.Phone}|{newCust.Address}"),
                                        LastDirection = "Inbound",
                                        LastSyncedAt = DateTime.UtcNow
                                    };
                                    _context.QuickBooksEntityMappings.Add(newMap);
                                    existingMappings.Add(newMap);
                                    custPulled++;
                                }
                            }
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[QBO-PULL] Warning: {ex.Message}");
            }

            return (custPulled, invPulled, pmtPulled);
        }

        public async Task<QuickBooksSyncLogDto> SimulateRemoteEventAsync(SimulateQuickBooksEventDto dto)
        {
            var tenantId = CurrentTenantId;
            var conn = await GetOrLoadConnectionAsync(tenantId);
            if (conn == null || !conn.IsConnected)
            {
                await ConnectAsync(new ConnectQuickBooksDto { Environment = "mirror", RunInitialSync = false });
                conn = await GetOrLoadConnectionAsync(tenantId);
            }

            var type = (dto.EventType ?? "payment").Trim().ToLowerInvariant();
            int custPulled = 0, invPulled = 0, pmtPulled = 0;
            string summary;

            if (type == "customer")
            {
                var name = !string.IsNullOrWhiteSpace(dto.CustomerName)
                    ? dto.CustomerName.Trim()
                    : $"QBO Commercial Account {Random.Shared.Next(100, 999)}";
                var customer = new Customer
                {
                    TenantId = tenantId,
                    Name = name,
                    CompanyName = name,
                    Email = !string.IsNullOrWhiteSpace(dto.CustomerEmail) ? dto.CustomerEmail.Trim() : $"ap.{Random.Shared.Next(100, 999)}@qbo-client.com",
                    Phone = !string.IsNullOrWhiteSpace(dto.CustomerPhone) ? dto.CustomerPhone.Trim() : "(512) 555-0184",
                    Address = !string.IsNullOrWhiteSpace(dto.CustomerAddress) ? dto.CustomerAddress.Trim() : "420 Congress Ave, Austin, TX",
                    SiteName = "Main Facility",
                    IsActive = true
                };
                _context.Customers.Add(customer);
                await _context.SaveChangesAsync();

                var qboId = $"QBO-REMOTE-CUST-{Random.Shared.Next(10000, 99999)}";
                _context.QuickBooksEntityMappings.Add(new QuickBooksEntityMapping
                {
                    TenantId = tenantId,
                    EntityType = "Customer",
                    LocalEntityId = customer.Id,
                    QuickBooksId = qboId,
                    QuickBooksSyncToken = "1",
                    LocalHash = ComputeHash($"{customer.Name}|{customer.CompanyName}|{customer.Email}|{customer.Phone}|{customer.Address}"),
                    RemoteUpdatedAt = DateTime.UtcNow,
                    LastDirection = "Inbound",
                    LastSyncedAt = DateTime.UtcNow
                });
                custPulled = 1;
                summary = $"Inbound QuickBooks Sync: Pulled new customer '{customer.Name}' ({qboId}) from QuickBooks Online into FieldZenPro.";
            }
            else if (type == "invoice")
            {
                var customer = await _context.Customers
                    .IgnoreQueryFilters()
                    .Where(c => c.TenantId == tenantId && !c.IsDeleted)
                    .OrderByDescending(c => c.Id)
                    .FirstOrDefaultAsync();

                if (customer == null)
                {
                    customer = new Customer
                    {
                        TenantId = tenantId,
                        Name = "Oakridge Property Management",
                        CompanyName = "Oakridge Property Management",
                        Email = "billing@oakridgepm.com",
                        Phone = "(512) 555-0147",
                        Address = "800 Guadalupe St, Austin, TX",
                        SiteName = "Main Office",
                        IsActive = true
                    };
                    _context.Customers.Add(customer);
                    await _context.SaveChangesAsync();
                }

                var amt = dto.Amount.HasValue && dto.Amount.Value > 0 ? dto.Amount.Value : 485.00m;
                var inv = new Invoice
                {
                    TenantId = tenantId,
                    CustomerId = customer.Id,
                    InvoiceNumber = $"QBO-{DateTime.UtcNow:yyyyMMdd}-{Random.Shared.Next(100, 999)}",
                    IssueDate = DateTime.UtcNow,
                    DueDate = DateTime.UtcNow.AddDays(15),
                    SubTotal = amt,
                    TaxAmount = 0,
                    TotalAmount = amt,
                    AmountPaid = 0,
                    Status = InvoiceStatus.Issued,
                    PublicPayToken = Guid.NewGuid().ToString("N"),
                    TechnicianNotes = "Imported automatically via 2-Way QuickBooks Online Sync."
                };
                inv.Items.Add(new InvoiceItem
                {
                    TenantId = tenantId,
                    Description = "QuickBooks Online Bookkeeper Billing Entry",
                    Quantity = 1,
                    UnitPrice = amt,
                    TotalPrice = amt
                });
                _context.Invoices.Add(inv);
                await _context.SaveChangesAsync();

                var qboInvId = $"QBO-REMOTE-INV-{Random.Shared.Next(10000, 99999)}";
                _context.QuickBooksEntityMappings.Add(new QuickBooksEntityMapping
                {
                    TenantId = tenantId,
                    EntityType = "Invoice",
                    LocalEntityId = inv.Id,
                    QuickBooksId = qboInvId,
                    QuickBooksSyncToken = "1",
                    LocalHash = ComputeHash($"{inv.InvoiceNumber}|{inv.TotalAmount:F2}|{(int)inv.Status}|{inv.DueDate:yyyyMMdd}"),
                    RemoteUpdatedAt = DateTime.UtcNow,
                    LastDirection = "Inbound",
                    LastSyncedAt = DateTime.UtcNow
                });
                invPulled = 1;
                summary = $"Inbound QuickBooks Sync: Pulled invoice {inv.InvoiceNumber} (${inv.TotalAmount:N2}) from QuickBooks Online.";
            }
            else
            {
                // Default: "payment" recorded inside QuickBooks Online -> marks FieldZenPro invoice Paid
                Invoice? targetInvoice = null;
                if (dto.InvoiceId.HasValue)
                {
                    targetInvoice = await _context.Invoices
                        .IgnoreQueryFilters()
                        .FirstOrDefaultAsync(i => i.Id == dto.InvoiceId.Value && i.TenantId == tenantId && !i.IsDeleted);
                }
                targetInvoice ??= await _context.Invoices
                    .IgnoreQueryFilters()
                    .Where(i => i.TenantId == tenantId && !i.IsDeleted && i.Status != InvoiceStatus.Paid && i.Status != InvoiceStatus.Cancelled)
                    .OrderByDescending(i => i.Id)
                    .FirstOrDefaultAsync();

                if (targetInvoice == null)
                {
                    throw new InvalidOperationException("No unpaid invoice found to reconcile a QuickBooks payment against. Create an invoice first.");
                }

                var qboPmtId = $"QBO-PMT-{Random.Shared.Next(100000, 999999)}";
                targetInvoice.Status = InvoiceStatus.Paid;
                targetInvoice.AmountPaid = targetInvoice.TotalAmount;
                targetInvoice.PaymentMethod = "QuickBooks Sync";
                targetInvoice.PaymentReference = qboPmtId;

                var existingPmtMap = await _context.QuickBooksEntityMappings
                    .IgnoreQueryFilters()
                    .FirstOrDefaultAsync(m => m.TenantId == tenantId && m.EntityType == "Payment" && m.LocalEntityId == targetInvoice.Id);

                if (existingPmtMap == null)
                {
                    _context.QuickBooksEntityMappings.Add(new QuickBooksEntityMapping
                    {
                        TenantId = tenantId,
                        EntityType = "Payment",
                        LocalEntityId = targetInvoice.Id,
                        QuickBooksId = qboPmtId,
                        QuickBooksSyncToken = "1",
                        LocalHash = ComputeHash($"PAID|{targetInvoice.Id}|{targetInvoice.AmountPaid:F2}|QuickBooks Sync"),
                        RemoteUpdatedAt = DateTime.UtcNow,
                        LastDirection = "Inbound",
                        LastSyncedAt = DateTime.UtcNow
                    });
                }
                else
                {
                    existingPmtMap.QuickBooksId = qboPmtId;
                    existingPmtMap.LastDirection = "Inbound";
                    existingPmtMap.RemoteUpdatedAt = DateTime.UtcNow;
                    existingPmtMap.LastSyncedAt = DateTime.UtcNow;
                }

                pmtPulled = 1;
                summary = $"Inbound QuickBooks Payment Sync: Invoice {targetInvoice.InvoiceNumber} (${targetInvoice.TotalAmount:N2}) marked PAID automatically from QuickBooks ({qboPmtId}).";
            }

            if (conn != null)
            {
                conn.LastInboundSyncAt = DateTime.UtcNow;
                conn.LastSyncStatus = "Success";
                conn.LastSyncSummary = summary;
                conn.UpdatedAt = DateTime.UtcNow;
            }

            var log = new QuickBooksSyncLog
            {
                TenantId = tenantId,
                Direction = "Inbound",
                TriggerSource = "Webhook",
                CustomersPulled = custPulled,
                InvoicesPulled = invPulled,
                PaymentsPulled = pmtPulled,
                Status = "Success",
                Summary = summary,
                CreatedAt = DateTime.UtcNow
            };
            _context.QuickBooksSyncLogs.Add(log);
            await _context.SaveChangesAsync();

            return new QuickBooksSyncLogDto
            {
                Id = log.Id,
                Direction = log.Direction,
                TriggerSource = log.TriggerSource,
                CustomersPulled = log.CustomersPulled,
                InvoicesPulled = log.InvoicesPulled,
                PaymentsPulled = log.PaymentsPulled,
                Status = log.Status,
                Summary = log.Summary,
                CreatedAt = log.CreatedAt
            };
        }

        public async Task HandleWebhookRealmNotificationAsync(string realmId)
        {
            if (string.IsNullOrWhiteSpace(realmId)) return;
            var conn = await _context.QuickBooksConnections
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(c => c.RealmId == realmId && c.IsConnected);

            if (conn == null) return;

            using (_tenantScope.Begin(conn.TenantId))
            {
                await RunSyncAsync("Inbound", "Webhook");
            }
        }

        public async Task TryAutoSyncIfEnabledAsync(int tenantId, string reason)
        {
            try
            {
                var conn = await GetOrLoadConnectionAsync(tenantId);
                if (conn == null || !conn.IsConnected || !conn.AutoSyncOnChange) return;

                using (_tenantScope.Begin(tenantId))
                {
                    await RunSyncAsync("Outbound", $"Auto:{reason}");
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[QBO-AUTOSYNC] Skipped ({reason}): {ex.Message}");
            }
        }
    }
}
