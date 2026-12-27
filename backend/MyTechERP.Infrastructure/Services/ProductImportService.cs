using OfficeOpenXml;
using MytechERP.domain.Entities;
using MytechERP.Infrastructure.Persistance;
using MytechERP.Application.Interfaces;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Newtonsoft.Json;
using System.Globalization;
using System.Text;

namespace MyTechERP.Infrastructure.Services
{
    public class ProductImportService : IProductImportService
    {
        private readonly ApplicationDbContext _context;

        public ProductImportService(ApplicationDbContext context)
        {
            _context = context;
        }

        public async Task<string> ImportExcelAsync(IFormFile file, int tenantId)
        {
            var ext = Path.GetExtension(file.FileName ?? string.Empty).ToLowerInvariant();
            if (ext == ".csv" || (file.ContentType != null && file.ContentType.Contains("csv", StringComparison.OrdinalIgnoreCase)))
            {
                return await ImportCsvAsync(file, tenantId);
            }

            ExcelPackage.License.SetNonCommercialPersonal("MyTechERP");

            int updatedCount = 0, insertedCount = 0;

            using (var stream = file.OpenReadStream())
            using (var package = new ExcelPackage(stream))
            {
                foreach (var worksheet in package.Workbook.Worksheets)
                {
                    if (worksheet.Dimension == null) continue;

                    int headerRow = FindHeaderRow(worksheet);
                    if (headerRow == -1) continue;

                    var map = MapColumns(worksheet, headerRow);
                    if (!map.Keys.Any(k =>
                        k.Contains("Description", StringComparison.OrdinalIgnoreCase) ||
                        k.Contains("Item Name", StringComparison.OrdinalIgnoreCase) ||
                        k.Equals("Name", StringComparison.OrdinalIgnoreCase) ||
                        k.Contains("Item Code", StringComparison.OrdinalIgnoreCase)))
                    {
                        continue;
                    }

                    string defaultCatName = worksheet.Name.Trim();
                    if (string.IsNullOrWhiteSpace(defaultCatName) || defaultCatName.StartsWith("Sheet", StringComparison.OrdinalIgnoreCase))
                    {
                        defaultCatName = "Parts & Products";
                    }

                    for (int row = headerRow + 1; row <= worksheet.Dimension.End.Row; row++)
                    {
                        string name = GetValue(worksheet, row, map, "Item Name")
                                   ?? GetExactOrPartialValue(worksheet, row, map, "Name")
                                   ?? GetValue(worksheet, row, map, "Description");
                        if (string.IsNullOrWhiteSpace(name)) continue;

                        string desc = GetValue(worksheet, row, map, "Description") ?? name;

                        string? itemCode = GetValue(worksheet, row, map, "Item Code")
                                        ?? GetValue(worksheet, row, map, "SKU")
                                        ?? GetValue(worksheet, row, map, "LIFECO Item Code");

                        decimal price = GetDecimalValue(worksheet, row, map, "Price");
                        if (price == 0) price = GetDecimalValue(worksheet, row, map, "USD");
                        decimal priceAED = GetDecimalValue(worksheet, row, map, "AED");

                        string rawType = GetExactOrPartialValue(worksheet, row, map, "Type") ?? "Product";
                        bool isService = rawType.Contains("Service", StringComparison.OrdinalIgnoreCase) ||
                                         rawType.Contains("Labor", StringComparison.OrdinalIgnoreCase);
                        string itemType = isService ? "Service" : "Product";

                        string? rawTaxable = GetValue(worksheet, row, map, "Taxable");
                        bool isTaxable = rawTaxable != null
                            ? (rawTaxable.Equals("Yes", StringComparison.OrdinalIgnoreCase) ||
                               rawTaxable.Equals("True", StringComparison.OrdinalIgnoreCase) ||
                               rawTaxable == "1")
                            : !isService;

                        string catName = GetValue(worksheet, row, map, "Category")
                                      ?? (isService ? "Labor & Service" : defaultCatName);
                        var category = await GetOrCreateCategoryAsync(catName, tenantId, isService ? "Service" : "Material");

                        string uniqueKey = !string.IsNullOrWhiteSpace(itemCode) ? itemCode.Trim() : name.Trim();

                        var specs = new Dictionary<string, string>();
                        foreach (var col in map)
                        {
                            if (!IsCoreColumn(col.Key))
                            {
                                string val = worksheet.Cells[row, col.Value].Text.Trim();
                                if (!string.IsNullOrEmpty(val) && val != "0" && val != "NA")
                                {
                                    specs[col.Key] = val;
                                }
                            }
                        }

                        var existing = await _context.Products
                            .IgnoreQueryFilters()
                            .FirstOrDefaultAsync(p => !p.IsDeleted && p.ItemCode == uniqueKey && p.TenantId == tenantId);
                        if (existing != null)
                        {
                            existing.Name = name;
                            existing.Description = desc;
                            existing.Price = price;
                            existing.PriceAED = priceAED;
                            existing.CategoryId = category.Id;
                            existing.ItemType = itemType;
                            existing.IsTaxable = isTaxable;
                            existing.TechnicalSpecs = JsonConvert.SerializeObject(specs);
                            existing.UpdatedAt = DateTime.UtcNow;
                            updatedCount++;
                        }
                        else
                        {
                            _context.Products.Add(new Product
                            {
                                Name = name,
                                Description = desc,
                                ItemCode = uniqueKey,
                                Price = price,
                                PriceAED = priceAED,
                                CategoryId = category.Id,
                                TenantId = tenantId,
                                ItemType = itemType,
                                IsTaxable = isTaxable,
                                TechnicalSpecs = JsonConvert.SerializeObject(specs)
                            });
                            insertedCount++;
                        }
                    }
                }
                await _context.SaveChangesAsync();
            }
            return $"Imported: {insertedCount} New, {updatedCount} Updated.";
        }

