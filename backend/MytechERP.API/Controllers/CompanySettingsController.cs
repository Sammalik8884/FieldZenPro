using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MytechERP.domain.Roles;
using MytechERP.domain.Entities.System;
using MytechERP.Infrastructure.Persistance;

namespace MytechERP.API.Controllers
{
    public class UpdateCompanySettingsDto
    {
        public string? CompanyName { get; set; }
        public string? Address { get; set; }
        public string? City { get; set; }
        public string? State { get; set; }
        public string? Zip { get; set; }
        public string? Phone { get; set; }
        public string? CompanyEmail { get; set; }
        /// <summary>WHERE the Chase List email is sent TO — Mark's phone/personal email.</summary>
        public string? ChaseListEmail { get; set; }
        public decimal? TaxRate { get; set; }
        public string? SumUpPaymentUrl { get; set; }
        public decimal? NoShowLaborFee { get; set; }
        public decimal? NoShowTruckFee { get; set; }
    }

    [Route("api/[controller]")]
    [ApiController]
    [Authorize]
    public class CompanySettingsController : ControllerBase
    {
        private readonly ApplicationDbContext _context;

        public CompanySettingsController(ApplicationDbContext context)
        {
            _context = context;
        }

        /// <summary>GET current company settings (single row, always exists).</summary>
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager)]
        [HttpGet]
        public async Task<IActionResult> Get()
        {
            var settings = await _context.CompanySettings.FirstOrDefaultAsync();
            if (settings == null)
            {
                // Safety: seed the row if somehow missing
                settings = new CompanySettings { Id = 1 };
                _context.CompanySettings.Add(settings);
                await _context.SaveChangesAsync();
            }
            return Ok(settings);
        }

        /// <summary>Update company settings (Admin only).</summary>
        [Authorize(Roles = Roles.Admin)]
        [HttpPut]
        public async Task<IActionResult> Update([FromBody] UpdateCompanySettingsDto dto)
        {
            var settings = await _context.CompanySettings.FirstOrDefaultAsync();
            if (settings == null)
            {
                settings = new CompanySettings { Id = 1 };
                _context.CompanySettings.Add(settings);
            }

            if (dto.CompanyName != null) settings.CompanyName = dto.CompanyName;
            if (dto.Address != null) settings.Address = dto.Address;
            if (dto.City != null) settings.City = dto.City;
            if (dto.State != null) settings.State = dto.State;
            if (dto.Zip != null) settings.Zip = dto.Zip;
            if (dto.Phone != null) settings.Phone = dto.Phone;
            if (dto.CompanyEmail != null) settings.CompanyEmail = dto.CompanyEmail;
            if (dto.ChaseListEmail != null) settings.ChaseListEmail = dto.ChaseListEmail;
            if (dto.TaxRate.HasValue) settings.TaxRate = dto.TaxRate.Value;
            if (dto.SumUpPaymentUrl != null) settings.SumUpPaymentUrl = dto.SumUpPaymentUrl;
            if (dto.NoShowLaborFee.HasValue) settings.NoShowLaborFee = dto.NoShowLaborFee.Value;
            if (dto.NoShowTruckFee.HasValue) settings.NoShowTruckFee = dto.NoShowTruckFee.Value;
            settings.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();
            return Ok(settings);
        }
    }
}
