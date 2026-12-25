using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using MytechERP.Application.DTOs.Quotations;
using MytechERP.Application.DTOs.sales;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using MytechERP.domain.Enums;
using MytechERP.domain.Interfaces;
using MytechERP.domain.Quotations;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;

namespace MyTechERP.Infrastructure.Services
{
    public class QuotationService : IQuotationService
    {
        private readonly IBackgroundTaskQueue _queue;
        private readonly IQuotationRepository _quotationRepository;
        private readonly ICurrentUserService _currentUserService;
        private readonly ApplicationDbContext _context;
        private readonly IAuditService _auditService;
        private readonly IDigitalSignatureService _digitalSignatureService;
        private readonly IEmailService _emailService;
        private readonly INotificationService _notificationService;
        private readonly UserManager<AppUser> _userManager;

        private static readonly JsonSerializerOptions JsonOpts = new()
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            PropertyNameCaseInsensitive = true
        };

        public QuotationService(
            IBackgroundTaskQueue queue,
            IQuotationRepository quotationRepository,
            ICurrentUserService currentUserService,
            ApplicationDbContext context,
            IAuditService auditService,
            IDigitalSignatureService digitalSignatureService,
            IEmailService emailService,
            INotificationService notificationService,
            UserManager<AppUser> userManager)
        {
            _quotationRepository = quotationRepository;
            _currentUserService = currentUserService;
            _context = context;
            _auditService = auditService;
            _digitalSignatureService = digitalSignatureService;
            _emailService = emailService;
            _queue = queue;
            _notificationService = notificationService;
            _userManager = userManager;
        }

        private List<CreateQuotationItemDto> NormalizeTieredOrStandardItems(Quotation quotation, CreateQuotationDto dto)
        {
            if (dto.IsTiered && dto.Tiers != null && dto.Tiers.Count > 0)
            {
                var taxPct = quotation.GSTPercentage + quotation.IncomeTaxPercentage;
                foreach (var tier in dto.Tiers)
                {
                    tier.Items ??= new List<QuoteTierItemDto>();
                    tier.SubTotal = Math.Round(tier.Items.Sum(i => i.UnitPrice * Math.Max(1, i.Quantity)), 2);
                    tier.TaxAmount = Math.Round(tier.SubTotal * (taxPct / 100m), 2);
                    tier.Total = tier.SubTotal + tier.TaxAmount + quotation.Adjustment;
                }

                var chosenKey = !string.IsNullOrWhiteSpace(dto.SelectedTier)
                    ? dto.SelectedTier
                    : (dto.Tiers.FirstOrDefault(t => t.IsRecommended)?.Key
                        ?? dto.Tiers.FirstOrDefault(t => string.Equals(t.Key, "Better", StringComparison.OrdinalIgnoreCase))?.Key
                        ?? dto.Tiers[0].Key);

                var chosenTier = dto.Tiers.FirstOrDefault(t => string.Equals(t.Key, chosenKey, StringComparison.OrdinalIgnoreCase))
                                 ?? dto.Tiers[0];

                quotation.IsTiered = true;
                quotation.SelectedTier = chosenTier.Key;
                quotation.TiersJson = JsonSerializer.Serialize(dto.Tiers, JsonOpts);

                return chosenTier.Items.Select(i => new CreateQuotationItemDto
                {
                    Description = i.Description,
                    Quantity = Math.Max(1, i.Quantity),
                    UnitPrice = i.UnitPrice
                }).ToList();
            }

            quotation.IsTiered = false;
            quotation.SelectedTier = null;
            quotation.TiersJson = string.Empty;
            return dto.Items ?? new List<CreateQuotationItemDto>();
        }

