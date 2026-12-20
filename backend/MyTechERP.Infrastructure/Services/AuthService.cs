using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using MytechERP.Application.DTOs;
using MytechERP.Application.DTOs.CRM;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;
using Microsoft.EntityFrameworkCore;
using System;
using System.Collections.Generic;
using System.IdentityModel.Tokens.Jwt;
using System.Linq;
using System.Security.Claims;
using System.Text;
using System.Threading.Tasks;

namespace MyTechERP.Infrastructure.Services
{
    public class AuthService : IAuthService
    {
        private readonly UserManager<AppUser> _userManager;
        private readonly RoleManager<IdentityRole> _roleManager; 
        private readonly ApplicationDbContext _context;
        private readonly IConfiguration _configuration;
        private readonly ISubscriptionService _subscriptionService;
        private readonly IEmailService _emailService;

        public AuthService(
             UserManager<AppUser> userManager,
             RoleManager<IdentityRole> roleManager,
             ApplicationDbContext context,
             IConfiguration configuration,
             ISubscriptionService subscriptionService,
             IEmailService emailService)
        {
            _userManager = userManager;
            _roleManager = roleManager;
            _context = context;
            _configuration = configuration;
            _subscriptionService = subscriptionService;
            _emailService = emailService;
        }

       
        public async Task<string> RegisterAsync(RegisterRequest request)
        {
            var newTenant = new Tenant
            {
                CompanyName = request.CompanyName,
                SubscriptionPlan = "Trial",
                CreatedAt = DateTime.UtcNow,
                TrialStartedAt = DateTime.UtcNow,
                SubscriptionExpiresAt = DateTime.UtcNow.AddDays(14),
                IsActive = true
            };
            _context.Tenants.Add(newTenant);
            await _context.SaveChangesAsync();
            await _context.Entry(newTenant).ReloadAsync();

            if (newTenant.Id == 0) throw new Exception("DB failed to generate ID");

            var user = new AppUser
            {
                UserName = $"{request.Email}_{newTenant.Id}",
                Email = request.Email,
                FullName = request.FullName,
                PhoneNumber = request.Phone,
                TenantId = newTenant.Id, 
                IsActive = true
            };

            var result = await _userManager.CreateAsync(user, request.Password);

            if (result.Succeeded)
            {

                await EnsureRolesExist();
                await _userManager.AddToRoleAsync(user, "Admin");

                // Send notification email to admin
                try 
                {
                    string subject = $"New Trial Signup: {request.CompanyName}";
                    string body = $"<h2>New Trial Signup</h2>" +
                                  $"<p><strong>Name:</strong> {request.FullName}</p>" +
                                  $"<p><strong>Email:</strong> {request.Email}</p>" +
                                  $"<p><strong>Company:</strong> {request.CompanyName}</p>" +
                                  $"<p><strong>Phone:</strong> {request.Phone} ({request.PhoneApp})</p>" +
                                  $"<p><strong>Time:</strong> {DateTime.UtcNow:yyyy-MM-dd HH:mm:ss} UTC</p>";
                                  
                    await _emailService.SendEmailAsync("fieldzenpro@gmail.com", subject, body, true);
                }
                catch (Exception ex)
                {
                    // Log error but don't fail registration
                    Console.WriteLine($"[AUTH ERROR] Failed to send signup notification email: {ex.Message}");
                }

                return "Company registered successfully! You are the Admin.";
            }
            else
            {
                var errors = string.Join(",", result.Errors.Select(e => e.Description));
                throw new Exception(errors);
            }
        }

       
        public async Task<string> CreateUserAsync(CreateUserRequest request, string currentAdminTenantId)
        {
            int tenantId = int.Parse(currentAdminTenantId);

            // ── Step 1: Enforce MaxUsers limit ────────────────────────────────────────
            // Count existing users for this tenant.
            var currentUserCount = await _userManager.Users
                .CountAsync(u => u.TenantId == tenantId);

            // Resolve the plan's MaxUsers. Default to 5 (trial limit) when no paid subscription exists.
            int maxUsers = 5;
            var tenantSubscription = await _context.TenantSubscriptions
                .AsNoTracking()
                .Include(s => s.Plan)
                .FirstOrDefaultAsync(s => s.TenantId == tenantId
                    && s.SubscriptionStatus == MytechERP.domain.Enums.SubscriptionStatus.Active);

            if (tenantSubscription?.Plan != null)
            {
                maxUsers = tenantSubscription.Plan.MaxUsers;
            }

            if (currentUserCount >= maxUsers)
            {
                throw new Exception(
                    $"User limit reached for your current plan ({maxUsers} users allowed). " +
                    "Please upgrade your subscription to add more users.");
            }

            // ── Step 2: Customer account validation ───────────────────────────────────
            // If creating a Customer account, verify there is a matching Customer record in CRM
            if (request.Role == "Customer")
            {
                var customerRecord = await _context.Customers
                    .FirstOrDefaultAsync(c => c.Email.ToLower() == request.Email.ToLower() && c.TenantId == tenantId);

                if (customerRecord == null)
                    throw new Exception(
                        $"No CRM customer found with email '{request.Email}'. " +
                        "Please add the customer in the Customers module first, then create their portal account.");
            }

            var newUser = new AppUser
            {
                UserName = $"{request.Email}_{tenantId}",
                Email = request.Email,
                FullName = request.FullName,
                TenantId = tenantId,
                IsActive = true
            };

            var result = await _userManager.CreateAsync(newUser, request.Password);

            if (!result.Succeeded)
            {
                throw new Exception(string.Join(",", result.Errors.Select(e => e.Description)));
            }

            await EnsureRolesExist();
            var requestedRole = string.IsNullOrWhiteSpace(request.Role) ? "Technician" : request.Role.Trim();
            string roleToAssign = (await _roleManager.RoleExistsAsync(requestedRole)) ? requestedRole : "Technician";
            await _userManager.AddToRoleAsync(newUser, roleToAssign);

            // Technicians automatically get PhotoUpload access so they can upload photos from their phone
            if (roleToAssign == "Technician")
            {
                await _userManager.AddToRoleAsync(newUser, "PhotoUpload");
            }

            return $"User created successfully as {roleToAssign}";
        }


        
        public async Task<AuthResponse> LoginAsync(LoginRequest request)
        {
            var allUsersWithEmail = await _context.Users
                .Where(u => u.Email == request.Email)
                .ToListAsync();

            if (allUsersWithEmail.Count == 0)
            {
                Console.WriteLine($"[AUTH DEBUG] No user found for email: {request.Email}");
                throw new Exception("Invalid Credentials");
            }

            // Check password ONCE against the first account (all tenant accounts share the same password)
            bool isPasswordValid = await _userManager.CheckPasswordAsync(allUsersWithEmail.First(), request.Password);

            if (!isPasswordValid)
            {
                Console.WriteLine($"[AUTH DEBUG] Incorrect password for email: {request.Email}");
                throw new Exception("Invalid Credentials");
            }

            // Password is valid — all tenant accounts for this email are now authorized
            var validUsers = allUsersWithEmail;

            if (validUsers.Count > 1)
            {
                // Multi-tenant case -> Step 1 returns requires selection
                var authClaims = new List<Claim> { new Claim(ClaimTypes.Email, request.Email) };
                var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_configuration["JwtSettings:Key"]));
                var tokenDescriptor = new SecurityTokenDescriptor
                {
                    Subject = new ClaimsIdentity(authClaims),
                    Expires = DateTime.UtcNow.AddMinutes(15), 
                    SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256Signature),
                    Issuer = _configuration["JwtSettings:Issuer"],
                    Audience = _configuration["JwtSettings:Audience"]
                };
                var tokenHandler = new JwtSecurityTokenHandler();
                var token = tokenHandler.CreateToken(tokenDescriptor);

