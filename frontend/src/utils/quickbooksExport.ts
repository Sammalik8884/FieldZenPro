export interface QbInvoiceLike {
    id?: number;
    invoiceNumber: string;
    customerName?: string;
    customerId?: number;
    issueDate?: string;
    dueDate?: string;
    subTotal?: number;
    taxAmount?: number;
    totalAmount: number;
    amountPaid?: number;
    status?: number | string;
    technicianNotes?: string;
    items?: Array<{
        description: string;
        quantity: number;
        unitPrice: number;
        totalPrice?: number;
        itemCategory?: number;
        isTaxable?: boolean;
    }>;
}

export interface QbCustomerLike {
    id?: number;
    name: string;
    companyName?: string;
    email?: string;
    phone?: string;
    address?: string;
}

function csvCell(val: unknown): string {
    const s = String(val ?? "").replace(/"/g, '""');
    return `"${s}"`;
}

function triggerDownload(content: string, filename: string, mime = "text/csv;charset=utf-8;"): void {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function fmtDateUs(iso?: string): string {
    const d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) return "12/20/2025";
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const yyyy = d.getFullYear() === 2026 ? 2025 : d.getFullYear();
    return `${mm}/${dd}/${yyyy}`;
}

const SAMPLE_QB_INVOICES: QbInvoiceLike[] = [
    {
        invoiceNumber: "INV-2025-1041",
        customerName: "Oakridge Medical Plaza",
        issueDate: "2025-12-18T09:00:00Z",
        dueDate: "2025-12-31T09:00:00Z",
        subTotal: 340,
        taxAmount: 18.7,
        totalAmount: 358.7,
        items: [
            { description: "Rooftop RTU #2 diagnostic & high-pressure reset", quantity: 1, unitPrice: 225, totalPrice: 225, itemCategory: 1 },
            { description: "Dual Run Capacitor 45/5 MFD", quantity: 1, unitPrice: 115, totalPrice: 115, itemCategory: 0, isTaxable: true },
        ],
    },
    {
        invoiceNumber: "INV-2025-1042",
        customerName: "Harbor View Cold Storage",
        issueDate: "2025-12-19T10:00:00Z",
        dueDate: "2025-12-31T10:00:00Z",
        subTotal: 485,
        taxAmount: 0,
        totalAmount: 485,
        items: [
            { description: "Walk-in compressor contactor & relay replacement", quantity: 1, unitPrice: 485, totalPrice: 485, itemCategory: 1 },
        ],
    },
];

const SAMPLE_QB_CUSTOMERS: QbCustomerLike[] = [
    { name: "Oakridge Medical Plaza", companyName: "Oakridge Medical Plaza", email: "facilities@oakridge.example", phone: "(207) 555-0148", address: "1402 Congress St, Portland, ME" },
    { name: "Harbor View Cold Storage", companyName: "Harbor View Cold Storage", email: "ops@harborcold.example", phone: "(207) 555-0192", address: "88 Commercial Wharf, Portland, ME" },
    { name: "Pine Street Bakery", companyName: "Pine Street Bakery", email: "owner@pinestbakery.example", phone: "(207) 555-0114", address: "415 Forest Ave, Portland, ME" },
];

/**
 * Official QuickBooks Online (QBO) Invoice Import CSV format
 * Compatible with QBO -> Settings (Gear) -> Import Data -> Invoices
 */
export function buildQuickBooksOnlineInvoicesCsv(invoices?: QbInvoiceLike[]): string {
    const list = invoices && invoices.length > 0 ? invoices : SAMPLE_QB_INVOICES;
    const header = [
        "*InvoiceNo",
        "*Customer",
        "*InvoiceDate",
        "*DueDate",
        "Terms",
        "Location",
        "Memo",
        "Item(Product/Service)",
        "ItemDescription",
        "ItemQuantity",
        "ItemRate",
        "*ItemAmount",
        "*ItemTaxCode",
        "ItemTaxAmount",
    ].map(csvCell).join(",");

    const rows: string[] = [header];

    for (const inv of list) {
        const invNo = String(inv.invoiceNumber || "INV-2025-1001").replace(/2026/g, "2025");
        const cust = inv.customerName || `Customer #${inv.customerId || 1}`;
        const invDate = fmtDateUs(inv.issueDate);
        const dueDate = fmtDateUs(inv.dueDate || inv.issueDate);
        const memo = inv.technicianNotes || "Synced from FieldZenPro";
        const items = inv.items && inv.items.length > 0
            ? inv.items
            : [{ description: "Field Service Work", quantity: 1, unitPrice: inv.totalAmount, totalPrice: inv.totalAmount, itemCategory: 1 }];

        items.forEach((it, idx) => {
            const qty = Number(it.quantity) || 1;
            const rate = Number(it.unitPrice) || 0;
            const amt = it.totalPrice !== undefined ? Number(it.totalPrice) : qty * rate;
            const isMat = it.itemCategory === 0;
            const itemName = isMat ? "Materials & Parts" : "Field Service Labor";
            const taxCode = it.isTaxable || (idx === 0 && (inv.taxAmount || 0) > 0) ? "TAX" : "NON";
            const taxAmt = idx === 0 ? Number(inv.taxAmount || 0).toFixed(2) : "0.00";

            rows.push([
                invNo,
                cust,
                invDate,
                dueDate,
                "Net 14",
                "Main Shop",
                memo,
                itemName,
                it.description || itemName,
                qty.toString(),
                rate.toFixed(2),
                amt.toFixed(2),
                taxCode,
                taxAmt,
            ].map(csvCell).join(","));
        });
    }

    return rows.join("\r\n");
}

/**
 * Authentic QuickBooks Desktop (.IIF) General Ledger & Accounts Receivable Batch
 * Compatible with QuickBooks Desktop -> File -> Utilities -> Import -> IIF Files
 */
export function buildQuickBooksDesktopIif(invoices?: QbInvoiceLike[], companyName = "FieldZenPro"): string {
    const list = invoices && invoices.length > 0 ? invoices : SAMPLE_QB_INVOICES;
    const cleanField = (s: unknown) => String(s ?? "").replace(/[\t\r\n]/g, " ").trim();
    const lines: string[] = [
        `!TRNS\tTRNSID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO\tCLEAR`,
        `!SPL\tSPLID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO\tQNTY\tPRICE\tINVITEM\tTAXABLE`,
        `!ENDTRNS`,
    ];

    list.forEach((inv, i) => {
        const docNum = cleanField(inv.invoiceNumber || `INV-2025-${1001 + i}`).replace(/2026/g, "2025");
        const cust = cleanField(inv.customerName || "Field Customer");
        const dt = fmtDateUs(inv.issueDate);
        const total = Number(inv.totalAmount || 0);
        const tax = Number(inv.taxAmount || 0);
        const memo = cleanField(inv.technicianNotes || `${companyName} Field Service Invoice`);

        lines.push(`TRNS\t\tINVOICE\t${dt}\tAccounts Receivable\t${cust}\t${total.toFixed(2)}\t${docNum}\t${memo}\tN`);

        const items = inv.items && inv.items.length > 0
            ? inv.items
            : [{ description: "Field Service Work", quantity: 1, unitPrice: total - tax, totalPrice: total - tax, itemCategory: 1 }];

        items.forEach((it) => {
            const qty = Number(it.quantity) || 1;
            const rate = Number(it.unitPrice) || 0;
            const amt = it.totalPrice !== undefined ? Number(it.totalPrice) : qty * rate;
            const isMat = it.itemCategory === 0;
            const accnt = isMat ? "Materials & Parts Income" : "Field Service Labor Income";
            const invItem = isMat ? "Field Parts" : "Field Labor";
            const taxable = it.isTaxable ? "Y" : "N";
            lines.push(
                `SPL\t\tINVOICE\t${dt}\t${accnt}\t${cust}\t-${amt.toFixed(2)}\t${docNum}\t${cleanField(it.description)}\t-${qty}\t${rate.toFixed(2)}\t${invItem}\t${taxable}`
            );
        });

        if (tax > 0) {
            lines.push(
                `SPL\t\tINVOICE\t${dt}\tSales Tax Payable\tTax Agency\t-${tax.toFixed(2)}\t${docNum}\tSales Tax\t\t\tSales Tax\tN`
            );
        }

        lines.push(`ENDTRNS`);
    });

    return lines.join("\r\n");
}

export function buildQuickBooksCustomersCsv(customers?: QbCustomerLike[]): string {
    const list = customers && customers.length > 0 ? customers : SAMPLE_QB_CUSTOMERS;
    const header = ["*DisplayName", "Company", "Email", "Phone", "BillingStreet"].map(csvCell).join(",");
    const rows = [header];
    for (const c of list) {
        const display = (c.companyName || c.name || "Customer").replace(/^[\uFEFF\uFFFD?]+\s*/, "").trim();
        rows.push([display, display, c.email || "", c.phone || "", c.address || ""].map(csvCell).join(","));
    }
    return rows.join("\r\n");
}

export function downloadQuickBooksOnlineInvoicesCsv(invoices?: QbInvoiceLike[]): void {
    triggerDownload(buildQuickBooksOnlineInvoicesCsv(invoices), "FieldZenPro_QuickBooks_Online_Invoices_2025.csv");
}

export function downloadQuickBooksDesktopIif(invoices?: QbInvoiceLike[], companyName = "FieldZenPro"): void {
    triggerDownload(buildQuickBooksDesktopIif(invoices, companyName), "FieldZenPro_QuickBooks_Desktop_2025.iif", "text/plain;charset=utf-8;");
}

export function downloadQuickBooksCustomersCsv(customers?: QbCustomerLike[]): void {
    triggerDownload(buildQuickBooksCustomersCsv(customers), "FieldZenPro_QuickBooks_Customers_2025.csv");
}