        public async Task<QuotationDto> CreateQuoteAsync(CreateQuotationDto dto)
        {
            bool hasTierItems = dto.IsTiered && dto.Tiers != null && dto.Tiers.Any(t => t.Items != null && t.Items.Count > 0);
            bool hasStandardItems = dto.Items != null && dto.Items.Any();
            if (!hasTierItems && !hasStandardItems)
                throw new Exception("Please add at least one estimate line item or Good/Better/Best option.");

            string quoteNumber = $"EST-{DateTime.UtcNow:yyyyMMdd}-{Guid.NewGuid().ToString("N")[..4].ToUpperInvariant()}";

            var quotation = new Quotation
            {
                QuoteNumber = quoteNumber,
                CustomerId = dto.CustomerId,
                OpportunityId = (dto.OpportunityId.HasValue && dto.OpportunityId.Value > 0) ? dto.OpportunityId : null,
                SiteId = (dto.SiteId.HasValue && dto.SiteId.Value > 0) ? dto.SiteId : null,
                Status = dto.SendImmediately ? QuotationStatus.SentToCustomer : QuotationStatus.Draft,
                CreatedAt = DateTime.UtcNow,
                IssueDate = DateTime.UtcNow,
                ValidUntil = dto.ValidUntil ?? DateTime.UtcNow.AddDays(30),
                ExpiryDate = dto.ValidUntil ?? DateTime.UtcNow.AddDays(30),
                TenantId = _currentUserService.TenantId ?? 0,
                AssetId = (dto.AssetId.HasValue && dto.AssetId.Value > 0) ? dto.AssetId : null,
                Currency = string.IsNullOrWhiteSpace(dto.Currency) || dto.Currency == "PKR" ? "USD" : dto.Currency,
                ExchangeRate = dto.ExchangeRate <= 0 ? 1 : dto.ExchangeRate,
                GlobalCommissionPct = dto.GlobalCommissionPct,
                GSTPercentage = dto.GSTPercentage,
                IncomeTaxPercentage = dto.IncomeTaxPercentage,
                Adjustment = dto.Adjustment,
                Notes = dto.Notes ?? string.Empty,
                PublicToken = Guid.NewGuid().ToString("N"),
                CreatedByUserId = _currentUserService.UserId ?? "System"
            };

            var activeItems = NormalizeTieredOrStandardItems(quotation, dto);
            await CalculateAndAddItemsAsync(quotation, activeItems);

            await _quotationRepository.AddQuoteWithItemsAsync(quotation);

            var userId = _currentUserService.UserId ?? "System";
            await _auditService.LogAsync(
                userId,
                "Quotation",
                quotation.Id,
                "Create",
                $"Estimate {quotation.QuoteNumber} created ({(quotation.IsTiered ? "Good/Better/Best" : "Standard")}).",
                "0.00",
                quotation.GrandTotal.ToString("N2")
            );

            return (await GetQuoteByIdAsync(quotation.Id))!;
        }

        public async Task<QuotationDto> UpdateQuoteAsync(int id, CreateQuotationDto dto)
        {
            var existingQuote = await _context.Quotations
                .Include(q => q.Items)
                .FirstOrDefaultAsync(q => q.Id == id);
            if (existingQuote == null) throw new Exception($"Quotation {id} not found");

            var oldGrandTotal = existingQuote.GrandTotal;
            var userId = _currentUserService.UserId ?? "System";

            var customerExists = await _context.Customers.AnyAsync(c => c.Id == dto.CustomerId);
            if (!customerExists)
                throw new KeyNotFoundException($"Customer ID {dto.CustomerId} does not exist.");

            if (dto.SiteId.HasValue && dto.SiteId > 0)
            {
                var siteExists = await _context.Sites.AnyAsync(s => s.Id == dto.SiteId);
                if (!siteExists) dto.SiteId = null;
            }
            else
            {
                dto.SiteId = null;
            }

            existingQuote.CustomerId = dto.CustomerId;
            existingQuote.SiteId = dto.SiteId;
            existingQuote.OpportunityId = (dto.OpportunityId.HasValue && dto.OpportunityId.Value > 0) ? dto.OpportunityId : null;
            existingQuote.Currency = string.IsNullOrWhiteSpace(dto.Currency) || dto.Currency == "PKR" ? "USD" : dto.Currency;
            existingQuote.ExchangeRate = dto.ExchangeRate <= 0 ? 1 : dto.ExchangeRate;
            existingQuote.GlobalCommissionPct = dto.GlobalCommissionPct;
            existingQuote.GSTPercentage = dto.GSTPercentage;
            existingQuote.IncomeTaxPercentage = dto.IncomeTaxPercentage;
            existingQuote.Adjustment = dto.Adjustment;
            if (dto.Notes != null) existingQuote.Notes = dto.Notes;
            if (dto.ValidUntil.HasValue) existingQuote.ValidUntil = dto.ValidUntil.Value;
            if (string.IsNullOrWhiteSpace(existingQuote.PublicToken))
                existingQuote.PublicToken = Guid.NewGuid().ToString("N");
            if (dto.SendImmediately && existingQuote.Status == QuotationStatus.Draft)
                existingQuote.Status = QuotationStatus.SentToCustomer;

            _context.QuotationsItem.RemoveRange(existingQuote.Items);
            existingQuote.Items.Clear();

            var activeItems = NormalizeTieredOrStandardItems(existingQuote, dto);
            await CalculateAndAddItemsAsync(existingQuote, activeItems);

            await _context.SaveChangesAsync();

            if (oldGrandTotal != existingQuote.GrandTotal)
            {
                await _auditService.LogAsync(
                    userId,
                    "Quotation",
                    id,
                    "Price Update",
                    "Grand Total changed due to item/tier updates.",
                    oldGrandTotal.ToString("N2"),
                    existingQuote.GrandTotal.ToString("N2")
                );
            }

            return (await GetQuoteByIdAsync(id))!;
        }

