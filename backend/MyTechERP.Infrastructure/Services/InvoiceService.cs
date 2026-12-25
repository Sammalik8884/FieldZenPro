using Microsoft.EntityFrameworkCore;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities.Finance;
using MytechERP.domain.Enums;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using MytechERP.Application.DTOs.Finance;

namespace MyTechERP.Infrastructure.Services
{
    public class InvoiceService : IInvoiceService
    {
        private readonly ApplicationDbContext _context;
        private readonly ITimeTrackingService _timeService; 
        private readonly IEmailService _emailService;
        private readonly IPdfService _pdfService;
        private readonly IGoogleReviewService _googleReviewService;
        private readonly IQuickBooksSyncService _quickBooksSync;

        public InvoiceService(
            ApplicationDbContext context,
            ITimeTrackingService timeTrackingService,
            IEmailService emailService,
            IPdfService pdfService,
            IGoogleReviewService googleReviewService,
            IQuickBooksSyncService quickBooksSync)
        {
            _timeService = timeTrackingService;
            _context = context;
            _emailService = emailService;
            _pdfService = pdfService;
            _googleReviewService = googleReviewService;
            _quickBooksSync = quickBooksSync;
        }

        public async Task<Invoice> CreateFromQuotationAsync(int quotationId)
        {
            var quote = await _context.Quotations
                .Include(q => q.Items)
                .Include(q => q.Customer)
                .FirstOrDefaultAsync(q => q.Id == quotationId);

            if (quote == null) throw new KeyNotFoundException("Quotation not found");

            if (quote.Status != QuotationStatus.Approved && quote.Status != QuotationStatus.SentToCustomer && quote.Status != QuotationStatus.Converted)
                throw new InvalidOperationException("Cannot invoice a quotation that is not Approved or SentToCustomer.");

            var invoice = new Invoice
            {
                InvoiceNumber = $"INV-{DateTime.UtcNow:yyyyMM}-{quote.Id}",
                CustomerId = quote.CustomerId,
                QuotationId = quote.Id,
                IssueDate = DateTime.UtcNow,
                DueDate = DateTime.UtcNow.AddDays(30),
                SubTotal = quote.SubTotal,
                TaxAmount = quote.GSTAmount + quote.IncomeTaxAmount,
                TotalAmount = quote.GrandTotal,
                Status = InvoiceStatus.Issued,
                PublicPayToken = Guid.NewGuid().ToString("N"),
                TenantId = quote.TenantId 
            };

            
            foreach (var item in quote.Items)
            {
                invoice.Items.Add(new InvoiceItem
                {
                    Description = item.Description,
                    Quantity = item.Quantity,
                    UnitPrice = item.UnitPrice,
                    TotalPrice = item.Quantity * item.UnitPrice,

                    TenantId = quote.TenantId
                });
            }

            _context.Invoices.Add(invoice);
            await _context.SaveChangesAsync();
            await _quickBooksSync.TryAutoSyncIfEnabledAsync(invoice.TenantId, "CreateFromQuotation");
            return invoice;
        }
        public async Task<InvoiceDto> CreateCustomInvoiceAsync(CreateInvoiceDto dto, string tenantId)
        {
            int tId = int.Parse(tenantId);
            var invoice = new Invoice
            {
                InvoiceNumber = $"INV-{DateTime.UtcNow:yyyyMMdd}-{new Random().Next(1000, 9999)}",
                CustomerId = dto.CustomerId,
                QuotationId = dto.QuotationId,
                WorkOrderId = dto.WorkOrderId,
                IssueDate = dto.IssueDate,
                DueDate = dto.DueDate,
                SubTotal = dto.SubTotal,
                TaxAmount = dto.TaxAmount,
                TotalAmount = dto.TotalAmount,
                Status = (InvoiceStatus)dto.Status,
                TechnicianNotes = dto.TechnicianNotes,
                PublicPayToken = Guid.NewGuid().ToString("N"),
                TenantId = tId
            };

            foreach (var item in dto.Items)
            {
                invoice.Items.Add(new InvoiceItem
                {
                    Description = item.Description,
                    Quantity = item.Quantity,
                    UnitPrice = item.UnitPrice,
                    TotalPrice = item.Quantity * item.UnitPrice,
                    ItemCategory = item.ItemCategory,
                    TenantId = tId
                });
            }

            _context.Invoices.Add(invoice);
            
            if (dto.WorkOrderId.HasValue)
            {
                var wo = await _context.WorkOrders.FindAsync(dto.WorkOrderId.Value);
                if (wo != null)
                {
                    wo.Status = MytechERP.domain.Enums.WorkOrderStatus.Completed;
                    wo.CompletedDate = DateTime.UtcNow;

                    // Sync WorkOrderItems with the generated invoice items
                    var existingWoItems = await _context.Set<MytechERP.domain.Entities.Finance.WorkOrderItem>()
                        .Where(wi => wi.WorkOrderId == dto.WorkOrderId.Value && wi.TenantId == tId)
                        .ToListAsync();
                    
                    _context.RemoveRange(existingWoItems);

                    foreach(var item in dto.Items)
                    {
                        _context.Add(new MytechERP.domain.Entities.Finance.WorkOrderItem
                        {
                            WorkOrderId = dto.WorkOrderId.Value,
                            Description = item.Description,
                            Quantity = item.Quantity,
                            UnitPrice = item.UnitPrice,
                            IsTaxable = item.IsTaxable,
                            TenantId = tId,
                            CreatedAt = DateTime.UtcNow
                        });
                    }
                }
            }
            
            await _context.SaveChangesAsync();

            if (dto.WorkOrderId.HasValue)
            {
                await _googleReviewService.TriggerOnJobCompletedAsync(dto.WorkOrderId.Value);
            }
            await _quickBooksSync.TryAutoSyncIfEnabledAsync(tId, "CreateCustomInvoice");

            return await GetByIdAsync(invoice.Id, tenantId);
        }

