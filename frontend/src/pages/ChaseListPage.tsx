import { useState, useEffect } from "react";
import {
    AlertTriangle, Mail, Copy, CheckCircle2, Loader2,
    Phone, DollarSign, Calendar, RefreshCw
} from "lucide-react";
import { chaseListService, ChaseListItemDto } from "../services/companyService";
import { invoiceService } from "../services/invoiceService";
import { toast } from "react-hot-toast";

export const ChaseListPage = () => {
    const [items, setItems] = useState<ChaseListItemDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [emailing, setEmailing] = useState(false);
    const [payingId, setPayingId] = useState<number | null>(null);
    const [copiedId, setCopiedId] = useState<number | null>(null);

    const load = async () => {
        setLoading(true);
        try {
            const data = await chaseListService.getAll();
            setItems(data);
        } catch {
            toast.error("Failed to load chase list.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, []);

    const handleEmailToPhone = async () => {
        setEmailing(true);
        try {
            const res = await chaseListService.emailToPhone();
            toast.success(res.message);
        } catch (err: any) {
            const msg = err?.response?.data?.error ?? "Failed to send email. Check Chase List email in Company Setup.";
            toast.error(msg);
        } finally {
            setEmailing(false);
        }
    };

    const handleMarkPaid = async (item: ChaseListItemDto) => {
        setPayingId(item.invoiceId);
        try {
            await invoiceService.markAsPaidWithRef(item.invoiceId, undefined, "Cash");
            toast.success(`${item.customerName} — marked paid.`);
            await load();
        } catch {
            toast.error("Failed to mark as paid.");
        } finally {
            setPayingId(null);
        }
    };

    const handleCopyLink = (item: ChaseListItemDto) => {
        if (!item.sumUpPaymentLink) {
            toast.error("No SumUp link configured. Add it in Company Setup.");
            return;
        }
        navigator.clipboard.writeText(item.sumUpPaymentLink);
        setCopiedId(item.invoiceId);
        setTimeout(() => setCopiedId(null), 2000);
        toast.success("Payment link copied — paste into a text message.");
    };

    const totalOwed = items.reduce((s, i) => s + i.balanceDue, 0);

    const ageColor = (days: number) => {
        if (days > 60) return "text-red-600 font-bold";
        if (days > 30) return "text-orange-600 font-semibold";
        return "text-yellow-600";
    };

    const ageBg = (days: number) => {
        if (days > 60) return "bg-red-500/10 border-red-500/20";
        if (days > 30) return "bg-orange-500/10 border-orange-500/20";
        return "bg-yellow-500/10 border-yellow-500/20";
    };

    return (
        <div className="p-6 space-y-6 max-w-5xl mx-auto">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-xl bg-red-500/10 flex items-center justify-center">
                        <DollarSign className="h-5 w-5 text-red-500" />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-foreground">Unpaid Invoice Chase List</h1>
                        <p className="text-muted-foreground text-sm">
                            {loading ? "Loading…" : `${items.length} overdue invoice${items.length !== 1 ? "s" : ""} · Total owed: `}
                            {!loading && <strong className="text-foreground">\${totalOwed.toFixed(2)}</strong>}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={load}
                        disabled={loading}
                        className="p-2 rounded-lg border border-border hover:bg-secondary/50 text-muted-foreground transition-colors"
                        title="Refresh"
                    >
                        <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                    </button>
                    <button
                        onClick={handleEmailToPhone}
                        disabled={emailing || loading}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
                    >
                        {emailing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                        {emailing ? "Sending…" : "Email Chase List to My Phone"}
                    </button>
                </div>
            </div>

            {/* Info banner */}
            <div className="p-3 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-700 dark:text-blue-300 text-sm flex gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                <span>
                    Copy a payment link and paste it into a text to the customer. 
                    The app does not contact customers directly — that's your call to make.
                </span>
            </div>

            {/* Table */}
            {loading ? (
                <div className="flex items-center justify-center h-48">
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
            ) : items.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-48 text-muted-foreground gap-2">
                    <CheckCircle2 className="h-10 w-10 text-green-500" />
                    <p className="font-medium">No overdue invoices. All caught up!</p>
                </div>
            ) : (
                <div className="space-y-3">
                    {items.map(item => (
                        <div
                            key={item.invoiceId}
                            className={`rounded-xl border p-4 ${ageBg(item.daysOverdue)}`}
                        >
                            <div className="flex flex-col sm:flex-row sm:items-start gap-4">
                                {/* Customer info */}
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="font-semibold text-foreground">{item.customerName}</span>
                                        <span className="text-xs text-muted-foreground">#{item.invoiceNumber}</span>
                                        <span className={`text-xs px-2 py-0.5 rounded-full border ${ageBg(item.daysOverdue)} ${ageColor(item.daysOverdue)}`}>
                                            {item.daysOverdue} days overdue
                                        </span>
                                    </div>
                                    <div className="mt-1 flex flex-wrap gap-3 text-sm text-muted-foreground">
                                        {item.customerPhone && (
                                            <span className="flex items-center gap-1">
                                                <Phone className="h-3 w-3" />
                                                {item.customerPhone}
                                            </span>
                                        )}
                                        {item.customerAddress && (
                                            <span className="text-xs">{item.customerAddress}</span>
                                        )}
                                    </div>
                                    <div className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
                                        <Calendar className="h-3 w-3" />
                                        Due {new Date(item.dueDate).toLocaleDateString()}
                                    </div>
                                </div>

                                {/* Amount */}
                                <div className="flex flex-col items-end gap-1 shrink-0">
                                    <span className="text-xl font-bold text-foreground">
                                        \${item.balanceDue.toFixed(2)}
                                    </span>
                                    {item.amountPaid > 0 && (
                                        <span className="text-xs text-muted-foreground">
                                            \${item.amountPaid.toFixed(2)} already paid
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Action buttons */}
                            <div className="mt-3 flex flex-wrap gap-2">
                                <button
                                    onClick={() => handleCopyLink(item)}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-border bg-card hover:bg-secondary/50 text-foreground transition-colors"
                                >
                                    {copiedId === item.invoiceId
                                        ? <><CheckCircle2 className="h-3.5 w-3.5 text-green-500" /> Copied!</>
                                        : <><Copy className="h-3.5 w-3.5" /> Copy Payment Link</>
                                    }
                                </button>

                                <button
                                    onClick={() => handleMarkPaid(item)}
                                    disabled={payingId === item.invoiceId}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-green-500 text-white hover:bg-green-600 disabled:opacity-50 transition-colors"
                                >
                                    {payingId === item.invoiceId
                                        ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        : <CheckCircle2 className="h-3.5 w-3.5" />
                                    }
                                    Mark Paid
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};
