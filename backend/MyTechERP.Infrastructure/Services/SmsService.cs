using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using MytechERP.domain.Entities.Integrations;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace MyTechERP.Infrastructure.Services
{
    public class SmsService : ISmsService
    {
        private readonly ApplicationDbContext _context;
        private readonly ICurrentUserService _currentUser;
        private readonly ITenantScope _tenantScope;
        private readonly INotificationService _notificationService;
        private readonly UserManager<AppUser> _userManager;
        private readonly HttpClient _httpClient;
        private readonly IConfiguration _config;

        public SmsService(
            ApplicationDbContext context,
            ICurrentUserService currentUser,
            ITenantScope tenantScope,
            INotificationService notificationService,
            UserManager<AppUser> userManager,
            HttpClient httpClient,
            IConfiguration config)
        {
            _context = context;
            _currentUser = currentUser;
            _tenantScope = tenantScope;
            _notificationService = notificationService;
            _userManager = userManager;
            _httpClient = httpClient;
            _config = config;
        }

        private int CurrentTenantId => _currentUser.TenantId ?? 0;

        public static string NormalizeDigits(string? phone)
        {
            if (string.IsNullOrWhiteSpace(phone)) return string.Empty;
            var digits = new string(phone.Where(char.IsDigit).ToArray());
            return digits.Length > 10 ? digits[^10..] : digits;
        }

        private static SmsMessageDto MapToDto(SmsMessage m) => new()
        {
            Id = m.Id,
            CustomerId = m.CustomerId,
            CustomerName = m.CustomerName,
            WorkOrderId = m.WorkOrderId,
            Direction = m.Direction,
            FromNumber = m.FromNumber,
            ToNumber = m.ToNumber,
            Body = m.Body,
            Provider = m.Provider,
            ProviderMessageSid = m.ProviderMessageSid,
            Status = m.Status,
            IsRead = m.IsRead,
            Category = m.Category,
            CreatedAt = m.CreatedAt
        };

        public async Task<List<SmsThreadDto>> GetThreadsAsync()
        {
            var tenantId = CurrentTenantId;
            var messages = await _context.SmsMessages
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(m => m.TenantId == tenantId)
                .OrderByDescending(m => m.CreatedAt)
                .ToListAsync();

            var customers = await _context.Customers
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(c => c.TenantId == tenantId && !c.IsDeleted)
                .ToListAsync();

            var threads = new Dictionary<string, SmsThreadDto>();

            foreach (var msg in messages)
            {
                var customerPhone = msg.Direction == "Outbound" ? msg.ToNumber : msg.FromNumber;
                var key = msg.CustomerId.HasValue
                    ? $"cust:{msg.CustomerId.Value}"
                    : $"phone:{NormalizeDigits(customerPhone)}";

                if (!threads.TryGetValue(key, out var t))
                {
                    var cust = msg.CustomerId.HasValue
                        ? customers.FirstOrDefault(c => c.Id == msg.CustomerId.Value)
                        : customers.FirstOrDefault(c => !string.IsNullOrWhiteSpace(c.Phone) && NormalizeDigits(c.Phone) == NormalizeDigits(customerPhone));

                    var displayName = !string.IsNullOrWhiteSpace(msg.CustomerName)
                        ? msg.CustomerName
                        : (cust?.CompanyName ?? cust?.Name ?? customerPhone);

                    t = new SmsThreadDto
                    {
                        ThreadKey = key,
                        CustomerId = msg.CustomerId ?? cust?.Id,
                        CustomerName = displayName,
                        Phone = !string.IsNullOrWhiteSpace(cust?.Phone) ? cust.Phone : customerPhone,
                        LastMessageBody = msg.Body,
                        LastDirection = msg.Direction,
                        LastMessageAt = msg.CreatedAt,
                        UnreadCount = 0,
                        TotalMessages = 0
                    };
                    threads[key] = t;
                }

                t.TotalMessages++;
                if (msg.Direction == "Inbound" && !msg.IsRead)
                {
                    t.UnreadCount++;
                }
            }

            // Include customers with phone numbers who don't have messages yet so dispatchers can text anyone in 1 click
            foreach (var c in customers.Where(c => !string.IsNullOrWhiteSpace(c.Phone)))
            {
                var key = $"cust:{c.Id}";
                if (!threads.ContainsKey(key))
                {
                    threads[key] = new SmsThreadDto
                    {
                        ThreadKey = key,
                        CustomerId = c.Id,
                        CustomerName = !string.IsNullOrWhiteSpace(c.CompanyName) ? c.CompanyName : c.Name,
                        Phone = c.Phone,
                        LastMessageBody = "Tap to start 2-way SMS conversation",
                        LastDirection = "Outbound",
                        LastMessageAt = null,
                        UnreadCount = 0,
                        TotalMessages = 0
                    };
                }
            }

            return threads.Values
                .OrderByDescending(t => t.UnreadCount > 0)
                .ThenByDescending(t => t.LastMessageAt ?? DateTime.MinValue)
                .ThenBy(t => t.CustomerName)
                .ToList();
        }

        public async Task<List<SmsMessageDto>> GetMessagesAsync(int? customerId, string? phone)
        {
            var tenantId = CurrentTenantId;
            var normPhone = NormalizeDigits(phone);

            var query = _context.SmsMessages
                .IgnoreQueryFilters()
                .Where(m => m.TenantId == tenantId);

            List<SmsMessage> list;
            if (customerId.HasValue && customerId.Value > 0)
            {
                var cust = await _context.Customers
                    .IgnoreQueryFilters()
                    .AsNoTracking()
                    .FirstOrDefaultAsync(c => c.Id == customerId.Value && c.TenantId == tenantId);
                var custNorm = NormalizeDigits(cust?.Phone);

                var allForTenant = await query.OrderBy(m => m.CreatedAt).ToListAsync();
                list = allForTenant
                    .Where(m => m.CustomerId == customerId.Value ||
                                (!string.IsNullOrEmpty(custNorm) &&
                                 (NormalizeDigits(m.ToNumber) == custNorm || NormalizeDigits(m.FromNumber) == custNorm)))
                    .ToList();
            }
            else if (!string.IsNullOrEmpty(normPhone))
            {
                var allForTenant = await query.OrderBy(m => m.CreatedAt).ToListAsync();
                list = allForTenant
                    .Where(m => NormalizeDigits(m.ToNumber) == normPhone || NormalizeDigits(m.FromNumber) == normPhone)
                    .ToList();
            }
            else
            {
                list = await query.OrderByDescending(m => m.CreatedAt).Take(100).ToListAsync();
                list.Reverse();
            }

            bool markedRead = false;
            foreach (var unread in list.Where(m => m.Direction == "Inbound" && !m.IsRead))
            {
                unread.IsRead = true;
                markedRead = true;
            }
            if (markedRead)
            {
                await _context.SaveChangesAsync();
            }

            return list.Select(MapToDto).ToList();
        }

        public async Task<SmsMessageDto> SendSmsAsync(SendSmsRequestDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.Body))
                throw new ArgumentException("SMS message body cannot be empty.");

            var tenantId = CurrentTenantId;
            var profile = await _context.TenantProfiles
                .IgnoreQueryFilters()
                .AsNoTracking()
                .FirstOrDefaultAsync(tp => tp.TenantId == tenantId);

            string toNumber = dto.ToNumber?.Trim() ?? string.Empty;
            string customerName = string.Empty;
            int? resolvedCustomerId = dto.CustomerId;

            if (dto.CustomerId.HasValue && dto.CustomerId.Value > 0)
            {
                var cust = await _context.Customers
                    .IgnoreQueryFilters()
                    .AsNoTracking()
                    .FirstOrDefaultAsync(c => c.Id == dto.CustomerId.Value && c.TenantId == tenantId);
                if (cust != null)
                {
                    customerName = !string.IsNullOrWhiteSpace(cust.CompanyName) ? cust.CompanyName : cust.Name;
                    if (string.IsNullOrWhiteSpace(toNumber)) toNumber = cust.Phone;
                }
            }
            else if (!string.IsNullOrWhiteSpace(toNumber))
            {
                var norm = NormalizeDigits(toNumber);
                var custs = await _context.Customers
                    .IgnoreQueryFilters()
                    .AsNoTracking()
                    .Where(c => c.TenantId == tenantId && !c.IsDeleted && c.Phone != "")
                    .ToListAsync();
                var matched = custs.FirstOrDefault(c => NormalizeDigits(c.Phone) == norm);
                if (matched != null)
                {
                    resolvedCustomerId = matched.Id;
                    customerName = !string.IsNullOrWhiteSpace(matched.CompanyName) ? matched.CompanyName : matched.Name;
                }
            }

            if (string.IsNullOrWhiteSpace(toNumber))
                throw new InvalidOperationException("Customer phone number is required to send SMS.");

            var sid = !string.IsNullOrWhiteSpace(profile?.TwilioAccountSid) ? profile.TwilioAccountSid : (_config["Twilio:AccountSid"] ?? "");
            var token = !string.IsNullOrWhiteSpace(profile?.TwilioAuthToken) ? profile.TwilioAuthToken : (_config["Twilio:AuthToken"] ?? "");
            var fromNum = !string.IsNullOrWhiteSpace(profile?.TwilioFromNumber) ? profile.TwilioFromNumber : (_config["Twilio:FromNumber"] ?? "+1 (800) 555-0199");

            bool hasRealTwilio = !string.IsNullOrWhiteSpace(sid)
                && sid.StartsWith("AC", StringComparison.OrdinalIgnoreCase)
                && !sid.Contains("CONFIGURE", StringComparison.OrdinalIgnoreCase)
                && !string.IsNullOrWhiteSpace(token)
                && !token.Contains("...");

            string provider = "Simulated";
            string providerSid = $"SIM-{Guid.NewGuid():N}"[..20];
            string status = "Delivered";

            if (hasRealTwilio)
            {
                provider = "Twilio";
                var cleanDigits = NormalizeDigits(toNumber);
                var e164To = toNumber.StartsWith("+") ? toNumber : (cleanDigits.Length == 10 ? $"+1{cleanDigits}" : toNumber);
                var fromDigits = NormalizeDigits(fromNum);
                var e164From = fromNum.StartsWith("+") ? fromNum : (fromDigits.Length == 10 ? $"+1{fromDigits}" : fromNum);

                var twilioUrl = $"https://api.twilio.com/2010-04-01/Accounts/{Uri.EscapeDataString(sid)}/Messages.json";
                using var req = new HttpRequestMessage(HttpMethod.Post, twilioUrl);
                var basic = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{sid}:{token}"));
                req.Headers.Authorization = new AuthenticationHeaderValue("Basic", basic);
                req.Content = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["To"] = e164To,
                    ["From"] = e164From,
                    ["Body"] = dto.Body.Trim()
                });

                using var resp = await _httpClient.SendAsync(req);
                var json = await resp.Content.ReadAsStringAsync();
                if (resp.IsSuccessStatusCode)
                {
                    using var doc = JsonDocument.Parse(json);
                    providerSid = doc.RootElement.TryGetProperty("sid", out var sEl) ? (sEl.GetString() ?? providerSid) : providerSid;
                    status = "Sent";
                }
                else
                {
                    status = "Failed";
                    Console.WriteLine($"[TWILIO-SMS] Send failed ({(int)resp.StatusCode}): {json}");
                }
            }

            var msg = new SmsMessage
            {
                TenantId = tenantId,
                CustomerId = resolvedCustomerId,
                CustomerName = string.IsNullOrWhiteSpace(customerName) ? toNumber : customerName,
                WorkOrderId = dto.WorkOrderId,
                Direction = "Outbound",
                FromNumber = fromNum,
                ToNumber = toNumber,
                Body = dto.Body.Trim(),
                Provider = provider,
                ProviderMessageSid = providerSid,
                Status = status,
                IsRead = true,
                Category = string.IsNullOrWhiteSpace(dto.Category) ? "Chat" : dto.Category,
                CreatedAt = DateTime.UtcNow
            };

            _context.SmsMessages.Add(msg);
            await _context.SaveChangesAsync();
            return MapToDto(msg);
        }

        public async Task<SmsMessageDto> ReceiveInboundSmsAsync(InboundSmsWebhookDto dto)
        {
            int resolvedTenantId = dto.TenantId ?? (_currentUser.TenantId ?? -1);
            var normFrom = NormalizeDigits(dto.FromNumber);
            var normTo = NormalizeDigits(dto.ToNumber);

            if (resolvedTenantId < 0)
            {
                // 1. Match tenant's configured TwilioFromNumber against inbound ToNumber
                if (!string.IsNullOrEmpty(normTo))
                {
                    var profiles = await _context.TenantProfiles
                        .IgnoreQueryFilters()
                        .AsNoTracking()
                        .Where(tp => tp.TwilioFromNumber != "")
                        .ToListAsync();
                    var matchedProfile = profiles.FirstOrDefault(tp => NormalizeDigits(tp.TwilioFromNumber) == normTo);
                    if (matchedProfile != null) resolvedTenantId = matchedProfile.TenantId;
                }

                // 2. Match most recent outbound SMS sent to this phone number
                if (resolvedTenantId < 0 && !string.IsNullOrEmpty(normFrom))
                {
                    var recentOutbound = await _context.SmsMessages
                        .IgnoreQueryFilters()
                        .AsNoTracking()
                        .Where(m => m.Direction == "Outbound")
                        .OrderByDescending(m => m.Id)
                        .Take(200)
                        .ToListAsync();
                    var lastSent = recentOutbound.FirstOrDefault(m => NormalizeDigits(m.ToNumber) == normFrom);
                    if (lastSent != null) resolvedTenantId = lastSent.TenantId;
                }

                // 3. Match Customer phone across tenants
                if (resolvedTenantId < 0 && !string.IsNullOrEmpty(normFrom))
                {
                    var allCustomers = await _context.Customers
                        .IgnoreQueryFilters()
                        .AsNoTracking()
                        .Where(c => !c.IsDeleted && c.Phone != "")
                        .ToListAsync();
                    var matchedCust = allCustomers.FirstOrDefault(c => NormalizeDigits(c.Phone) == normFrom);
                    if (matchedCust != null) resolvedTenantId = matchedCust.TenantId;
                }

                if (resolvedTenantId < 0) resolvedTenantId = 0;
            }

            using (_tenantScope.Begin(resolvedTenantId))
            {
                int? customerId = dto.CustomerId;
                string customerName = dto.FromNumber;

                var tenantCustomers = await _context.Customers
                    .IgnoreQueryFilters()
                    .AsNoTracking()
                    .Where(c => c.TenantId == resolvedTenantId && !c.IsDeleted)
                    .ToListAsync();

                var customer = customerId.HasValue
                    ? tenantCustomers.FirstOrDefault(c => c.Id == customerId.Value)
                    : tenantCustomers.FirstOrDefault(c => !string.IsNullOrEmpty(normFrom) && NormalizeDigits(c.Phone) == normFrom);

                if (customer != null)
                {
                    customerId = customer.Id;
                    customerName = !string.IsNullOrWhiteSpace(customer.CompanyName) ? customer.CompanyName : customer.Name;
                    if (string.IsNullOrWhiteSpace(dto.FromNumber)) dto.FromNumber = customer.Phone;
                }

                var msg = new SmsMessage
                {
                    TenantId = resolvedTenantId,
                    CustomerId = customerId,
                    CustomerName = customerName,
                    Direction = "Inbound",
                    FromNumber = string.IsNullOrWhiteSpace(dto.FromNumber) ? "(512) 555-0144" : dto.FromNumber.Trim(),
                    ToNumber = string.IsNullOrWhiteSpace(dto.ToNumber) ? "+1 (800) 555-0199" : dto.ToNumber.Trim(),
                    Body = (dto.Body ?? string.Empty).Trim(),
                    Provider = string.IsNullOrWhiteSpace(dto.Provider) ? "Twilio" : dto.Provider,
                    ProviderMessageSid = !string.IsNullOrWhiteSpace(dto.ProviderMessageSid)
                        ? dto.ProviderMessageSid
                        : $"INB-{Guid.NewGuid():N}"[..20],
                    Status = "Received",
                    IsRead = false,
                    Category = "Chat",
                    CreatedAt = DateTime.UtcNow
                };

                _context.SmsMessages.Add(msg);
                await _context.SaveChangesAsync();

                // Notify dispatchers / admins in-app
                try
                {
                    var admins = await _userManager.GetUsersInRoleAsync("Admin");
                    var managers = await _userManager.GetUsersInRoleAsync("Manager");
                    var recipients = admins.Concat(managers)
                        .Where(u => u.TenantId == resolvedTenantId)
                        .DistinctBy(u => u.Id)
                        .ToList();

                    foreach (var u in recipients)
                    {
                        await _notificationService.CreateNotificationAsync(
                            userId: u.Id,
                            title: $"Customer SMS from {customerName}",
                            message: msg.Body.Length > 120 ? msg.Body[..117] + "..." : msg.Body,
                            type: "SMS",
                            targetId: customerId ?? msg.Id);
                    }
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[SMS-NOTIFY] Skipped: {ex.Message}");
                }

                return MapToDto(msg);
            }
        }
    }
}