        public async Task<(int customerId, decimal laborCost)> GetJobInvoicePreviewAsync(int workOrderId)
        {
            var job = await _context.WorkOrders.FindAsync(workOrderId);
            if (job == null) throw new Exception("Work Order not found.");

            decimal laborCost = await _timeService.CalculateJobLaborCostAsync(workOrderId, 85.00m);
            return (job.CustomerId, laborCost);
        }

        public async Task<int> GenerateInvoiceFromJobAsync(int workOrderId)
        {
            var job = await _context.WorkOrders.FindAsync(workOrderId);
            if (job == null) throw new Exception("Work Order not found.");

            decimal laborCost = await _timeService.CalculateJobLaborCostAsync(workOrderId, 85.00m);

            var invoice = new Invoice
            {
                CustomerId = job.CustomerId,
                WorkOrderId = workOrderId,
                InvoiceNumber = $"INV-{DateTime.UtcNow:yyyyMMdd}-{new Random().Next(1000, 9999)}",
                IssueDate = DateTime.UtcNow,
                DueDate = DateTime.UtcNow.AddDays(30),
                Status = InvoiceStatus.Issued, 
                AmountPaid = 0,
                PublicPayToken = Guid.NewGuid().ToString("N"),
                TenantId = job.TenantId
            };

            decimal runningSubTotal = 0;

            if (laborCost > 0)
            {
                invoice.Items.Add(new InvoiceItem
                {
                    Description = "Technician Labor (Time tracked)",
                    Quantity = 1,
                    UnitPrice = laborCost,
                    TotalPrice = laborCost 
                });

                runningSubTotal += laborCost;
            }

            
            invoice.SubTotal = runningSubTotal;
            invoice.TaxAmount = runningSubTotal * 0.10m;

            invoice.TotalAmount = invoice.SubTotal + invoice.TaxAmount;

            _context.Invoices.Add(invoice);

            job.Status = WorkOrderStatus.Completed;
            job.CompletedDate = DateTime.UtcNow;

            await _context.SaveChangesAsync();
            await _googleReviewService.TriggerOnJobCompletedAsync(workOrderId);
            await _quickBooksSync.TryAutoSyncIfEnabledAsync(job.TenantId, "GenerateFromJob");
            return invoice.Id;
        }

