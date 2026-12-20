import React, { useState, useRef, useEffect, useMemo } from "react";
import { Search, ChevronDown, CheckCircle2, X, UserPlus, Loader2, Phone, MapPin, Mail } from "lucide-react";
import { CustomerDto } from "../../types/customer";
import { customerService } from "../../services/customerService";
import { toast } from "react-hot-toast";

export function sanitizeCustomerDisplayName(raw?: string | null): string {
    if (!raw) return "";
    return raw.replace(/^[\uFEFF\uFFFD?]+\s*/, "").trim();
}

interface CustomerSearchSelectProps {
    customers: CustomerDto[];
    value: number | "";
    onChange: (customerId: number | "", customer?: CustomerDto) => void;
    disabled?: boolean;
    placeholder?: string;
    allowQuickCreate?: boolean;
    onCustomerCreated?: (created: CustomerDto) => void;
    className?: string;
}

export const CustomerSearchSelect: React.FC<CustomerSearchSelectProps> = ({
    customers,
    value,
    onChange,
    disabled = false,
    placeholder = "Search or select a customer...",
    allowQuickCreate = false,
    onCustomerCreated,
    className = "",
}) => {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [highlightIdx, setHighlightIdx] = useState(0);
    const [quickCreateOpen, setQuickCreateOpen] = useState(false);
    const [creating, setCreating] = useState(false);
    const [quickForm, setQuickForm] = useState({ name: "", phone: "", email: "", address: "" });

    const containerRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);

    const activeCustomers = useMemo(
        () => customers.filter((c) => c.isActive !== false),
        [customers]
    );

    const selectedCustomer = useMemo(
        () => (value ? customers.find((c) => Number(c.id) === Number(value)) : undefined),
        [customers, value]
    );

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return activeCustomers;
        return activeCustomers.filter((c) => {
            const display = sanitizeCustomerDisplayName(c.companyName || c.name).toLowerCase();
            const altName = sanitizeCustomerDisplayName(c.name).toLowerCase();
            const phone = (c.phone || "").toLowerCase();
            const email = (c.email || "").toLowerCase();
            const addr = (c.address || "").toLowerCase();
            return (
                display.includes(q) ||
                altName.includes(q) ||
                phone.includes(q) ||
                email.includes(q) ||
                addr.includes(q)
            );
        });
    }, [activeCustomers, query]);

    useEffect(() => {
        const onDocMouseDown = (ev: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
                setOpen(false);
                setQuickCreateOpen(false);
            }
        };
        document.addEventListener("mousedown", onDocMouseDown);
        return () => document.removeEventListener("mousedown", onDocMouseDown);
    }, []);

    useEffect(() => {
        if (open && !quickCreateOpen) {
            setHighlightIdx(0);
            setTimeout(() => searchInputRef.current?.focus(), 15);
        }
    }, [open, quickCreateOpen]);

    const handleSelect = (cust: CustomerDto) => {
        onChange(cust.id, cust);
        setQuery("");
        setOpen(false);
        setQuickCreateOpen(false);
    };

    const handleClear = (e: React.MouseEvent) => {
        e.stopPropagation();
        onChange("", undefined);
        setQuery("");
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (!open) {
            if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setOpen(true);
            }
            return;
        }
        if (e.key === "Escape") {
            e.preventDefault();
            setOpen(false);
            setQuickCreateOpen(false);
            return;
        }
        if (quickCreateOpen) return;
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlightIdx((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlightIdx((prev) => (filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0));
        } else if (e.key === "Enter") {
            if (filtered[highlightIdx]) {
                e.preventDefault();
                handleSelect(filtered[highlightIdx]);
            }
        }
    };

    const handleQuickCreateSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const cleanName = sanitizeCustomerDisplayName(quickForm.name);
        if (!cleanName) {
            toast.error("Please enter a customer name.");
            return;
        }
        setCreating(true);
        try {
            const res: any = await customerService.create({
                name: cleanName,
                companyName: cleanName,
                phone: quickForm.phone.trim(),
                email: quickForm.email.trim(),
                address: quickForm.address.trim(),
                taxNumber: "",
            } as any);
            const newId = res?.id ?? res?.Id ?? Date.now();
            const createdDto: CustomerDto = {
                id: Number(newId),
                name: cleanName,
                companyName: cleanName,
                phone: quickForm.phone.trim(),
                email: quickForm.email.trim(),
                address: quickForm.address.trim(),
                isActive: true,
            };
            toast.success(`Created & selected ${cleanName}`);
            onCustomerCreated?.(createdDto);
            onChange(createdDto.id, createdDto);
            setQuickForm({ name: "", phone: "", email: "", address: "" });
            setQuickCreateOpen(false);
            setOpen(false);
        } catch (err: any) {
            toast.error(err?.response?.data?.Error || err?.response?.data?.error || "Could not create customer.");
        } finally {
            setCreating(false);
        }
    };

    const displayName = selectedCustomer
        ? sanitizeCustomerDisplayName(selectedCustomer.companyName || selectedCustomer.name)
        : "";

    return (
        <div ref={containerRef} className={`relative ${className}`} onKeyDown={handleKeyDown}>
            <button
                type="button"
                disabled={disabled}
                onClick={() => !disabled && setOpen((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={open}
                className={`w-full min-h-[44px] bg-white border rounded-xl px-3.5 py-2.5 text-left flex items-center justify-between gap-2 transition-colors ${
                    open
                        ? "border-primary ring-2 ring-primary/20"
                        : selectedCustomer
                        ? "border-emerald-400 bg-emerald-50/30"
                        : "border-slate-300 hover:border-slate-400"
                } ${disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
            >
                <div className="min-w-0 flex-1 flex items-center gap-2">
                    {selectedCustomer ? (
                        <>
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                            <div className="min-w-0 flex-1">
                                <span className="font-bold text-sm text-slate-900 block truncate">
                                    {displayName}
                                </span>
                                {(selectedCustomer.phone || selectedCustomer.email) && (
                                    <span className="text-xs text-slate-500 block truncate">
                                        {[selectedCustomer.phone, selectedCustomer.email].filter(Boolean).join(" · ")}
                                    </span>
                                )}
                            </div>
                        </>
                    ) : (
                        <>
                            <Search className="h-4 w-4 text-slate-400 shrink-0" />
                            <span className="text-sm text-slate-500 truncate">{placeholder}</span>
                        </>
                    )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                    {selectedCustomer && !disabled && (
                        <span
                            role="button"
                            tabIndex={0}
                            aria-label="Clear selected customer"
                            onClick={handleClear}
                            onKeyDown={(e) => { if (e.key === "Enter") handleClear(e as any); }}
                            className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                        >
                            <X className="h-3.5 w-3.5" />
                        </span>
                    )}
                    <ChevronDown className={`h-4 w-4 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} />
                </div>
            </button>

            {open && (
                <div className="absolute left-0 right-0 mt-1.5 z-[260] bg-white border border-slate-300 rounded-2xl shadow-2xl overflow-hidden">
                    {!quickCreateOpen ? (
                        <>
                            <div className="p-2.5 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
                                <div className="relative flex-1">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                    <input
                                        ref={searchInputRef}
                                        type="text"
                                        value={query}
                                        onChange={(e) => {
                                            setQuery(e.target.value);
                                            setHighlightIdx(0);
                                        }}
                                        placeholder="Type name, phone, email, or address..."
                                        className="w-full bg-white border border-slate-300 rounded-lg pl-9 pr-8 py-2 text-sm text-slate-900 focus:outline-none focus:border-primary"
                                    />
                                    {query && (
                                        <button
                                            type="button"
                                            onClick={() => setQuery("")}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </div>
                                {allowQuickCreate && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setQuickForm((f) => ({ ...f, name: query.trim() }));
                                            setQuickCreateOpen(true);
                                        }}
                                        className="px-2.5 py-2 rounded-lg bg-primary text-white text-xs font-extrabold whitespace-nowrap inline-flex items-center gap-1 hover:bg-primary/90"
                                    >
                                        <UserPlus className="h-3.5 w-3.5" />
                                        <span>+ New</span>
                                    </button>
                                )}
                            </div>

                            <div role="listbox" className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                                {filtered.length === 0 ? (
                                    <div className="p-4 text-center space-y-2">
                                        <p className="text-sm text-slate-600 font-medium">
                                            No matching customers{query ? ` for "${query}"` : ""}.
                                        </p>
                                        {allowQuickCreate && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setQuickForm((f) => ({ ...f, name: query.trim() }));
                                                    setQuickCreateOpen(true);
                                                }}
                                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-50 text-primary border border-blue-200 text-xs font-extrabold hover:bg-blue-100"
                                            >
                                                <UserPlus className="h-3.5 w-3.5" />
                                                <span>Create &ldquo;{query.trim() || "New Customer"}&rdquo;</span>
                                            </button>
                                        )}
                                    </div>
                                ) : (
                                    filtered.map((cust, idx) => {
                                        const name = sanitizeCustomerDisplayName(cust.companyName || cust.name);
                                        const isSelected = Number(cust.id) === Number(value);
                                        const isHighlighted = idx === highlightIdx;
                                        return (
                                            <button
                                                key={cust.id}
                                                type="button"
                                                role="option"
                                                aria-selected={isSelected}
                                                onMouseEnter={() => setHighlightIdx(idx)}
                                                onClick={() => handleSelect(cust)}
                                                className={`w-full text-left px-3.5 py-2.5 flex items-start justify-between gap-2 transition-colors ${
                                                    isSelected
                                                        ? "bg-emerald-50/80 text-slate-900"
                                                        : isHighlighted
                                                        ? "bg-blue-50 text-slate-900"
                                                        : "hover:bg-slate-50 text-slate-800"
                                                }`}
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <div className="font-bold text-sm text-slate-900 truncate">
                                                        {name}
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                                                        {cust.phone && (
                                                            <span className="inline-flex items-center gap-1">
                                                                <Phone className="h-3 w-3 text-slate-400" />
                                                                {cust.phone}
                                                            </span>
                                                        )}
                                                        {cust.email && (
                                                            <span className="inline-flex items-center gap-1 truncate">
                                                                <Mail className="h-3 w-3 text-slate-400" />
                                                                {cust.email}
                                                            </span>
                                                        )}
                                                        {cust.address && (
                                                            <span className="inline-flex items-center gap-1 truncate">
                                                                <MapPin className="h-3 w-3 text-slate-400" />
                                                                {cust.address}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                                {isSelected && (
                                                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                                                )}
                                            </button>
                                        );
                                    })
                                )}
                            </div>
                        </>
                    ) : (
                        <div className="p-3.5 bg-slate-50 space-y-2.5">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-extrabold uppercase tracking-wider text-primary">
                                    Quick Add New Customer
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setQuickCreateOpen(false)}
                                    className="text-xs font-bold text-slate-500 hover:text-slate-800"
                                >
                                    &larr; Back to Search
                                </button>
                            </div>
                            <input
                                type="text"
                                placeholder="Customer or Company Name *"
                                value={quickForm.name}
                                onChange={(e) => setQuickForm((f) => ({ ...f, name: e.target.value }))}
                                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input
                                    type="tel"
                                    placeholder="Phone (optional)"
                                    value={quickForm.phone}
                                    onChange={(e) => setQuickForm((f) => ({ ...f, phone: e.target.value }))}
                                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                                />
                                <input
                                    type="email"
                                    placeholder="Email (optional)"
                                    value={quickForm.email}
                                    onChange={(e) => setQuickForm((f) => ({ ...f, email: e.target.value }))}
                                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                                />
                            </div>
                            <input
                                type="text"
                                placeholder="Service Address (optional)"
                                value={quickForm.address}
                                onChange={(e) => setQuickForm((f) => ({ ...f, address: e.target.value }))}
                                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                            />
                            <button
                                type="button"
                                disabled={creating || !quickForm.name.trim()}
                                onClick={handleQuickCreateSubmit}
                                className="w-full py-2.5 rounded-lg bg-primary text-white text-xs font-extrabold hover:bg-primary/90 disabled:opacity-50 flex items-center justify-center gap-1.5"
                            >
                                {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                <span>{creating ? "Creating..." : "Create & Select Customer"}</span>
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