        public async Task<QuotationDto> SelectTierAsync(int id, string tierKey)
        {
            var quote = await _context.Quotations
                .Include(q => q.Items)
                .FirstOrDefaultAsync(q => q.Id == id);
            if (quote == null) throw new KeyNotFoundException("Estimate not found.");

            if (!quote.IsTiered || string.IsNullOrWhiteSpace(quote.TiersJson))
                throw new InvalidOperationException("This estimate does not have Good/Better/Best tiers.");

            var tiers = JsonSerializer.Deserialize<List<QuoteTierDto>>(quote.TiersJson, JsonOpts) ?? new List<QuoteTierDto>();
            var chosen = tiers.FirstOrDefault(t => string.Equals(t.Key, tierKey, StringComparison.OrdinalIgnoreCase))
                         ?? throw new InvalidOperationException($"Tier '{tierKey}' not found on estimate.");

            quote.SelectedTier = chosen.Key;
            _context.QuotationsItem.RemoveRange(quote.Items);
            quote.Items.Clear();

            var items = chosen.Items.Select(i => new CreateQuotationItemDto
            {
                Description = i.Description,
                Quantity = Math.Max(1, i.Quantity),
                UnitPrice = i.UnitPrice
            }).ToList();

            await CalculateAndAddItemsAsync(quote, items);
            await _context.SaveChangesAsync();
            return (await GetQuoteByIdAsync(id))!;
        }

        public async Task<QuotationDto?> GetQuoteByIdAsync(int id)
        {
            var quote = await _context.Quotations
                .Include(q => q.Customer)
                .Include(q => q.Site)
                .Include(q => q.Items)
                .FirstOrDefaultAsync(q => q.Id == id);
            if (quote == null) return null;

            if (string.IsNullOrWhiteSpace(quote.PublicToken))
            {
                quote.PublicToken = Guid.NewGuid().ToString("N");
                await _context.SaveChangesAsync();
            }

            return MapToDto(quote);
        }

        public async Task<IEnumerable<QuotationDto>> GetAllQuotesAsync()
        {
            var quotes = await _context.Quotations
                .Include(q => q.Customer)
                .Include(q => q.Site)
                .Include(q => q.Items)
                .OrderByDescending(q => q.Id)
                .ToListAsync();

            bool backfilled = false;
            foreach (var q in quotes)
            {
                if (string.IsNullOrWhiteSpace(q.PublicToken))
                {
                    q.PublicToken = Guid.NewGuid().ToString("N");
                    backfilled = true;
                }
            }
            if (backfilled) await _context.SaveChangesAsync();

            return quotes.Select(MapToDto).ToList();
        }

        public async Task DeleteQuoteAsync(int id)
        {
            var quote = await _quotationRepository.GetQuoteWithItemsAsync(id);
            if (quote != null)
            {
                var userId = _currentUserService.UserId ?? "System";
                await _auditService.LogAsync(
                    userId,
                    "Quotation",
                    id,
                    "Delete",
                    $"Quotation {quote.QuoteNumber} deleted.",
                    quote.GrandTotal.ToString("N2"),
                    "0.00"
                );

                await _quotationRepository.DeleteQuoteWithItemsAsync(id);
            }
        }

