
using Azure.Core;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.VisualBasic;
using MytechERP.Application.DTOs.CRM;
using MytechERP.domain.Constants;
using MytechERP.domain.Entities.CRM;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;

namespace MytechERP.API.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    [Authorize]
    public class CustomersController : ControllerBase
    {
        private readonly ApplicationDbContext _context;
        public CustomersController(ApplicationDbContext context)
        { _context = context; }
        private static string CleanCustomerName(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
            var cleaned = raw.Trim('\uFEFF', '\uFFFD', ' ', '\t');
            while (cleaned.StartsWith("? ")) cleaned = cleaned.Substring(2).Trim();
            return cleaned;
        }

        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician)]
        [HttpGet]
        public async Task<ActionResult<List<CustomerDto>>> GetAll()
        {
            var rawCustomers = await _context.Customers.OrderByDescending(x => x.Id).Select(x => new CustomerDto
            {
                Id = x.Id,
                Name = x.Name,
                Email = x.Email,
                Phone = x.Phone,
                Address = x.Address,
                IsActive = x.IsActive
            }).ToListAsync();
            foreach (var c in rawCustomers)
            {
                c.Name = CleanCustomerName(c.Name);
            }
            return Ok(rawCustomers);
        }
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer)]
        [HttpPost]
        public async Task<ActionResult> Create(CreateCustomerDto request)
        {
            var customer = new Customer
            {
                Name = CleanCustomerName(request.Name),
                Email = request.Email,
                Phone = request.Phone,
                Address = request.Address,
                TaxNumber = request.TaxNumber
            };
            _context.Customers.Add(customer);
            await _context.SaveChangesAsync();
            return Ok(new { Message = "Customer Created Successfuly", Id = customer.Id });
        }
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician)]
        [HttpGet("{id}")]
        public async Task<ActionResult<CustomerDto>> GetById(int id)
        {
            var customer = await _context.Customers.FindAsync(id);
            if (customer == null) { return NotFound(); }
            var dto = new Customer
            {
                Id = customer.Id,
                Name = CleanCustomerName(customer.Name),
                Email = customer.Email,
                Phone = customer.Phone,
                Address = customer.Address
            };
            return Ok(dto);

        }
        [HttpPut("{id}")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer)]
        public async Task<IActionResult> Update(int id, CreateCustomerDto request)
        {
            var customer = await _context.Customers.FindAsync(id);
            if (customer == null) { return NotFound(); };
            customer.Name = CleanCustomerName(request.Name);
            customer.Email = request.Email;
            customer.Phone = request.Phone;
            customer.Address = request.Address;
            customer.TaxNumber = request.TaxNumber;
            await _context.SaveChangesAsync();
            return Ok(new { Message = "Customer updated Successfuly" });
        }
        [HttpDelete("{id}")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer)]
        public async Task<ActionResult> Delete(int id)
        {
            Console.WriteLine($"[DEBUG] Attempting to delete Customer ID: {id}");
            try 
            {
                var customer = await _context.Customers.FindAsync(id);
                if (customer == null) { return NotFound(); }
                    _context.Customers.Remove(customer);
                    await _context.SaveChangesAsync();
                    return Ok(new { Message = "Customer deleted successfuly" });
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[ERROR] Failed to delete customer {id}. Exception Type: {ex.GetType().Name}. Message: {ex.Message}");
                if (ex.InnerException != null)
                {
                    Console.WriteLine($"[ERROR] Inner Exception: {ex.InnerException.Message}");
                }
                Console.WriteLine($"[ERROR] Stack Trace: {ex.StackTrace}");

                // Check if the error is related to foreign key constraints
                var isConstraintError = ex.InnerException?.Message.Contains("REFERENCE constraint") == true || 
                                        ex.Message.Contains("REFERENCE constraint") ||
                                        ex.InnerException?.Message.Contains("foreign key") == true ||
                                        ex.Message.Contains("foreign key");
                
                if (isConstraintError || ex is DbUpdateException)
                {
                    return BadRequest(new { Error = "Cannot delete this customer because they have linked records (e.g. sites, invoices, quotes). Please delete or reassign those associated records first." });
                }

                // If it's a completely different error, return it so the frontend can display it, avoiding the fallback
                return StatusCode(500, new { Error = "Server Error: " + (ex.InnerException?.Message ?? ex.Message) });
            }
        }

        // ── Deactivate / Activate ──────────────────────────────────────────────
        [HttpPatch("{id}/deactivate")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer)]
        public async Task<IActionResult> Deactivate(int id)
        {
            var customer = await _context.Customers.FindAsync(id);
            if (customer == null) return NotFound();
            customer.IsActive = false;
            customer.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            return Ok(new { Message = "Customer deactivated. Their history is preserved." });
        }

        [HttpPatch("{id}/activate")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer)]
        public async Task<IActionResult> Activate(int id)
        {
            var customer = await _context.Customers.FindAsync(id);
            if (customer == null) return NotFound();
            customer.IsActive = true;
            customer.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            return Ok(new { Message = "Customer reactivated." });
        }


    }
}
