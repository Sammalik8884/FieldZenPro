
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MytechERP.Application.DTOs.CRM;
using MytechERP.domain.Constants;
using MytechERP.domain.Entities.CRM;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;
using OfficeOpenXml;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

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

        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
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
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.SuperAdmin)]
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
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.Technician + "," + Roles.SuperAdmin)]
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
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.SuperAdmin)]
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
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.SuperAdmin)]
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
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> Activate(int id)
        {
            var customer = await _context.Customers.FindAsync(id);
            if (customer == null) return NotFound();
            customer.IsActive = true;
            customer.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            return Ok(new { Message = "Customer reactivated." });
        }

        [HttpPost("import")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.SuperAdmin)]
        public async Task<IActionResult> ImportCustomers([FromForm] IFormFile file)
        {
            if (file == null || file.Length == 0)
                return BadRequest(new { Error = "Please choose a CSV or Excel file to import." });

            var parsedRows = new List<(string Name, string Email, string Phone, string Address, string TaxNumber)>();
            var ext = Path.GetExtension(file.FileName ?? string.Empty).ToLowerInvariant();

            if (ext == ".xlsx" || ext == ".xls")
            {
                ExcelPackage.License.SetNonCommercialPersonal("MyTechERP");
                using var stream = file.OpenReadStream();
                using var package = new ExcelPackage(stream);
                var ws = package.Workbook.Worksheets.FirstOrDefault(w => w.Dimension != null);
                if (ws != null)
                {
                    var headers = new List<string>();
                    for (int c = 1; c <= ws.Dimension.End.Column; c++)
                    {
                        headers.Add(CleanCustomerName(ws.Cells[1, c].Text));
                    }
                    int FindHeader(params string[] cands)
                    {
                        foreach (var cand in cands)
                        {
                            int exact = headers.FindIndex(h => h.Equals(cand, StringComparison.OrdinalIgnoreCase));
                            if (exact >= 0) return exact + 1;
                        }
                        foreach (var cand in cands)
                        {
                            int part = headers.FindIndex(h => h.Contains(cand, StringComparison.OrdinalIgnoreCase));
                            if (part >= 0) return part + 1;
                        }
                        return -1;
                    }

                    int cName = FindHeader("Customer Name", "Name", "Company", "Client");
                    int cEmail = FindHeader("Email", "E-mail");
                    int cPhone = FindHeader("Phone", "Mobile", "Tel");
                    int cStreet = FindHeader("Street Address", "Address", "Street");
                    int cCity = FindHeader("City");
                    int cState = FindHeader("State", "Province");
                    int cTax = FindHeader("Tax Number", "Tax ID", "Tax");

                    for (int r = 2; r <= ws.Dimension.End.Row; r++)
                    {
                        string Cell(int col) => col > 0 ? CleanCustomerName(ws.Cells[r, col].Text) : string.Empty;
                        string name = Cell(cName > 0 ? cName : 1);
                        if (string.IsNullOrWhiteSpace(name)) continue;
                        string street = Cell(cStreet);
                        string city = Cell(cCity);
                        string state = Cell(cState);
                        string fullAddr = string.Join(", ", new[] { street, city, state }.Where(s => !string.IsNullOrWhiteSpace(s)));
                        parsedRows.Add((name, Cell(cEmail), Cell(cPhone), fullAddr, Cell(cTax)));
                    }
                }
            }
            else
            {
                using var reader = new StreamReader(file.OpenReadStream(), Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
                var headerLine = await reader.ReadLineAsync();
                if (!string.IsNullOrWhiteSpace(headerLine))
                {
                    var headers = ParseCsvRow(headerLine).Select(CleanCustomerName).ToList();
                    int FindHeader(params string[] cands)
                    {
                        foreach (var cand in cands)
                        {
                            int exact = headers.FindIndex(h => h.Equals(cand, StringComparison.OrdinalIgnoreCase));
                            if (exact >= 0) return exact;
                        }
                        foreach (var cand in cands)
                        {
                            int part = headers.FindIndex(h => h.Contains(cand, StringComparison.OrdinalIgnoreCase));
                            if (part >= 0) return part;
                        }
                        return -1;
                    }

                    int cName = FindHeader("Customer Name", "Name", "Company", "Client");
                    int cEmail = FindHeader("Email", "E-mail");
                    int cPhone = FindHeader("Phone", "Mobile", "Tel");
                    int cStreet = FindHeader("Street Address", "Address", "Street");
                    int cCity = FindHeader("City");
                    int cState = FindHeader("State", "Province");
                    int cTax = FindHeader("Tax Number", "Tax ID", "Tax");

                    while (!reader.EndOfStream)
                    {
                        var line = await reader.ReadLineAsync();
                        if (string.IsNullOrWhiteSpace(line)) continue;
                        var cols = ParseCsvRow(line);
                        string Cell(int col) => col >= 0 && col < cols.Count ? CleanCustomerName(cols[col]) : string.Empty;
                        string name = Cell(cName >= 0 ? cName : 0);
                        if (string.IsNullOrWhiteSpace(name)) continue;
                        string street = Cell(cStreet);
                        string city = Cell(cCity);
                        string state = Cell(cState);
                        string fullAddr = string.Join(", ", new[] { street, city, state }.Where(s => !string.IsNullOrWhiteSpace(s)));
                        parsedRows.Add((name, Cell(cEmail), Cell(cPhone), fullAddr, Cell(cTax)));
                    }
                }
            }

            var existing = await _context.Customers.ToListAsync();
            static string DigitsOnly(string? p) => string.IsNullOrWhiteSpace(p) ? string.Empty : Regex.Replace(p, @"\D", "");

            int imported = 0, updated = 0, skipped = 0;
            foreach (var row in parsedRows)
            {
                var rowDigits = DigitsOnly(row.Phone);
                var match = existing.FirstOrDefault(c =>
                    (!string.IsNullOrWhiteSpace(row.Email) && !string.IsNullOrWhiteSpace(c.Email) && c.Email.Equals(row.Email, StringComparison.OrdinalIgnoreCase)) ||
                    (rowDigits.Length >= 7 && DigitsOnly(c.Phone) == rowDigits) ||
                    CleanCustomerName(c.Name).Equals(row.Name, StringComparison.OrdinalIgnoreCase));

                if (match != null)
                {
                    bool changed = false;
                    if (!string.IsNullOrWhiteSpace(row.Email) && string.IsNullOrWhiteSpace(match.Email)) { match.Email = row.Email; changed = true; }
                    if (!string.IsNullOrWhiteSpace(row.Phone) && string.IsNullOrWhiteSpace(match.Phone)) { match.Phone = row.Phone; changed = true; }
                    if (!string.IsNullOrWhiteSpace(row.Address) && string.IsNullOrWhiteSpace(match.Address)) { match.Address = row.Address; changed = true; }
                    if (!string.IsNullOrWhiteSpace(row.TaxNumber) && string.IsNullOrWhiteSpace(match.TaxNumber)) { match.TaxNumber = row.TaxNumber; changed = true; }
                    if (changed)
                    {
                        match.UpdatedAt = DateTime.UtcNow;
                        updated++;
                    }
                    else
                    {
                        skipped++;
                    }
                }
                else
                {
                    var created = new Customer
                    {
                        Name = row.Name,
                        CompanyName = row.Name,
                        Email = row.Email ?? string.Empty,
                        Phone = row.Phone ?? string.Empty,
                        Address = row.Address ?? string.Empty,
                        TaxNumber = row.TaxNumber ?? string.Empty,
                        IsActive = true,
                        UpdatedAt = DateTime.UtcNow
                    };
                    _context.Customers.Add(created);
                    existing.Add(created);
                    imported++;
                }
            }

            await _context.SaveChangesAsync();
            return Ok(new
            {
                imported,
                updated,
                skipped,
                message = $"Imported {imported} new customers ({updated} updated, {skipped} duplicates skipped)."
            });
        }

        private static List<string> ParseCsvRow(string line)
        {
            var fields = new List<string>();
            var sb = new StringBuilder();
            bool inQuotes = false;
            for (int i = 0; i < line.Length; i++)
            {
                char c = line[i];
                if (c == '"')
                {
                    if (inQuotes && i + 1 < line.Length && line[i + 1] == '"')
                    {
                        sb.Append('"');
                        i++;
                    }
                    else
                    {
                        inQuotes = !inQuotes;
                    }
                    continue;
                }
                if (c == ',' && !inQuotes)
                {
                    fields.Add(sb.ToString().Trim());
                    sb.Clear();
                    continue;
                }
                sb.Append(c);
            }
            fields.Add(sb.ToString().Trim());
            return fields;
        }


    }
}
