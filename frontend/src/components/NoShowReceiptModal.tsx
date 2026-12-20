import { useState } from "react";
import { X, Printer, Loader2, AlertTriangle, ExternalLink } from "lucide-react";
import { noShowReceiptService, NoShowReceiptDto } from "../services/companyService";
import { useTenantCustomization } from "../contexts/TenantCustomizationContext";
import { toast } from "react-hot-toast";
import { ModalPortal } from "./common/ModalPortal";

function cleanBrandName(raw?: string | null, fallback?: string | null): string {
    const candidate = (raw || fallback || "").trim();
    if (!candidate || /acumen/i.test(candidate)) return "FieldZenPro";
    return candidate;
}

interface NoShowReceiptModalProps {
    workOrderId: number;
    customerName: string;
    onClose: () => void;
}

// taxRate may be stored as 5.5 (percent) or 0.055 (decimal) — normalise to display %
function displayTaxRate(rate: number): string {
    // If > 1, it's already a percentage value (e.g. 5.5)
    // If <= 1, it's a decimal (e.g. 0.055) — multiply by 100
    const pct = rate > 1 ? rate : rate * 100;
    return pct.toFixed(1);
}

export const NoShowReceiptModal = ({ workOrderId, customerName, onClose }: NoShowReceiptModalProps) => {
    const { profile } = useTenantCustomization();
    const [loading, setLoading] = useState(false);
    const [receipt, setReceipt] = useState<NoShowReceiptDto | null>(null);

    const handleGenerate = async () => {
        setLoading(true);
        try {
            const data = await noShowReceiptService.generate(workOrderId);
            setReceipt(data);
            if (data.isExisting) {
                toast('A No Show receipt already exists for this work order. Showing existing receipt.', {
                    icon: '⚠️',
                    duration: 5000,
                });
            }
        } catch (err: any) {
            toast.error(err?.response?.data?.error ?? "Failed to generate receipt.");
        } finally {
            setLoading(false);
        }
    };

    const handlePrint = () => {
        const win = window.open("", "_blank", "width=480,height=680");
        if (!win || !receipt) return;
        win.document.write(buildPrintHtml(receipt, profile?.companyName));
        win.document.close();
        win.focus();
        setTimeout(() => win.print(), 400);
    };

    return (
        <ModalPortal>
        <div className="fixed inset-0 z-[200] overflow-y-auto bg-black/60 backdrop-blur-sm">
            <div className="flex min-h-full items-center justify-center p-4">
            <div className="bg-card rounded-2xl border border-border shadow-2xl w-full max-w-sm my-auto">
                {/* Header — always visible */}
                <div className="flex items-center justify-between p-5 border-b border-border sticky top-0 bg-card rounded-t-2xl z-10">
                    <div>
                        <h2 className="font-bold text-foreground">No Show Receipt</h2>
                        <p className="text-xs text-muted-foreground mt-0.5">{customerName || "Customer"}</p>
                    </div>
                    <button onClick={onClose} className="p-2 rounded-lg hover:bg-secondary/50 text-muted-foreground">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <div className="p-5 space-y-4">
                    {!receipt ? (
                        <>
                            {/* Warning */}
                            <div className="p-3 rounded-lg bg-orange-500/10 border border-orange-500/20 text-orange-700 dark:text-orange-300 text-sm flex gap-2">
                                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                                <span>
                                    This will create an invoice for the No Show fee and mark it as <strong>Billed</strong>.
                                </span>
                            </div>

                            <button
                                onClick={handleGenerate}
                                disabled={loading}
                                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-orange-500 text-white font-medium hover:bg-orange-600 disabled:opacity-50 transition-colors"
                            >
                                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
                                {loading ? "Generating…" : "Generate No Show Receipt"}
                            </button>
                        </>
                    ) : (
                        <>
                            {/* Receipt preview */}
                            <div className="rounded-xl border border-border bg-background p-4 font-mono text-xs space-y-1">
                                <p className="font-bold text-center text-foreground text-sm">{cleanBrandName(receipt.company.name, profile?.companyName)}</p>
                                {receipt.company.address && <p className="text-center text-muted-foreground">{receipt.company.address}</p>}
                                {(receipt.company.city || receipt.company.state) && (
                                    <p className="text-center text-muted-foreground">
                                        {[receipt.company.city, receipt.company.state, receipt.company.zip].filter(Boolean).join(", ")}
                                    </p>
                                )}
                                {receipt.company.phone && <p className="text-center text-muted-foreground">{receipt.company.phone}</p>}
                                <div className="border-t border-dashed border-border my-2" />
                                <p className="text-muted-foreground">Date: {receipt.date}</p>
                                <p className="text-muted-foreground">Customer: {receipt.customer.name || customerName || "—"}</p>
                                {receipt.customer.phone && <p className="text-muted-foreground">Phone: {receipt.customer.phone}</p>}
                                <div className="border-t border-dashed border-border my-2" />
                                {receipt.lineItems.map((li, i) => (
                                    <div key={i} className="flex justify-between">
                                        <span className="text-foreground">{li.description}</span>
                                        <span className="text-foreground">${li.amount.toFixed(2)}</span>
                                    </div>
                                ))}
                                <div className="border-t border-dashed border-border my-2" />
                                {receipt.taxAmount > 0 && (
                                    <div className="flex justify-between text-muted-foreground">
                                        <span>Tax ({displayTaxRate(receipt.taxRate)}%)</span>
                                        <span>${receipt.taxAmount.toFixed(2)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between font-bold text-foreground text-sm">
                                    <span>TOTAL DUE</span>
                                    <span>${receipt.totalAmount.toFixed(2)}</span>
                                </div>
                                <div className="border-t border-dashed border-border my-2" />
                                <p className="text-muted-foreground text-center italic">{receipt.note}</p>
                            </div>

                            {/* SumUp link */}
                            {receipt.sumUpPaymentLink && (
                                <a
                                    href={receipt.sumUpPaymentLink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="flex items-center justify-center gap-2 py-2 rounded-lg border border-border text-sm text-foreground hover:bg-secondary/50 transition-colors"
                                >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                    Open SumUp Payment Link
                                </a>
                            )}

                            <button
                                onClick={handlePrint}
                                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-primary text-white font-medium hover:bg-primary/90 transition-colors"
                            >
                                <Printer className="h-4 w-4" />
                                Print Receipt
                            </button>
                        </>
                    )}
                </div>
            </div>
            </div>
        </div>
        </ModalPortal>
    );
};

// Build a compact print-ready HTML string for the popup window
function buildPrintHtml(r: NoShowReceiptDto, fallbackCompany?: string | null): string {
    const companyLines = [
        r.company.address,
        [r.company.city, r.company.state, r.company.zip].filter(Boolean).join(", "),
        r.company.phone,
    ].filter(Boolean).map(l => `<p>${l}</p>`).join("");

    const lineItems = r.lineItems.map(li =>
        `<tr><td>${li.description}</td><td style="text-align:right">$${li.amount.toFixed(2)}</td></tr>`
    ).join("");

    const taxPct = displayTaxRate(r.taxRate);
    const taxRow = r.taxAmount > 0
        ? `<tr><td>Tax (${taxPct}%)</td><td style="text-align:right">$${r.taxAmount.toFixed(2)}</td></tr>`
        : "";

    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>No Show Receipt</title>
    <style>
      body{font-family:Arial,sans-serif;font-size:13px;width:380px;margin:20px auto;color:#000;}
      h2{text-align:center;font-size:15px;margin:0 0 4px;}
      p{margin:2px 0;text-align:center;color:#555;}
      hr{border:none;border-top:1px dashed #999;margin:10px 0;}
      table{width:100%;border-collapse:collapse;}
      td{padding:3px 0;}
      .total{font-weight:bold;font-size:15px;}
      .note{font-style:italic;text-align:center;color:#555;margin-top:10px;}
      @media print{body{width:100%;margin:0;}}
    </style></head><body>
    <h2>${cleanBrandName(r.company.name, fallbackCompany)}</h2>
    ${companyLines}
    <hr/>
    <p style="text-align:left"><strong>Date:</strong> ${r.date}</p>
    <p style="text-align:left"><strong>Customer:</strong> ${r.customer.name || "—"}</p>
    ${r.customer.phone ? `<p style="text-align:left"><strong>Phone:</strong> ${r.customer.phone}</p>` : ""}
    <hr/>
    <table>${lineItems}${taxRow}
      <tr><td colspan="2"><hr/></td></tr>
      <tr class="total"><td>TOTAL DUE</td><td style="text-align:right">$${r.totalAmount.toFixed(2)}</td></tr>
    </table>
    <p class="note">${r.note}</p>
    <hr/>
    <p>Invoice #${r.invoiceNumber}</p>
    </body></html>`;
}


