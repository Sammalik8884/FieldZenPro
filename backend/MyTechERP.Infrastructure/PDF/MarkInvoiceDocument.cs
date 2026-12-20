using MytechERP.domain.Entities.Finance;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;
using System;

namespace MyTechERP.Infrastructure.PDF
{
    public class PdfBrandOptions
    {
        public string CompanyName { get; set; } = "FieldZenPro";
        public string Tagline { get; set; } = "Field Service Operations";
        public string Phone { get; set; } = string.Empty;
        public string Email { get; set; } = "fieldzenpro@gmail.com";
        public string AddressLine1 { get; set; } = string.Empty;
        public string CityStateZip { get; set; } = string.Empty;
    }

    public class MarkInvoiceDocument : IDocument
    {
        public Invoice Invoice { get; }
        public MytechERP.domain.Entities.WorkOrder? WorkOrder { get; }
        public PdfBrandOptions Brand { get; }

        private static readonly Color BrandColor = Color.FromHex("#1E3A8A");
        private static readonly Color AccentOrange = Color.FromHex("#F97316");
        private static readonly Color LightBrandColor = Color.FromHex("#EFF6FF");
        private static readonly Color GreyText = Colors.Grey.Darken2;
        private static readonly Color LightBorder = Colors.Grey.Lighten2;

        public MarkInvoiceDocument(
            Invoice invoice,
            MytechERP.domain.Entities.WorkOrder? workOrder = null,
            PdfBrandOptions? brand = null)
        {
            Invoice = invoice;
            WorkOrder = workOrder;
            Brand = SanitizeBrand(brand);
        }

