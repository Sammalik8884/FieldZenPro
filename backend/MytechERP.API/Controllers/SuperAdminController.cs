using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using MytechERP.domain.Entities.CRM;
using MytechERP.domain.Entities.System;
using MytechERP.domain.Enums;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Collections.Generic;
using System.IdentityModel.Tokens.Jwt;
using System.Linq;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace MytechERP.API.Controllers
{
    public class CreateManagedCompanyDto
    {
        public string CompanyName { get; set; } = string.Empty;
        public string ContactPerson { get; set; } = string.Empty;
        public string AdminEmail { get; set; } = string.Empty;
        public string AdminPassword { get; set; } = "Welcome@123";
        public string Phone { get; set; } = string.Empty;
        public string Address { get; set; } = string.Empty;
        public string City { get; set; } = string.Empty;
        public string State { get; set; } = string.Empty;
        public string Zip { get; set; } = string.Empty;
        public string TradePreset { get; set; } = "general";
        public string UiMode { get; set; } = "simple";
        public string SubscriptionPlan { get; set; } = "Pro";
        public string BrandColor { get; set; } = "#1E3A8A";
        public string? CustomizationJson { get; set; }
        public string AdminNotes { get; set; } = string.Empty;
        public bool SeedStarterData { get; set; } = true;
    }

    public class UpdateManagedCompanyDto
    {
        public string? CompanyName { get; set; }
        public string? ContactPerson { get; set; }
        public string? CompanyEmail { get; set; }
        public string? Phone { get; set; }
        public string? Address { get; set; }
        public string? City { get; set; }
        public string? State { get; set; }
        public string? Zip { get; set; }
        public string? TradePreset { get; set; }
        public string? UiMode { get; set; }
        public string? SubscriptionPlan { get; set; }
        public DateTime? SubscriptionExpiresAt { get; set; }
        public bool? IsActive { get; set; }
        public decimal? TaxRate { get; set; }
        public string? BrandColor { get; set; }
        public string? CustomizationJson { get; set; }
        public string? AdminNotes { get; set; }
        public int? MuseCustomMonthlyLimit { get; set; }
    }

    public class UpdateMuseGlobalLimitsDto
    {
        public bool MuseGlobalEnabled { get; set; } = true;
        public bool AllowGuestTrySandbox { get; set; } = false;
        public int TrialMonthlyLimit { get; set; } = 12;
        public int BasicMonthlyLimit { get; set; } = 150;
        public int ProMonthlyLimit { get; set; } = 500;
        public int EnterpriseMonthlyLimit { get; set; } = 2000;
        public int TechnicianMonthlyLimit { get; set; } = 40;
    }

    [Route("api/super-admin")]
    [ApiController]
    [Authorize]
    public class SuperAdminController : ControllerBase
    {
        private readonly ApplicationDbContext _context;
        private readonly UserManager<AppUser> _userManager;
        private readonly RoleManager<IdentityRole> _roleManager;
        private readonly ICurrentUserService _currentUser;
        private readonly IConfiguration _config;

        public SuperAdminController(
            ApplicationDbContext context,
            UserManager<AppUser> userManager,
            RoleManager<IdentityRole> roleManager,
            ICurrentUserService currentUser,
            IConfiguration config)
        {
            _context = context;
            _userManager = userManager;
            _roleManager = roleManager;
            _currentUser = currentUser;
            _config = config;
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

        public static string BuildDefaultCustomizationJson(string tradePreset)
        {
            var preset = (tradePreset ?? "general").ToLowerInvariant();
            object labels = preset switch
            {
                "hvac" => new { workOrders = "Service Dispatches", customers = "HVAC Accounts", assets = "HVAC Units", technicians = "HVAC Techs" },
                "refrigeration" => new { workOrders = "Service Calls", customers = "Commercial Accounts", assets = "Coolers & Ice Machines", technicians = "Refrigeration Techs" },
                "small_engine" => new { workOrders = "Mobile Repair Stops", customers = "Equipment Owners", assets = "Engines & Machines", technicians = "Mobile Mechanics" },
                "plumbing" => new { workOrders = "Service Calls", customers = "Customers", assets = "Fixtures & Systems", technicians = "Plumbers" },
                "electrical" => new { workOrders = "Electrical Jobs", customers = "Clients", assets = "Panels & Generators", technicians = "Electricians" },
                "garage_door" => new { workOrders = "Door Service Calls", customers = "Customers", assets = "Doors & Openers", technicians = "Door Technicians" },
                "appliance" => new { workOrders = "Repair Calls", customers = "Homeowners", assets = "Appliances", technicians = "Appliance Techs" },
                "pest_control" => new { workOrders = "Route Stops", customers = "Accounts", assets = "Bait Stations & Zones", technicians = "Route Technicians" },
                "locksmith" => new { workOrders = "Dispatch Calls", customers = "Clients", assets = "Doors & Access Systems", technicians = "Locksmiths" },
                "fire_protection" => new { workOrders = "Inspections & Calls", customers = "Facilities", assets = "Risers, Alarms & Hoods", technicians = "Life-Safety Techs" },
                "roofing" => new { workOrders = "Roof Repairs", customers = "Property Owners", assets = "Roof Sections", technicians = "Roofing Crew" },
                "irrigation" => new { workOrders = "Sprinkler Calls", customers = "Properties", assets = "Controllers & Zones", technicians = "Irrigation Techs" },
                "chimney" => new { workOrders = "Sweep & Vent Stops", customers = "Homeowners", assets = "Flues & Fireplaces", technicians = "CSIA Technicians" },
                "handyman" => new { workOrders = "Work Orders", customers = "Clients", assets = "Properties & Units", technicians = "Service Pros" },
                _ => new { workOrders = "Jobs & Dispatch", customers = "Customers", assets = "Equipment", technicians = "Technicians" }
            };

            object customFields = preset switch
            {
                "hvac" => new[]
                {
                    new { key = "unit_model", label = "Unit Make / Tonnage", type = "text" },
                    new { key = "refrigerant", label = "Refrigerant Type & Charge (oz)", type = "text" }
                },
                "refrigeration" => new[]
                {
                    new { key = "box_temp", label = "Box Temp / Refrigerant / Serial #", type = "text" }
                },
                "small_engine" => new[]
                {
                    new { key = "machine_type", label = "Equipment (Mower / Generator / Liftgate)", type = "text" },
                    new { key = "engine_serial", label = "Engine Make, HP & Serial #", type = "text" }
                },
                "plumbing" => new[]
                {
                    new { key = "shutoff_loc", label = "Main Shutoff / Cleanout Location", type = "text" },
                    new { key = "psi_test", label = "Water Pressure (PSI)", type = "text" }
                },
                "electrical" => new[]
                {
                    new { key = "panel_amps", label = "Panel Amperage & Brand", type = "text" },
                    new { key = "permit_no", label = "Permit / Inspection #", type = "text" }
                },
                "garage_door" => new[]
                {
                    new { key = "door_spec", label = "Door Size / Torsion Spring Pair / Opener", type = "text" }
                },
                "appliance" => new[]
                {
                    new { key = "appliance_model", label = "Appliance Brand / Model # / Serial #", type = "text" }
                },
                "pest_control" => new[]
                {
                    new { key = "pest_target", label = "Target Pest / EPA Product / Bait Stations", type = "text" }
                },
                "locksmith" => new[]
                {
                    new { key = "keyway_spec", label = "Keyway / Cylinder / Door Hardware", type = "text" }
                },
                "fire_protection" => new[]
                {
                    new { key = "nfpa_system", label = "NFPA System / FACP Panel / Tag Due", type = "text" }
                },
                "roofing" => new[]
                {
                    new { key = "roof_spec", label = "Roof Type / Pitch / Flashing Area", type = "text" }
                },
                "irrigation" => new[]
                {
                    new { key = "zone_spec", label = "Controller / Zone Count / Backflow #", type = "text" }
                },
                "chimney" => new[]
                {
                    new { key = "flue_spec", label = "Flue Liner / Appliance / Vent Run", type = "text" }
                },
                "handyman" => new[]
                {
                    new { key = "property_area", label = "Room / Suite / Materials Needed", type = "text" }
                },
                _ => new[]
                {
                    new { key = "equipment_note", label = "Equipment / Gate Note", type = "text" }
                }
            };

            var obj = new
            {
                enabledModules = new
                {
                    quotes = true,
                    contracts = false,
                    inventory = false,
                    procurement = false,
                    assets = false,
                    checklists = false,
                    payroll = false,
                    chaseList = true,
                    museAi = true
                },
                labels,
                customFields,
                workflowStages = new[] { "Created", "Assigned", "InProgress", "WaitingForParts", "Completed" }
            };
            return JsonSerializer.Serialize(obj);
        }

        public static string BuildMagicLinkUrl(TenantProfile p)
        {
            var payload = new
            {
                company = p.CompanyName,
                contact = p.ContactPerson,
                email = p.CompanyEmail,
                phone = p.Phone,
                address = p.Address,
                city = p.City,
                state = p.State,
                trade = p.TradePreset
            };
            var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload));
            var token = Convert.ToBase64String(bytes)
                .TrimEnd('=')
                .Replace('+', '-')
                .Replace('/', '_');
            return $"https://fieldzenpro.com/?m={token}";
        }

        private string IssueJwt(IEnumerable<Claim> claims, int minutes = 720)
        {
            var jwtSettings = _config.GetSection("JwtSettings");
            var keyString = jwtSettings["Key"] ?? "InitialDefaultKeyForStartupOnly123!";
            if (keyString == "CONFIGURE_IN_AZURE_APP_SERVICE")
                keyString = "InitialDefaultKeyForStartupOnly123!";

            var signingKey = new SymmetricSecurityKey(Encoding.ASCII.GetBytes(keyString));
            var descriptor = new SecurityTokenDescriptor
            {
                Subject = new ClaimsIdentity(claims),
                Expires = DateTime.UtcNow.AddMinutes(minutes),
                SigningCredentials = new SigningCredentials(signingKey, SecurityAlgorithms.HmacSha256Signature),
                Issuer = jwtSettings["Issuer"] ?? "MyTechERP",
                Audience = jwtSettings["Audience"] ?? "MyTechERP_Users"
            };
            var handler = new JwtSecurityTokenHandler();
            return handler.WriteToken(handler.CreateToken(descriptor));
        }

        [HttpGet("companies")]
        public async Task<IActionResult> GetAllCompanies()
        {
            if (!IsSuperAdminUser()) return Forbid();
            await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);

            var tenants = await _context.Tenants
                .AsNoTracking()
                .Where(t => t.Id > 0)
                .OrderByDescending(t => t.CreatedAt)
                .ToListAsync();

            var profiles = await _context.TenantProfiles
                .AsNoTracking()
                .ToDictionaryAsync(tp => tp.TenantId, tp => tp);

            var userCounts = await _context.Users
                .AsNoTracking()
                .Where(u => u.TenantId > 0)
                .GroupBy(u => u.TenantId)
                .Select(g => new { TenantId = g.Key, Count = g.Count(), PrimaryEmail = g.OrderBy(x => x.Id).Select(x => x.Email).FirstOrDefault() })
                .ToDictionaryAsync(x => x.TenantId, x => x);

            var jobCounts = await _context.WorkOrders
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(w => !w.IsDeleted)
                .GroupBy(w => w.TenantId)
                .Select(g => new { TenantId = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.TenantId, x => x.Count);

            var custCounts = await _context.Customers
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(c => !c.IsDeleted)
                .GroupBy(c => c.TenantId)
                .Select(g => new { TenantId = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.TenantId, x => x.Count);

            var ym = DateTime.UtcNow.ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture);
            var museUsages = await _context.MuseTenantUsages
                .AsNoTracking()
                .Where(u => u.YearMonth == ym)
                .ToDictionaryAsync(u => u.TenantId, u => u.RequestCount);

            var list = tenants.Select(t =>
            {
                profiles.TryGetValue(t.Id, out var p);
                userCounts.TryGetValue(t.Id, out var uc);
                var effectiveProfile = p ?? new TenantProfile
                {
                    TenantId = t.Id,
                    CompanyName = t.CompanyName,
                    CompanyEmail = uc?.PrimaryEmail ?? t.WeeklyReportEmail ?? "",
                    TradePreset = "general",
                    UiMode = "simple",
                    BrandColor = "#1E3A8A",
                    CustomizationJson = BuildDefaultCustomizationJson("general")
                };

                var resolvedCustomJson = string.IsNullOrWhiteSpace(effectiveProfile.CustomizationJson) || effectiveProfile.CustomizationJson == "{}"
                    ? BuildDefaultCustomizationJson(effectiveProfile.TradePreset)
                    : effectiveProfile.CustomizationJson;

                int? customMuseLimit = null;
                try
                {
                    using var cDoc = JsonDocument.Parse(resolvedCustomJson);
                    if (cDoc.RootElement.TryGetProperty("museCustomMonthlyLimit", out var ml) &&
                        ml.ValueKind == JsonValueKind.Number && ml.TryGetInt32(out int parsedLim) && parsedLim >= 0)
                    {
                        customMuseLimit = parsedLim;
                    }
                }
                catch { }

                return new
                {
                    tenantId = t.Id,
                    companyName = !string.IsNullOrWhiteSpace(effectiveProfile.CompanyName) ? effectiveProfile.CompanyName : t.CompanyName,
                    contactPerson = effectiveProfile.ContactPerson,
                    companyEmail = !string.IsNullOrWhiteSpace(effectiveProfile.CompanyEmail) ? effectiveProfile.CompanyEmail : (uc?.PrimaryEmail ?? ""),
                    phone = effectiveProfile.Phone,
                    address = effectiveProfile.Address,
                    city = effectiveProfile.City,
                    state = effectiveProfile.State,
                    zip = effectiveProfile.Zip,
                    tradePreset = effectiveProfile.TradePreset,
                    uiMode = effectiveProfile.UiMode,
                    brandColor = effectiveProfile.BrandColor,
                    customizationJson = resolvedCustomJson,
                    adminNotes = effectiveProfile.AdminNotes,
                    subscriptionPlan = t.SubscriptionPlan,
                    subscriptionExpiresAt = t.SubscriptionExpiresAt,
                    createdAt = t.CreatedAt,
                    isActive = t.IsActive,
                    userCount = uc?.Count ?? 0,
                    workOrderCount = jobCounts.TryGetValue(t.Id, out var jc) ? jc : 0,
                    customerCount = custCounts.TryGetValue(t.Id, out var cc) ? cc : 0,
                    museUsedThisMonth = museUsages.TryGetValue(t.Id, out var mu) ? mu : 0,
                    museCustomMonthlyLimit = customMuseLimit,
                    magicLinkUrl = BuildMagicLinkUrl(effectiveProfile)
                };
            });

            return Ok(list);
        }

        [HttpPost("companies")]
        public async Task<IActionResult> CreateCompany([FromBody] CreateManagedCompanyDto dto)
        {
            if (!IsSuperAdminUser()) return Forbid();
            await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);
            if (string.IsNullOrWhiteSpace(dto.CompanyName))
                return BadRequest(new { error = "Company name is required." });

            var tenant = new Tenant
            {
                CompanyName = dto.CompanyName.Trim(),
                SubscriptionPlan = string.IsNullOrWhiteSpace(dto.SubscriptionPlan) ? "Pro" : dto.SubscriptionPlan,
                CreatedAt = DateTime.UtcNow,
                TrialStartedAt = DateTime.UtcNow,
                SubscriptionExpiresAt = DateTime.UtcNow.AddDays(30),
                IsActive = true,
                WeeklyReportEmail = dto.AdminEmail
            };
            _context.Tenants.Add(tenant);
            await _context.SaveChangesAsync();

            var customJson = !string.IsNullOrWhiteSpace(dto.CustomizationJson) && dto.CustomizationJson != "{}"
                ? dto.CustomizationJson!
                : BuildDefaultCustomizationJson(dto.TradePreset);

            var profile = new TenantProfile
            {
                TenantId = tenant.Id,
                CompanyName = tenant.CompanyName,
                ContactPerson = dto.ContactPerson ?? "",
                CompanyEmail = dto.AdminEmail ?? "",
                Phone = dto.Phone ?? "",
                Address = dto.Address ?? "",
                City = dto.City ?? "",
                State = dto.State ?? "",
                Zip = dto.Zip ?? "",
                TradePreset = string.IsNullOrWhiteSpace(dto.TradePreset) ? "general" : dto.TradePreset,
                UiMode = string.IsNullOrWhiteSpace(dto.UiMode) ? "simple" : dto.UiMode,
                BrandColor = string.IsNullOrWhiteSpace(dto.BrandColor) ? "#1E3A8A" : dto.BrandColor,
                CustomizationJson = customJson,
                AdminNotes = dto.AdminNotes ?? "",
                UpdatedAt = DateTime.UtcNow
            };
            profile.MagicLinkToken = BuildMagicLinkUrl(profile);
            _context.TenantProfiles.Add(profile);
            await _context.SaveChangesAsync();

            AppUser? createdAdmin = null;
            if (!string.IsNullOrWhiteSpace(dto.AdminEmail))
            {
                if (!await _roleManager.RoleExistsAsync(Roles.Admin))
                    await _roleManager.CreateAsync(new IdentityRole(Roles.Admin));

                var adminUser = new AppUser
                {
                    UserName = $"{dto.AdminEmail.Trim()}_{tenant.Id}",
                    Email = dto.AdminEmail.Trim(),
                    FullName = !string.IsNullOrWhiteSpace(dto.ContactPerson) ? dto.ContactPerson.Trim() : $"{tenant.CompanyName} Admin",
                    PhoneNumber = dto.Phone,
                    TenantId = tenant.Id,
                    EmailConfirmed = true,
                    IsActive = true
                };
                var password = string.IsNullOrWhiteSpace(dto.AdminPassword) ? "Welcome@123" : dto.AdminPassword;
                var res = await _userManager.CreateAsync(adminUser, password);
                if (res.Succeeded)
                {
                    await _userManager.AddToRoleAsync(adminUser, Roles.Admin);
                    createdAdmin = adminUser;
                }
            }

            if (dto.SeedStarterData)
            {
                var sampleCustomer = new Customer
                {
                    TenantId = tenant.Id,
                    Name = $"{tenant.CompanyName} — Sample Client",
                    CompanyName = $"{tenant.CompanyName} — Sample Client",
                    Phone = !string.IsNullOrWhiteSpace(dto.Phone) ? dto.Phone : "(207) 555-0140",
                    Email = !string.IsNullOrWhiteSpace(dto.AdminEmail) ? dto.AdminEmail : "client@example.com",
                    Address = !string.IsNullOrWhiteSpace(dto.Address) ? $"{dto.Address}, {dto.City} {dto.State}".Trim(' ', ',') : "100 Main St",
                    IsActive = true,
                    UpdatedAt = DateTime.UtcNow
                };
                _context.Customers.Add(sampleCustomer);
                await _context.SaveChangesAsync();

                _context.WorkOrders.Add(new WorkOrder
                {
                    TenantId = tenant.Id,
                    CustomerId = sampleCustomer.Id,
                    Description = $"Welcome Stop #1 — Test 1-Screen Dispatch & Truck Simple Mode for {tenant.CompanyName}",
                    Status = createdAdmin != null ? WorkOrderStatus.Assigned : WorkOrderStatus.Created,
                    TechnicianId = createdAdmin?.Id,
                    ScheduledDate = DateTime.UtcNow.Date,
                    CreatedAt = DateTime.UtcNow,
                    UpdatedAt = DateTime.UtcNow
                });
                await _context.SaveChangesAsync();
            }

            return Ok(new
            {
                message = $"Isolated workspace created for {tenant.CompanyName}.",
                tenantId = tenant.Id,
                magicLinkUrl = BuildMagicLinkUrl(profile)
            });
        }

        [HttpPut("companies/{tenantId:int}")]
        public async Task<IActionResult> UpdateCompany(int tenantId, [FromBody] UpdateManagedCompanyDto dto)
        {
            if (!IsSuperAdminUser()) return Forbid();
            if (tenantId <= 0) return BadRequest(new { error = "Invalid tenantId." });

            var tenant = await _context.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            var profile = await _context.TenantProfiles.FirstOrDefaultAsync(tp => tp.TenantId == tenantId);
            if (profile == null)
            {
                profile = new TenantProfile
                {
                    TenantId = tenantId,
                    CompanyName = tenant.CompanyName,
                    CustomizationJson = BuildDefaultCustomizationJson(dto.TradePreset ?? "general")
                };
                _context.TenantProfiles.Add(profile);
            }

            if (dto.CompanyName != null)
            {
                tenant.CompanyName = dto.CompanyName.Trim();
                profile.CompanyName = dto.CompanyName.Trim();
            }
            if (dto.SubscriptionPlan != null) tenant.SubscriptionPlan = dto.SubscriptionPlan;
            if (dto.SubscriptionExpiresAt.HasValue) tenant.SubscriptionExpiresAt = dto.SubscriptionExpiresAt.Value;
            if (dto.IsActive.HasValue) tenant.IsActive = dto.IsActive.Value;

            if (dto.ContactPerson != null) profile.ContactPerson = dto.ContactPerson;
            if (dto.CompanyEmail != null) profile.CompanyEmail = dto.CompanyEmail;
            if (dto.Phone != null) profile.Phone = dto.Phone;
            if (dto.Address != null) profile.Address = dto.Address;
            if (dto.City != null) profile.City = dto.City;
            if (dto.State != null) profile.State = dto.State;
            if (dto.Zip != null) profile.Zip = dto.Zip;
            if (dto.TaxRate.HasValue) profile.TaxRate = dto.TaxRate.Value;
            if (dto.TradePreset != null) profile.TradePreset = dto.TradePreset;
            if (dto.UiMode != null) profile.UiMode = dto.UiMode;
            if (dto.BrandColor != null) profile.BrandColor = dto.BrandColor;
            if (dto.CustomizationJson != null)
            {
                try
                {
                    var node = System.Text.Json.Nodes.JsonNode.Parse(dto.CustomizationJson) as System.Text.Json.Nodes.JsonObject;
                    if (node != null)
                    {
                        node["customExplicit"] = true;
                        if (dto.MuseCustomMonthlyLimit.HasValue)
                        {
                            if (dto.MuseCustomMonthlyLimit.Value >= 0)
                                node["museCustomMonthlyLimit"] = dto.MuseCustomMonthlyLimit.Value;
                            else
                                node.Remove("museCustomMonthlyLimit");
                        }
                        profile.CustomizationJson = node.ToJsonString();
                    }
                    else profile.CustomizationJson = dto.CustomizationJson;
                }
                catch { profile.CustomizationJson = dto.CustomizationJson; }
            }
            else if (dto.MuseCustomMonthlyLimit.HasValue)
            {
                try
                {
                    var baseJson = string.IsNullOrWhiteSpace(profile.CustomizationJson) || profile.CustomizationJson == "{}"
                        ? BuildDefaultCustomizationJson(profile.TradePreset)
                        : profile.CustomizationJson;
                    var node = System.Text.Json.Nodes.JsonNode.Parse(baseJson) as System.Text.Json.Nodes.JsonObject
                               ?? new System.Text.Json.Nodes.JsonObject();
                    if (dto.MuseCustomMonthlyLimit.Value >= 0)
                        node["museCustomMonthlyLimit"] = dto.MuseCustomMonthlyLimit.Value;
                    else
                        node.Remove("museCustomMonthlyLimit");
                    profile.CustomizationJson = node.ToJsonString();
                }
                catch { }
            }
            if (dto.AdminNotes != null) profile.AdminNotes = dto.AdminNotes;

            profile.MagicLinkToken = BuildMagicLinkUrl(profile);
            profile.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();
            return Ok(new
            {
                message = $"Saved isolated configuration for {tenant.CompanyName}. Other companies remain 100% untouched.",
                tenantId = tenant.Id,
                magicLinkUrl = profile.MagicLinkToken
            });
        }

        [HttpPost("companies/{tenantId:int}/impersonate")]
        public async Task<IActionResult> ImpersonateCompany(int tenantId)
        {
            if (!IsSuperAdminUser()) return Forbid();
            var tenant = await _context.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenantId);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            var targetUser = await _context.Users
                .AsNoTracking()
                .Where(u => u.TenantId == tenantId)
                .OrderBy(u => u.Id)
                .FirstOrDefaultAsync();

            var superEmail = User.FindFirstValue(ClaimTypes.Email) ?? "admin@mytecherp.com";
            var superId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "";

            var claims = new List<Claim>
            {
                new Claim(ClaimTypes.NameIdentifier, targetUser?.Id ?? superId),
                new Claim(ClaimTypes.Email, targetUser?.Email ?? superEmail),
                new Claim("TenantId", tenantId.ToString()),
                new Claim("FullName", $"{tenant.CompanyName} (SuperAdmin Preview)"),
                new Claim(ClaimTypes.Role, Roles.Admin),
                new Claim(ClaimTypes.Role, Roles.SuperAdmin),
                new Claim("ImpersonatedBySuperAdmin", "true")
            };

            var token = IssueJwt(claims, 480);
            return Ok(new
            {
                token,
                tenantId,
                companyName = tenant.CompanyName,
                email = targetUser?.Email ?? superEmail,
                fullName = $"{tenant.CompanyName} (SuperAdmin View)",
                roles = new[] { Roles.Admin, Roles.SuperAdmin },
                planFeatures = 31
            });
        }

        [HttpPost("exit-impersonation")]
        public async Task<IActionResult> ExitImpersonation()
        {
            if (!IsSuperAdminUser()) return Forbid();

            var superAdmin = await _userManager.FindByEmailAsync("admin@mytecherp.com");
            var claims = new List<Claim>
            {
                new Claim(ClaimTypes.NameIdentifier, superAdmin?.Id ?? (User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "")),
                new Claim(ClaimTypes.Email, superAdmin?.Email ?? "admin@mytecherp.com"),
                new Claim("TenantId", "0"),
                new Claim("FullName", superAdmin?.FullName ?? "Super Admin"),
                new Claim(ClaimTypes.Role, Roles.Admin),
                new Claim(ClaimTypes.Role, Roles.SuperAdmin)
            };

            return Ok(new
            {
                token = IssueJwt(claims, 720),
                email = superAdmin?.Email ?? "admin@mytecherp.com",
                fullName = superAdmin?.FullName ?? "Super Admin",
                roles = new[] { Roles.Admin, Roles.SuperAdmin },
                planFeatures = 31
            });
        }

        [HttpDelete("companies/{tenantId:int}")]
        public async Task<IActionResult> DeleteOrSuspendCompany(int tenantId, [FromQuery] bool hardDelete = false)
        {
            if (!IsSuperAdminUser()) return Forbid();
            if (tenantId <= 0) return BadRequest(new { error = "Cannot delete Master Tenant 0." });

            var tenant = await _context.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            if (!hardDelete)
            {
                tenant.IsActive = !tenant.IsActive;
                await _context.SaveChangesAsync();
                return Ok(new { message = tenant.IsActive ? "Company re-activated." : "Company suspended.", isActive = tenant.IsActive });
            }

            // Hard delete isolated tenant records cleanly
            await _context.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM [WorkOrderItems] WHERE [TenantId] = {tenantId}");
            await _context.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM [Invoices] WHERE [TenantId] = {tenantId}");
            await _context.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM [Quotations] WHERE [TenantId] = {tenantId}");
            await _context.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM [WorkOrders] WHERE [TenantId] = {tenantId}");
            await _context.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM [Assets] WHERE [TenantId] = {tenantId}");
            await _context.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM [Sites] WHERE [TenantId] = {tenantId}");
            await _context.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM [Customers] WHERE [TenantId] = {tenantId}");
            await _context.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM [TenantProfiles] WHERE [TenantId] = {tenantId}");

            var users = await _context.Users.Where(u => u.TenantId == tenantId).ToListAsync();
            foreach (var u in users)
            {
                await _userManager.DeleteAsync(u);
            }

            _context.Tenants.Remove(tenant);
            await _context.SaveChangesAsync();
            return Ok(new { message = $"Company #{tenantId} permanently deleted." });
        }

        [HttpGet("muse-limits")]
        public async Task<IActionResult> GetMuseGlobalLimits()
        {
            if (!IsSuperAdminUser()) return Forbid();
            await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);

            var cfg = await _context.MuseGlobalConfigs.FirstOrDefaultAsync(c => c.Id == 1);
            if (cfg == null)
            {
                cfg = new MuseGlobalConfig { Id = 1 };
                _context.MuseGlobalConfigs.Add(cfg);
                await _context.SaveChangesAsync();
            }

            var ym = DateTime.UtcNow.ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture);
            var usages = await _context.MuseTenantUsages
                .AsNoTracking()
                .Where(u => u.YearMonth == ym)
                .OrderByDescending(u => u.RequestCount)
                .ToListAsync();

            var tenantIds = usages.Select(u => u.TenantId).Distinct().ToList();
            var tenantMap = await _context.Tenants
                .AsNoTracking()
                .Where(t => tenantIds.Contains(t.Id))
                .ToDictionaryAsync(t => t.Id, t => new { t.CompanyName, t.SubscriptionPlan });

            return Ok(new
            {
                museGlobalEnabled = cfg.MuseGlobalEnabled,
                allowGuestTrySandbox = cfg.AllowGuestTrySandbox,
                trialMonthlyLimit = cfg.TrialMonthlyLimit,
                basicMonthlyLimit = cfg.BasicMonthlyLimit,
                proMonthlyLimit = cfg.ProMonthlyLimit,
                enterpriseMonthlyLimit = cfg.EnterpriseMonthlyLimit,
                technicianMonthlyLimit = cfg.TechnicianMonthlyLimit,
                updatedAt = cfg.UpdatedAt,
                yearMonth = ym,
                totalRequestsThisMonth = usages.Sum(u => u.RequestCount),
                totalActionsExecutedThisMonth = usages.Sum(u => u.ActionsExecuted),
                topTenants = usages.Take(25).Select(u =>
                {
                    tenantMap.TryGetValue(u.TenantId, out var tInfo);
                    return new
                    {
                        tenantId = u.TenantId,
                        companyName = tInfo?.CompanyName ?? $"Company #{u.TenantId}",
                        subscriptionPlan = tInfo?.SubscriptionPlan ?? "Trial",
                        requestCount = u.RequestCount,
                        actionsExecuted = u.ActionsExecuted,
                        updatedAt = u.UpdatedAt
                    };
                })
            });
        }

        [HttpPut("muse-limits")]
        public async Task<IActionResult> UpdateMuseGlobalLimits([FromBody] UpdateMuseGlobalLimitsDto dto)
        {
            if (!IsSuperAdminUser()) return Forbid();
            await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);

            var cfg = await _context.MuseGlobalConfigs.FirstOrDefaultAsync(c => c.Id == 1);
            if (cfg == null)
            {
                cfg = new MuseGlobalConfig { Id = 1 };
                _context.MuseGlobalConfigs.Add(cfg);
            }

            cfg.MuseGlobalEnabled = dto.MuseGlobalEnabled;
            cfg.AllowGuestTrySandbox = dto.AllowGuestTrySandbox;
            cfg.TrialMonthlyLimit = Math.Clamp(dto.TrialMonthlyLimit, 0, 5000);
            cfg.BasicMonthlyLimit = Math.Clamp(dto.BasicMonthlyLimit, 0, 50000);
            cfg.ProMonthlyLimit = Math.Clamp(dto.ProMonthlyLimit, 0, 100000);
            cfg.EnterpriseMonthlyLimit = Math.Clamp(dto.EnterpriseMonthlyLimit, 0, 200000);
            cfg.TechnicianMonthlyLimit = Math.Clamp(dto.TechnicianMonthlyLimit, 0, 10000);
            cfg.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();
            return await GetMuseGlobalLimits();
        }
    }
}