        public async Task<IEnumerable<InvoiceDto>> GetAllAsync(string tenantId)
        {
            int tId = int.Parse(tenantId);
            var invoices = await _context.Invoices
                .Include(i => i.Customer)
                .Where(i => i.TenantId == tId)
                .OrderByDescending(i => i.Id)
                .ToListAsync();

            bool backfilled = false;
            foreach (var inv in invoices)
            {
                if (string.IsNullOrWhiteSpace(inv.PublicPayToken))
                {
                    inv.PublicPayToken = Guid.NewGuid().ToString("N");
                    backfilled = true;
                }
            }
            if (backfilled) await _context.SaveChangesAsync();

            return invoices.Select(i => new InvoiceDto
            {
                Id = i.Id,
                InvoiceNumber = i.InvoiceNumber,
                CustomerId = i.CustomerId,
                CustomerName = i.Customer != null ? i.Customer.Name : "Unknown",
                QuotationId = i.QuotationId,
                WorkOrderId = i.WorkOrderId,
                IssueDate = i.IssueDate,
                DueDate = i.DueDate,
                SubTotal = i.SubTotal,
                TaxAmount = i.TaxAmount,
                TotalAmount = i.TotalAmount,
                AmountPaid = i.AmountPaid,
                Status = (int)i.Status,
                StatusString = i.Status.ToString(),
                PaymentReference = i.PaymentReference,
                PaymentMethod = i.PaymentMethod,
                PublicPayToken = i.PublicPayToken
            });
        }

        public async Task<InvoiceDto> GetByIdAsync(int id, string tenantId)
        {
            int tId = int.Parse(tenantId);
            var i = await _context.Invoices
                .Include(invoice => invoice.Customer)
                .Include(invoice => invoice.Items)
                .FirstOrDefaultAsync(invoice => invoice.Id == id && invoice.TenantId == tId);

            if (i == null) throw new KeyNotFoundException("Invoice not found");
            if (string.IsNullOrWhiteSpace(i.PublicPayToken))
            {
                i.PublicPayToken = Guid.NewGuid().ToString("N");
                await _context.SaveChangesAsync();
            }

            return new InvoiceDto
            {
                Id = i.Id,
                InvoiceNumber = i.InvoiceNumber,
                CustomerId = i.CustomerId,
                CustomerName = i.Customer != null ? i.Customer.Name : "Unknown",
                QuotationId = i.QuotationId,
                WorkOrderId = i.WorkOrderId,
                IssueDate = i.IssueDate,
                DueDate = i.DueDate,
                SubTotal = i.SubTotal,
                TaxAmount = i.TaxAmount,
                TotalAmount = i.TotalAmount,
                AmountPaid = i.AmountPaid,
                Status = (int)i.Status,
                StatusString = i.Status.ToString(),
                PaymentReference = i.PaymentReference,
                PaymentMethod = i.PaymentMethod,
                PublicPayToken = i.PublicPayToken,
                Items = i.Items.Select(item => new InvoiceItemDto
                {
                    Id = item.Id,
                    Description = item.Description,
                    Quantity = item.Quantity,
                    UnitPrice = item.UnitPrice,
                    TotalPrice = item.TotalPrice > 0 ? item.TotalPrice : (item.Quantity * item.UnitPrice)
                }).ToList()
            };
        }