        private async Task CalculateAndAddItemsAsync(Quotation quote, List<CreateQuotationItemDto> itemDtos)
        {
            decimal runningSubTotal = 0;

            if (itemDtos != null)
            {
                foreach (var itemDto in itemDtos)
                {
                    int qty = itemDto.Quantity <= 0 ? 1 : itemDto.Quantity;
                    int? resolvedProductId = null;
                    string finalDescription;
                    decimal unitCost;
                    decimal appliedCommission = itemDto.ManualCommissionPct ?? quote.GlobalCommissionPct;
                    decimal finalSellingPrice;

                    if (itemDto.ProductId.HasValue && itemDto.ProductId.Value > 0)
                    {
                        var product = await _context.Products.FindAsync(itemDto.ProductId.Value);
                        if (product == null && !itemDto.UnitPrice.HasValue && string.IsNullOrWhiteSpace(itemDto.Description))
                        {
                            throw new Exception($"Product with ID {itemDto.ProductId} was not found.");
                        }

                        if (product != null)
                        {
                            resolvedProductId = product.Id;
                            finalDescription = !string.IsNullOrWhiteSpace(itemDto.Description)
                                ? itemDto.Description.Trim()
                                : (!string.IsNullOrEmpty(product.Description) ? product.Description : product.Name);
                            unitCost = product.Price * quote.ExchangeRate;
                            finalSellingPrice = itemDto.UnitPrice ?? (unitCost + (unitCost * (appliedCommission / 100m)));
                        }
                        else
                        {
                            finalDescription = itemDto.Description?.Trim() ?? "Service Item";
                            unitCost = itemDto.UnitPrice ?? 0m;
                            finalSellingPrice = itemDto.UnitPrice ?? 0m;
                        }
                    }
                    else
                    {
                        finalDescription = string.IsNullOrWhiteSpace(itemDto.Description)
                            ? "Field Service Line Item"
                            : itemDto.Description.Trim();
                        unitCost = itemDto.UnitPrice ?? 0m;
                        finalSellingPrice = itemDto.UnitPrice ?? 0m;
                    }

                    decimal lineTotal = Math.Round(finalSellingPrice * qty, 2);

                    quote.Items.Add(new QuotationItem
                    {
                        ProductId = resolvedProductId,
                        Description = finalDescription,
                        Quantity = qty,
                        TenantId = quote.TenantId != 0 ? quote.TenantId : (_currentUserService.TenantId ?? 0),
                        UnitCost = unitCost,
                        MarginPercentage = appliedCommission,
                        UnitPrice = finalSellingPrice,
                        LineTotal = lineTotal
                    });

                    runningSubTotal += lineTotal;
                }
            }

            quote.SubTotal = Math.Round(runningSubTotal, 2);
            quote.GSTAmount = Math.Round(quote.SubTotal * (quote.GSTPercentage / 100m), 2);
            quote.IncomeTaxAmount = Math.Round(quote.SubTotal * (quote.IncomeTaxPercentage / 100m), 2);
            quote.GrandTotal = quote.SubTotal + quote.GSTAmount + quote.IncomeTaxAmount + quote.Adjustment;
        }

        public static QuotationDto MapToDto(Quotation q)
        {
            List<QuoteTierDto> tiers = new();
            if (q.IsTiered && !string.IsNullOrWhiteSpace(q.TiersJson))
            {
                try
                {
                    tiers = JsonSerializer.Deserialize<List<QuoteTierDto>>(q.TiersJson, JsonOpts) ?? new List<QuoteTierDto>();
                }
                catch { /* ignore malformed historical JSON */ }
            }

            var custName = q.Customer != null
                ? (!string.IsNullOrWhiteSpace(q.Customer.CompanyName) ? q.Customer.CompanyName : q.Customer.Name)
                : "Unknown";

            return new QuotationDto
            {
                Id = q.Id,
                QuoteNumber = q.QuoteNumber,
                CustomerId = q.CustomerId,
                CustomerName = custName,
                CustomerPhone = q.Customer?.Phone,
                CustomerEmail = q.Customer?.Email,
                SiteName = q.Site?.Name ?? q.Customer?.SiteName,
                ValidUntil = q.ValidUntil,
                Status = q.Status.ToString(),
                CreatedAt = q.CreatedAt,
                Currency = string.IsNullOrWhiteSpace(q.Currency) || q.Currency == "PKR" ? "USD" : q.Currency,
                SubTotal = q.SubTotal,
                GSTPercentage = q.GSTPercentage,
                GSTAmount = q.GSTAmount,
                IncomeTaxPercentage = q.IncomeTaxPercentage,
                IncomeTaxAmount = q.IncomeTaxAmount,
                Adjustment = q.Adjustment,
                GrandTotal = q.GrandTotal,
                Notes = q.Notes,
                IsTiered = q.IsTiered,
                Tiers = tiers,
                SelectedTier = q.SelectedTier,
                PublicToken = q.PublicToken,
                AcceptedByName = q.AcceptedByName,
                ApprovedAt = q.ApprovedAt,
                Items = q.Items?.Where(i => !i.IsDeleted).Select(i => new QuotationItemDto
                {
                    Id = i.Id,
                    ProductId = i.ProductId ?? 0,
                    Description = i.Description,
                    Quantity = i.Quantity,
                    UnitPrice = i.UnitPrice,
                    LineTotal = i.LineTotal
                }).ToList() ?? new List<QuotationItemDto>()
            };
        }

