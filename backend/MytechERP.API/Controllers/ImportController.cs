using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MytechERP.domain.Entities;
using MytechERP.domain.Entities.CRM;
using MytechERP.domain.Enums;
using MytechERP.domain.Roles;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace MytechERP.API.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.SuperAdmin)]
    public class ImportController : ControllerBase
    {
        private readonly ApplicationDbContext _context;
        public ImportController(ApplicationDbContext context) { _context = context; }

        // ── Normalise phone: keep digits only ──────────────────────────────
        private static string NormalizePhone(string? phone)
            => string.IsNullOrWhiteSpace(phone) ? "" : Regex.Replace(phone, @"\D", "");

        // ── Normalise address for fuzzy matching ───────────────────────────
        private static string NormalizeAddress(string? addr)
        {
            if (string.IsNullOrWhiteSpace(addr)) return "";
            var s = addr.ToLowerInvariant();
            s = Regex.Replace(s, @"\b(street|st|avenue|ave|drive|dr|road|rd|lane|ln|blvd|boulevard|court|ct|place|pl|way|wy)\b", "");
            s = Regex.Replace(s, @"\s+", " ").Trim();
            return s;
        }

        // ── Parse CSV respecting quoted fields ─────────────────────────────
        private static List<string> ParseCsvLine(string line)
        {
            var fields = new List<string>();
            var sb = new StringBuilder();
            bool inQuotes = false;
            for (int i = 0; i < line.Length; i++)
            {
                char c = line[i];
                if (c == '"') { inQuotes = !inQuotes; continue; }
                if (c == ',' && !inQuotes) { fields.Add(sb.ToString().Trim()); sb.Clear(); continue; }
                sb.Append(c);
            }
            fields.Add(sb.ToString().Trim());
            return fields;
        }

        private static string SanitizeText(string? val)
        {
            if (string.IsNullOrWhiteSpace(val)) return string.Empty;
            var cleaned = val.Trim('\uFEFF', '\uFFFD', ' ', '\t');
            while (cleaned.StartsWith("? ")) cleaned = cleaned.Substring(2).Trim();
            return cleaned;
        }

        // ══ POST /api/import/preview ═══════════════════════════════════════
        [HttpPost("preview")]
        public async Task<IActionResult> Preview([FromForm] IFormFile file)
        {
            if (file == null || file.Length == 0)
                return BadRequest(new { Error = "No file uploaded." });

            var existingCustomers = await _context.Customers
                .Select(c => new { c.Id, c.Name, c.Phone, c.Address, c.IsActive })
                .ToListAsync();

            var rows = new List<object>();
            using var reader = new StreamReader(file.OpenReadStream(), Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
            var headerLine = await reader.ReadLineAsync(); // skip header
            int rowIndex = 0;

            while (!reader.EndOfStream)
            {
                var line = await reader.ReadLineAsync();
                if (string.IsNullOrWhiteSpace(line)) continue;
                var cols = ParseCsvLine(line);
                if (cols.Count < 9) continue;

                var customerName = SanitizeText(cols[0]);
                var street = SanitizeText(cols[1]);
                var city = SanitizeText(cols[2]);
                var state = SanitizeText(cols[3]);
                var phone = SanitizeText(cols[4]);
                var date = SanitizeText(cols[5]);
                // cols[6] = Item (type, ignored)
                var description = SanitizeText(cols[7]);
                // cols[8] = Status (ignored, set to Assigned)

                var fullAddress = $"{street}, {city}, {state}".Trim(',', ' ');
                var normPhone = NormalizePhone(phone);
                var normAddr = NormalizeAddress(fullAddress);
                var normName = customerName.ToLowerInvariant().Trim();

                // Find duplicate
                string? conflictReason = null;
                int? matchedId = null;
                string? matchedName = null;
                string action = "create_new";

                var byPhone = normPhone.Length >= 7
                    ? existingCustomers.FirstOrDefault(c => NormalizePhone(c.Phone) == normPhone)
                    : null;
                if (byPhone != null)
                {
                    matchedId = byPhone.Id;
                    matchedName = byPhone.Name;
                    conflictReason = "Same phone number";
                    action = "use_existing";
                }
                else
                {
                    var byAddr = existingCustomers.FirstOrDefault(c =>
                        !string.IsNullOrEmpty(c.Address) &&
                        NormalizeAddress(c.Address) == normAddr &&
                        normAddr.Length > 5);
                    if (byAddr != null)
                    {
                        matchedId = byAddr.Id;
                        matchedName = byAddr.Name;
                        conflictReason = "Same address";
                        action = "use_existing";
                    }
                    else
                    {
                        // Near-name match (same last name + first 3 chars)
                        var byName = existingCustomers.FirstOrDefault(c =>
                            c.Name.ToLowerInvariant().Trim() == normName);
                        if (byName != null)
                        {
                            matchedId = byName.Id;
                            matchedName = byName.Name;
                            conflictReason = "Same name";
                            action = "use_existing";
                        }
                    }
                }

                DateTime? scheduledDate = DateTime.TryParse(date, out var dt) ? dt : (DateTime?)null;

                rows.Add(new
                {
                    rowIndex,
                    customerName,
                    phone,
                    street,
                    city,
                    state,
                    fullAddress,
                    description,
                    scheduledDate,
                    matchedCustomerId = matchedId,
                    matchedCustomerName = matchedName,
                    conflictReason,
                    action
                });
                rowIndex++;
            }

            return Ok(new { rows, totalRows = rows.Count });
        }

        // ══ POST /api/import/confirm ════════════════════════════════════════
        [HttpPost("confirm")]
        public async Task<IActionResult> Confirm([FromBody] ImportConfirmRequest request)
        {
            int imported = 0, skipped = 0;
            var errors = new List<string>();

            foreach (var row in request.Rows)
            {
                try
                {
                    if (row.Action == "skip") { skipped++; continue; }

                    int customerId;
                    if (row.Action == "use_existing" && row.ExistingCustomerId.HasValue)
                    {
                        customerId = row.ExistingCustomerId.Value;
                    }
                    else
                    {
                        // Create new customer
                        var customer = new Customer
                        {
                            Name = SanitizeText(row.CustomerName),
                            Phone = SanitizeText(row.Phone),
                            Address = SanitizeText(row.FullAddress),
                            IsActive = true
                        };
                        _context.Customers.Add(customer);
                        await _context.SaveChangesAsync();
                        customerId = customer.Id;
                    }

                    // Create work order
                    var wo = new WorkOrder
                    {
                        CustomerId = customerId,
                        Description = row.Description,
                        Status = WorkOrderStatus.Assigned,
                        ScheduledDate = row.ScheduledDate,
                        UpdatedAt = DateTime.UtcNow
                    };
                    _context.WorkOrders.Add(wo);
                    await _context.SaveChangesAsync();
                    imported++;
                }
                catch (Exception ex)
                {
                    errors.Add($"Row {row.RowIndex} ({row.CustomerName}): {ex.Message}");
                }
            }

            return Ok(new { imported, skipped, errors });
        }
    }

    public class ImportConfirmRequest
    {
        public List<ConfirmedImportRow> Rows { get; set; } = new();
    }

    public class ConfirmedImportRow
    {
        public int RowIndex { get; set; }
        public string Action { get; set; } = "create_new"; // use_existing | create_new | skip
        public int? ExistingCustomerId { get; set; }
        public string CustomerName { get; set; } = string.Empty;
        public string Phone { get; set; } = string.Empty;
        public string FullAddress { get; set; } = string.Empty;
        public string Description { get; set; } = string.Empty;
        public DateTime? ScheduledDate { get; set; }
    }
}