        public async Task<bool> UpdateStatusAsync(int id, int status, string tenantId, string? paymentReference = null, string? paymentMethod = null)
        {
            int tId = int.Parse(tenantId);
            var invoice = await _context.Invoices.FirstOrDefaultAsync(i => i.Id == id && i.TenantId == tId);
            if (invoice == null) return false;

            invoice.Status = (InvoiceStatus)status;
            if (invoice.Status == InvoiceStatus.Paid)
            {
                invoice.AmountPaid = invoice.TotalAmount;
                if (!string.IsNullOrWhiteSpace(paymentReference))
                    invoice.PaymentReference = paymentReference;
                if (!string.IsNullOrWhiteSpace(paymentMethod))
                    invoice.PaymentMethod = paymentMethod;
            }
            await _context.SaveChangesAsync();
            await _quickBooksSync.TryAutoSyncIfEnabledAsync(tId, "UpdateStatus");
            return true;
        }

        public async Task<IEnumerable<InvoiceDto>> GetByCustomerEmailAsync(string email)
        {
            var customer = await _context.Customers
                .FirstOrDefaultAsync(c => c.Email.ToLower() == email.ToLower());

            if (customer == null) return Enumerable.Empty<InvoiceDto>();

            var invoices = await _context.Invoices
                .Include(i => i.Customer)
                .Include(i => i.Items)
                .Where(i => i.CustomerId == customer.Id)
                .OrderByDescending(i => i.Id)
                .ToListAsync();

            bool backfilledEmail = false;
            foreach (var inv in invoices)
            {
                if (string.IsNullOrWhiteSpace(inv.PublicPayToken))
                {
                    inv.PublicPayToken = Guid.NewGuid().ToString("N");
                    backfilledEmail = true;
                }
            }
            if (backfilledEmail) await _context.SaveChangesAsync();

            return invoices.Select(i => new InvoiceDto
            {
                Id = i.Id,
                InvoiceNumber = i.InvoiceNumber,
                CustomerId = i.CustomerId,
                CustomerName = i.Customer != null ? i.Customer.Name : "Unknown",
                QuotationId = i.QuotationId,
                WorkOrderId = i.WorkOrderId,
                IssueDate = i.IssueDate,
                DueDate = i.DueDate,
                SubTotal = i.SubTotal,
                TaxAmount = i.TaxAmount,
                TotalAmount = i.TotalAmount,
                AmountPaid = i.AmountPaid,
                Status = (int)i.Status,
                StatusString = i.Status.ToString(),
                PaymentReference = i.PaymentReference,
                PaymentMethod = i.PaymentMethod,
                PublicPayToken = i.PublicPayToken,
                Items = i.Items.Select(item => new InvoiceItemDto
                {
                    Id = item.Id,
                    Description = item.Description,
                    Quantity = item.Quantity,
                    UnitPrice = item.UnitPrice,
                    TotalPrice = item.TotalPrice > 0 ? item.TotalPrice : (item.Quantity * item.UnitPrice)
                }).ToList()
            });
        }
    