        public async Task<string> SubmitForApprovalAsync(int id)
        {
            var q = await _context.Quotations.FindAsync(id);
            if (q == null) throw new Exception("Not found");

            if (q.Status != QuotationStatus.Draft)
                throw new Exception("Only Drafts can be submitted.");

            q.Status = QuotationStatus.PendingApproval;
            await _context.SaveChangesAsync();

            var submitterUserId = _currentUserService.UserId;
            var submitterName = "Team Member";
            if (!string.IsNullOrEmpty(submitterUserId))
            {
                var submitter = await _userManager.FindByIdAsync(submitterUserId);
                if (submitter != null) submitterName = submitter.FullName;
            }

            var currentTenantId = _currentUserService.TenantId ?? 0;
            var admins = await _userManager.GetUsersInRoleAsync("Admin");
            var managers = await _userManager.GetUsersInRoleAsync("Manager");
            var recipients = admins.Concat(managers)
                                   .Where(u => u.TenantId == currentTenantId)
                                   .DistinctBy(u => u.Id)
                                   .ToList();

            var notificationTitle = "Estimate Submitted";
            var notificationMsg = $"{submitterName} submitted Estimate #{q.QuoteNumber} for approval.";

            foreach (var user in recipients)
            {
                await _notificationService.CreateNotificationAsync(
                    userId: user.Id,
                    title: notificationTitle,
                    message: notificationMsg,
                    type: "Quotation",
                    targetId: q.Id
                );
            }

            return "Estimate submitted for approval.";
        }

        public async Task<string> ApproveAsync(int id, string userId)
        {
            var q = await _context.Quotations
                .Include(q => q.Customer)
                .FirstOrDefaultAsync(x => x.Id == id);

            if (q == null) throw new KeyNotFoundException("Quotation not found.");

            if (q.Status == QuotationStatus.Converted)
                throw new Exception("Estimate has already been converted.");

            var contentToSign = $"QUOTE-ID:{q.Id}|AMOUNT:{q.GrandTotal:N2}|DATE:{q.CreatedAt:yyyy-MM-dd}|USER:{userId}";
            try
            {
                await _digitalSignatureService.SignDocumentAsync("Quotation", q.Id, contentToSign, userId ?? "System");
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[QUOTE-SIGN] Non-blocking signature note: {ex.Message}");
            }

            q.Status = QuotationStatus.Approved;
            q.ApprovedByUserId = userId;
            q.ApprovedAt = DateTime.UtcNow;
            q.ReviewerComments = null;

            await _context.SaveChangesAsync();

            if (q.Customer != null && !string.IsNullOrEmpty(q.Customer.Email))
            {
                var customerEmail = q.Customer.Email;
                var customerName = q.Customer.Name;
                var quoteNum = q.QuoteNumber;
                var grandTotal = q.GrandTotal.ToString("N2");

                await _queue.QueueBackgroundWorkItemAsync(async (serviceProvider, token) =>
                {
                    var emailService = serviceProvider.GetRequiredService<IEmailService>();
                    var emailBody = EmailTemplateBuilder.BuildApprovedTemplate(customerName, quoteNum, grandTotal);
                    await emailService.SendEmailAsync(customerEmail, $"Estimate #{quoteNum} Approved", emailBody);
                }, $"Email-Quote-{q.QuoteNumber}");
            }

            return "Estimate Approved!";
        }

