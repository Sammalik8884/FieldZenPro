import { ModalPortal } from "./common/ModalPortal";
import { CustomerSearchSelect } from "./common/CustomerSearchSelect";
import { useState, useEffect } from "react";
import { X, Plus, Trash2, Loader2, CheckCircle2, Smartphone, Mail, Printer, Send, DollarSign, Package, Search, Landmark, CreditCard, Banknote, FileText, Link2 } from "lucide-react";
import { CreateInvoiceDto, CreateInvoiceItemDto } from "../types/finance";
import { invoiceService } from "../services/invoiceService";
import { paymentService } from "../services/paymentService";
import { customerService } from "../services/customerService";
import { productService } from "../services/productService";
import { CustomerDto } from "../types/customer";
import { ProductDto } from "../types/product";
import { toast } from "react-hot-toast";

import { WorkOrderItemDto } from "../services/workOrderService";

interface CreateInvoiceModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    initialCustomerId?: number;
    initialLaborCost?: number;
    workOrderId?: number;
    preloadedItems?: WorkOrderItemDto[];
}

interface InvoiceLineItem extends CreateInvoiceItemDto {
    type: "product" | "asset" | "custom";
    itemId?: number;
    isTaxable?: boolean;
}

export const CreateInvoiceModal = ({ isOpen, onClose, onSuccess, initialCustomerId, initialLaborCost, workOrderId, preloadedItems }: CreateInvoiceModalProps) => {
    const [loading, setLoading] = useState(false);
    const [dataLoading, setDataLoading] = useState(false);
    const [createdInvoice, setCreatedInvoice] = useState<{ id: number, number: string } | null>(null);
    const [emailPromptVisible, setEmailPromptVisible] = useState(false);
    const [customerEmail, setCustomerEmail] = useState("");
    const [sendingEmail, setSendingEmail] = useState(false);
    const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Check' | 'ACH' | 'CreditCard' | 'PaymentLink' | ''>('');
    const [paymentRef, setPaymentRef] = useState('');
    const [paymentRecorded, setPaymentRecorded] = useState(false);
    const needsRef = paymentMethod === 'Check' || paymentMethod === 'ACH' || paymentMethod === 'CreditCard' || paymentMethod === 'PaymentLink';

    // Dropdown Data State
    const [customers, setCustomers] = useState<CustomerDto[]>([]);
    const [products, setProducts] = useState<ProductDto[]>([]);

    // Form State
    const [customerId, setCustomerId] = useState<number | "">(initialCustomerId || "");
    const [issueDate, setIssueDate] = useState(new Date().toISOString().split("T")[0]);
    const [dueDate, setDueDate] = useState(new Date().toISOString().split("T")[0]);
    const [technicianNotes, setTechnicianNotes] = useState("");
    const [items, setItems] = useState<InvoiceLineItem[]>(() => {
        // Preloaded job items take priority
        if (preloadedItems && preloadedItems.length > 0) {
            return preloadedItems.map(i => {
                const isLabor = i.description?.toLowerCase().includes("labor") || i.description?.toLowerCase().includes("service");
                return {
                    type: isLabor ? "custom" : "product",
                    description: i.description,
                    quantity: i.quantity,
                    unitPrice: i.unitPrice,
                    isTaxable: i.isTaxable
                } as InvoiceLineItem;
            });
        }
        if (initialLaborCost !== undefined && initialLaborCost > 0) {
            return [{ type: "custom", description: "Technician Labor (Time tracked)", quantity: 1, unitPrice: initialLaborCost, isTaxable: false }];
        }
        return [];
    });
    const [taxRate, setTaxRate] = useState(5.5);
    const [picker, setPicker] = useState<{ open: boolean; type: 'product' | 'custom'; index: number }>({ open: false, type: 'product', index: 0 });
    const [pickerSearch, setPickerSearch] = useState('');

    // Derived values
    const subTotal = items.reduce((acc, item) => acc + (item.quantity * item.unitPrice), 0);
    const taxableAmount = items.filter(i => i.isTaxable).reduce((acc, item) => acc + (item.quantity * item.unitPrice), 0);
    const taxAmount = taxableAmount * (taxRate / 100);
    const totalAmount = subTotal + taxAmount;

    useEffect(() => {
        if (isOpen) {
            const loadData = async () => {
                setDataLoading(true);
                try {
                    const [custs, prods] = await Promise.all([
                        customerService.getAll(),
                        productService.getAll(1, 200)
                    ]);
                    setCustomers(custs);
                    setProducts(prods);
                    if (initialCustomerId) {
                        const matched = custs.find(c => c.id === initialCustomerId);
                        if (matched) {
                            setCustomerId(matched.id);
                            if (matched.email) setCustomerEmail(matched.email);
                        }
                    }
                } catch (error) {
                    toast.error("Failed to load select options.");
                    console.error("Failed to load options", error);
                } finally {
                    setDataLoading(false);
                }
            };
            loadData();
        } else {
            // Reset form when closed
            setCustomerId(initialCustomerId || "");
            if (initialLaborCost !== undefined && initialLaborCost > 0) {
                setItems([{ type: "custom", description: "Technician Labor (Time tracked)", quantity: 1, unitPrice: initialLaborCost, isTaxable: false }]);
            } else {
                setItems([]);
            }
            setTaxRate(5.5);
        }
    }, [isOpen, initialCustomerId, initialLaborCost]);

    if (!isOpen) return null;

    const handleAddItem = (type: "product" | "asset" | "custom") => {
        const newIndex = items.length;
        setItems(prev => [...prev, { type, description: "", quantity: 1, unitPrice: 0, isTaxable: false }]);
        const pickerType = type === "product" ? "product" : "custom";
        setPicker({ open: true, type: pickerType, index: newIndex });
        setPickerSearch("");
    };

    const handleRemoveItem = (index: number) => {
        const newItems = [...items];
        newItems.splice(index, 1);
        setItems(newItems);
    };

    const handleItemChange = (index: number, field: keyof InvoiceLineItem, value: any) => {
        const newItems = [...items];
        // @ts-ignore dynamic field assignment
        newItems[index] = { ...newItems[index], [field]: value };
        setItems(newItems);
    };


    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!customerId) {
            toast.error("Please select a valid Customer");
            return;
        }

        if (items.some(i => !i.description || i.quantity <= 0 || i.unitPrice < 0)) {
            toast.error("Please ensure all items have a valid selection/description, quantity and price.");
            return;
        }

        const dto: CreateInvoiceDto = {
            customerId: Number(customerId),
            workOrderId: workOrderId,
            issueDate: new Date(issueDate).toISOString(),
            dueDate: new Date(dueDate).toISOString(),
            subTotal,
            taxAmount,
            totalAmount,
            status: 0, // Draft
            technicianNotes,
            items: items.map(i => ({
                description: i.description,
                quantity: i.quantity,
                unitPrice: i.unitPrice,
                isTaxable: i.isTaxable || false,
                itemCategory: i.type === "product" ? 0 : 1
            }))
        };

        try {
             setLoading(true);
             const res = await invoiceService.createCustom(dto);
             toast.success("Invoice generated successfully!");
             setCreatedInvoice({ id: res.invoiceId, number: res.invoiceNumber });
         } catch (error: any) {
            toast.error(error.response?.data?.Error || "Failed to create invoice.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <ModalPortal>
          <div className="fixed inset-0 z-[200] flex flex-col md:items-center md:justify-center bg-background md:bg-black/60 md:backdrop-blur-sm animate-in fade-in duration-200">
            <div className="flex flex-col flex-1 w-full md:max-w-4xl md:bg-card md:border md:border-border md:rounded-2xl md:shadow-2xl md:max-h-[92vh] overflow-hidden relative md:flex-none">
                {createdInvoice ? (
                    <div className="p-4 sm:p-8 flex flex-col items-center text-center space-y-6 overflow-y-auto flex-1 w-full">
                        <div className="h-16 w-16 bg-green-500/10 text-green-500 rounded-full flex items-center justify-center mb-2 shrink-0 mt-4 sm:mt-auto">
                            <CheckCircle2 className="h-8 w-8" />
                        </div>
                        <h2 className="text-2xl font-bold">Invoice {createdInvoice.number} Created!</h2>
                        <p className="text-muted-foreground max-w-md">The invoice has been saved to the customer's account. How would you like to collect payment?</p>
                        
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full max-w-lg mt-4">
                            <button 
                                type="button"
                                onClick={async () => {
                                    try {
                                        const res = await paymentService.sendPayLinkSms(createdInvoice.id);
                                        toast.success(res.message || "Card & ACH payment link texted!");
                                    } catch (err: any) {
                                        toast.error(err?.response?.data?.Error || "Could not send SMS.");
                                    }
                                }}
                                className="flex items-center justify-center gap-2 p-4 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors font-medium shadow-sm"
                            >
                                <Smartphone className="h-5 w-5" /> Text Card &amp; ACH Link
                            </button>
                            <button 
                                type="button"
                                onClick={() => setEmailPromptVisible(true)}
                                className="flex items-center justify-center gap-2 p-4 bg-primary text-white rounded-xl hover:bg-primary/90 transition-colors font-medium shadow-sm"
                            >
                                <Mail className="h-5 w-5" /> Send via Email
                            </button>
                            <button 
                                type="button"
                                onClick={async () => {
                                    try {
                                        const blob = await invoiceService.downloadPdf(createdInvoice.id);
                                        const url = window.URL.createObjectURL(blob);
                                        window.open(url, '_blank');
                                    } catch {
                                        toast.error("Failed to load PDF for printing");
                                    }
                                }}
                                className="flex items-center justify-center gap-2 p-4 bg-secondary text-foreground border border-border rounded-xl hover:bg-secondary/80 transition-colors font-medium shadow-sm"
                            >
                                <Printer className="h-5 w-5" /> Print (Thermal / PDF)
                            </button>
                        </div>

                        {/* --- Payment Method Section --- */}
                        {!paymentRecorded ? (
                            <div className="w-full max-w-lg mt-2 space-y-3">
                                <p className="text-sm font-semibold text-foreground">Record Payment Method</p>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                    {([
                                        { key: 'ACH',         label: 'ACH Bank',     Icon: Landmark },
                                        { key: 'CreditCard',  label: 'Credit Card',  Icon: CreditCard },
                                        { key: 'Cash',        label: 'Cash',         Icon: Banknote },
                                        { key: 'Check',       label: 'Check',        Icon: FileText },
                                        { key: 'PaymentLink', label: 'Pay Link',     Icon: Link2 },
                                    ] as const).map(opt => {
                                        const IconComp = opt.Icon;
                                        return (
                                        <button
                                            key={opt.key}
                                            type="button"
                                            onClick={() => { setPaymentMethod(opt.key); setPaymentRef(''); }}
                                            className={`flex flex-col items-center justify-center gap-1.5 p-3.5 rounded-xl border-2 transition-all min-h-[72px] text-xs sm:text-sm font-bold active:scale-95 ${
                                                paymentMethod === opt.key
                                                    ? 'border-green-600 bg-green-50 text-green-800'
                                                    : 'border-border bg-secondary/30 text-foreground hover:border-primary/40 hover:bg-secondary/60'
                                            }`}
                                        >
                                            <IconComp className="h-5 w-5" />
                                            {opt.label}
                                        </button>
                                        );
                                    })}
                                </div>
                                {needsRef && (
                                    <div className="animate-in fade-in slide-in-from-top-2 duration-200">
                                        <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">
                                            {paymentMethod === 'Check' ? 'Check Number *' : paymentMethod === 'ACH' ? 'ACH Trace / Bank Last 4 *' : paymentMethod === 'PaymentLink' ? 'Transaction ID *' : 'CC Transaction / Auth Number *'}
                                        </label>
                                        <input
                                            type="text"
                                            value={paymentRef}
                                            onChange={e => setPaymentRef(e.target.value)}
                                            placeholder={paymentMethod === 'Check' ? 'e.g. 4521' : paymentMethod === 'ACH' ? 'e.g. ACH-6789' : paymentMethod === 'PaymentLink' ? 'e.g. pi_3Mtw...' : 'e.g. AUTH-89234'}
                                            className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary min-h-[48px]"
                                        />
                                    </div>
                                )}
                                <button
                                    type="button"
                                    disabled={!paymentMethod || (needsRef && !paymentRef.trim())}
                                    onClick={async () => {
                                        if (!paymentMethod) return;
                                        try {
                                            await invoiceService.markAsPaidWithRef(createdInvoice.id, paymentRef.trim() || undefined, paymentMethod);
                                            setPaymentRecorded(true);
                                            const label = paymentMethod === 'CreditCard' ? 'Credit Card' : paymentMethod === 'PaymentLink' ? 'Payment Link' : paymentMethod;
                                            toast.success(`Payment recorded! (${label}${paymentRef ? ` · ${paymentRef}` : ''})`);
                                        } catch (err: any) {
                                            toast.error(err.response?.data?.message || 'Failed to record payment');
                                        }
                                    }}
                                    className="w-full flex items-center justify-center gap-2 p-4 bg-green-600 hover:bg-green-700 disabled:opacity-40 text-white rounded-xl transition-colors font-semibold shadow-sm active:scale-95 min-h-[52px]"
                                >
                                    <DollarSign className="h-5 w-5" /> Confirm Payment
                                </button>
                            </div>
                        ) : (
                            <div className="w-full max-w-lg mt-2 flex items-center gap-3 p-4 bg-green-500/10 border border-green-500/30 rounded-xl">
                                <CheckCircle2 className="h-6 w-6 text-green-500 shrink-0" />
                                <div>
                                    <p className="text-sm font-semibold text-green-600 dark:text-green-400">Payment Recorded!</p>
                                    <p className="text-xs text-muted-foreground">{paymentMethod === 'CreditCard' ? 'Credit Card' : paymentMethod === 'PaymentLink' ? 'Payment Link' : paymentMethod}{paymentRef ? ` · ${paymentRef}` : ''}</p>
                                </div>
                            </div>
                        )}

                        {emailPromptVisible && (
                                <div className="w-full max-w-lg mt-4 p-4 border border-border rounded-xl bg-muted/50 text-left animate-in fade-in slide-in-from-top-2">
                                    <label className="block text-sm font-medium mb-2 text-foreground">Send Invoice to:</label>
                                    <div className="flex gap-2">
                                        <input 
                                            type="email" 
                                            value={customerEmail} 
                                            onChange={e => setCustomerEmail(e.target.value)}
                                            placeholder="customer@email.com"
                                            className="flex-1 bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary text-foreground"
                                        />
                                        <button 
                                            onClick={async () => {
                                                if(!customerEmail) return toast.error("Email required");
                                                try {
                                                    setSendingEmail(true);
                                                    await invoiceService.sendEmail(createdInvoice.id, customerEmail);
                                                    toast.success("Invoice sent successfully!");
                                                    setEmailPromptVisible(false);
                                                } catch (err: any) {
                                                    toast.error(err.response?.data?.Error || "Failed to send email");
                                                } finally {
                                                    setSendingEmail(false);
                                                }
                                            }}
                                            disabled={sendingEmail}
                                            className="bg-primary text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 hover:bg-primary/90 disabled:opacity-50"
                                        >
                                            {sendingEmail ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} 
                                            Send
                                        </button>
                                    </div>
                                </div>
                            )}

                        <button 
                            type="button"
                            onClick={() => {
                                onSuccess();
                                onClose();
                            }}
                            className="mt-8 mb-8 sm:mb-auto px-8 py-3 bg-muted text-foreground font-semibold rounded-lg hover:bg-muted/80 transition-colors shrink-0"
                        >
                            Done
                        </button>
                    </div>
                ) : (
                    <>
                <div className="flex justify-between items-center px-4 py-3 md:px-6 md:py-4 border-b border-border shrink-0 bg-card z-10 md:rounded-t-2xl">
                    <button type="button" onClick={onClose} className="md:hidden text-sm font-medium text-muted-foreground p-2 -ml-2">Cancel</button>
                    
                    <h2 className="text-base md:text-xl font-semibold text-foreground flex items-center gap-2 px-2 truncate">
                        Create Custom Invoice
                        {dataLoading && <Loader2 className="h-4 w-4 text-primary animate-spin ml-2" />}
                    </h2>
                    
                    <button type="submit" form="invoice-form" disabled={loading} className="md:hidden text-sm font-bold text-primary p-2 -mr-2 flex items-center gap-1 disabled:opacity-50">
                        {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Create
                    </button>
                    
                    <button onClick={onClose} className="hidden md:block p-2 text-muted-foreground hover:bg-secondary hover:text-foreground rounded-full transition-colors">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="p-6 overflow-y-auto custom-scrollbar flex-1 bg-secondary/50">
                    <form id="invoice-form" onSubmit={handleSubmit} className="space-y-6">

                        {/* Header Info */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                            <div>
                                <label className="block text-sm font-semibold text-slate-700 mb-1">Customer *</label>
                                <CustomerSearchSelect
                                    customers={customers}
                                    value={customerId}
                                    disabled={dataLoading}
                                    allowQuickCreate
                                    placeholder="Search or select customer..."
                                    onCustomerCreated={(created) => {
                                        setCustomers((prev) => [created, ...prev]);
                                    }}
                                    onChange={(cid, cust) => {
                                        setCustomerId(cid);
                                        setCustomerEmail(cust?.email || "");
                                    }}
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-semibold text-slate-700 mb-1">Issue Date</label>
                                <input
                                    type="date"
                                    required
                                    value={issueDate}
                                    onChange={(e) => setIssueDate(e.target.value)}
                                    className="w-full min-h-[44px] bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-primary"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-semibold text-slate-700 mb-1">Due Date</label>
                                <input
                                    type="date"
                                    required
                                    value={dueDate}
                                    onChange={(e) => setDueDate(e.target.value)}
                                    className="w-full min-h-[44px] bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-primary"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-semibold text-slate-700 mb-1">Technician&apos;s Notes (Visible to Customer)</label>
                            <textarea
                                value={technicianNotes}
                                onChange={(e) => setTechnicianNotes(e.target.value)}
                                placeholder="e.g. Recommend new blades, needs carburetor replaced next season..."
                                rows={2}
                                className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-primary resize-none"
                            />
                        </div>

                        {/* Parts & Services Used */}
                        <div className="border border-border rounded-xl overflow-hidden mt-6 bg-card">
                            <div className="p-4 border-b border-border flex flex-col md:flex-row gap-4 justify-between items-center">
                                <div className="flex items-center gap-2">
                                    <Package className="h-5 w-5 text-primary" />
                                    <h3 className="font-semibold text-foreground">Parts &amp; Services Used</h3>
                                </div>
                                <div className="flex items-center space-x-2">
                                    <button
                                        type="button"
                                        onClick={() => handleAddItem("product")}
                                        className="flex items-center space-x-1 text-xs px-3 py-1.5 rounded-lg bg-blue-500/10 text-blue-600 hover:bg-blue-500/20 transition-colors font-medium border border-blue-500/20"
                                    >
                                        <Plus className="h-3 w-3" />
                                        <span>Add Product</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleAddItem("custom")}
                                        className="flex items-center space-x-1 text-xs px-3 py-1.5 rounded-lg bg-muted text-foreground hover:bg-muted/80 transition-colors font-medium border border-border"
                                    >
                                        <Plus className="h-3 w-3" />
                                        <span>Add Service</span>
                                    </button>
                                </div>
                            </div>
                            <div className="p-4 space-y-4">
                                {items.map((item, index) => (
                                    <div key={index} className="flex flex-wrap md:flex-nowrap gap-3 items-center p-4 bg-muted/20 border border-border rounded-xl">
                                        {/* Description / picker button */}
                                        <div className="flex-1 min-w-[160px]">
                                            <label className="block text-xs font-semibold uppercase text-muted-foreground mb-1">
                                                {item.type === 'product' ? 'Description' : 'Description'}
                                            </label>
                                            <button
                                                type="button"
                                                onClick={() => { setPicker({ open: true, type: item.type as 'product' | 'custom', index }); setPickerSearch(''); }}
                                                className="w-full text-left bg-background border border-border rounded-xl px-4 py-2.5 text-sm text-foreground focus:outline-none hover:border-primary/50 transition-colors truncate"
                                            >
                                                {item.description || <span className="text-muted-foreground">{item.type === 'product' ? 'Type or select a product...' : 'Type or select a service...'}</span>}
                                            </button>
                                        </div>
                                        {/* Qty */}
                                        <div className="w-20">
                                            <label className="block text-xs font-semibold uppercase text-muted-foreground mb-1">QTY</label>
                                            <input
                                                type="number" min="0.01" step="0.01"
                                                value={item.quantity}
                                                onChange={(e) => handleItemChange(index, 'quantity', parseFloat(e.target.value))}
                                                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary"
                                            />
                                        </div>
                                        {/* Price */}
                                        <div className="w-28">
                                            <label className="block text-xs font-semibold uppercase text-muted-foreground mb-1">PRICE</label>
                                            <input
                                                type="number" min="0" step="0.01"
                                                value={item.unitPrice}
                                                onChange={(e) => handleItemChange(index, 'unitPrice', parseFloat(e.target.value))}
                                                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary"
                                            />
                                        </div>
                                        {/* Tax toggle */}
                                        <div className="flex flex-col items-center gap-1">
                                            <label className="text-xs font-semibold uppercase text-muted-foreground">TAX</label>
                                            <button
                                                type="button"
                                                onClick={() => handleItemChange(index, 'isTaxable', !item.isTaxable)}
                                                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${item.isTaxable ? 'bg-primary' : 'bg-muted'}`}
                                            >
                                                <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${item.isTaxable ? 'translate-x-6' : 'translate-x-1'}`} />
                                            </button>
                                        </div>
                                        {/* Total */}
                                        <div className="w-20 text-right">
                                            <label className="block text-xs font-semibold uppercase text-muted-foreground mb-1">Total</label>
                                            <span className="text-sm font-semibold text-foreground">${(item.quantity * item.unitPrice).toFixed(2)}</span>
                                        </div>
                                        {/* Delete */}
                                        <button type="button" onClick={() => handleRemoveItem(index)} className="p-2 text-muted-foreground hover:text-destructive transition-colors mt-4 md:mt-0">
                                            <Trash2 className="h-4 w-4" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Totals Calculation */}
                        <div className="flex justify-end pt-4">
                            <div className="w-full max-w-xs space-y-3">
                                <div className="flex justify-between items-center text-sm text-muted-foreground">
                                    <span>Subtotal:</span>
                                    <span>${subTotal.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between items-center text-sm text-muted-foreground">
                                    <span className="flex items-center space-x-2">
                                        <span>Tax Rate (%):</span>
                                        <input
                                            type="number"
                                            min="0" max="100" step="0.1"
                                            value={taxRate}
                                            onChange={(e) => setTaxRate(parseFloat(e.target.value) || 0)}
                                            className="w-20 bg-white border border-slate-300 rounded-lg text-right px-2 py-2 focus:outline-none min-h-[40px] text-sm text-slate-900"
                                        />
                                    </span>
                                    <span>${taxAmount.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between items-center text-lg font-bold text-foreground border-t border-border pt-3">
                                    <span>Grand Total:</span>
                                    <span className="text-primary">${totalAmount.toFixed(2)}</span>
                                </div>
                            </div>
                        </div>

                    </form>
                </div>

                <div className="hidden md:flex p-6 border-t border-border bg-card shrink-0 justify-end space-x-4 rounded-b-2xl">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-6 py-2.5 rounded-lg border border-border text-foreground hover:bg-secondary transition-colors font-medium"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        form="invoice-form"
                        disabled={loading}
                        className="px-6 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors font-semibold flex items-center space-x-2 disabled:opacity-50"
                    >
                        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        <span>Generate Invoice</span>
                    </button>
                </div>
                </>
                )}
            </div>
        </div>
{/* Product / Service Picker Modal */}
{picker.open && (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 px-4">
        <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between p-4 border-b border-border">
                <h3 className="font-bold text-foreground text-base">
                    {picker.type === 'product' ? 'Select a Product' : 'Select a Service'}
                </h3>
                <button type="button" onClick={() => setPicker(p => ({ ...p, open: false }))} className="p-2 text-muted-foreground hover:text-foreground">
                    <X className="h-5 w-5" />
                </button>
            </div>
            <div className="p-3 border-b border-border">
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <input
                        autoFocus
                        type="text"
                        placeholder={picker.type === 'product' ? 'Search products...' : 'Search services...'}
                        value={pickerSearch}
                        onChange={e => setPickerSearch(e.target.value)}
                        className="w-full bg-background border border-border rounded-xl pl-9 pr-4 py-3 text-sm text-foreground focus:outline-none focus:border-primary"
                    />
                </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {(() => {
                    const filtered = products.filter(p => {
                        const catType = ((p as any).category?.categoryType || (p as any).itemType || 'Material').toLowerCase();
                        const isService = catType === 'service';
                        const typeMatch = picker.type === 'custom' ? isService : !isService;
                        const searchMatch = !pickerSearch || p.name.toLowerCase().includes(pickerSearch.toLowerCase());
                        return typeMatch && searchMatch;
                    });
                    if (filtered.length === 0) return (
                        <div className="text-center text-sm text-muted-foreground py-10">
                            No {picker.type === 'product' ? 'products' : 'services'} found.{pickerSearch ? ' Try a different search.' : ''}
                        </div>
                    );
                    return filtered.map(p => (
                        <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                                setItems(prev => {
                                    const newItems = [...prev];
                                    newItems[picker.index] = { ...newItems[picker.index], description: p.name, unitPrice: p.price ?? 0, isTaxable: (p as any).isTaxable ?? false };
                                    return newItems;
                                });
                                setPicker(prev => ({ ...prev, open: false }));
                                setPickerSearch('');
                            }}
                            className="w-full text-left px-4 py-3 rounded-xl hover:bg-primary/10 border border-transparent hover:border-primary/20 transition-all"
                        >
                            <div className="font-semibold text-foreground text-sm">{p.name}</div>
                            <div className="text-xs text-muted-foreground mt-0.5">{p.description || ''}{p.description ? ' — ' : ''}<span className="text-primary font-bold">${(p.price ?? 0).toFixed(2)}</span></div>
                        </button>
                    ));
                })()}
            </div>
        </div>
    </div>
)}        </ModalPortal>
    );
};