        public async Task<WeeklyAccountingReportDto> GetWeeklyAccountingReportAsync(string tenantId, DateTime weekStart, DateTime weekEnd)
        {
            var tId = int.Parse(tenantId);
            
            var completedWoIds = await _context.WorkOrders
                .Where(w => w.TenantId == tId && 
                            w.Status == MytechERP.domain.Enums.WorkOrderStatus.Completed && 
                            w.CompletedDate.HasValue && 
                            w.CompletedDate.Value.Date >= weekStart.Date && 
                            w.CompletedDate.Value.Date <= weekEnd.Date)
                .Select(w => w.Id)
                .ToListAsync();

            var paidInvoices = await _context.Invoices
                .IgnoreQueryFilters()
                .Include(i => i.Items)
                .Include(i => i.Customer)
                .Where(i => i.TenantId == tId && 
                            i.WorkOrderId != null &&
                            completedWoIds.Contains(i.WorkOrderId.Value) &&
                            (i.Status == MytechERP.domain.Entities.Finance.InvoiceStatus.Paid || 
                             i.Status == MytechERP.domain.Entities.Finance.InvoiceStatus.Draft ||
                             i.Status == MytechERP.domain.Entities.Finance.InvoiceStatus.Issued))
                .ToListAsync();

            var report = new WeeklyAccountingReportDto
            {
                DateFrom = weekStart,
                DateTo = weekEnd,
                PaidInvoiceCount = paidInvoices.Count,
                MaterialsBreakdown = new List<ReportLineItemDto>(),
                LaborServicesBreakdown = new List<ReportLineItemDto>()
            };

            foreach (var inv in paidInvoices)
            {
                foreach (var item in inv.Items)
                {
                    var line = new ReportLineItemDto
                    {
                        InvoiceNumber = inv.InvoiceNumber,
                        CustomerName = inv.Customer?.Name ?? "",
                        Description = item.Description ?? "",
                        Quantity = item.Quantity,
                        UnitPrice = item.UnitPrice,
                        LineTotal = item.TotalPrice,
                        InvoiceDate = inv.IssueDate
                    };

                    if (item.ItemCategory == MytechERP.domain.Enums.ItemCategory.Material)
                    {
                        report.MaterialsBreakdown.Add(line);
                        report.MaterialsSalesTotal += line.LineTotal;
                    }
                    else
                    {
                        report.LaborServicesBreakdown.Add(line);
                        report.LaborServicesSalesTotal += line.LineTotal;
                    }
                }
            }

            return report;
        }

                public async Task SendInvoiceEmailAsync(int id, string tenantId, string recipientEmail)
        {
            int tId = int.Parse(tenantId);
            var invoice = await _context.Invoices.Include(i => i.Customer).FirstOrDefaultAsync(i => i.Id == id && i.TenantId == tId);
            if (invoice == null) throw new Exception("Invoice not found.");

            string subject = $"Invoice {invoice.InvoiceNumber} from FieldZenPro";
            string body = $@"
                <h2>Hello {invoice.Customer?.Name},</h2>
                <p>Your invoice <strong>{invoice.InvoiceNumber}</strong> has been issued.</p>
                <p><strong>Total Amount:</strong> ${invoice.TotalAmount:F2}</p>
                <p><strong>Due Date:</strong> {invoice.DueDate:yyyy-MM-dd}</p>
                <p>Please find the PDF copy of your invoice attached to this email.</p>
                <p>Thank you for your business!</p>
            ";

            var pdfBytes = await _pdfService.GenerateInvoicePdfAsync(id);
            await _emailService.SendEmailWithAttachmentAsync(recipientEmail, subject, body, pdfBytes, $"Invoice_{invoice.InvoiceNumber}.pdf");
        }

