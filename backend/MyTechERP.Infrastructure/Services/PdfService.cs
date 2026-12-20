using Microsoft.EntityFrameworkCore;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities.HR;
using MytechERP.Infrastructure.Persistance;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace MyTechERP.Infrastructure.Services
{
    public class PdfService  : IPdfService
    {
        private readonly ApplicationDbContext _context;
        private readonly ICurrentUserService _currentUserService;

        public PdfService(ApplicationDbContext context, ICurrentUserService currentUserService)
        {
            _context = context;
            _currentUserService = currentUserService;

            QuestPDF.Settings.License = LicenseType.Community;
        }

        public async Task<byte[]> GeneratePayslipPdfAsync(int payslipId)
        {
            var payslip = await _context.Payslips
                .Include(p => p.Entries)
                .FirstOrDefaultAsync(p => p.Id == payslipId);

            if (payslip == null) throw new Exception("Payslip not found.");

            var profile = await _context.EmployeeProfiles
                .FirstOrDefaultAsync(p => p.UserId == payslip.UserId);
            var brand = await ResolveTenantBrandAsync(payslip.TenantId);

            var document = Document.Create(container =>
            {
                container.Page(page =>
                {
                    page.Size(PageSizes.A4);
                    page.Margin(2, Unit.Centimetre);
                    page.PageColor(Colors.White);
                    page.DefaultTextStyle(x => x.FontSize(11).FontFamily(Fonts.Arial));

                    page.Header().Row(row =>
                    {
                        row.RelativeItem().Column(col =>
                        {
                            col.Item().Text(brand.CompanyName).FontSize(24).SemiBold().FontColor(Colors.Blue.Darken3);
                            col.Item().Text("Official Employee Payslip").FontSize(14).FontColor(Colors.Grey.Medium);
                        });
                        row.RelativeItem().AlignRight().Text($"Date: {DateTime.UtcNow:MMM dd, yyyy}");
                    });

                    page.Content().PaddingVertical(1, Unit.Centimetre).Column(column =>
                    {
                        column.Item().Text($"Employee ID: {payslip.UserId}").SemiBold();
                        column.Item().Text($"Pay Period: {payslip.PeriodStart:MMM dd, yyyy} - {payslip.PeriodEnd:MMM dd, yyyy}");
                        if (profile != null)
                        {
                            column.Item().Text($"Bank Account: {profile.BankAccountNumber}");
                        }

                        column.Item().PaddingVertical(10).LineHorizontal(1).LineColor(Colors.Grey.Lighten2);

                        column.Item().Table(table =>
                        {
                            table.ColumnsDefinition(columns =>
                            {
                                columns.RelativeColumn(3); 
                                columns.RelativeColumn(1); 
                            });

                            table.Header(header =>
                            {
                                header.Cell().Text("Description").SemiBold();
                                header.Cell().AlignRight().Text("Amount (USD)").SemiBold();
                            });

                            table.Cell().Text("Monthly Base Salary");
                            table.Cell().AlignRight().Text($"${payslip.BaseSalaryAmount:N2}");

                            foreach (var entry in payslip.Entries)
                            {
                                var typeLabel = entry.Type == PayrollEntryType.Bonus ? "(+)" : "(-)";
                                var color = entry.Type == PayrollEntryType.Bonus ? Colors.Green.Medium : Colors.Red.Medium;

                                table.Cell().Text($"{entry.Description} {typeLabel}");
                                table.Cell().AlignRight().Text($"${entry.Amount:N2}").FontColor(color);
                            }
                        });

                        column.Item().PaddingVertical(10).LineHorizontal(1).LineColor(Colors.Grey.Lighten2);

                        column.Item().AlignRight().Text($"Net Pay: ${payslip.NetPay:N2}")
                            .FontSize(16).SemiBold().FontColor(Colors.Black);
                    });

                    page.Footer().AlignCenter().Text(x =>
                    {
                        x.Span("Page ");
                        x.CurrentPageNumber();
                        x.Span(" of ");
                        x.TotalPages();
                    });
                });
            });

            return document.GeneratePdf();
        }

        public async Task<byte[]> GenerateContractPdfAsync(int contractId)
        {
            var contract = await _context.Contracts
                .Include(c => c.Customer)
                .Include(c => c.ContractItems)
                .FirstOrDefaultAsync(c => c.Id == contractId);

            if (contract == null) throw new Exception("Contract not found.");

            // Output the Universal "Certificate of Compliance" design for Contracts
            var document = new MyTechERP.Infrastructure.PDF.ComplianceCertificate(contract);

            return document.GeneratePdf();
        }

        public async Task<byte[]> GenerateInvoicePdfAsync(int invoiceId)
        {
            var invoice = await _context.Invoices
                .Include(i => i.Customer)
                .Include(i => i.Items)
                .FirstOrDefaultAsync(i => i.Id == invoiceId);

            if (invoice == null) throw new Exception("Invoice not found.");

            // Manually fetch the related WorkOrder to get technician notes
            MytechERP.domain.Entities.WorkOrder? workOrder = null;
            if (invoice.WorkOrderId.HasValue)
            {
                workOrder = await _context.WorkOrders.FirstOrDefaultAsync(w => w.Id == invoice.WorkOrderId.Value);
            }

            var brand = await ResolveTenantBrandAsync(invoice.TenantId);
            var document = new MyTechERP.Infrastructure.PDF.MarkInvoiceDocument(invoice, workOrder, brand);

            return document.GeneratePdf();
        }

        private async Task<MyTechERP.Infrastructure.PDF.PdfBrandOptions> ResolveTenantBrandAsync(int? invoiceTenantId = null)
        {
            var tenantId = (invoiceTenantId.HasValue && invoiceTenantId.Value > 0)
                ? invoiceTenantId.Value
                : (_currentUserService.TenantId ?? 0);

            var opts = new MyTechERP.Infrastructure.PDF.PdfBrandOptions
            {
                CompanyName = "FieldZenPro",
                Tagline = "Field Service Operations",
                Email = "fieldzenpro@gmail.com"
            };

            try
            {
                var tp = await _context.TenantProfiles
                    .AsNoTracking()
                    .FirstOrDefaultAsync(p => p.TenantId == tenantId);

                if (tp != null)
                {
                    if (!string.IsNullOrWhiteSpace(tp.CompanyName) && tp.CompanyName.IndexOf("acumen", StringComparison.OrdinalIgnoreCase) < 0)
                        opts.CompanyName = tp.CompanyName.Trim();
                    if (!string.IsNullOrWhiteSpace(tp.Phone))
                        opts.Phone = tp.Phone.Trim();
                    if (!string.IsNullOrWhiteSpace(tp.CompanyEmail))
                        opts.Email = tp.CompanyEmail.Trim();
                    if (!string.IsNullOrWhiteSpace(tp.Address))
                        opts.AddressLine1 = tp.Address.Trim();

                    var csz = string.Join(", ", new[] { tp.City, tp.State, tp.Zip }.Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => s!.Trim()));
                    if (!string.IsNullOrWhiteSpace(csz))
                        opts.CityStateZip = csz;

                    return opts;
                }
            }
            catch
            {
                // TenantProfiles table may not be initialized yet in cold environments; fall back to Tenants
            }

            try
            {
                if (tenantId > 0)
                {
                    var tenant = await _context.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenantId);
                    if (tenant != null && !string.IsNullOrWhiteSpace(tenant.CompanyName) && tenant.CompanyName.IndexOf("acumen", StringComparison.OrdinalIgnoreCase) < 0)
                    {
                        opts.CompanyName = tenant.CompanyName.Trim();
                        if (!string.IsNullOrWhiteSpace(tenant.WeeklyReportEmail))
                            opts.Email = tenant.WeeklyReportEmail.Trim();
                    }
                }
            }
            catch
            {
                // Fall back to FieldZenPro
            }

            return opts;
        }

        public async Task<byte[]> GeneratePurchaseOrderPdfAsync(int poId)
        {
            var invoice = await _context.PurchaseOrders
                .Include(p => p.Vendor)
                .Include(p => p.TargetWarehouse)
                .Include(p => p.Items)
                    .ThenInclude(i => i.Product)
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(p => p.Id == poId);

            if (invoice == null) throw new Exception("Purchase Order not found.");

            var document = new MyTechERP.Infrastructure.PDF.PurchaseOrderDocument(invoice);

            return document.GeneratePdf();
        }
    }
}

