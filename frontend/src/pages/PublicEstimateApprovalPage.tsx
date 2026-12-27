import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, Loader2, ShieldCheck, Phone, Star, FileCheck2 } from "lucide-react";
import { quotationService, PublicEstimateResponse, QuoteTierDto } from "../services/quotationService";
import { toast } from "react-hot-toast";

export const PublicEstimateApprovalPage = () => {
    const { token } = useParams<{ token: string }>();
    const [data, setData] = useState<PublicEstimateResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [selectedTierKey, setSelectedTierKey] = useState<string>("Better");
    const [customerName, setCustomerName] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [approvedDone, setApprovedDone] = useState(false);

    useEffect(() => {
        if (!token) return;
        quotationService
            .getPublicEstimate(token)
            .then((res) => {
                setData(res);
                setCustomerName(res.estimate.acceptedByName || res.estimate.customerName || "");
                if (res.estimate.isTiered && res.estimate.tiers && res.estimate.tiers.length > 0) {
                    setSelectedTierKey(
                        res.estimate.selectedTier ||
                            res.estimate.tiers.find((t) => t.isRecommended)?.key ||
                            res.estimate.tiers[0].key
                    );
                }
                if (res.estimate.status === "Approved" || res.estimate.status === "Converted") {
                    setApprovedDone(true);
                }
            })
            .catch((err) => {
                setError(err?.response?.data?.Error || "This estimate link was not found or has expired.");
            })
            .finally(() => setLoading(false));
    }, [token]);

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-50 flex items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-blue-900" />
            </div>
        );
    }

    if (error || !data) {
        return (
            <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md text-center shadow-sm">
                    <h1 className="text-xl font-extrabold text-slate-900 mb-2">Estimate Unavailable</h1>
                    <p className="text-sm text-slate-600">{error}</p>
                </div>
            </div>
        );
    }

    const { company, estimate } = data;
    const activeTier: QuoteTierDto | null =
        estimate.isTiered && estimate.tiers && estimate.tiers.length > 0
            ? estimate.tiers.find((t) => t.key === selectedTierKey) || estimate.tiers[0]
            : null;

    const displayTotal = activeTier ? activeTier.total : estimate.grandTotal;

    const handleApprove = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!token) return;
        if (!customerName.trim()) {
            toast.error("Please type your name to approve.");
            return;
        }
        setSubmitting(true);
        try {
            const res = await quotationService.acceptPublicEstimate(token, {
                tierKey: estimate.isTiered ? selectedTierKey : undefined,
                customerName: customerName.trim(),
            });
            setData({ ...data, estimate: res.estimate });
            setApprovedDone(true);
            toast.success("Estimate approved!");
        } catch (err: any) {
            toast.error(err?.response?.data?.Error || "Could not approve estimate.");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 py-8 px-4">
            <div className="max-w-5xl mx-auto space-y-6">
                {/* Brand Header */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <span className="text-xs font-extrabold uppercase tracking-wider text-blue-900">
                            Service Estimate #{estimate.quoteNumber}
                        </span>
                        <h1 className="text-2xl font-extrabold text-slate-900 mt-0.5">{company.name}</h1>
                        <p className="text-sm text-slate-600">
                            Prepared for <strong>{estimate.customerName}</strong> &middot; Valid through{" "}
                            {estimate.validUntil && !Number.isNaN(new Date(estimate.validUntil).getTime())
                                ? new Date(estimate.validUntil).toLocaleDateString()
                                : "30 days"}
                        </p>
                    </div>
                    {company.phone && (
                        <a
                            href={`tel:${company.phone}`}
                            className="px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-sm font-extrabold text-slate-800 inline-flex items-center gap-2"
                        >
                            <Phone className="h-4 w-4 text-blue-900" />
                            <span>{company.phone}</span>
                        </a>
                    )}
                </div>

                {approvedDone && (
                    <div className="bg-emerald-50 border-2 border-emerald-400 rounded-2xl p-5 flex items-start gap-3">
                        <CheckCircle2 className="h-6 w-6 text-emerald-700 shrink-0 mt-0.5" />
                        <div>
                            <h2 className="text-base font-extrabold text-emerald-950">
                                Estimate Approved {estimate.selectedTier ? `(${estimate.selectedTier} Option)` : ""}
                            </h2>
                            <p className="text-sm text-emerald-800 mt-0.5">
                                Approved by <strong>{estimate.acceptedByName || customerName}</strong> for{" "}
                                <strong>${Number(estimate.grandTotal).toFixed(2)}</strong>. {company.name} has been notified and will schedule your service right away.
                            </p>
                        </div>
                    </div>
                )}

                {/* Good / Better / Best Cards or Single Itemized Table */}
                {estimate.isTiered && estimate.tiers && estimate.tiers.length > 0 ? (
                    <div className="space-y-3">
                        <h2 className="text-base font-extrabold text-slate-900">
                            Choose the option that works best for you:
                        </h2>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            {estimate.tiers.map((t) => {
                                const selected = selectedTierKey === t.key;
                                return (
                                    <button
                                        key={t.key}
                                        type="button"
                                        disabled={approvedDone}
                                        onClick={() => setSelectedTierKey(t.key)}
                                        className={`text-left rounded-2xl bg-white p-5 border-2 flex flex-col justify-between transition-all ${
                                            selected
                                                ? "border-blue-900 ring-4 ring-blue-900/10 shadow-md"
                                                : "border-slate-200 hover:border-slate-300"
                                        }`}
                                    >
                                        <div>
                                            <div className="flex items-center justify-between gap-2 mb-2">
                                                <span
                                                    className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold uppercase ${
                                                        selected ? "bg-blue-900 text-white" : "bg-slate-100 text-slate-800"
                                                    }`}
                                                >
                                                    {selected ? `✓ ${t.key} Selected` : t.key}
                                                </span>
                                                {t.isRecommended && (
                                                    <span className="inline-flex items-center gap-1 text-xs font-extrabold text-orange-600">
                                                        <Star className="h-3.5 w-3.5 fill-orange-500 text-orange-500" />
                                                        Recommended
                                                    </span>
                                                )}
                                            </div>
                                            <h3 className="text-base font-extrabold text-slate-900">{t.label}</h3>
                                            <p className="text-xs text-slate-600 mt-1">{t.subtitle}</p>

                                            <ul className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                                                {t.items.map((it, idx) => (
                                                    <li key={idx} className="text-xs text-slate-800 flex items-start justify-between gap-2">
                                                        <span className="font-medium">
                                                            &bull; {it.description} {it.quantity > 1 ? `(x${it.quantity})` : ""}
                                                        </span>
                                                        <span className="font-bold text-slate-600 shrink-0">
                                                            ${(it.unitPrice * it.quantity).toFixed(2)}
                                                        </span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>

                                        <div className="mt-5 pt-3 border-t border-slate-200 flex items-baseline justify-between">
                                            <span className="text-xs font-bold text-slate-500">
                                                {t.taxAmount > 0 ? `Incl. $${t.taxAmount.toFixed(2)} tax` : "Upfront total"}
                                            </span>
                                            <span className="text-2xl font-extrabold text-slate-900">
                                                ${Number(t.total).toFixed(2)}
                                            </span>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ) : (
                    <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                        <h2 className="text-base font-extrabold text-slate-900">Included Scope of Work</h2>
                        <div className="divide-y divide-slate-100">
                            {estimate.items.map((it) => (
                                <div key={it.id} className="py-3 flex items-center justify-between text-sm">
                                    <div>
                                        <span className="font-bold text-slate-900">{it.description}</span>
                                        <span className="text-slate-500 ml-2">x{it.quantity}</span>
                                    </div>
                                    <span className="font-extrabold text-slate-900">${Number(it.lineTotal).toFixed(2)}</span>
                                </div>
                            ))}
                        </div>
                        <div className="pt-3 border-t border-slate-200 flex justify-end">
                            <div className="text-right">
                                <span className="text-xs text-slate-500 block">Total Estimate</span>
                                <span className="text-2xl font-extrabold text-slate-900">${Number(estimate.grandTotal).toFixed(2)}</span>
                            </div>
                        </div>
                    </div>
                )}

                {estimate.notes && (
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 text-xs sm:text-sm text-slate-600">
                        <strong className="text-slate-900">Notes &amp; Warranty:</strong> {estimate.notes}
                    </div>
                )}

                {/* 1-Tap Sign & Approve Box */}
                {!approvedDone && (
                    <form onSubmit={handleApprove} className="bg-white border border-slate-300 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
                        <div className="flex items-center gap-2 text-blue-900">
                            <FileCheck2 className="h-5 w-5" />
                            <h3 className="text-base font-extrabold">Approve &amp; Authorize Work</h3>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                            <div className="sm:col-span-7">
                                <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                                    Your Full Name (Electronic Approval) *
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={customerName}
                                    onChange={(e) => setCustomerName(e.target.value)}
                                    placeholder="Type your full name..."
                                    className="w-full min-h-[48px] bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-sm font-bold text-slate-900 focus:outline-none focus:border-blue-900"
                                />
                            </div>
                            <div className="sm:col-span-5">
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="w-full min-h-[48px] rounded-xl bg-blue-900 hover:bg-blue-950 text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
                                >
                                    {submitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />}
                                    <span>
                                        Approve {activeTier ? `${activeTier.key} ` : ""}(${Number(displayTotal).toFixed(2)})
                                    </span>
                                </button>
                            </div>
                        </div>
                        <p className="text-xs text-slate-500 flex items-center gap-1.5">
                            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                            <span>No upfront card required to approve this estimate. {company.name} will confirm your service time.</span>
                        </p>
                    </form>
                )}
            </div>
        </div>
    );
};