        public async Task<byte[]> ExportWeeklyCompletedZippedPdfsAsync(string tenantId)
        {
            int tId = int.Parse(tenantId);
            var startOfWeek = DateTime.UtcNow.Date.AddDays(-(int)DateTime.UtcNow.DayOfWeek);

            var completedWorkOrderIds = await _context.WorkOrders
                .Where(w => w.TenantId == tId && w.Status == MytechERP.domain.Enums.WorkOrderStatus.Completed && w.CompletedDate >= startOfWeek)
                .Select(w => w.Id)
                .ToListAsync();

            var allowed = new[] { InvoiceStatus.Paid, InvoiceStatus.Draft, InvoiceStatus.Issued };
            var invoices = await _context.Invoices
                .Where(i => i.TenantId == tId && !i.IsDeleted &&
                            allowed.Contains(i.Status) &&
                            ((i.WorkOrderId != null && completedWorkOrderIds.Contains(i.WorkOrderId.Value)) || i.IssueDate >= startOfWeek))
                .ToListAsync();

            bool usedFallback = false;
            if (invoices.Count == 0)
            {
                usedFallback = true;
                invoices = await _context.Invoices
                    .Where(i => i.TenantId == tId && !i.IsDeleted)
                    .OrderByDescending(i => i.Id)
                    .Take(10)
                    .ToListAsync();
            }

            using var memoryStream = new System.IO.MemoryStream();
            using (var archive = new System.IO.Compression.ZipArchive(memoryStream, System.IO.Compression.ZipArchiveMode.Create, true))
            {
                int added = 0;
                foreach (var inv in invoices)
                {
                    try
                    {
                        var pdfBytes = await _pdfService.GenerateInvoicePdfAsync(inv.Id);
                        var entry = archive.CreateEntry($"Invoice_{inv.InvoiceNumber}.pdf");
                        using var entryStream = entry.Open();
                        await entryStream.WriteAsync(pdfBytes, 0, pdfBytes.Length);
                        added++;
                    }
                    catch (Exception pdfEx)
                    {
                        Console.WriteLine($"[WEEKLY-ZIP] PDF skipped for invoice {inv.Id}: {pdfEx.Message}");
                    }
                }
                if (added == 0)
                {
                    var note = archive.CreateEntry("No_Completed_Invoices_This_Week.txt");
                    using var ns = new System.IO.StreamWriter(note.Open());
                    await ns.WriteAsync("No completed invoices were found for this week yet. Complete a job and click Create Invoice, then download again.");
                }
                else if (usedFallback)
                {
                    var note = archive.CreateEntry("README.txt");
                    using var ns = new System.IO.StreamWriter(note.Open());
                    await ns.WriteAsync("No invoices were completed this week yet, so your most recent invoices are included.");
                }
            }
            memoryStream.Position = 0;
            return memoryStream.ToArray();
        }

        public async Task SendWeeklyReportEmailAsync(string tenantId, DateTime weekStart, DateTime weekEnd, string recipientEmail)
        {
            var report = await GetWeeklyAccountingReportAsync(tenantId, weekStart, weekEnd);

            var csv = new StringBuilder();
            csv.AppendLine("Category,Invoice Number,Date,Customer,Description,Quantity,Unit Price,Total");
            
            foreach(var m in report.MaterialsBreakdown)
                csv.AppendLine($"Material,{m.InvoiceNumber},{m.InvoiceDate:yyyy-MM-dd},\"{m.CustomerName.Replace("\"", "\"\"")}\",\"{m.Description.Replace("\"", "\"\"")}\",{m.Quantity},{m.UnitPrice},{m.LineTotal}");
            
            foreach(var l in report.LaborServicesBreakdown)
                csv.AppendLine($"Labor/Service,{l.InvoiceNumber},{l.InvoiceDate:yyyy-MM-dd},\"{l.CustomerName.Replace("\"", "\"\"")}\",\"{l.Description.Replace("\"", "\"\"")}\",{l.Quantity},{l.UnitPrice},{l.LineTotal}");
            
            csv.AppendLine($"SUMMARY,,,,,,Total Material,{report.MaterialsSalesTotal}");
            csv.AppendLine($"SUMMARY,,,,,,Total Labor,{report.LaborServicesSalesTotal}");
            csv.AppendLine($"SUMMARY,,,,,,TOTAL,{report.GrandTotal}");

            byte[] fileBytes = Encoding.UTF8.GetBytes(csv.ToString());

            string body = $@"
                <h2>Weekly Accounting Report</h2>
                <p>Week: {weekStart:MMM dd, yyyy} - {weekEnd:MMM dd, yyyy}</p>
                <p>Total Material Revenue: {report.MaterialsSalesTotal:C}</p>
                <p>Total Labor/Service Revenue: {report.LaborServicesSalesTotal:C}</p>
                <h3>Total Revenue: {report.GrandTotal:C}</h3>
                <p>Please find the detailed breakdown attached as a CSV.</p>
            ";

            await _emailService.SendEmailWithAttachmentAsync(
                recipientEmail, 
                $"Weekly Accounting Report ({weekStart:MMM dd} - {weekEnd:MMM dd})", 
                body, 
                fileBytes, 
                $"WeeklyReport_{weekStart:yyyyMMdd}.csv"
            );
        }
    }
}





