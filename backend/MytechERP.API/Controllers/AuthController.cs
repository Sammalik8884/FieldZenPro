using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using MytechERP.Application.DTOs;
using MytechERP.Application.DTOs.CRM;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using MytechERP.domain.Entities.CRM;
using MytechERP.domain.Entities.System;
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
    public class AuthController : ControllerBase
    {
        private readonly IAuthService _authService;
        private readonly ICurrentUserService _currentUserService;
        private readonly IEmailService _emailService;
        private readonly IMemoryCache _cache;
        private readonly ApplicationDbContext _context;
        private readonly UserManager<AppUser> _userManager;

        public AuthController(
            IAuthService authService,
            ICurrentUserService currentUserService,
            IEmailService emailService,
            IMemoryCache cache,
            ApplicationDbContext context,
            UserManager<AppUser> userManager)
        {
            _authService = authService;
            _currentUserService = currentUserService;
            _emailService = emailService;
            _cache = cache;
            _context = context;
            _userManager = userManager;
        }

        [HttpPost("register")]
        public async Task<IActionResult> Register([FromBody] RegisterRequest request)
        {
            try
            {
                var result = await _authService.RegisterAsync(request);
                return Ok(new { message = result });
            }
            catch (Exception ex)
            {
                var errorMsg = ex.InnerException != null ? ex.InnerException.Message : ex.Message;
                return BadRequest(new { error = errorMsg });
            }
        }

        /// <summary>
        /// Step 1 of Zero-Friction Save-on-Demand: sends a 6-digit 2-step email OTP code
        /// only when the user decides to save their live sandbox workspace.
        /// </summary>
        [HttpPost("instant-send-otp")]
        [AllowAnonymous]
        public async Task<IActionResult> InstantSendOtp([FromBody] InstantSendOtpRequest req)
        {
            if (string.IsNullOrWhiteSpace(req.Email) || !req.Email.Contains("@"))
                return BadRequest(new { error = "Please enter a valid business email address." });

            var normalizedEmail = req.Email.Trim().ToLowerInvariant();
            var otp = Random.Shared.Next(100000, 999999).ToString();
            _cache.Set($"INSTANT_OTP_{normalizedEmail}", otp, TimeSpan.FromMinutes(15));

            var companyLabel = string.IsNullOrWhiteSpace(req.CompanyName) ? "Your FieldZenPro Workspace" : req.CompanyName.Trim();
            var greetingName = string.IsNullOrWhiteSpace(req.FullName) ? "there" : req.FullName.Trim();

            var subject = $"{otp} is your FieldZenPro Workspace Verification Code";
            var htmlBody = $@"
                <div style='font-family: Inter, Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 28px; border: 1px solid #CBD5E1; border-radius: 14px; background: #FFFFFF; color: #0F172A;'>
                    <div style='font-size: 13px; font-weight: 700; color: #1E3A8A; text-transform: uppercase; letter-spacing: 0.05em;'>FieldZenPro 2-Step Workspace Save</div>
                    <h2 style='margin: 8px 0 12px; color: #0F172A;'>Save &amp; Verify {System.Net.WebUtility.HtmlEncode(companyLabel)}</h2>
                    <p style='color: #334155; font-size: 15px; line-height: 1.55;'>Hi {System.Net.WebUtility.HtmlEncode(greetingName)}, enter this 6-digit verification code in FieldZenPro to permanently save your workspace and jobs:</p>
                    <div style='font-family: monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; text-align: center; padding: 18px; margin: 20px 0; background: #EFF6FF; color: #1E3A8A; border: 1px solid #BFDBFE; border-radius: 12px;'>
                        {otp}
                    </div>
                    <p style='color: #64748B; font-size: 13px;'>This code expires in 15 minutes. No credit card is required.</p>
                </div>";

            try
            {
                await _emailService.SendEmailAsync(normalizedEmail, subject, htmlBody, true);
                return Ok(new { sent = true, message = $"6-digit verification code sent to {normalizedEmail}." });
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[INSTANT-OTP] Email delivery failed for {normalizedEmail}: {ex.Message}");
                return StatusCode(500, new { error = "Email delivery encountered an issue. Please check your email address or try again shortly." });
            }
        }

        /// <summary>
        /// Step 2 of Zero-Friction Save-on-Demand: verifies the 6-digit OTP, creates the isolated Tenant + Admin + TenantProfile,
        /// migrates any draft customers &amp; work orders created during their guest session, and logs them straight in!
        /// </summary>
        [HttpPost("instant-verify-claim")]
        [AllowAnonymous]
        public async Task<IActionResult> InstantVerifyAndClaim([FromBody] InstantVerifyClaimRequest req)
        {
            if (string.IsNullOrWhiteSpace(req.Email) || string.IsNullOrWhiteSpace(req.OtpCode))
                return BadRequest(new { error = "Email and 6-digit verification code are required." });

            var normalizedEmail = req.Email.Trim().ToLowerInvariant();
            var cacheKey = $"INSTANT_OTP_{normalizedEmail}";

            if (!_cache.TryGetValue(cacheKey, out string? expectedOtp) || expectedOtp != req.OtpCode.Trim())
            {
                return BadRequest(new { error = "Invalid or expired 6-digit verification code." });
            }

            // Email-only save: password is optional. Generate a strong internal password when none supplied.
            var effectivePassword = string.IsNullOrWhiteSpace(req.Password) || req.Password.Length < 6
                ? "Fzp!" + Guid.NewGuid().ToString("N").Substring(0, 10) + "9aA"
                : req.Password;

            var emailPrefix = normalizedEmail.Split('@')[0];
            var emailDomain = normalizedEmail.Contains('@') ? normalizedEmail.Split('@')[1] : "";
            var genericDomains = new[] { "gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", "aol.com", "live.com", "msn.com", "proton.me", "protonmail.com" };
            string Cap(string s) => string.IsNullOrEmpty(s) ? s : char.ToUpperInvariant(s[0]) + s.Substring(1);
            var derivedCompany = genericDomains.Contains(emailDomain)
                ? $"{Cap(emailPrefix.Split('.', '_', '-')[0])}'s Workspace"
                : $"{Cap(emailDomain.Split('.')[0])} Workspace";

            var companyName = string.IsNullOrWhiteSpace(req.CompanyName) || req.CompanyName.Trim() == "My Service Company" || req.CompanyName.Trim() == "Your Field Service Workspace"
                ? derivedCompany : req.CompanyName.Trim();
            var fullName = string.IsNullOrWhiteSpace(req.FullName) || req.FullName.Trim() == "Owner" ? Cap(emailPrefix) : req.FullName.Trim();

            try
            {
                await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);

                var existingUser = await _context.Users
                    .OrderByDescending(u => u.TenantId)
                    .FirstOrDefaultAsync(u => u.Email == normalizedEmail);
                bool isNewAccount = existingUser == null;

                if (isNewAccount)
                {
                    await _authService.RegisterAsync(new RegisterRequest
                    {
                        CompanyName = companyName,
                        FullName = fullName,
                        Email = normalizedEmail,
                        Password = effectivePassword,
                        Phone = req.Phone ?? string.Empty,
                        PhoneApp = "Web Instant Trial"
                    });
                }
                // Returning verified user: never touch their existing password; a JWT is issued below.

                // Notify founder so remaining details can be collected manually
                try
                {
                    await _emailService.SendEmailAsync("fieldzenpro@gmail.com",
                        $"[New Verified Lead] {normalizedEmail} verified the FieldZenPro instant trial",
                        $"<p><strong>{System.Net.WebUtility.HtmlEncode(normalizedEmail)}</strong> just verified via 6-digit code and saved a workspace ({System.Net.WebUtility.HtmlEncode(companyName)}).</p><p>Reach out personally to collect company name, phone and workflow details.</p>",
                        true);
                }
                catch (Exception notifyEx) { Console.WriteLine($"[INSTANT-OTP] founder notify failed: {notifyEx.Message}"); }

                if (isNewAccount)
                {
                    try
                    {
                        await _emailService.SendEmailAsync(normalizedEmail, "Your FieldZenPro workspace is saved",
                            $"<div style='font-family:Arial,sans-serif;max-width:520px'><h2>Your workspace is saved</h2><p>Sign in any time at <a href='https://fieldzenpro.com/login'>fieldzenpro.com/login</a>.</p><p><strong>Email:</strong> {System.Net.WebUtility.HtmlEncode(normalizedEmail)}<br/><strong>Temporary password:</strong> {System.Net.WebUtility.HtmlEncode(effectivePassword)}</p><p>You can change it any time with <em>Forgot password</em> on the sign-in page. We will reach out shortly to finish your company details.</p></div>",
                            true);
                    }
                    catch (Exception welcomeEx) { Console.WriteLine($"[INSTANT-OTP] welcome email failed: {welcomeEx.Message}"); }
                }

                // Locate user & tenant to persist TenantProfile + guest sandbox records
                var createdUser = await _context.Users
                    .OrderByDescending(u => u.TenantId)
                    .FirstOrDefaultAsync(u => u.Email == normalizedEmail);

                if (createdUser != null && createdUser.TenantId > 0)
                {
                    createdUser.EmailConfirmed = true;
                    await _userManager.UpdateAsync(createdUser);

                    var tenantId = createdUser.TenantId;
                    var trade = string.IsNullOrWhiteSpace(req.TradePreset) ? "general" : req.TradePreset;
                    var uiMode = string.IsNullOrWhiteSpace(req.UiMode) ? "simple" : req.UiMode;

                    var profile = await _context.TenantProfiles.FirstOrDefaultAsync(tp => tp.TenantId == tenantId);
                    if (profile == null)
                    {
                        profile = new TenantProfile { TenantId = tenantId };
                        _context.TenantProfiles.Add(profile);
                    }
                    if (isNewAccount || string.IsNullOrWhiteSpace(profile.CompanyName))
                    {
                        profile.CompanyName = companyName;
                        profile.ContactPerson = fullName;
                        profile.CompanyEmail = normalizedEmail;
                        profile.Phone = req.Phone ?? "";
                        profile.Address = req.Address ?? "";
                        profile.City = req.City ?? "";
                        profile.State = req.State ?? "";
                        profile.TradePreset = trade;
                        profile.UiMode = uiMode;
                        profile.CustomizationJson = SuperAdminController.BuildDefaultCustomizationJson(trade);
                    }
                    profile.MagicLinkToken = SuperAdminController.BuildMagicLinkUrl(profile);
                    profile.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();

                    // Only migrate demo/sandbox data into brand-new or still-empty workspaces (never pollute a live shop)
                    var migrateDrafts = isNewAccount
                        || (!await _context.Customers.IgnoreQueryFilters().AnyAsync(c => c.TenantId == tenantId)
                            && !await _context.WorkOrders.IgnoreQueryFilters().AnyAsync(w => w.TenantId == tenantId));

                    // Migrate guest sandbox customers & work orders into their permanent isolated TenantId
                    var customerIdMap = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
                    if (migrateDrafts && req.DraftCustomers != null)
                    {
                        foreach (var dc in req.DraftCustomers.Take(50))
                        {
                            if (string.IsNullOrWhiteSpace(dc.Name)) continue;
                            var cust = new Customer
                            {
                                TenantId = tenantId,
                                Name = dc.Name.Trim(),
                                CompanyName = dc.Name.Trim(),
                                Email = dc.Email ?? "",
                                Phone = dc.Phone ?? "",
                                Address = dc.Address ?? "",
                                IsActive = true,
                                UpdatedAt = DateTime.UtcNow
                            };
                            _context.Customers.Add(cust);
                            await _context.SaveChangesAsync();
                            customerIdMap[dc.Name.Trim()] = cust.Id;
                        }
                    }

                    if (migrateDrafts && req.DraftWorkOrders != null)
                    {
                        foreach (var dwo in req.DraftWorkOrders.Take(50))
                        {
                            if (string.IsNullOrWhiteSpace(dwo.Description)) continue;
                            var custName = string.IsNullOrWhiteSpace(dwo.CustomerName) ? "Walk-In Customer" : dwo.CustomerName.Trim();
                            if (!customerIdMap.TryGetValue(custName, out int custId))
                            {
                                var autoCust = new Customer
                                {
                                    TenantId = tenantId,
                                    Name = custName,
                                    CompanyName = custName,
                                    Phone = dwo.CustomerPhone ?? "",
                                    Address = dwo.CustomerAddress ?? "",
                                    IsActive = true,
                                    UpdatedAt = DateTime.UtcNow
                                };
                                _context.Customers.Add(autoCust);
                                await _context.SaveChangesAsync();
                                custId = autoCust.Id;
                                customerIdMap[custName] = custId;
                            }

                            if (!Enum.TryParse<WorkOrderStatus>(dwo.Status ?? "Created", true, out var parsedStatus))
                                parsedStatus = WorkOrderStatus.Created;

                            DateTime? sched = null;
                            if (!string.IsNullOrWhiteSpace(dwo.ScheduledDate) && DateTime.TryParse(dwo.ScheduledDate, out var dt))
                                sched = dt;

                            _context.WorkOrders.Add(new WorkOrder
                            {
                                TenantId = tenantId,
                                CustomerId = custId,
                                Description = dwo.Description.Length > 195 ? dwo.Description.Substring(0, 195) : dwo.Description,
                                Status = parsedStatus,
                                TechnicianId = (sched.HasValue || parsedStatus != WorkOrderStatus.Created) ? createdUser.Id : null,
                                ScheduledDate = sched,
                                IsPriority = dwo.IsPriority,
                                TechnicianNotes = dwo.TechnicianNotes,
                                CreatedAt = DateTime.UtcNow,
                                UpdatedAt = DateTime.UtcNow
                            });
                        }
                        await _context.SaveChangesAsync();
                    }
                }

                var authResp = createdUser != null
                    ? await _authService.GenerateAuthResponseForUserIdAsync(createdUser.Id)
                    : await _authService.LoginAsync(new LoginRequest { Email = normalizedEmail, Password = effectivePassword });
                _cache.Remove(cacheKey);
                return Ok(authResp);
            }
            catch (Exception ex)
            {
                return BadRequest(new { error = ex.InnerException?.Message ?? ex.Message });
            }
        }

        [HttpPost("login")]
        public async Task<IActionResult> Login([FromBody] LoginRequest request)
        {
            try
            {
                var result = await _authService.LoginAsync(request);
                return Ok(result);
            }
            catch (Exception ex)
            {
                return Unauthorized(new { error = ex.Message });
            }
        }

        [HttpPost("login-step-two")]
        public async Task<IActionResult> LoginStepTwo([FromBody] LoginStepTwoRequest request)
        {
            try
            {
                var result = await _authService.LoginStepTwoAsync(request.TempToken, request.TenantId);
                return Ok(result);
            }
            catch (Exception ex)
            {
                return Unauthorized(new { error = ex.Message });
            }
        }

        [HttpPost("create-user")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> CreateUser([FromBody] CreateUserRequest request)
        {
            try
            {
                var tenantIdClaim = User.Claims.FirstOrDefault(c => c.Type == "TenantId");
                if (tenantIdClaim == null)
                    return Unauthorized(new { error = "Security Token is missing Tenant ID." });

                var result = await _authService.CreateUserAsync(request, tenantIdClaim.Value);
                return Ok(new { message = result });
            }
            catch (Exception ex)
            {
                return BadRequest(new { error = ex.Message });
            }
        }

        [HttpPut("users/{id}")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> UpdateUser(string id, [FromBody] UpdateUserRequest request)
        {
            try
            {
                var tenantIdClaim = User.Claims.FirstOrDefault(c => c.Type == "TenantId");
                if (tenantIdClaim == null)
                    return Unauthorized(new { error = "Security Token is missing Tenant ID." });

                var result = await _authService.UpdateUserAsync(id, request, tenantIdClaim.Value);
                return Ok(new { message = result });
            }
            catch (Exception ex)
            {
                return BadRequest(new { error = ex.Message });
            }
        }

        [HttpDelete("users/{id}")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> DeleteUser(string id)
        {
            try
            {
                var tenantIdClaim = User.Claims.FirstOrDefault(c => c.Type == "TenantId");
                if (tenantIdClaim == null)
                    return Unauthorized(new { error = "Security Token is missing Tenant ID." });

                var result = await _authService.DeleteUserAsync(id, tenantIdClaim.Value);
                return Ok(new { message = result });
            }
            catch (Exception ex)
            {
                return BadRequest(new { error = ex.Message });
            }
        }

        [HttpGet("me")]
        [Authorize]
        public IActionResult GetCurrentUser()
        {
            return Ok(new
            {
                Message = "Authenticated",
                UserId = _currentUserService.UserId,
                TenantId = _currentUserService.TenantId,
                Roles = User.FindAll(System.Security.Claims.ClaimTypes.Role).Select(c => c.Value)
            });
        }

        [HttpGet("debug-token")]
        [Authorize]
        public IActionResult DebugToken()
        {
            return Ok(User.Claims.Select(c => new { Type = c.Type, Value = c.Value }));
        }

        [HttpGet("users")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> GetUsers()
        {
            var tenantIdClaim = User.Claims.FirstOrDefault(c => c.Type == "TenantId");
            if (tenantIdClaim == null || !int.TryParse(tenantIdClaim.Value, out int tenantId))
                return Unauthorized(new { error = "Security Token is missing a valid Tenant ID." });

            var users = await _authService.GetUsersByTenantAsync(tenantId);
            return Ok(users);
        }

        [HttpGet("roles")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> GetRoles()
        {
            var roles = await _authService.GetRolesAsync();
            return Ok(roles);
        }

        [HttpPost("forgot-password")]
        [AllowAnonymous]
        public async Task<IActionResult> ForgotPassword([FromBody] ForgotPasswordDto dto)
        {
            var token = await _authService.GeneratePasswordResetTokenAsync(dto.Email);
            if (!string.IsNullOrEmpty(token))
            {
                var encodedToken = System.Web.HttpUtility.UrlEncode(token);
                var resetLink = $"https://fieldzenpro.com/reset-password?email={System.Web.HttpUtility.UrlEncode(dto.Email)}&token={encodedToken}";

                var emailBody = $@"
                    <h2>Reset Your Password</h2>
                    <p>You requested a password reset. Click the button below to reset your password:</p>
                    <p><a href='{resetLink}' style='padding: 10px 20px; background-color: #1E3A8A; color: white; text-decoration: none; border-radius: 8px; display: inline-block;'>Reset Password</a></p>
                    <p>Or copy and paste this link into your browser:</p>
                    <p>{resetLink}</p>
                    <br/>
                    <p>If you didn't request this, please ignore this email.</p>
                ";

                try
                {
                    await _emailService.SendEmailAsync(dto.Email, "Password Reset Request", emailBody, true);
                }
                catch (Exception emailEx)
                {
                    Console.WriteLine($"[FORGOT-PASSWORD] Email send failed for {dto.Email}: {emailEx.Message}");
                }
            }

            return Ok(new { message = "If that email exists, a reset link has been sent to your inbox." });
        }

        [HttpPost("reset-password")]
        [AllowAnonymous]
        public async Task<IActionResult> ResetPassword([FromBody] ResetPasswordDto dto)
        {
            var success = await _authService.ResetPasswordAsync(dto);
            if (success)
            {
                return Ok(new { message = "Password has been successfully reset." });
            }

            return BadRequest(new { error = "Invalid token or email." });
        }
    }

    public class LoginStepTwoRequest
    {
        public string TempToken { get; set; } = string.Empty;
        public int TenantId { get; set; }
    }

    public class InstantSendOtpRequest
    {
        public string Email { get; set; } = string.Empty;
        public string? CompanyName { get; set; }
        public string? FullName { get; set; }
        public string? Phone { get; set; }
    }

    public class DraftGuestCustomerDto
    {
        public string Name { get; set; } = string.Empty;
        public string? Email { get; set; }
        public string? Phone { get; set; }
        public string? Address { get; set; }
    }

    public class DraftGuestWorkOrderDto
    {
        public string Description { get; set; } = string.Empty;
        public string? CustomerName { get; set; }
        public string? CustomerPhone { get; set; }
        public string? CustomerAddress { get; set; }
        public string? Status { get; set; }
        public string? ScheduledDate { get; set; }
        public bool IsPriority { get; set; }
        public string? TechnicianNotes { get; set; }
    }

    public class InstantVerifyClaimRequest
    {
        public string Email { get; set; } = string.Empty;
        public string OtpCode { get; set; } = string.Empty;
        public string Password { get; set; } = string.Empty;
        public string? CompanyName { get; set; }
        public string? FullName { get; set; }
        public string? Phone { get; set; }
        public string? Address { get; set; }
        public string? City { get; set; }
        public string? State { get; set; }
        public string? TradePreset { get; set; }
        public string? UiMode { get; set; }
        public List<DraftGuestCustomerDto>? DraftCustomers { get; set; }
        public List<DraftGuestWorkOrderDto>? DraftWorkOrders { get; set; }
    }
}
