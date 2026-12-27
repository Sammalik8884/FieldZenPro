import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
    ArrowLeft,
    Plus,
    Trash2,
    Loader2,
    CheckCircle2,
    Layers,
    MessageSquare,
    Sparkles,
    Star,
    Wrench,
    Package,
    Search,
    ChevronDown,
    Pencil,
} from "lucide-react";
import { CustomerSearchSelect } from "../components/common/CustomerSearchSelect";
import { customerService } from "../services/customerService";
import { productService } from "../services/productService";
import { categoryService } from "../services/categoryService";
import { quotationService, QuoteTierDto, QuoteTierItemDto } from "../services/quotationService";
import { getActiveTradePresetFromStorage } from "../data/tradePresets";
import { CustomerDto } from "../types/customer";
import { ProductDto } from "../types/product";
import { CategoryDto } from "../types/category";
import { toast } from "react-hot-toast";

type LineItemMode = "manual" | "service" | "product";

interface CustomQuoteLineRow {
    rowId: string;
    mode: LineItemMode;
    productId?: number | null;
    description: string;
    quantity: number;
    unitPrice: number;
}

interface CatalogChoice {
    id: number | null;
    name: string;
    code: string;
    description: string;
    price: number;
    kind: "Service" | "Product";
}

const makeRowId = () => `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export const QuotationFormPage = () => {
    const navigate = useNavigate();
    const { id } = useParams();
    const isEdit = Boolean(id);

    const activePreset = useMemo(() => getActiveTradePresetFromStorage(), []);

    const [customers, setCustomers] = useState<CustomerDto[]>([]);
    const [systemProducts, setSystemProducts] = useState<ProductDto[]>([]);
    const [systemCategories, setSystemCategories] = useState<CategoryDto[]>([]);
    const [customerId, setCustomerId] = useState<number | "">("");
    const [selectedCustomer, setSelectedCustomer] = useState<CustomerDto | undefined>(undefined);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const [isTiered, setIsTiered] = useState(true);
    const [tiers, setTiers] = useState<QuoteTierDto[]>(() => activePreset.defaultTiers());
    const [selectedTier, setSelectedTier] = useState<string>("Better");

    const [singleItems, setSingleItems] = useState<CustomQuoteLineRow[]>(() => {
        const firstSvc = activePreset.catalog.find((c) => c.kind === "Service");
        return [
            {
                rowId: makeRowId(),
                mode: "manual",
                productId: null,
                description: firstSvc ? firstSvc.name : "Field service diagnostic & repair labor",
                quantity: 1,
                unitPrice: firstSvc ? firstSvc.price : 285,
            },
        ];
    });

    const [openCatalogRowId, setOpenCatalogRowId] = useState<string | null>(null);
    const [catalogSearch, setCatalogSearch] = useState<string>("");
    const [autoFocusManualRowId, setAutoFocusManualRowId] = useState<string | null>(null);
    const dropdownContainerRef = useRef<HTMLDivElement | null>(null);

    const [taxPct, setTaxPct] = useState<number>(5.5);
    const [notes, setNotes] = useState<string>("All options include upfront flat-rate pricing with zero hidden fees.");

    useEffect(() => {
        const handleOutside = (ev: MouseEvent) => {
            if (dropdownContainerRef.current && !dropdownContainerRef.current.contains(ev.target as Node)) {
                setOpenCatalogRowId(null);
            }
        };
        document.addEventListener("mousedown", handleOutside);
        return () => document.removeEventListener("mousedown", handleOutside);
    }, []);

    useEffect(() => {
        (async () => {
            try {
                const [custs, prodsRaw, catsRaw] = await Promise.all([
                    customerService.getAll(),
                    productService.getAll(1, 250).catch(() => [] as ProductDto[]),
                    categoryService.getAll().catch(() => [] as CategoryDto[]),
                ]);
                const prods: ProductDto[] = Array.isArray(prodsRaw)
                    ? prodsRaw
                    : Array.isArray((prodsRaw as any)?.data)
                    ? (prodsRaw as any).data
                    : [];
                const cats: CategoryDto[] = Array.isArray(catsRaw) ? catsRaw : [];

                setCustomers(custs);
                setSystemProducts(prods);
                setSystemCategories(cats);

                if (id) {
                    const existing = await quotationService.getQuotationById(Number(id));
                    setCustomerId(existing.customerId);
                    setSelectedCustomer(custs.find((c) => c.id === existing.customerId));
                    setTaxPct(existing.gstPercentage || 0);
                    setNotes(existing.notes || "");
                    if (existing.isTiered && existing.tiers && existing.tiers.length > 0) {
                        const activeKey =
                            existing.selectedTier ||
                            existing.tiers.find((t) => t.isRecommended)?.key ||
                            existing.tiers[0].key;
                        setIsTiered(true);
                        setSelectedTier(activeKey);
                        setTiers(
                            existing.tiers.map((t) => ({
                                ...t,
                                isRecommended: t.key === activeKey,
                            }))
                        );
                    } else {
                        setIsTiered(false);
                        setSingleItems(
                            existing.items.length > 0
                                ? existing.items.map((i) => ({
                                      rowId: makeRowId(),
                                      mode: "manual",
                                      productId: i.productId > 0 ? i.productId : null,
                                      description: i.description,
                                      quantity: i.quantity,
                                      unitPrice: i.unitPrice,
                                  }))
                                : [
                                      {
                                          rowId: makeRowId(),
                                          mode: "manual",
                                          productId: null,
                                          description: "Service item",
                                          quantity: 1,
                                          unitPrice: 150,
                                      },
                                  ]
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

    const { serviceCatalog, productCatalog } = useMemo(() => {
        const catMap = new Map<number, CategoryDto>();
        systemCategories.forEach((c) => catMap.set(c.id, c));

        const sysServices: CatalogChoice[] = [];
        const sysProducts: CatalogChoice[] = [];

        for (const p of systemProducts) {
            const cat = p.category || catMap.get(p.categoryId);
            const catType = String(cat?.categoryType || p.itemType || "").toLowerCase();
            const catName = String(cat?.name || "").toLowerCase();
            const code = String(p.itemCode || "");
            const isService =
                catType === "service" ||
                catType === "labor" ||
                /service|labor|diagnostic|tune[\s-]*up|maintenance|inspection|cleaning|install/i.test(catName) ||
                /^svc-/i.test(code);

            const entry: CatalogChoice = {
                id: p.id > 0 ? p.id : null,
                name: p.name,
                code: code || (isService ? "SERVICE" : "PART"),
                description: p.description || cat?.name || "",
                price: Number(p.price) || 0,
                kind: isService ? "Service" : "Product",
            };
            if (isService) sysServices.push(entry);
            else sysProducts.push(entry);
        }

        const presetServices: CatalogChoice[] = activePreset.catalog
            .filter((c) => c.kind === "Service")
            .map((c) => ({
                id: null,
                name: c.name,
                code: c.itemCode,
                description: c.description,
                price: c.price,
                kind: "Service",
            }));

        const presetProducts: CatalogChoice[] = activePreset.catalog
            .filter((c) => c.kind === "Product")
            .map((c) => ({
                id: null,
                name: c.name,
                code: c.itemCode,
                description: c.description,
                price: c.price,
                kind: "Product",
            }));

        return {
            serviceCatalog: sysServices.length > 0 ? sysServices : presetServices,
            productCatalog: sysProducts.length > 0 ? sysProducts : presetProducts,
        };
    }, [systemProducts, systemCategories, activePreset]);

    const selectPlanTier = (tierKey: string) => {
        setSelectedTier(tierKey);
        setTiers((prev) =>
            prev.map((t) => ({
                ...t,
                isRecommended: t.key === tierKey,
            }))
        );
    };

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

    const handleAddCustomRow = (mode: LineItemMode) => {
        const rowId = makeRowId();
        setSingleItems((prev) => [
            ...prev,
            {
                rowId,
                mode,
                productId: null,
                description: "",
                quantity: 1,
                unitPrice: 0,
            },
        ]);
        if (mode === "service" || mode === "product") {
            setOpenCatalogRowId(rowId);
            setCatalogSearch("");
            setAutoFocusManualRowId(null);
        } else {
            setOpenCatalogRowId(null);
            setAutoFocusManualRowId(rowId);
        }
    };

    const switchRowToManual = (rowId: string) => {
        setOpenCatalogRowId(null);
        setCatalogSearch("");
        setSingleItems((prev) =>
            prev.map((r) => (r.rowId === rowId ? { ...r, mode: "manual", productId: null } : r))
        );
        setAutoFocusManualRowId(rowId);
    };

    const handlePickCatalogItem = (rowId: string, item: CatalogChoice) => {
        setSingleItems((prev) =>
            prev.map((r) =>
                r.rowId === rowId
                    ? {
                          ...r,
                          productId: item.id,
                          description: item.name,
                          unitPrice: item.price,
                      }
                    : r
            )
        );
        setOpenCatalogRowId(null);
        setCatalogSearch("");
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
                isRecommended: t.key === selectedTier,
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
            toast.error("Please select or enter at least one line item.");
            return;
        }

        setSaving(true);
        try {
            const chosenTierObj =
                preparedTiers.find((t) => t.key === selectedTier) || preparedTiers[1] || preparedTiers[0];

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
                    ? chosenTierObj.items.map((i) => ({
                          description: i.description,
                          quantity: Number(i.quantity) || 1,
                          unitPrice: Number(i.unitPrice) || 0,
                      }))
                    : singleItems
                          .filter((i) => i.description.trim() !== "")
                          .map((i) => ({
                              productId: i.productId && i.productId > 0 ? i.productId : undefined,
                              description: i.description.trim(),
                              quantity: Number(i.quantity) || 1,
                              unitPrice: Number(i.unitPrice) || 0,
                          })),
            };

            const saved = isEdit
                ? await quotationService.updateQuotation(Number(id), payload)
                : await quotationService.createQuotation(payload);

            if (sendSmsAfter) {
                const phone =
                    selectedCustomer?.phone ||
                    saved.customerPhone ||
                    window.prompt("Enter customer mobile # to text estimate:") ||
                    "";
                if (phone.trim()) {
                    await quotationService.sendSms(saved.id, phone.trim());
                    toast.success("Estimate saved & texted to customer!");
                } else {
                    toast.success("Estimate saved! Add a phone number to send via SMS.");
                }
            } else {
                toast.success(
                    isEdit
                        ? `Estimate updated (${isTiered ? `${selectedTier} Plan selected` : "Custom Quote"})!`
                        : `Estimate created (${isTiered ? `${selectedTier} Plan selected` : "Custom Quote"})!`
                );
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
                            Click Good, Better, or Best to set the active option — or switch to Custom Quote to add system Services &amp; Products.
                        </p>
                    </div>
                </div>

                {/* Mode Switcher */}
                <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 border border-slate-200">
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
                        Custom Quote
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
                                const fresh = activePreset.defaultTiers().map((t) => ({
                                    ...t,
                                    isRecommended: t.key === selectedTier,
                                }));
                                setTiers(fresh);
                                toast.success(`Loaded ${activePreset.displayName} 3-tier template!`);
                            }}
                            className="w-full md:w-auto min-h-[44px] px-4 py-2 rounded-xl border border-blue-300 bg-blue-50 hover:bg-blue-100 text-primary text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                        >
                            <Sparkles className="h-4 w-4 text-orange-500" />
                            <span>Reset Smart 3-Tier Template</span>
                        </button>
                    )}
                </div>
            </div>

            {/* 3-Column Good / Better / Best Cards OR Custom Quote Line Items */}
            {isTiered ? (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {tiers.map((tier, tIdx) => {
                        const { sub, tax, total } = computeTierTotals(tier);
                        const isSelected = selectedTier === tier.key;
                        return (
                            <div
                                key={tier.key}
                                data-testid={`tier-card-${tier.key.toLowerCase()}`}
                                className={`rounded-2xl bg-white border-2 flex flex-col overflow-hidden transition-all ${
                                    isSelected
                                        ? "border-primary ring-2 ring-primary/15 shadow-md"
                                        : "border-slate-200 hover:border-slate-300"
                                }`}
                            >
                                <div
                                    onClick={() => selectPlanTier(tier.key)}
                                    className={`px-4 py-3 border-b cursor-pointer transition-colors ${
                                        isSelected ? "bg-blue-50 border-blue-200" : "bg-slate-50 border-slate-200 hover:bg-slate-100/80"
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2 mb-2">
                                        <span
                                            className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold uppercase ${
                                                isSelected
                                                    ? "bg-primary text-white"
                                                    : tier.key === "Best"
                                                    ? "bg-orange-100 text-orange-800"
                                                    : "bg-slate-200 text-slate-800"
                                            }`}
                                        >
                                            {tier.key}
                                        </span>

                                        <button
                                            type="button"
                                            data-testid={`select-tier-${tier.key.toLowerCase()}`}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                selectPlanTier(tier.key);
                                            }}
                                            className={`px-3 py-1 rounded-full text-xs font-extrabold inline-flex items-center gap-1 transition-all ${
                                                isSelected
                                                    ? "bg-primary text-white shadow-xs"
                                                    : "bg-white border border-slate-300 text-slate-700 hover:border-primary hover:text-primary"
                                            }`}
                                        >
                                            {isSelected ? (
                                                <>
                                                    <Star className="h-3.5 w-3.5 fill-orange-400 text-orange-400" />
                                                    <span>Selected Plan</span>
                                                </>
                                            ) : (
                                                <span>Select {tier.key}</span>
                                            )}
                                        </button>
                                    </div>
                                    <input
                                        type="text"
                                        value={tier.label}
                                        onClick={(e) => e.stopPropagation()}
                                        onChange={(e) => updateTierField(tIdx, "label", e.target.value)}
                                        className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm font-extrabold text-slate-900"
                                    />
                                    <textarea
                                        rows={2}
                                        value={tier.subtitle}
                                        onClick={(e) => e.stopPropagation()}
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
                                                        onChange={(e) =>
                                                            updateTierItem(tIdx, iIdx, "quantity", parseInt(e.target.value, 10) || 1)
                                                        }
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
                                                        onChange={(e) =>
                                                            updateTierItem(tIdx, iIdx, "unitPrice", parseFloat(e.target.value) || 0)
                                                        }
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

                                <div
                                    onClick={() => selectPlanTier(tier.key)}
                                    className={`px-4 py-3 border-t cursor-pointer flex items-center justify-between transition-colors ${
                                        isSelected ? "bg-blue-50/70 border-blue-200" : "border-slate-200 bg-slate-50 hover:bg-slate-100"
                                    }`}
                                >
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
                <div ref={dropdownContainerRef} className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-700">Estimate Line Items</h2>
                        <span className="text-xs text-slate-500">
                            Tip: Search Services or Products from your catalog, or <strong>double-click any bar</strong> to enter manually.
                        </span>
                    </div>

                    {singleItems.map((it) => {
                        const isCatalogRow = it.mode === "service" || it.mode === "product";
                        const isDropdownOpen = openCatalogRowId === it.rowId;
                        const activePool = it.mode === "service" ? serviceCatalog : productCatalog;
                        const qLower = catalogSearch.trim().toLowerCase();
                        const filteredPool = activePool.filter(
                            (opt) =>
                                !qLower ||
                                opt.name.toLowerCase().includes(qLower) ||
                                opt.code.toLowerCase().includes(qLower) ||
                                opt.description.toLowerCase().includes(qLower)
                        );

                        return (
                            <div
                                key={it.rowId}
                                className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center bg-slate-50 p-3 rounded-xl border border-slate-200"
                            >
                                <div className="sm:col-span-7 relative">
                                    {isCatalogRow ? (
                                        <>
                                            <div
                                                role="button"
                                                tabIndex={0}
                                                data-testid={`catalog-bar-${it.mode}`}
                                                title="Click to search system catalog, or double-click to enter manually"
                                                onClick={() => {
                                                    setOpenCatalogRowId((prev) => (prev === it.rowId ? null : it.rowId));
                                                    setCatalogSearch("");
                                                }}
                                                onDoubleClick={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    switchRowToManual(it.rowId);
                                                }}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter" || e.key === " ") {
                                                        e.preventDefault();
                                                        setOpenCatalogRowId((prev) => (prev === it.rowId ? null : it.rowId));
                                                    }
                                                }}
                                                className={`w-full min-h-[42px] bg-white border rounded-xl px-3 py-2 text-sm flex items-center justify-between gap-2 cursor-pointer select-none transition-colors ${
                                                    isDropdownOpen
                                                        ? "border-primary ring-2 ring-primary/15"
                                                        : "border-slate-300 hover:border-primary/60"
                                                }`}
                                            >
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span
                                                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase shrink-0 ${
                                                            it.mode === "service"
                                                                ? "bg-blue-100 text-primary"
                                                                : "bg-emerald-100 text-emerald-800"
                                                        }`}
                                                    >
                                                        {it.mode === "service" ? "Service" : "Product"}
                                                    </span>
                                                    <span
                                                        className={`truncate ${
                                                            it.description
                                                                ? "font-semibold text-slate-900"
                                                                : "text-slate-400"
                                                        }`}
                                                    >
                                                        {it.description ||
                                                            (it.mode === "service"
                                                                ? "Search & select a service (or double-click to type manually)..."
                                                                : "Search & select a product (or double-click to type manually)...")}
                                                    </span>
                                                </div>
                                                <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                                            </div>

                                            {isDropdownOpen && (
                                                <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                                                    <div className="p-2.5 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
                                                        <Search className="h-4 w-4 text-slate-400 shrink-0" />
                                                        <input
                                                            autoFocus
                                                            type="text"
                                                            value={catalogSearch}
                                                            onChange={(e) => setCatalogSearch(e.target.value)}
                                                            placeholder={
                                                                it.mode === "service"
                                                                    ? "Search system services by name or code..."
                                                                    : "Search system products / parts by name or SKU..."
                                                            }
                                                            className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:outline-none focus:border-primary"
                                                        />
                                                    </div>

                                                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                                                        {filteredPool.length === 0 ? (
                                                            <div className="p-4 text-center text-xs text-slate-500 space-y-2">
                                                                <p>
                                                                    No matching {it.mode === "service" ? "services" : "products"} found for &ldquo;{catalogSearch}&rdquo;.
                                                                </p>
                                                                {catalogSearch.trim() && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            const typed = catalogSearch.trim();
                                                                            setSingleItems((prev) =>
                                                                                prev.map((r) =>
                                                                                    r.rowId === it.rowId
                                                                                        ? { ...r, mode: "manual", productId: null, description: typed }
                                                                                        : r
                                                                                )
                                                                            );
                                                                            setOpenCatalogRowId(null);
                                                                            setCatalogSearch("");
                                                                        }}
                                                                        className="px-3 py-1.5 rounded-lg bg-primary text-white font-bold text-xs"
                                                                    >
                                                                        Use &ldquo;{catalogSearch.trim()}&rdquo; as custom item
                                                                    </button>
                                                                )}
                                                            </div>
                                                        ) : (
                                                            filteredPool.map((opt, oIdx) => (
                                                                <button
                                                                    key={`${opt.code}-${oIdx}`}
                                                                    type="button"
                                                                    onClick={() => handlePickCatalogItem(it.rowId, opt)}
                                                                    className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50/70 flex items-center justify-between gap-3 transition-colors"
                                                                >
                                                                    <div className="min-w-0">
                                                                        <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                                                            {opt.name}
                                                                        </div>
                                                                        <div className="text-[11px] text-slate-500 truncate">
                                                                            <span className="font-mono font-semibold text-slate-600">{opt.code}</span>
                                                                            {opt.description ? ` · ${opt.description}` : ""}
                                                                        </div>
                                                                    </div>
                                                                    <span className="text-xs sm:text-sm font-extrabold text-primary shrink-0">
                                                                        ${opt.price.toFixed(2)}
                                                                    </span>
                                                                </button>
                                                            ))
                                                        )}
                                                    </div>

                                                    <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                                                        <span className="text-[11px] text-slate-500">
                                                            Double-click the bar anytime to edit manually
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => switchRowToManual(it.rowId)}
                                                            className="text-xs font-extrabold text-primary hover:underline inline-flex items-center gap-1"
                                                        >
                                                            <Pencil className="h-3 w-3" />
                                                            <span>Enter Manually</span>
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </>
                                    ) : (
                                        <input
                                            type="text"
                                            autoFocus={autoFocusManualRowId === it.rowId}
                                            value={it.description}
                                            onChange={(e) =>
                                                setSingleItems((prev) =>
                                                    prev.map((x) =>
                                                        x.rowId === it.rowId ? { ...x, description: e.target.value } : x
                                                    )
                                                )
                                            }
                                            placeholder="Service or part description..."
                                            className="w-full min-h-[42px] bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-primary"
                                        />
                                    )}
                                </div>

                                <input
                                    type="number"
                                    min="1"
                                    value={it.quantity}
                                    onChange={(e) =>
                                        setSingleItems((prev) =>
                                            prev.map((x) =>
                                                x.rowId === it.rowId
                                                    ? { ...x, quantity: parseInt(e.target.value, 10) || 1 }
                                                    : x
                                            )
                                        )
                                    }
                                    placeholder="Qty"
                                    aria-label="Quantity"
                                    className="sm:col-span-2 min-h-[42px] bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900"
                                />
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={it.unitPrice}
                                    onChange={(e) =>
                                        setSingleItems((prev) =>
                                            prev.map((x) =>
                                                x.rowId === it.rowId
                                                    ? { ...x, unitPrice: parseFloat(e.target.value) || 0 }
                                                    : x
                                            )
                                        )
                                    }
                                    placeholder="Unit Price ($)"
                                    aria-label="Unit Price"
                                    className="sm:col-span-2 min-h-[42px] bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900"
                                />
                                <button
                                    type="button"
                                    onClick={() =>
                                        singleItems.length > 1 &&
                                        setSingleItems((prev) => prev.filter((x) => x.rowId !== it.rowId))
                                    }
                                    className="sm:col-span-1 p-2 text-slate-400 hover:text-red-600 justify-self-end"
                                    title="Remove line item"
                                >
                                    <Trash2 className="h-4 w-4" />
                                </button>
                            </div>
                        );
                    })}

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                data-testid="btn-add-service"
                                onClick={() => handleAddCustomRow("service")}
                                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-blue-300 bg-blue-50 hover:bg-blue-100 text-xs font-extrabold text-primary inline-flex items-center gap-1.5 transition-colors"
                            >
                                <Wrench className="h-3.5 w-3.5" />
                                <span>+ Add Service</span>
                            </button>
                            <button
                                type="button"
                                data-testid="btn-add-product"
                                onClick={() => handleAddCustomRow("product")}
                                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-extrabold text-emerald-800 inline-flex items-center gap-1.5 transition-colors"
                            >
                                <Package className="h-3.5 w-3.5" />
                                <span>+ Add Product</span>
                            </button>
                            <button
                                type="button"
                                data-testid="btn-add-line-item"
                                onClick={() => handleAddCustomRow("manual")}
                                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-extrabold text-slate-800 inline-flex items-center gap-1.5 transition-colors"
                            >
                                <Plus className="h-4 w-4 text-primary" />
                                <span>+ Add Line Item</span>
                            </button>
                        </div>

                        <div className="text-right">
                            <span className="text-xs text-slate-500 block">
                                Subtotal ${singleSub.toFixed(2)} + Tax ${singleTax.toFixed(2)}
                            </span>
                            <span className="text-xl font-extrabold text-slate-900">
                                Total ${(singleSub + singleTax).toFixed(2)}
                            </span>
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
                        {saving ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        )}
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
