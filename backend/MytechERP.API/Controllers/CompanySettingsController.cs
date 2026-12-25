using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities.System;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Threading.Tasks;

namespace MytechERP.API.Controllers
{
    public class UpdateCompanySettingsDto
    {
        public string? CompanyName { get; set; }
        public string? ContactPerson { get; set; }
        public string? Address { get; set; }
        public string? City { get; set; }
        public string? State { get; set; }
        public string? Zip { get; set; }
        public string? Phone { get; set; }
        public string? CompanyEmail { get; set; }
        public string? ChaseListEmail { get; set; }
        public decimal? TaxRate { get; set; }
        public string? SumUpPaymentUrl { get; set; }
        public decimal? NoShowLaborFee { get; set; }
        public decimal? NoShowTruckFee { get; set; }
        public string? TradePreset { get; set; }
        public string? UiMode { get; set; }
        public string? BrandColor { get; set; }
        public string? CustomizationJson { get; set; }
        public bool? SmsEnabled { get; set; }
        public string? TwilioAccountSid { get; set; }
        public string? TwilioAuthToken { get; set; }
        public string? TwilioFromNumber { get; set; }
        public string? GoogleReviewUrl { get; set; }
        public bool? AutoGoogleReviewOnComplete { get; set; }
        public string? GoogleReviewSmsTemplate { get; set; }
        public bool? AchEnabled { get; set; }
    }

    [Route("api/[controller]")]
    [ApiController]
    [Authorize]
    public class CompanySettingsController : ControllerBase
    {
        private readonly ApplicationDbContext _context;
        private readonly ICurrentUserService _currentUser;

        public CompanySettingsController(ApplicationDbContext context, ICurrentUserService currentUser)
        {
            _context = context;
            _currentUser = currentUser;
        }

        private async Task<TenantProfile> GetOrCreateIsolatedProfileAsync(int tenantId)
        {
            await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(_context);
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

        /// <summary>
        /// GET current tenant's isolated company settings and workflow customization.
        /// Accessible to all authenticated roles in the tenant so Technicians also load UiMode, Labels &amp; CustomFields.
        /// </summary>
        [HttpGet]
        public async Task<IActionResult> Get()
        {
            var tenantId = _currentUser.TenantId ?? 0;
            var profile = await GetOrCreateIsolatedProfileAsync(tenantId);
            return Ok(profile);
        }

        /// <summary>
        /// Update current tenant's company settings and workflow customization (isolated to this company only).
        /// </summary>
        [Authorize(Roles = Roles.Admin + "," + Roles.SuperAdmin + "," + Roles.Manager)]
        [HttpPut]
        public async Task<IActionResult> Update([FromBody] UpdateCompanySettingsDto dto)
        {
            var tenantId = _currentUser.TenantId ?? 0;
            var profile = await GetOrCreateIsolatedProfileAsync(tenantId);

            if (dto.CompanyName != null)
            {
                profile.CompanyName = dto.CompanyName;
                if (tenantId > 0)
                {
                    var tenant = await _context.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId);
                    if (tenant != null) tenant.CompanyName = dto.CompanyName;
                }
            }
            if (dto.ContactPerson != null) profile.ContactPerson = dto.ContactPerson;
            if (dto.Address != null) profile.Address = dto.Address;
            if (dto.City != null) profile.City = dto.City;
            if (dto.State != null) profile.State = dto.State;
            if (dto.Zip != null) profile.Zip = dto.Zip;
            if (dto.Phone != null) profile.Phone = dto.Phone;
            if (dto.CompanyEmail != null) profile.CompanyEmail = dto.CompanyEmail;
            if (dto.ChaseListEmail != null) profile.ChaseListEmail = dto.ChaseListEmail;
            if (dto.TaxRate.HasValue)
            {
                profile.TaxRate = dto.TaxRate.Value > 1m ? dto.TaxRate.Value / 100m : dto.TaxRate.Value;
            }
            if (dto.SumUpPaymentUrl != null) profile.SumUpPaymentUrl = dto.SumUpPaymentUrl;
            if (dto.NoShowLaborFee.HasValue) profile.NoShowLaborFee = dto.NoShowLaborFee.Value;
            if (dto.NoShowTruckFee.HasValue) profile.NoShowTruckFee = dto.NoShowTruckFee.Value;
            if (dto.TradePreset != null) profile.TradePreset = dto.TradePreset;
            if (dto.UiMode != null) profile.UiMode = dto.UiMode;
            if (dto.BrandColor != null) profile.BrandColor = dto.BrandColor;
            if (dto.CustomizationJson != null) profile.CustomizationJson = dto.CustomizationJson;
            if (dto.SmsEnabled.HasValue) profile.SmsEnabled = dto.SmsEnabled.Value;
            if (dto.TwilioAccountSid != null) profile.TwilioAccountSid = dto.TwilioAccountSid.Trim();
            if (dto.TwilioAuthToken != null) profile.TwilioAuthToken = dto.TwilioAuthToken.Trim();
            if (dto.TwilioFromNumber != null) profile.TwilioFromNumber = dto.TwilioFromNumber.Trim();
            if (dto.GoogleReviewUrl != null) profile.GoogleReviewUrl = dto.GoogleReviewUrl.Trim();
            if (dto.AutoGoogleReviewOnComplete.HasValue) profile.AutoGoogleReviewOnComplete = dto.AutoGoogleReviewOnComplete.Value;
            if (dto.GoogleReviewSmsTemplate != null) profile.GoogleReviewSmsTemplate = dto.GoogleReviewSmsTemplate;
            if (dto.AchEnabled.HasValue) profile.AchEnabled = dto.AchEnabled.Value;

            profile.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            return Ok(profile);
        }

        [Authorize(Roles = Roles.Admin + "," + Roles.SuperAdmin)]
        [HttpPut("customization")]
        public async Task<IActionResult> UpdateCustomization([FromBody] UpdateCompanySettingsDto dto)
        {
            return await Update(dto);
        }
    }
}
