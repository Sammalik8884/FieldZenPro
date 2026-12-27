import { useState, useEffect } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import {
    Landmark, CreditCard, CheckCircle2, Loader2, ShieldCheck,
    Printer, ExternalLink, Phone,
} from "lucide-react";
import { paymentService, PublicInvoicePayload } from "../services/paymentService";
import { toast } from "react-hot-toast";

export const PublicInvoicePayPage = () => {
    const { token } = useParams<{ token: string }>();
    const [searchParams] = useSearchParams();

    const [data, setData] = useState<PublicInvoicePayload | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const initialMethod = searchParams.get("method") === "card" ? "card" : "ach";
    const [method, setMethod] = useState<"ach" | "card">(initialMethod);
    const [payerName, setPayerName] = useState("");
    const [payerEmail, setPayerEmail] = useState("");

    // ACH fields
    const [bankName, setBankName] = useState("Chase Checking");
    const [routingNumber, setRoutingNumber] = useState("021000021");
    const [accountNumber, setAccountNumber] = useState("");
    const [achConsent, setAchConsent] = useState(true);

    // Card fields
    const [cardNumber, setCardNumber] = useState("");
    const [cardExpiry, setCardExpiry] = useState("");
    const [cardCvc, setCardCvc] = useState("");

    const [processing, setProcessing] = useState(false);
    const [receiptRef, setReceiptRef] = useState<string>("");

    const loadInvoice = async () => {
        if (!token) return;
        try {
            const res = await paymentService.getPublicInvoice(token);
            setData(res);
            setPayerName(res.invoice.customerName || "");
            setPayerEmail(res.invoice.customerEmail || "");
            if (!res.company.achEnabled) setMethod("card");
            if (res.invoice.status === 2) {
                setReceiptRef(res.invoice.paymentReference || "PAID");
            }
        } catch (err: any) {
            setError(err?.response?.data?.Error || "Invoice payment link not found.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadInvoice();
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
                    <h1 className="text-xl font-extrabold text-slate-900 mb-2">Invoice Link Unavailable</h1>
                    <p className="text-sm text-slate-600">{error}</p>
                </div>
            </div>
        );
    }

    const { company, invoice } = data;
    const isPaid = invoice.status === 2 || Boolean(receiptRef);

    const handlePay = async (e: React.FormEvent, useStripeHosted = false) => {
        e.preventDefault();
        if (!token) return;

        if (!useStripeHosted) {
            if (method === "ach") {
                if (routingNumber.replace(/\D/g, "").length < 9) {
                    toast.error("Enter a valid 9-digit US ABA routing number.");
                    return;
                }
                if (accountNumber.replace(/\D/g, "").length < 4) {
                    toast.error("Enter your bank account number.");
                    return;
                }
                if (!achConsent) {
                    toast.error("Please authorize the ACH debit.");
                    return;
                }
            } else {
                if (cardNumber.replace(/\D/g, "").length < 12) {
                    toast.error("Enter a valid card number.");
                    return;
                }
            }
        }

        setProcessing(true);
        try {
            const res = await paymentService.processPublicCheckout(token, {
                method,
                payerName: payerName.trim() || invoice.customerName,
                payerEmail: payerEmail.trim() || invoice.customerEmail,
                bankName: bankName.trim(),
                routingNumber: routingNumber.replace(/\D/g, ""),
                accountLast4: accountNumber.replace(/\D/g, "").slice(-4) || "6789",
                cardLast4: cardNumber.replace(/\D/g, "").slice(-4) || "4242",
                useStripeHosted,
            });

            if (res.redirectUrl) {
                window.location.href = res.redirectUrl;
                return;
            }

            setReceiptRef(res.paymentReference || "PAID");
            toast.success(res.message || "Payment completed!");
            await loadInvoice();
        } catch (err: any) {
            toast.error(err?.response?.data?.Error || "Payment could not be processed.");
        } finally {
            setProcessing(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 py-8 px-4">
            <div className="max-w-3xl mx-auto space-y-5">
                {/* Contractor Header */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 shadow-xs">
                    <div>
                        <span className="text-xs font-extrabold uppercase tracking-wider text-blue-900">
                            Secure Invoice Checkout
                        </span>
                        <h1 className="text-2xl font-extrabold text-slate-900 mt-0.5">{company.name}</h1>
                        <p className="text-sm text-slate-600">
                            Invoice <strong>{invoice.invoiceNumber}</strong> for <strong>{invoice.customerName}</strong>
                        </p>
                    </div>
                    {company.phone && (
                        <a
                            href={`tel:${company.phone}`}
                            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-extrabold text-slate-800 inline-flex items-center gap-1.5"
                        >
                            <Phone className="h-3.5 w-3.5 text-blue-900" />
                            <span>{company.phone}</span>
                        </a>
                    )}
                </div>

                {/* Line Items Summary */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-3 shadow-xs">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                        <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                            Summary of Charges
                        </span>
                        <span className="text-xs font-bold text-slate-500">
                            Due {new Date(invoice.dueDate).toLocaleDateString()}
                        </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                        {invoice.items.map((it) => (
                            <div key={it.id} className="py-2.5 flex items-center justify-between text-sm">
                                <div>
                                    <span className="font-bold text-slate-900">{it.description}</span>
                                    <span className="text-slate-500 ml-2">x{it.quantity}</span>
                                </div>
                                <span className="font-bold text-slate-900">${Number(it.totalPrice).toFixed(2)}</span>
                            </div>
                        ))}
                    </div>
                    <div className="border-t border-slate-200 pt-3 space-y-1 text-sm">
                        <div className="flex justify-between text-slate-600">
                            <span>Subtotal</span>
                            <span>${Number(invoice.subTotal).toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                            <span>Tax</span>
                            <span>${Number(invoice.taxAmount).toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between text-lg font-extrabold text-slate-900 pt-1">
                            <span>{isPaid ? "Amount Paid" : "Total Due"}</span>
                            <span className={isPaid ? "text-emerald-700" : "text-blue-900"}>
                                ${Number(invoice.totalAmount).toFixed(2)}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Paid Receipt or Native ACH / Card Checkout */}
                {isPaid ? (
                    <div className="bg-emerald-50 border-2 border-emerald-400 rounded-2xl p-6 space-y-4">
                        <div className="flex items-start gap-3">
                            <CheckCircle2 className="h-7 w-7 text-emerald-700 shrink-0 mt-0.5" />
                            <div>
                                <h2 className="text-lg font-extrabold text-emerald-950">Payment Complete — Thank You!</h2>
                                <p className="text-sm text-emerald-800 mt-0.5">
                                    Invoice <strong>{invoice.invoiceNumber}</strong> (${Number(invoice.totalAmount).toFixed(2)}) is paid in full
                                    {invoice.paymentMethod ? ` via ${invoice.paymentMethod === "ACH" ? "ACH Bank Transfer" : invoice.paymentMethod}` : ""}.
                                </p>
                                {(receiptRef || invoice.paymentReference) && (
                                    <p className="text-xs font-mono font-bold text-emerald-900 mt-1">
                                        Reference: {invoice.paymentReference || receiptRef}
                                    </p>
                                )}
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => window.print()}
                            className="px-4 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-900 text-xs font-extrabold inline-flex items-center gap-1.5"
                        >
                            <Printer className="h-4 w-4" />
                            <span>Print Receipt</span>
                        </button>
                    </div>
                ) : (
                    <form onSubmit={(e) => handlePay(e, Boolean(company.stripeHostedAvailable))} className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5 shadow-xs">
                        {/* Payment Method Tabs */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {company.achEnabled && (
                                <button
                                    type="button"
                                    onClick={() => setMethod("ach")}
                                    className={`p-4 rounded-xl border-2 text-left flex items-start gap-3 transition-all ${
                                        method === "ach"
                                            ? "border-blue-900 bg-blue-50/70"
                                            : "border-slate-200 hover:border-slate-300"
                                    }`}
                                >
                                    <Landmark className={`h-5 w-5 shrink-0 mt-0.5 ${method === "ach" ? "text-blue-900" : "text-slate-500"}`} />
                                    <div>
                                        <div className="text-sm font-extrabold text-slate-900">ACH Bank Transfer</div>
                                        <div className="text-xs text-emerald-700 font-bold">US Checking / Savings &middot; No card fee</div>
                                    </div>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setMethod("card")}
                                className={`p-4 rounded-xl border-2 text-left flex items-start gap-3 transition-all ${
                                    method === "card"
                                        ? "border-blue-900 bg-blue-50/70"
                                        : "border-slate-200 hover:border-slate-300"
                                }`}
                            >
                                <CreditCard className={`h-5 w-5 shrink-0 mt-0.5 ${method === "card" ? "text-blue-900" : "text-slate-500"}`} />
                                <div>
                                    <div className="text-sm font-extrabold text-slate-900">Credit / Debit Card</div>
                                    <div className="text-xs text-slate-500 font-medium">Visa, Mastercard, Amex, Discover</div>
                                </div>
                            </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-extrabold uppercase text-slate-600 mb-1">Payer Name *</label>
                                <input
                                    type="text"
                                    required
                                    value={payerName}
                                    onChange={(e) => setPayerName(e.target.value)}
                                    className="w-full min-h-[44px] bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-900"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-extrabold uppercase text-slate-600 mb-1">Receipt Email</label>
                                <input
                                    type="email"
                                    value={payerEmail}
                                    onChange={(e) => setPayerEmail(e.target.value)}
                                    placeholder="you@example.com"
                                    className="w-full min-h-[44px] bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-900"
                                />
                            </div>
                        </div>

                        {method === "ach" ? (
                            <div className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div>
                                        <label className="block text-xs font-bold text-slate-600 mb-1">Bank Name</label>
                                        <input
                                            type="text"
                                            value={bankName}
                                            onChange={(e) => setBankName(e.target.value)}
                                            placeholder="Chase / Bank of America"
                                            className="w-full min-h-[44px] bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-600 mb-1">9-Digit Routing # *</label>
                                        <input
                                            type="text"
                                            maxLength={9}
                                            value={routingNumber}
                                            onChange={(e) => setRoutingNumber(e.target.value)}
                                            placeholder="021000021"
                                            className="w-full min-h-[44px] bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono text-slate-900"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-600 mb-1">Account Number *</label>
                                        <input
                                            type="text"
                                            value={accountNumber}
                                            onChange={(e) => setAccountNumber(e.target.value)}
                                            placeholder="000123456789"
                                            className="w-full min-h-[44px] bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono text-slate-900"
                                        />
                                    </div>
                                </div>
                                <label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer pt-1">
                                    <input
                                        type="checkbox"
                                        checked={achConsent}
                                        onChange={(e) => setAchConsent(e.target.checked)}
                                        className="mt-0.5 h-4 w-4 accent-blue-900"
                                    />
                                    <span>
                                        I authorize <strong>{company.name}</strong> to electronically debit my bank account via ACH for{" "}
                                        <strong>${Number(invoice.totalAmount).toFixed(2)}</strong> to settle Invoice {invoice.invoiceNumber}.
                                    </span>
                                </label>
                            </div>
                        ) : (
                            <div className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                                    <div className="sm:col-span-6">
                                        <label className="block text-xs font-bold text-slate-600 mb-1">Card Number *</label>
                                        <input
                                            type="text"
                                            value={cardNumber}
                                            onChange={(e) => setCardNumber(e.target.value)}
                                            placeholder="4242 •••• •••• 4242"
                                            className="w-full min-h-[44px] bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono text-slate-900"
                                        />
                                    </div>
                                    <div className="sm:col-span-3">
                                        <label className="block text-xs font-bold text-slate-600 mb-1">MM / YY *</label>
                                        <input
                                            type="text"
                                            value={cardExpiry}
                                            onChange={(e) => setCardExpiry(e.target.value)}
                                            placeholder="08/29"
                                            className="w-full min-h-[44px] bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono text-slate-900"
                                        />
                                    </div>
                                    <div className="sm:col-span-3">
                                        <label className="block text-xs font-bold text-slate-600 mb-1">CVC *</label>
                                        <input
                                            type="text"
                                            value={cardCvc}
                                            onChange={(e) => setCardCvc(e.target.value)}
                                            placeholder="123"
                                            className="w-full min-h-[44px] bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono text-slate-900"
                                        />
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="space-y-2.5">
                            <button
                                type="submit"
                                disabled={processing}
                                className="w-full min-h-[52px] rounded-xl bg-blue-900 hover:bg-blue-950 text-white font-extrabold text-base flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
                            >
                                {processing ? <Loader2 className="h-5 w-5 animate-spin" /> : <ShieldCheck className="h-5 w-5" />}
                                <span>
                                    {method === "ach"
                                        ? `Authorize ACH Bank Transfer ($${Number(invoice.totalAmount).toFixed(2)})`
                                        : `Pay $${Number(invoice.totalAmount).toFixed(2)} by Card`}
                                </span>
                            </button>

                            {company.stripeHostedAvailable && (
                                <button
                                    type="button"
                                    disabled={processing}
                                    onClick={(e) => handlePay(e as any, true)}
                                    className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5"
                                >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                    <span>Or verify instantly with Stripe Financial Connections</span>
                                </button>
                            )}
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
};
