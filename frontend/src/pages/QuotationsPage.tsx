import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
    FileCheck2, Plus, Search, Loader2, MessageSquare, ExternalLink,
    CheckCircle2, Wrench, Receipt, Download, Edit, Trash2, Layers, Copy,
} from "lucide-react";
import { quotationService, QuotationDto } from "../services/quotationService";
import { apiClient } from "../services/apiClient";
import { toast } from "react-hot-toast";

export const QuotationsPage = () => {
    const navigate = useNavigate();
    const [quotes, setQuotes] = useState<QuotationDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState<number | null>(null);
    const [search, setSearch] = useState("");

    const loadQuotes = async () => {
        setLoading(true);
        try {
            const list = await quotationService.getAllQuotations();
            setQuotes(list);
        } catch {
            toast.error("Failed to load estimates.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadQuotes();
    }, []);

    const filtered = quotes.filter(
        (q) =>
            q.quoteNumber.toLowerCase().includes(search.toLowerCase()) ||
            (q.customerName || "").toLowerCase().includes(search.toLowerCase())
    );

    const approvedValue = quotes
        .filter((q) => q.status === "Approved" || q.status === "Converted")
        .reduce((s, q) => s + (q.grandTotal || 0), 0);

    const awaitingCount = quotes.filter((q) => q.status === "Draft" || q.status === "SentToCustomer" || q.status === "PendingApproval").length;

    const handleSendSms = async (q: QuotationDto) => {
        setBusyId(q.id);
        try {
            let phone = q.customerPhone || "";
            if (!phone) {
                phone = window.prompt(`Enter mobile number for ${q.customerName}:`) || "";
                if (!phone.trim()) {
                    setBusyId(null);
                    return;
                }
            }
            const res = await quotationService.sendSms(q.id, phone);
            toast.success(res.message || "Estimate texted to customer!");
            loadQuotes();
        } catch (err: any) {
            toast.error(err?.response?.data?.Error || err?.response?.data?.error || "Could not text estimate.");
        } finally {
            setBusyId(null);
        }
    };

    const handleCopyApprovalLink = (q: QuotationDto) => {
        if (!q.publicToken) return;
        const url = `${window.location.origin}/estimate/${q.publicToken}`;
        navigator.clipboard.writeText(url).then(() => {
            toast.success("Interactive Good/Better/Best approval link copied!");
        });
    };

    const handleSelectTier = async (q: QuotationDto, tierKey: string) => {
        if ((q.selectedTier || "Better") === tierKey) return;
        setBusyId(q.id);
        try {
            await quotationService.selectTier(q.id, tierKey);
            toast.success(`Selected ${tierKey} option on ${q.quoteNumber}`);
            loadQuotes();
        } catch (err: any) {
            toast.error(err?.response?.data?.Error || "Could not switch selected tier.");
        } finally {
            setBusyId(null);
        }
    };

    const handleApprove = async (q: QuotationDto) => {
        setBusyId(q.id);
        try {
            await quotationService.approve(q.id);
            toast.success(`Estimate ${q.quoteNumber} marked Approved!`);
            loadQuotes();
        } catch (err: any) {
            toast.error(err?.response?.data?.Error || "Could not approve estimate.");
        } finally {
            setBusyId(null);
        }
    };

    const handleConvertToJob = async (q: QuotationDto) => {
        setBusyId(q.id);
        try {
            if (q.status === "Draft" || q.status === "PendingApproval") {
                await quotationService.approve(q.id);
            }
            const res = await quotationService.convertToWorkOrder(q.id);
            toast.success(`Created Job #${res.workOrderId} on Dispatch Board!`);
            loadQuotes();
            navigate("/work-orders");
        } catch (err: any) {
            toast.error(err?.response?.data?.Error || "Could not convert estimate to job.");
        } finally {
            setBusyId(null);
        }
    };

    const handleCreateInvoice = async (q: QuotationDto) => {
        setBusyId(q.id);
        try {
            if (q.status === "Draft" || q.status === "PendingApproval") {
                await quotationService.approve(q.id);
            }
            await apiClient.post(`/Invoice/from-quote/${q.id}`);
            toast.success("Invoice created from approved estimate!");
            navigate("/invoices");
        } catch (err: any) {
            toast.error(err?.response?.data?.Error || "Could not create invoice.");
        } finally {
            setBusyId(null);
        }
    };

    const handleDownloadPdf = async (q: QuotationDto) => {
        setBusyId(q.id);
        try {
            const blob = await quotationService.downloadPdf(q.id);
            const url = window.URL.createObjectURL(blob);
            window.open(url, "_blank");
        } catch {
            toast.error("Could not open PDF.");
        } finally {
            setBusyId(null);
        }
    };

    const handleDelete = async (q: QuotationDto) => {
        if (!window.confirm(`Delete estimate ${q.quoteNumber}?`)) return;
        setBusyId(q.id);
        try {
            await quotationService.deleteQuotation(q.id);
            toast.success("Estimate deleted.");
            loadQuotes();
        } catch (err: any) {
            toast.error(err?.response?.data?.Error || "Could not delete estimate.");
        } finally {
            setBusyId(null);
        }
    };

    const badgeStyle = (status: string) => {
        switch (status) {
            case "Approved":
                return "bg-emerald-100 text-emerald-800 border-emerald-300";
            case "Converted":
                return "bg-blue-100 text-blue-800 border-blue-300";
            case "SentToCustomer":
                return "bg-orange-100 text-orange-800 border-orange-300";
            default:
                return "bg-slate-100 text-slate-700 border-slate-300";
        }
    };

    return (
        <div className="space-y-5 animate-in fade-in duration-300">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
                        <FileCheck2 className="h-7 w-7 text-primary" />
                        <span>Good / Better / Best Estimates</span>
                    </h1>
                    <p className="text-sm text-slate-600 mt-0.5">
                        Present 3 clear repair/upgrade options on one link, text homeowners via SMS, and convert approved quotes to jobs in 1 tap.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => navigate("/quotations/new")}
                    className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white font-extrabold text-sm inline-flex items-center gap-2 shadow-sm min-h-[44px]"
                >
                    <Plus className="h-5 w-5" />
                    <span>New Good / Better / Best Estimate</span>
                </button>
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Total Estimates</div>
                    <div className="text-2xl font-extrabold text-slate-900 mt-1">{quotes.length}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-700">Approved &amp; Won</div>
                    <div className="text-2xl font-extrabold text-emerald-700 mt-1">
                        ${approvedValue.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-orange-700">Awaiting Customer Choice</div>
                    <div className="text-2xl font-extrabold text-slate-900 mt-1">{awaitingCount}</div>
                </div>
            </div>

            {/* Search & List */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <div className="p-4 border-b border-slate-200 bg-slate-50/70">
                    <div className="relative max-w-md">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search estimate # or customer..."
                            className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-4 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-primary"
                        />
                    </div>
                </div>

                {loading ? (
                    <div className="flex justify-center py-14">
                        <Loader2 className="h-7 w-7 animate-spin text-primary" />
                    </div>
                ) : filtered.length === 0 ? (
                    <div className="p-12 text-center space-y-3">
                        <Layers className="h-12 w-12 text-slate-300 mx-auto" />
                        <p className="text-base font-extrabold text-slate-800">No estimates yet</p>
                        <p className="text-sm text-slate-500 max-w-md mx-auto">
                            Create a 3-tier Good / Better / Best estimate in under 30 seconds and text it directly to your customer.
                        </p>
                        <button
                            type="button"
                            onClick={() => navigate("/quotations/new")}
                            className="px-4 py-2.5 rounded-xl bg-primary text-white text-sm font-extrabold inline-flex items-center gap-2"
                        >
                            <Plus className="h-4 w-4" />
                            <span>Build First Estimate</span>
                        </button>
                    </div>
                ) : (
                    <div className="divide-y divide-slate-200">
                        {filtered.map((q) => (
                            <div key={q.id} className="p-4 sm:p-5 hover:bg-slate-50/70 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                <div className="space-y-1.5 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="font-extrabold text-base text-slate-900">{q.quoteNumber}</span>
                                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold border ${badgeStyle(q.status)}`}>
                                            {q.status === "SentToCustomer" ? "Sent to Customer" : q.status}
                                        </span>
                                        {q.isTiered && (
                                            <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-blue-50 text-primary border border-blue-200 inline-flex items-center gap-1">
                                                <Layers className="h-3 w-3" />
                                                Good / Better / Best
                                                {q.selectedTier ? ` (${q.selectedTier} Selected)` : ""}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-sm font-bold text-slate-800">
                                        {q.customerName}
                                        {q.acceptedByName && (
                                            <span className="ml-2 text-xs font-semibold text-emerald-700">
                                                &middot; Signed by {q.acceptedByName}
                                            </span>
                                        )}
                                    </div>
                                    {q.isTiered && q.tiers && q.tiers.length > 0 ? (
                                        <div className="flex flex-wrap gap-2 pt-0.5">
                                            {q.tiers.map((t) => {
                                                const isActiveTier = (q.selectedTier || "Better") === t.key;
                                                return (
                                                    <button
                                                        key={t.key}
                                                        type="button"
                                                        disabled={busyId === q.id}
                                                        onClick={() => handleSelectTier(q, t.key)}
                                                        title={`Select ${t.key} plan`}
                                                        className={`text-xs px-2.5 py-1 rounded-lg border font-bold transition-all ${
                                                            isActiveTier
                                                                ? "bg-emerald-50 border-emerald-400 text-emerald-900 ring-1 ring-emerald-300"
                                                                : "bg-slate-50 border-slate-200 text-slate-700 hover:border-primary hover:text-primary"
                                                        }`}
                                                    >
                                                        {isActiveTier ? "✓ " : ""}
                                                        {t.key}: ${Number(t.total || 0).toFixed(2)}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-slate-500">
                                            {q.items?.length || 0} line item(s) &middot; Valid until {new Date(q.validUntil).toLocaleDateString()}
                                        </p>
                                    )}
                                </div>

                                <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
                                    <div className="sm:text-right">
                                        <div className="text-xs font-bold text-slate-500 uppercase">
                                            {q.isTiered ? `${q.selectedTier || "Recommended"} Total` : "Total"}
                                        </div>
                                        <div className="text-xl font-extrabold text-slate-900">
                                            ${Number(q.grandTotal || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => handleSendSms(q)}
                                            disabled={busyId === q.id}
                                            className="px-3 py-2 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-extrabold inline-flex items-center gap-1.5 min-h-[38px]"
                                            title="Text interactive estimate link via 2-Way SMS"
                                        >
                                            <MessageSquare className="h-3.5 w-3.5" />
                                            <span>Text SMS</span>
                                        </button>

                                        {q.publicToken && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => window.open(`/estimate/${q.publicToken}`, "_blank")}
                                                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold inline-flex items-center gap-1 min-h-[38px]"
                                                    title="Preview customer Good/Better/Best approval screen"
                                                >
                                                    <ExternalLink className="h-3.5 w-3.5 text-primary" />
                                                    <span>Customer View</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyApprovalLink(q)}
                                                    className="p-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 min-h-[38px]"
                                                    title="Copy public approval URL"
                                                >
                                                    <Copy className="h-3.5 w-3.5" />
                                                </button>
                                            </>
                                        )}

                                        {(q.status === "Draft" || q.status === "SentToCustomer" || q.status === "PendingApproval") && (
                                            <button
                                                type="button"
                                                onClick={() => handleApprove(q)}
                                                disabled={busyId === q.id}
                                                className="px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-extrabold inline-flex items-center gap-1 min-h-[38px]"
                                            >
                                                <CheckCircle2 className="h-3.5 w-3.5" />
                                                <span>Approve</span>
                                            </button>
                                        )}

                                        {q.status !== "Converted" && (
                                            <button
                                                type="button"
                                                onClick={() => handleConvertToJob(q)}
                                                disabled={busyId === q.id}
                                                className="px-3 py-2 rounded-xl border border-blue-300 bg-blue-50 hover:bg-blue-100 text-primary text-xs font-extrabold inline-flex items-center gap-1 min-h-[38px]"
                                            >
                                                <Wrench className="h-3.5 w-3.5" />
                                                <span>To Job</span>
                                            </button>
                                        )}

                                        <button
                                            type="button"
                                            onClick={() => handleCreateInvoice(q)}
                                            disabled={busyId === q.id}
                                            className="px-3 py-2 rounded-xl border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-900 text-xs font-extrabold inline-flex items-center gap-1 min-h-[38px]"
                                        >
                                            <Receipt className="h-3.5 w-3.5" />
                                            <span>Invoice</span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => handleDownloadPdf(q)}
                                            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 min-h-[38px]"
                                            title="Open PDF"
                                        >
                                            <Download className="h-3.5 w-3.5" />
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => navigate(`/quotations/edit/${q.id}`)}
                                            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 min-h-[38px]"
                                            title="Edit Estimate"
                                        >
                                            <Edit className="h-3.5 w-3.5" />
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => handleDelete(q)}
                                            className="p-2 rounded-xl border border-red-200 hover:bg-red-50 text-red-600 min-h-[38px]"
                                            title="Delete Estimate"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};
