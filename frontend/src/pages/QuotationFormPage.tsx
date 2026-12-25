import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
    ArrowLeft, Plus, Trash2, Loader2, CheckCircle2, Layers,
    MessageSquare, Sparkles, Star,
} from "lucide-react";
import { CustomerSearchSelect } from "../components/common/CustomerSearchSelect";
import { customerService } from "../services/customerService";
import { quotationService, QuoteTierDto, QuoteTierItemDto } from "../services/quotationService";
import { CustomerDto } from "../types/customer";
import { toast } from "react-hot-toast";

const buildDefaultTiers = (): QuoteTierDto[] => [
    {
        key: "Good",
        label: "Good — Essential Repair",
        subtitle: "Gets your system running safely today with standard 90-day workmanship warranty.",
        isRecommended: false,
        items: [
            { description: "Diagnostic & safety inspection", quantity: 1, unitPrice: 95 },
            { description: "Standard replacement component & labor", quantity: 1, unitPrice: 190 },
        ],
        subTotal: 285,
        taxAmount: 0,
        total: 285,
    },
    {
        key: "Better",
        label: "Better — Complete Fix & Tune-Up",
        subtitle: "Most popular: heavy-duty parts, full preventive tune-up & 1-year parts + labor warranty.",
        isRecommended: true,
        items: [
            { description: "Diagnostic & full system performance check", quantity: 1, unitPrice: 95 },
            { description: "Heavy-duty OEM replacement part & installation", quantity: 1, unitPrice: 285 },
            { description: "Preventive coil / electrical tune-up & 1-yr warranty", quantity: 1, unitPrice: 145 },
        ],
        subTotal: 525,
        taxAmount: 0,
        total: 525,
    },
    {
        key: "Best",
        label: "Best — Full Upgrade & Protection",
        subtitle: "Maximum reliability: surge/system protection upgrade, priority dispatch & 3-year coverage.",
        isRecommended: false,
        items: [
            { description: "Complete system overhaul & heavy-duty OEM kit", quantity: 1, unitPrice: 465 },
            { description: "Whole-unit surge & wear protection kit", quantity: 1, unitPrice: 245 },
            { description: "3-Year Peace-of-Mind Parts & Labor Guarantee", quantity: 1, unitPrice: 180 },
        ],
        subTotal: 890,
        taxAmount: 0,
        total: 890,
    },
];