        private async Task<string> ImportCsvAsync(IFormFile file, int tenantId)
        {
            int updatedCount = 0, insertedCount = 0;

            using var reader = new StreamReader(file.OpenReadStream(), Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
            var headerLine = await reader.ReadLineAsync();
            if (string.IsNullOrWhiteSpace(headerLine))
            {
                return "Imported: 0 New, 0 Updated.";
            }

            var headers = ParseCsvLine(headerLine)
                .Select(h => h.Trim('\uFEFF', '\uFFFD', ' ', '\t'))
                .ToList();

            int FindCol(params string[] candidates)
            {
                foreach (var cand in candidates)
                {
                    int exact = headers.FindIndex(h => h.Equals(cand, StringComparison.OrdinalIgnoreCase));
                    if (exact >= 0) return exact;
                }
                foreach (var cand in candidates)
                {
                    int partial = headers.FindIndex(h => h.Contains(cand, StringComparison.OrdinalIgnoreCase));
                    if (partial >= 0) return partial;
                }
                return -1;
            }

            int idxCode = FindCol("Item Code", "SKU", "Code");
            int idxName = FindCol("Item Name", "Product Name", "Service Name", "Name", "Description");
            int idxCat = FindCol("Category");
            int idxType = FindCol("Type", "Item Type");
            int idxPrice = FindCol("Price (USD)", "Price", "USD", "Unit Price", "Rate");
            int idxTax = FindCol("Taxable", "Tax");
            int idxDesc = FindCol("Description", "Notes");

            while (!reader.EndOfStream)
            {
                var line = await reader.ReadLineAsync();
                if (string.IsNullOrWhiteSpace(line)) continue;
                var cols = ParseCsvLine(line);

                string GetCell(int idx) => idx >= 0 && idx < cols.Count
                    ? cols[idx].Trim('\uFEFF', '\uFFFD', ' ', '\t')
                    : string.Empty;

                string name = GetCell(idxName);
                string code = GetCell(idxCode);
                if (string.IsNullOrWhiteSpace(name) && string.IsNullOrWhiteSpace(code)) continue;
                if (string.IsNullOrWhiteSpace(name)) name = code;

                string desc = GetCell(idxDesc);
                if (string.IsNullOrWhiteSpace(desc)) desc = name;

                string rawType = GetCell(idxType);
                bool isService = rawType.Contains("Service", StringComparison.OrdinalIgnoreCase) ||
                                 rawType.Contains("Labor", StringComparison.OrdinalIgnoreCase);
                string itemType = isService ? "Service" : "Product";

                string catName = GetCell(idxCat);
                if (string.IsNullOrWhiteSpace(catName))
                {
                    catName = isService ? "Labor & Service" : "Parts & Products";
                }

                decimal price = ParseDecimal(GetCell(idxPrice));

                string rawTax = GetCell(idxTax);
                bool isTaxable = !string.IsNullOrWhiteSpace(rawTax)
                    ? (rawTax.Equals("Yes", StringComparison.OrdinalIgnoreCase) ||
                       rawTax.Equals("True", StringComparison.OrdinalIgnoreCase) ||
                       rawTax == "1" ||
                       rawTax.Equals("Y", StringComparison.OrdinalIgnoreCase))
                    : !isService;

                var category = await GetOrCreateCategoryAsync(catName, tenantId, isService ? "Service" : "Material");
                string uniqueKey = !string.IsNullOrWhiteSpace(code) ? code : name;

                var existing = await _context.Products
                    .IgnoreQueryFilters()
                    .FirstOrDefaultAsync(p => !p.IsDeleted && p.TenantId == tenantId &&
                        ((p.ItemCode != null && p.ItemCode == uniqueKey) || p.Name == name));

                if (existing != null)
                {
                    existing.Name = name;
                    existing.Description = desc;
                    if (!string.IsNullOrWhiteSpace(code)) existing.ItemCode = code;
                    existing.Price = price;
                    existing.CategoryId = category.Id;
                    existing.ItemType = itemType;
                    existing.IsTaxable = isTaxable;
                    existing.UpdatedAt = DateTime.UtcNow;
                    updatedCount++;
                }
                else
                {
                    _context.Products.Add(new Product
                    {
                        Name = name,
                        Description = desc,
                        ItemCode = uniqueKey,
                        Price = price,
                        CategoryId = category.Id,
                        TenantId = tenantId,
                        ItemType = itemType,
                        IsTaxable = isTaxable,
                        TechnicalSpecs = "{}"
                    });
                    insertedCount++;
                }
            }

            await _context.SaveChangesAsync();
            return $"Imported: {insertedCount} New, {updatedCount} Updated.";
        }

        private static List<string> ParseCsvLine(string line)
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

        private int FindHeaderRow(ExcelWorksheet ws)
        {
            int maxRow = Math.Min(15, ws.Dimension.End.Row);
            for (int r = 1; r <= maxRow; r++)
            {
                for (int c = 1; c <= ws.Dimension.End.Column; c++)
                {
                    var cellText = ws.Cells[r, c].Text.Trim().ToLowerInvariant();
                    if (cellText.Contains("description") || cellText.Contains("item name") || cellText == "name" || cellText.Contains("item code"))
                    {
                        return r;
                    }
                }
            }
            return -1;
        }

        private Dictionary<string, int> MapColumns(ExcelWorksheet ws, int r)
        {
            var map = new Dictionary<string, int>();
            for (int c = 1; c <= ws.Dimension.End.Column; c++)
            {
                string h = ws.Cells[r, c].Text.Replace("\n", " ").Replace("\r", "").Trim();
                if (!string.IsNullOrEmpty(h)) map[h] = c;
            }
            return map;
        }

        private string? GetValue(ExcelWorksheet ws, int r, Dictionary<string, int> m, string k)
        {
            var key = m.Keys.FirstOrDefault(x => x.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0);
            if (key == null) return null;
            var txt = ws.Cells[r, m[key]].Text.Trim();
            return string.IsNullOrEmpty(txt) ? null : txt;
        }

        private string? GetExactOrPartialValue(ExcelWorksheet ws, int r, Dictionary<string, int> m, string k)
        {
            var key = m.Keys.FirstOrDefault(x => x.Equals(k, StringComparison.OrdinalIgnoreCase))
                   ?? m.Keys.FirstOrDefault(x => x.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0);
            if (key == null) return null;
            var txt = ws.Cells[r, m[key]].Text.Trim();
            return string.IsNullOrEmpty(txt) ? null : txt;
        }

        private decimal GetDecimalValue(ExcelWorksheet ws, int r, Dictionary<string, int> m, string k)
        {
            var key = m.Keys.FirstOrDefault(x => x.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0);
            if (key == null) return 0;

            object val = ws.Cells[r, m[key]].Value;
            return ParseDecimal(val);
        }

        private decimal ParseDecimal(object? val)
        {
            if (val == null) return 0;

            if (val is double d) return (decimal)d;
            if (val is decimal dec) return dec;
            if (val is int i) return (decimal)i;

            string s = val.ToString() ?? string.Empty;
            s = s.Replace("$", "")
                 .Replace("USD", "")
                 .Replace("AED", "")
                 .Replace(",", "")
                 .Replace(" ", "")
                 .Replace("\n", "")
                 .Trim();

            if (decimal.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out decimal result))
            {
                return result;
            }
            return 0;
        }

        private bool IsCoreColumn(string h)
        {
            h = h.ToLowerInvariant();
            return h.Contains("description") ||
                   h.Contains("item name") ||
                   h == "name" ||
                   h.Contains("category") ||
                   h == "type" ||
                   h.Contains("item type") ||
                   h.Contains("taxable") ||
                   h.Contains("price") ||
                   (h.Contains("item code") && !h.Contains("panel")) ||
                   h.Contains("usd") ||
                   h.Contains("item of") ||
                   h.Contains("aed");
        }

        private async Task<Category> GetOrCreateCategoryAsync(string name, int tenantId, string categoryType = "Material")
        {
            var cleanName = string.IsNullOrWhiteSpace(name) ? "Parts & Products" : name.Trim();
            var c = await _context.Categories
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(x => !x.IsDeleted && x.Name == cleanName && x.TenantId == tenantId);
            if (c == null)
            {
                c = new Category
                {
                    Name = cleanName,
                    TenantId = tenantId,
                    CategoryType = categoryType,
                    Description = categoryType == "Service" ? "Field service & labor items" : "Field parts & products"
                };
                _context.Categories.Add(c);
                await _context.SaveChangesAsync();
            }
            return c;
        }
    }
}