        private static PdfBrandOptions SanitizeBrand(PdfBrandOptions? input)
        {
            var rawName = (input?.CompanyName ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(rawName)
                || rawName.IndexOf("acumen", StringComparison.OrdinalIgnoreCase) >= 0
                || rawName.Equals("My Service Company", StringComparison.OrdinalIgnoreCase)
                || rawName.Equals("Your Field Service Workspace", StringComparison.OrdinalIgnoreCase))
            {
                rawName = "FieldZenPro";
            }

            var rawAddr = (input?.AddressLine1 ?? string.Empty).Trim();
            if (rawAddr.IndexOf("1958 Washington", StringComparison.OrdinalIgnoreCase) >= 0
                || rawAddr.IndexOf("acumen", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                rawAddr = string.Empty;
            }

            var rawPhone = (input?.Phone ?? string.Empty).Trim();
            if (rawPhone.IndexOf("245-0780", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                rawPhone = string.Empty;
            }

            var rawEmail = (input?.Email ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(rawEmail)
                || rawEmail.IndexOf("acumen", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                rawEmail = "fieldzenpro@gmail.com";
            }

            var rawCityStateZip = (input?.CityStateZip ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(rawAddr) && rawCityStateZip.IndexOf("Portland, ME 04103", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                rawCityStateZip = string.Empty;
            }

            return new PdfBrandOptions
            {
                CompanyName = rawName,
                Tagline = string.IsNullOrWhiteSpace(input?.Tagline) ? "Field Service Operations" : input!.Tagline.Trim(),
                Phone = rawPhone,
                Email = rawEmail,
                AddressLine1 = rawAddr,
                CityStateZip = rawCityStateZip
            };
        }

        private static string CleanCustomerName(string? name)
        {
            if (string.IsNullOrWhiteSpace(name)) return "Standard Customer";
            var cleaned = name.Trim('\uFEFF', '\uFFFD', ' ');
            while (cleaned.StartsWith("? ")) cleaned = cleaned.Substring(2).Trim();
            return string.IsNullOrWhiteSpace(cleaned) ? "Standard Customer" : cleaned;
        }

        public DocumentMetadata GetMetadata() => DocumentMetadata.Default;

        public void Compose(IDocumentContainer container)
        {
            container.Page(page =>
            {
                page.Size(PageSizes.A4);
                page.Margin(30);
                page.DefaultTextStyle(x => x.FontFamily(Fonts.Arial).FontSize(9).FontColor(Colors.Black));

                page.Header().Element(ComposeHeader);
                page.Content().Element(ComposeContent);
                page.Footer().Element(ComposeFooter);
            });
        }

        void ComposeHeader(IContainer container)
        {
            container.PaddingBottom(15).Row(row =>
            {
                row.RelativeItem().Column(col =>
                {
                    if (Brand.CompanyName.Equals("FieldZenPro", StringComparison.OrdinalIgnoreCase))
                    {
                        col.Item().Text(txt =>
                        {
                            txt.Span("Field").FontSize(22).Bold().FontColor(BrandColor);
                            txt.Span("Zen").FontSize(22).Bold().FontColor(AccentOrange);
                            txt.Span("Pro").FontSize(22).Bold().FontColor(BrandColor);
                        });
                    }
                    else
                    {
                        col.Item().Text(Brand.CompanyName).FontSize(20).Bold().FontColor(BrandColor);
                    }

                    col.Item().Text(Brand.Tagline).FontSize(11).SemiBold().FontColor(GreyText);
                    if (!string.IsNullOrWhiteSpace(Brand.Phone))
                    {
                        col.Item().Text(Brand.Phone).FontSize(11).Bold().FontColor(BrandColor);
                    }
                    else if (!string.IsNullOrWhiteSpace(Brand.Email))
                    {
                        col.Item().Text(Brand.Email).FontSize(10).SemiBold().FontColor(BrandColor);
                    }
                });

                row.ConstantItem(160).AlignRight().Column(col =>
                {
                    col.Item().AlignRight().Text("SERVICE INVOICE").FontSize(12).Bold().FontColor(BrandColor);
                    col.Item().AlignRight().Text("fieldzenpro.com").FontSize(8.5f).FontColor(GreyText);
                });
            });
        }

        void ComposeContent(IContainer container)
        {
            var customerDisplay = CleanCustomerName(Invoice.Customer?.Name);
            container.Column(col =>
            {
                col.Item().Row(row =>
                {
                    row.RelativeItem().PaddingRight(10).Table(table =>
                    {
                        table.ColumnsDefinition(columns =>
                        {
                            columns.ConstantColumn(100);
                            columns.RelativeColumn();
                        });

                        table.Cell().Element(HeaderLabel).Text("To");
                        table.Cell().Element(HeaderValue).Text(customerDisplay).FontColor(BrandColor).Bold();

                        table.Cell().Element(SubLabel).Text("Contact");
                        table.Cell().Element(SubValue).Text(Invoice.Customer?.Phone ?? Invoice.Customer?.Email ?? "N/A").Bold();

                        table.Cell().Element(SubLabel).Text("Address");
                        table.Cell().Element(SubValue).Text(Invoice.Customer?.Address ?? "N/A").Bold();
                    });

                    row.RelativeItem().PaddingLeft(10).Table(table =>
                    {
                        table.ColumnsDefinition(columns =>
                        {
                            columns.ConstantColumn(100);
                            columns.RelativeColumn();
                        });

                        table.Cell().Element(HeaderLabel).Text("Invoice #");
                        table.Cell().Element(HeaderValue).Text(Invoice.InvoiceNumber).FontColor(BrandColor).Bold();

                        table.Cell().Element(SubLabel).Text("Date");
                        table.Cell().Element(SubValue).Text(Invoice.IssueDate.ToString("dd-MMM-yyyy")).Bold();

                        table.Cell().Element(SubLabel).Text("Due Date");
                        table.Cell().Element(SubValue).Text(Invoice.DueDate.ToString("dd-MMM-yyyy")).Bold();
                    });
                });

                col.Item().PaddingTop(20).Background(BrandColor).Padding(5).AlignCenter().Text($"INVOICE FOR: {customerDisplay.ToUpperInvariant()}")
                    .Bold().FontColor(Colors.White).FontSize(11);

                col.Item().PaddingTop(10).Element(ComposeTable);

                col.Item().Row(row =>
                {
                    row.RelativeItem();
                    row.ConstantItem(250).Element(ComposeSummary);
                });

                col.Item().PaddingTop(25).Element(ComposeNotes);
                col.Item().PaddingTop(15).Element(ComposeTerms);
            });
        }

        void ComposeTable(IContainer container)
        {
            container.Table(table =>
            {
                table.ColumnsDefinition(columns =>
                {
                    columns.ConstantColumn(30);
                    columns.RelativeColumn();
                    columns.ConstantColumn(40);
                    columns.ConstantColumn(75);
                    columns.ConstantColumn(85);
                });

                table.Header(header =>
                {
                    header.Cell().Element(HeaderCellStyle).Text("Sr.#");
                    header.Cell().Element(HeaderCellStyle).Text("Service / Part Description");
                    header.Cell().Element(HeaderCellStyle).AlignCenter().Text("Qty");
                    header.Cell().Element(HeaderCellStyle).AlignRight().Text("Rate (USD)");
                    header.Cell().Element(HeaderCellStyle).AlignRight().Text("Amount (USD)");
                });

                int i = 1;
                foreach (var item in Invoice.Items)
                {
                    table.Cell().Element(CellStyle).Text(i++.ToString());
                    table.Cell().Element(CellStyle).Text(item.Description);
                    table.Cell().Element(CellStyle).AlignCenter().Text(item.Quantity.ToString());
                    table.Cell().Element(CellStyle).AlignRight().Text(item.UnitPrice.ToString("N2"));
                    table.Cell().Element(CellStyle).AlignRight().Text((item.TotalPrice > 0 ? item.TotalPrice : item.Total).ToString("N2"));
                }
            });
        }

        void ComposeSummary(IContainer container)
        {
            container.PaddingTop(10).Table(table =>
            {
                table.ColumnsDefinition(columns =>
                {
                    columns.RelativeColumn();
                    columns.ConstantColumn(90);
                });

                table.Header(header =>
                {
                    header.Cell().Element(SummaryHeaderStyle).Text("Description");
                    header.Cell().Element(SummaryHeaderStyle).AlignRight().Text("Amount");
                });

                table.Cell().Element(SummaryCellStyle).Text("SUB Total");
                table.Cell().Element(SummaryCellStyle).AlignRight().Text(Invoice.SubTotal.ToString("N2"));

                if (Invoice.TaxAmount > 0)
                {
                    table.Cell().Element(SummaryCellStyle).Text("Tax Amount");
                    table.Cell().Element(SummaryCellStyle).AlignRight().Text(Invoice.TaxAmount.ToString("N2"));
                }

                if (Invoice.AmountPaid > 0)
                {
                    table.Cell().Element(SummaryCellStyle).Text("Amount Paid").FontColor(Colors.Green.Darken2);
                    table.Cell().Element(SummaryCellStyle).AlignRight().Text(Invoice.AmountPaid.ToString("N2")).FontColor(Colors.Green.Darken2);
                }

                table.Cell().Element(SummaryCellStyle).Text("GRAND TOTAL (USD)").Bold();
                table.Cell().Element(SummaryCellStyle).AlignRight().Text(Invoice.TotalAmount.ToString("N2")).Bold();

                if (Invoice.AmountPaid > 0)
                {
                    var balance = Invoice.TotalAmount - Invoice.AmountPaid;
                    table.Cell().Element(SummaryCellStyle).Text("BALANCE DUE").Bold().FontColor(balance > 0 ? Colors.Red.Darken2 : Colors.Black);
                    table.Cell().Element(SummaryCellStyle).AlignRight().Text(balance.ToString("N2")).Bold().FontColor(balance > 0 ? Colors.Red.Darken2 : Colors.Black);
                }
            });
        }

        void ComposeNotes(IContainer container)
        {
            var hasWorkPerformed = WorkOrder != null && !string.IsNullOrWhiteSpace(WorkOrder.TechnicianNotes);
            var hasTechNotes = !string.IsNullOrWhiteSpace(Invoice.TechnicianNotes);

            if (!hasWorkPerformed && !hasTechNotes) return;

            container.Column(col =>
            {
                if (hasWorkPerformed)
                {
                    col.Item().PaddingBottom(15).Column(c =>
                    {
                        c.Item().PaddingBottom(3).BorderBottom(1).BorderColor(LightBorder).Text("WORK PERFORMED / SUMMARY").Bold().FontSize(10).FontColor(BrandColor);
                        c.Item().PaddingTop(5).Text(WorkOrder!.TechnicianNotes).FontSize(9).FontColor(Colors.Black);
                    });
                }

                if (hasTechNotes)
                {
                    col.Item().PaddingBottom(15).Column(c =>
                    {
                        c.Item().PaddingBottom(3).BorderBottom(1).BorderColor(LightBorder).Text("TECHNICIAN'S NOTES / RECOMMENDATIONS").Bold().FontSize(10).FontColor(BrandColor);
                        c.Item().PaddingTop(5).Text(Invoice.TechnicianNotes).FontSize(9).FontColor(Colors.Black);
                    });
                }
            });
        }

        void ComposeTerms(IContainer container)
        {
            container.Column(col =>
            {
                col.Item().PaddingBottom(3).BorderBottom(1).BorderColor(LightBorder).Text("TERMS & CONDITIONS").Bold().FontSize(10).FontColor(BrandColor);

                void AddTerm(string title, params string[] points)
                {
                    col.Item().PaddingTop(5).Text(title).Bold().FontSize(8).FontColor(BrandColor);
                    foreach (var p in points)
                    {
                        col.Item().PaddingLeft(5).Text($"- {p}").FontSize(8);
                    }
                }

                AddTerm("Payment Terms:",
                    "Payment is due upon completion unless otherwise stated.",
                    "Thank you for your business."
                );

                col.Item().PaddingTop(15).Background(LightBrandColor).BorderLeft(3).BorderColor(BrandColor).Padding(10).Column(c =>
                {
                    c.Item().Text("Issued By:").Bold().FontSize(10).FontColor(BrandColor);
                    c.Item().Text(Brand.CompanyName).Bold().FontSize(9);
                    if (!string.IsNullOrWhiteSpace(Brand.AddressLine1))
                        c.Item().Text(Brand.AddressLine1).FontSize(9);
                    if (!string.IsNullOrWhiteSpace(Brand.CityStateZip))
                        c.Item().Text(Brand.CityStateZip).FontSize(9);
                    if (!string.IsNullOrWhiteSpace(Brand.Phone))
                        c.Item().Text(Brand.Phone).FontSize(9);
                    if (!string.IsNullOrWhiteSpace(Brand.Email))
                        c.Item().Text(Brand.Email).FontSize(9);
                });
            });
        }

        void ComposeFooter(IContainer container)
        {
            container.Column(col =>
            {
                col.Item().LineHorizontal(2).LineColor(BrandColor);
                col.Item().PaddingTop(5).Row(row =>
                {
                    row.RelativeItem().Text($"Powered by FieldZenPro").FontSize(8).FontColor(GreyText);
                    row.RelativeItem().AlignRight().Text(x =>
                    {
                        x.Span("Page ");
                        x.CurrentPageNumber();
                        x.Span(" of ");
                        x.TotalPages();
                    });
                });
            });
        }

        static IContainer HeaderLabel(IContainer container) => container.Border(1).BorderColor(Colors.White).Background(BrandColor).PaddingVertical(3).PaddingHorizontal(5).DefaultTextStyle(x => x.FontColor(Colors.White).Bold());
        static IContainer HeaderValue(IContainer container) => container.Border(1).BorderColor(LightBorder).Background(Colors.White).PaddingVertical(3).PaddingHorizontal(5);
        static IContainer SubLabel(IContainer container) => container.Border(1).BorderColor(Colors.White).Background(LightBrandColor).PaddingVertical(3).PaddingHorizontal(5).DefaultTextStyle(x => x.FontColor(GreyText).SemiBold());
        static IContainer SubValue(IContainer container) => container.Border(1).BorderColor(LightBorder).Background(Colors.White).PaddingVertical(3).PaddingHorizontal(5);

        static IContainer HeaderCellStyle(IContainer container)
        {
            return container
                .Background(BrandColor)
                .Border(1)
                .BorderColor(Colors.White)
                .PaddingVertical(4)
                .PaddingHorizontal(5)
                .DefaultTextStyle(x => x.FontColor(Colors.White).Bold());
        }

        static IContainer CellStyle(IContainer container)
        {
            return container
                .Border(1)
                .BorderColor(LightBorder)
                .PaddingVertical(4)
                .PaddingHorizontal(5);
        }

        static IContainer SummaryHeaderStyle(IContainer container)
        {
            return container
                .Background(BrandColor)
                .Border(1)
                .BorderColor(Colors.White)
                .PaddingVertical(3)
                .PaddingHorizontal(5)
                .DefaultTextStyle(x => x.FontColor(Colors.White).Bold());
        }

        static IContainer SummaryCellStyle(IContainer container)
        {
            return container
                .Border(1)
                .BorderColor(LightBorder)
                .PaddingVertical(3)
                .PaddingHorizontal(5);
        }
    }
}