                var tenantIds = validUsers.Select(u => u.TenantId).ToList();
                var tenantsDict = await _context.Tenants.Where(t => tenantIds.Contains(t.Id)).ToDictionaryAsync(t => t.Id, t => t.CompanyName);

                return new AuthResponse
                {
                    RequiresTenantSelection = true,
                    TempToken = tokenHandler.WriteToken(token),
                    Tenants = validUsers.Select(u => new TenantInfo
                    {
                        TenantId = u.TenantId,
                        CompanyName = tenantsDict.ContainsKey(u.TenantId) ? tenantsDict[u.TenantId] : "Unknown Workspace",
                        UserId = u.Id
                    }).ToList()
                };
            }

            // Exactly 1 user matches -> Generate token straight away
            return await GenerateAuthResponse(validUsers.First());
        }

        public async Task<AuthResponse> LoginStepTwoAsync(string tempToken, int tenantId)
        {
            var tokenHandler = new JwtSecurityTokenHandler();
            var key = Encoding.UTF8.GetBytes(_configuration["JwtSettings:Key"]);
            
            try
            {
                tokenHandler.ValidateToken(tempToken, new TokenValidationParameters
                {
                    ValidateIssuerSigningKey = true,
                    IssuerSigningKey = new SymmetricSecurityKey(key),
                    ValidateIssuer = true,
                    ValidIssuer = _configuration["JwtSettings:Issuer"],
                    ValidateAudience = true,
                    ValidAudience = _configuration["JwtSettings:Audience"],
                    ValidateLifetime = true,
                    ClockSkew = TimeSpan.Zero
                }, out SecurityToken validatedToken);

                var jwtToken = (JwtSecurityToken)validatedToken;
                var emailClaim = jwtToken.Claims.FirstOrDefault(x => x.Type == ClaimTypes.Email || x.Type == "email");
                if (emailClaim == null) throw new Exception("Token does not contain an email claim.");
                var email = emailClaim.Value;

                var user = await _context.Users.FirstOrDefaultAsync(u => u.Email == email && u.TenantId == tenantId);
                if (user == null) throw new Exception($"Invalid tenant selection. User not found for email {email} in tenant {tenantId}.");

                return await GenerateAuthResponse(user);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[AUTH DEBUG] Token validation failed: {ex.GetType().Name} - {ex.Message}");
                Console.WriteLine(ex.StackTrace);
                throw new Exception($"Temporary token validation failed: {ex.Message}");
            }
        }

        public async Task<AuthResponse> GenerateAuthResponseForUserIdAsync(string userId)
        {
            var user = await _context.Users.FirstOrDefaultAsync(u => u.Id == userId);
            if (user == null) throw new Exception("User not found.");
            return await GenerateAuthResponse(user);
        }

        private async Task<AuthResponse> GenerateAuthResponse(AppUser user)
        {
            var authClaims = new List<Claim>
            {
                new Claim(ClaimTypes.NameIdentifier, user.Id ?? ""),
                new Claim(ClaimTypes.Email, user.Email ?? ""),
                new Claim("TenantId", user.TenantId.ToString()),
                new Claim("FullName", user.FullName ?? "")
            };

            var userRoles = await _userManager.GetRolesAsync(user);
            foreach (var role in userRoles)
            {
                authClaims.Add(new Claim(ClaimTypes.Role, role));
            }

            var durationMinutes = double.TryParse(_configuration["JwtSettings:DurationInMinutes"], out var parsedDuration) && parsedDuration > 0
                ? parsedDuration
                : 480;
            var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_configuration["JwtSettings:Key"]));
            var tokenDescriptor = new SecurityTokenDescriptor
            {
                Subject = new ClaimsIdentity(authClaims),
                Expires = DateTime.UtcNow.AddMinutes(durationMinutes),
                SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256Signature),
                Issuer = _configuration["JwtSettings:Issuer"],
                Audience = _configuration["JwtSettings:Audience"]
            };

            var tokenHandler = new JwtSecurityTokenHandler();
            var token = tokenHandler.CreateToken(tokenDescriptor);

            int planFeaturesVal = 0;
            if (user.TenantId > 0)
            {
                var planFeatures = await _subscriptionService.GetPlanFeaturesAsync(user.TenantId);
                planFeaturesVal = (int)planFeatures;
            }

            return new AuthResponse
            {
                Token = tokenHandler.WriteToken(token),
                Email = user.Email,
                FullName = user.FullName,
                Roles = userRoles.ToList(),
                PlanFeatures = planFeaturesVal
            };
        }

        public async Task<string> GeneratePasswordResetTokenAsync(string email)
        {
            var user = await _context.Users.FirstOrDefaultAsync(u => u.Email == email);
            if (user == null) return string.Empty;
            return await _userManager.GeneratePasswordResetTokenAsync(user);
        }

        public async Task<bool> ResetPasswordAsync(ResetPasswordDto dto)
        {
            // Reset for ALL accounts sharing this email (multi-tenant)
            var users = await _context.Users.Where(u => u.Email == dto.Email).ToListAsync();
            if(!users.Any()) return false;
            
            bool anySuccess = false;
            foreach(var user in users)
            {
                var result = await _userManager.ResetPasswordAsync(user, dto.Token, dto.NewPassword);
                if(result.Succeeded) anySuccess = true;
            }
            return anySuccess;
        }
        
        private async Task EnsureRolesExist()
        {
            string[] roleNames = { "SuperAdmin", "Admin", "Manager", "Engineer", "Technician", "Customer", "PhotoUpload" };

            foreach (var roleName in roleNames)
            {
                if (!await _roleManager.RoleExistsAsync(roleName))
                {
                    await _roleManager.CreateAsync(new IdentityRole(roleName));
                }
            }
        }

        public async Task<IEnumerable<object>> GetUsersByTenantAsync(int tenantId)
        {
            var users = await _userManager.Users
                .Where(u => u.TenantId == tenantId)
                .ToListAsync();

            var result = new List<object>();
            foreach (var user in users)
            {
                var roles = await _userManager.GetRolesAsync(user);
                result.Add(new
                {
                    user.Id,
                    user.FullName,
                    user.Email,
                    Roles = roles,
                    user.IsActive
                });
            }

            return result;
        }

        public async Task<IEnumerable<string>> GetRolesAsync()
        {
            await EnsureRolesExist();
            var roles = await _roleManager.Roles.Select(r => r.Name).ToListAsync();
            return roles;
        }

        public async Task<string> UpdateUserAsync(string userId, UpdateUserRequest request, string currentAdminTenantId)
        {
            int tenantId = int.Parse(currentAdminTenantId);
            var user = await _userManager.FindByIdAsync(userId);
            if (user == null || user.TenantId != tenantId)
                throw new Exception("User not found.");

            user.FullName = request.FullName;
            user.Email = request.Email;
            user.UserName = request.Email;

            var updateResult = await _userManager.UpdateAsync(user);
            if (!updateResult.Succeeded)
            {
                var errors = string.Join(",", updateResult.Errors.Select(e => e.Description));
                throw new Exception(errors);
            }

            var currentRoles = await _userManager.GetRolesAsync(user);
            if (currentRoles.FirstOrDefault() != request.Role)
            {
                await _userManager.RemoveFromRolesAsync(user, currentRoles);
                await _userManager.AddToRoleAsync(user, request.Role);
            }

            return "User updated successfully.";
        }

        public async Task<string> DeleteUserAsync(string userId, string currentAdminTenantId)
        {
            int tenantId = int.Parse(currentAdminTenantId);
            var user = await _userManager.FindByIdAsync(userId);
            if (user == null || user.TenantId != tenantId)
                throw new Exception("User not found.");

            // Check if the user is the only admin
            var roles = await _userManager.GetRolesAsync(user);
            if (roles.Contains(Roles.Admin))
            {
                var adminUsers = await _userManager.GetUsersInRoleAsync(Roles.Admin);
                if (adminUsers.Count(u => u.TenantId == tenantId) <= 1)
                {
                    throw new Exception("Cannot delete the only admin in the organization.");
                }
            }

            // Unassign this technician from any work orders before deleting
            // (prevents FK constraint violation due to WorkOrder.TechnicianId -> AppUser)
            var assignedWorkOrders = await _context.WorkOrders
                .IgnoreQueryFilters()
                .Where(wo => wo.TechnicianId == userId)
                .ToListAsync();
            foreach (var wo in assignedWorkOrders)
            {
                wo.TechnicianId = null;
            }
            if (assignedWorkOrders.Any())
            {
                await _context.SaveChangesAsync();
            }

            var deleteResult = await _userManager.DeleteAsync(user);
            if (!deleteResult.Succeeded)
            {
                var errors = string.Join(",", deleteResult.Errors.Select(e => e.Description));
                throw new Exception(errors);
            }

            return "User deleted successfully.";
        }
    }
}