export const QuotationFormPage = () => {
    const navigate = useNavigate();
    const { id } = useParams();
    const isEdit = Boolean(id);

    const [customers, setCustomers] = useState<CustomerDto[]>([]);
    const [customerId, setCustomerId] = useState<number | "">("");
    const [selectedCustomer, setSelectedCustomer] = useState<CustomerDto | undefined>(undefined);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const [isTiered, setIsTiered] = useState(true);
    const [tiers, setTiers] = useState<QuoteTierDto[]>(buildDefaultTiers);
    const [selectedTier, setSelectedTier] = useState<string>("Better");
    const [singleItems, setSingleItems] = useState<QuoteTierItemDto[]>([
        { description: "Field service repair & labor", quantity: 1, unitPrice: 285 },
    ]);
    const [taxPct, setTaxPct] = useState<number>(5.5);
    const [notes, setNotes] = useState<string>("All options include upfront flat-rate pricing with zero hidden fees.");

    useEffect(() => {
        (async () => {
            try {
                const custs = await customerService.getAll();
                setCustomers(custs);
                if (id) {
                    const existing = await quotationService.getQuotationById(Number(id));
                    setCustomerId(existing.customerId);
                    setSelectedCustomer(custs.find((c) => c.id === existing.customerId));
                    setTaxPct(existing.gstPercentage || 0);
                    setNotes(existing.notes || "");
                    if (existing.isTiered && existing.tiers && existing.tiers.length > 0) {
                        setIsTiered(true);
                        setTiers(existing.tiers);
                        setSelectedTier(existing.selectedTier || "Better");
                    } else {
                        setIsTiered(false);
                        setSingleItems(
                            existing.items.length > 0
                                ? existing.items.map((i) => ({
                                      description: i.description,
                                      quantity: i.quantity,
                                      unitPrice: i.unitPrice,
                                  }))
                                : [{ description: "Service item", quantity: 1, unitPrice: 150 }]
                        );
                    }
                } else if (custs.length > 0) {
                    setCustomerId(custs[0].id);
                    setSelectedCustomer(custs[0]);
                }
            } catch {
                toast.error("Failed to load estimate builder.");
            } finally {
                setLoading(false);
            }
        })();
    }, [id]);

    const computeTierTotals = (tier: QuoteTierDto) => {
        const sub = tier.items.reduce((s, it) => s + (Number(it.quantity) || 1) * (Number(it.unitPrice) || 0), 0);
        const tax = Math.round(sub * (taxPct / 100) * 100) / 100;
        return { sub, tax, total: sub + tax };
    };

    const updateTierField = (tIdx: number, field: keyof QuoteTierDto, val: any) => {
        setTiers((prev) => prev.map((t, idx) => (idx === tIdx ? { ...t, [field]: val } : t)));
    };

    const updateTierItem = (tIdx: number, iIdx: number, field: keyof QuoteTierItemDto, val: any) => {
        setTiers((prev) =>
            prev.map((t, idx) => {
                if (idx !== tIdx) return t;
                const nextItems = t.items.map((it, j) => (j === iIdx ? { ...it, [field]: val } : it));
                return { ...t, items: nextItems };
            })
        );
    };

    const addTierItem = (tIdx: number) => {
        setTiers((prev) =>
            prev.map((t, idx) =>
                idx === tIdx ? { ...t, items: [...t.items, { description: "", quantity: 1, unitPrice: 0 }] } : t
            )
        );
    };

    const removeTierItem = (tIdx: number, iIdx: number) => {
        setTiers((prev) =>
            prev.map((t, idx) =>
                idx === tIdx && t.items.length > 1
                    ? { ...t, items: t.items.filter((_, j) => j !== iIdx) }
                    : t
            )
        );
    };

    const handleSave = async (sendSmsAfter = false) => {
        if (!customerId) {
            toast.error("Please select a customer.");
            return;
        }

        const preparedTiers = tiers.map((t) => {
            const { sub, tax, total } = computeTierTotals(t);
            return {
                ...t,
                items: t.items.filter((i) => i.description.trim() !== ""),
                subTotal: sub,
                taxAmount: tax,
                total,
            };
        });

        if (isTiered && preparedTiers.some((t) => t.items.length === 0)) {
            toast.error("Each Good / Better / Best option needs at least one line item.");
            return;
        }
        if (!isTiered && singleItems.every((i) => !i.description.trim())) {
            toast.error("Please enter at least one line item.");
            return;
        }

        setSaving(true);
        try {
            const payload = {
                customerId: Number(customerId),
                currency: "USD",
                exchangeRate: 1,
                globalCommissionPct: 0,
                gstPercentage: taxPct,
                incomeTaxPercentage: 0,
                adjustment: 0,
                notes,
                isTiered,
                tiers: isTiered ? preparedTiers : undefined,
                selectedTier: isTiered ? selectedTier : undefined,
                sendImmediately: sendSmsAfter,
                items: isTiered
                    ? (preparedTiers.find((t) => t.key === selectedTier) || preparedTiers[1] || preparedTiers[0]).items.map((i) => ({
                          description: i.description,
                          quantity: Number(i.quantity) || 1,
                          unitPrice: Number(i.unitPrice) || 0,
                      }))
                    : singleItems
                          .filter((i) => i.description.trim() !== "")
                          .map((i) => ({
                              description: i.description,
                              quantity: Number(i.quantity) || 1,
                              unitPrice: Number(i.unitPrice) || 0,
                          })),
            };

            const saved = isEdit
                ? await quotationService.updateQuotation(Number(id), payload)
                : await quotationService.createQuotation(payload);

            if (sendSmsAfter) {
                const phone = selectedCustomer?.phone || saved.customerPhone || window.prompt("Enter customer mobile # to text estimate:") || "";
                if (phone.trim()) {
                    await quotationService.sendSms(saved.id, phone.trim());
                    toast.success("Good / Better / Best estimate saved & texted to customer!");
                } else {
                    toast.success("Estimate saved! Add a phone number to send via SMS.");
                }
            } else {
                toast.success(isEdit ? "Estimate updated!" : "Estimate created!");
            }

            navigate("/quotations");
        } catch (err: any) {
            toast.error(err?.response?.data?.Error || "Failed to save estimate.");
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="flex justify-center py-16">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
        );
    }

    const singleSub = singleItems.reduce((s, i) => s + (Number(i.quantity) || 1) * (Number(i.unitPrice) || 0), 0);
    const singleTax = Math.round(singleSub * (taxPct / 100) * 100) / 100;

    return (
        <div className="max-w-6xl mx-auto space-y-5 pb-12 animate-in fade-in">
            {/* Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => navigate("/quotations")}
                        className="p-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
                    >
                        <ArrowLeft className="h-5 w-5" />
                    </button>
                    <div>
                        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                            {isEdit ? "Edit Estimate" : "1-Screen Good / Better / Best Estimate Builder"}
                        </h1>
                        <p className="text-xs sm:text-sm text-slate-600">
                            Give homeowners 3 clear options on one screen — proven to lift average ticket size by 25–40%.
                        </p>
                    </div>
                </div>

                {/* Mode Switcher */}
                <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                    <button
                        type="button"
                        onClick={() => setIsTiered(true)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                            isTiered ? "bg-primary text-white shadow-xs" : "text-slate-700 hover:text-slate-900"
                        }`}
                    >
                        <Layers className="h-3.5 w-3.5" />
                        <span>Good / Better / Best (3 Options)</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setIsTiered(false)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-colors ${
                            !isTiered ? "bg-primary text-white shadow-xs" : "text-slate-700 hover:text-slate-900"
                        }`}
                    >
                        Single Price Quote
                    </button>
                </div>
            </div>

            {/* Customer + Tax Row */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                <div className="md:col-span-6">
                    <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-1.5">
                        Customer *
                    </label>
                    <CustomerSearchSelect
                        customers={customers}
                        value={customerId}
                        allowQuickCreate
                        onCustomerCreated={(created) => {
                            setCustomers((prev) => [created, ...prev]);
                            setSelectedCustomer(created);
                        }}
                        onChange={(cid, cust) => {
                            setCustomerId(cid);
                            setSelectedCustomer(cust);
                        }}
                    />
                </div>
                <div className="md:col-span-2">
                    <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-1.5">
                        Sales Tax (%)
                    </label>
                    <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="30"
                        value={taxPct}
                        onChange={(e) => setTaxPct(parseFloat(e.target.value) || 0)}
                        className="w-full min-h-[44px] bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold text-slate-900"
                    />
                </div>
                <div className="md:col-span-4 flex justify-end">
                    {isTiered && (
                        <button
                            type="button"
                            onClick={() => {
                                setTiers(buildDefaultTiers());
                                toast.success("Loaded 3-tier Good/Better/Best template!");
                            }}
                            className="w-full md:w-auto min-h-[44px] px-4 py-2 rounded-xl border border-blue-300 bg-blue-50 hover:bg-blue-100 text-primary text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                        >
                            <Sparkles className="h-4 w-4 text-orange-500" />
                            <span>Reset Smart 3-Tier Template</span>
                        </button>
                    )}
                </div>
            </div>

            {/* 3-Column Good / Better / Best Cards */}
            {isTiered ? (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {tiers.map((tier, tIdx) => {
                        const { sub, tax, total } = computeTierTotals(tier);
                        const isRec = tier.isRecommended;
                        return (
                            <div
                                key={tier.key}
                                className={`rounded-2xl bg-white border-2 flex flex-col overflow-hidden transition-all ${
                                    isRec ? "border-primary shadow-md" : "border-slate-200"
                                }`}
                            >
                                <div className={`px-4 py-3 border-b ${isRec ? "bg-blue-50 border-blue-200" : "bg-slate-50 border-slate-200"}`}>
                                    <div className="flex items-center justify-between gap-2 mb-1.5">
                                        <span
                                            className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold uppercase ${
                                                tier.key === "Best"
                                                    ? "bg-orange-100 text-orange-800"
                                                    : isRec
                                                    ? "bg-primary text-white"
                                                    : "bg-slate-200 text-slate-800"
                                            }`}
                                        >
                                            {tier.key}
                                        </span>
                                        {isRec && (
                                            <span className="inline-flex items-center gap-1 text-xs font-extrabold text-primary">
                                                <Star className="h-3.5 w-3.5 fill-orange-500 text-orange-500" />
                                                Most Popular
                                            </span>
                                        )}
                                    </div>
                                    <input
                                        type="text"
                                        value={tier.label}
                                        onChange={(e) => updateTierField(tIdx, "label", e.target.value)}
                                        className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm font-extrabold text-slate-900"
                                    />
                                    <textarea
                                        rows={2}
                                        value={tier.subtitle}
                                        onChange={(e) => updateTierField(tIdx, "subtitle", e.target.value)}
                                        className="w-full mt-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-600 resize-none"
                                    />
                                </div>

                                <div className="p-4 flex-1 space-y-2.5">
                                    {tier.items.map((it, iIdx) => (
                                        <div key={iIdx} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                                            <div className="flex items-center gap-1.5">
                                                <input
                                                    type="text"
                                                    value={it.description}
                                                    onChange={(e) => updateTierItem(tIdx, iIdx, "description", e.target.value)}
                                                    placeholder="What's included..."
                                                    className="flex-1 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                                                />
                                                {tier.items.length > 1 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => removeTierItem(tIdx, iIdx)}
                                                        className="p-1.5 text-slate-400 hover:text-red-600"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <label className="text-[10px] font-bold text-slate-500 uppercase">Qty</label>
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        value={it.quantity}
                                                        onChange={(e) => updateTierItem(tIdx, iIdx, "quantity", parseInt(e.target.value) || 1)}
                                                        className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-900"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-bold text-slate-500 uppercase">Price ($)</label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={it.unitPrice}
                                                        onChange={(e) => updateTierItem(tIdx, iIdx, "unitPrice", parseFloat(e.target.value) || 0)}
                                                        className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-900"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    ))}

                                    <button
                                        type="button"
                                        onClick={() => addTierItem(tIdx)}
                                        className="w-full py-2 rounded-xl border border-dashed border-slate-300 hover:border-primary text-xs font-extrabold text-primary inline-flex items-center justify-center gap-1"
                                    >
                                        <Plus className="h-3.5 w-3.5" />
                                        <span>Add Line to {tier.key}</span>
                                    </button>
                                </div>

                                <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
                                    <div className="text-xs text-slate-500">
                                        Sub ${sub.toFixed(2)} + Tax ${tax.toFixed(2)}
                                    </div>
                                    <div className="text-lg font-extrabold text-slate-900">${total.toFixed(2)}</div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                    <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-700">Estimate Line Items</h2>
                    {singleItems.map((it, idx) => (
                        <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center bg-slate-50 p-3 rounded-xl border border-slate-200">
                            <input
                                type="text"
                                value={it.description}
                                onChange={(e) =>
                                    setSingleItems((prev) => prev.map((x, j) => (j === idx ? { ...x, description: e.target.value } : x)))
                                }
                                placeholder="Service or part description..."
                                className="sm:col-span-7 bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900"
                            />
                            <input
                                type="number"
                                min="1"
                                value={it.quantity}
                                onChange={(e) =>
                                    setSingleItems((prev) => prev.map((x, j) => (j === idx ? { ...x, quantity: parseInt(e.target.value) || 1 } : x)))
                                }
                                placeholder="Qty"
                                className="sm:col-span-2 bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900"
                            />
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={it.unitPrice}
                                onChange={(e) =>
                                    setSingleItems((prev) => prev.map((x, j) => (j === idx ? { ...x, unitPrice: parseFloat(e.target.value) || 0 } : x)))
                                }
                                placeholder="Unit Price ($)"
                                className="sm:col-span-2 bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900"
                            />
                            <button
                                type="button"
                                onClick={() => singleItems.length > 1 && setSingleItems((prev) => prev.filter((_, j) => j !== idx))}
                                className="sm:col-span-1 p-2 text-slate-400 hover:text-red-600 justify-self-end"
                            >
                                <Trash2 className="h-4 w-4" />
                            </button>
                        </div>
                    ))}
                    <div className="flex items-center justify-between pt-2">
                        <button
                            type="button"
                            onClick={() => setSingleItems((prev) => [...prev, { description: "", quantity: 1, unitPrice: 0 }])}
                            className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-extrabold text-primary inline-flex items-center gap-1"
                        >
                            <Plus className="h-4 w-4" /> Add Line Item
                        </button>
                        <div className="text-right">
                            <span className="text-xs text-slate-500 block">Subtotal ${singleSub.toFixed(2)} + Tax ${singleTax.toFixed(2)}</span>
                            <span className="text-xl font-extrabold text-slate-900">Total ${(singleSub + singleTax).toFixed(2)}</span>
                        </div>
                    </div>
                </div>
            )}

            {/* Notes + 1-Screen Action Bar */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div className="flex-1">
                    <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-1.5">
                        Customer Notes / Warranty Promise
                    </label>
                    <input
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        className="w-full min-h-[44px] bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-900"
                    />
                </div>
                <div className="flex flex-wrap gap-2.5 shrink-0">
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSave(false)}
                        className="min-h-[46px] px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 font-extrabold text-sm inline-flex items-center gap-2"
                    >
                        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                        <span>Save Estimate</span>
                    </button>
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSave(true)}
                        className="min-h-[46px] px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white font-extrabold text-sm inline-flex items-center gap-2 shadow-sm"
                    >
                        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquare className="h-4 w-4" />}
                        <span>Save &amp; Text Options via SMS</span>
                    </button>
                </div>
            </div>
        </div>
    );
};