        public async Task<string> RejectAsync(int id, string comment)
        {
            var q = await _context.Quotations.FindAsync(id);
            if (q == null) throw new KeyNotFoundException("Estimate not found.");

            q.Status = QuotationStatus.Draft;
            q.ReviewerComments = comment;

            await _context.SaveChangesAsync();
            return "Estimate returned to Draft.";
        }

        public async Task UpdateQuotationAsync(int id, UpdateQuotationRequest request)
        {
            var q = await _context.Quotations
                                  .Include(x => x.Items)
                                  .FirstOrDefaultAsync(x => x.Id == id);
            if (q == null) throw new KeyNotFoundException("Estimate not found.");

            if (q.Status != QuotationStatus.Draft && q.Status != QuotationStatus.Rejected && q.Status != QuotationStatus.SentToCustomer)
                throw new InvalidOperationException("Cannot edit a locked Estimate.");

            q.CustomerId = request.CustomerId;
            q.ValidUntil = request.ValidUntil;
            q.Currency = string.IsNullOrWhiteSpace(request.Currency) || request.Currency == "PKR" ? "USD" : request.Currency;
            q.SiteId = request.SiteId;
            q.GSTPercentage = request.GSTPercentage;
            q.IncomeTaxPercentage = request.IncomeTaxPercentage;
            q.Adjustment = request.Adjustment;

            _context.QuotationsItem.RemoveRange(q.Items);
            q.Items = request.Items.Select(i => new QuotationItem
            {
                Description = i.Description,
                Quantity = i.Quantity,
                UnitPrice = i.UnitPrice,
                LineTotal = i.Quantity * i.UnitPrice,
                TenantId = q.TenantId
            }).ToList();

            decimal subTotal = q.Items.Sum(x => x.Quantity * x.UnitPrice);
            decimal gstAmount = (subTotal * q.GSTPercentage) / 100m;
            decimal incomeTaxAmount = (subTotal * q.IncomeTaxPercentage) / 100m;

            q.SubTotal = subTotal;
            q.GSTAmount = gstAmount;
            q.IncomeTaxAmount = incomeTaxAmount;
            q.GrandTotal = subTotal + gstAmount + incomeTaxAmount + q.Adjustment;

            await _context.SaveChangesAsync();
        }

        public async Task<int> CreateQuoteFromFailureAsync(ConvertFailureToQuoteDto dto, string userId)
        {
            var workOrder = await _context.WorkOrders
                .AsNoTracking()
                .FirstOrDefaultAsync(w => w.Id == dto.WorkOrderId);

            if (workOrder == null) throw new KeyNotFoundException("Work Order not found.");

            var quote = new Quotation
            {
                CustomerId = workOrder.CustomerId,
                QuoteNumber = $"Q-REP-{DateTime.UtcNow:yyyyMMdd}-{Random.Shared.Next(100, 999)}",
                IssueDate = DateTime.UtcNow,
                ExpiryDate = DateTime.UtcNow.AddDays(14),
                ValidUntil = DateTime.UtcNow.AddDays(14),
                Currency = "USD",
                Status = QuotationStatus.Draft,
                Notes = $"Repair Estimate generated from Job #{workOrder.JobNumber}",
                PublicToken = Guid.NewGuid().ToString("N"),
                CreatedByUserId = userId ?? "System",
                TenantId = workOrder.TenantId
            };

            decimal runningTotal = 0;
            foreach (var item in dto.Items)
            {
                var lineTotal = item.Quantity * item.UnitPrice;
                quote.Items.Add(new QuotationItem
                {
                    ProductId = item.ProductId > 0 ? item.ProductId : null,
                    Quantity = item.Quantity,
                    UnitPrice = item.UnitPrice,
                    LineTotal = lineTotal,
                    Description = item.Description,
                    TenantId = workOrder.TenantId
                });
                runningTotal += lineTotal;
            }

            quote.SubTotal = runningTotal;
            quote.GrandTotal = runningTotal;

            _context.Quotations.Add(quote);
            await _context.SaveChangesAsync();

            return quote.Id;
        }
    }
}
