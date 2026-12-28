import { useState, useEffect, useRef } from "react";
import { X, Send, MessageSquare, Phone, Loader2, CheckCheck, CornerDownLeft } from "lucide-react";
import { ModalPortal } from "./common/ModalPortal";
import { smsService, SmsMessageDto } from "../services/smsService";
import { toast } from "react-hot-toast";

interface CustomerSmsDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    customerId?: number;
    customerName: string;
    customerPhone?: string;
    workOrderId?: number;
}

const QUICK_TEMPLATES = [
    { label: "On Our Way (15m)", text: "Hi {name}, your technician is on the way and should arrive in about 15 minutes!" },
    { label: "Tech Arrived", text: "Hi {name}, our technician has arrived on site for your scheduled service." },
    { label: "Gate / Access", text: "Hi {name}, we're outside — could you please unlock the gate or let us know the access code?" },
    { label: "Service Complete", text: "Hi {name}, your service is all wrapped up! Let us know if you have any questions." },
];

export const CustomerSmsDrawer = ({
    isOpen,
    onClose,
    customerId,
    customerName,
    customerPhone,
    workOrderId,
}: CustomerSmsDrawerProps) => {
    const [messages, setMessages] = useState<SmsMessageDto[]>([]);
    const [loading, setLoading] = useState(false);
    const [sending, setSending] = useState(false);
    const [simulating, setSimulating] = useState(false);
    const [phone, setPhone] = useState(customerPhone || "");
    const [draft, setDraft] = useState("");
    const endRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setPhone(customerPhone || "");
    }, [customerPhone]);

    const loadMessages = async () => {
        if (!customerId && !customerPhone) return;
        setLoading(true);
        try {
            const list = await smsService.getMessages({ customerId, phone: customerPhone });
            setMessages(list);
        } catch {
            /* ignore initial empty */
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (isOpen) {
            loadMessages();
        }
    }, [isOpen, customerId, customerPhone]);

    useEffect(() => {
        endRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages.length]);

    if (!isOpen) return null;

    const handleSend = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!draft.trim()) return;
        if (!phone.trim() && !customerId) {
            toast.error("Please enter a phone number.");
            return;
        }
        setSending(true);
        try {
            const sent = await smsService.send({
                customerId,
                workOrderId,
                toNumber: phone.trim() || undefined,
                body: draft.trim(),
                category: workOrderId ? "Dispatch" : "Chat",
            });
            setMessages((prev) => [...prev, sent]);
            setDraft("");
            toast.success("SMS sent!");
        } catch (err: any) {
            toast.error(err?.response?.data?.error || "Could not send SMS.");
        } finally {
            setSending(false);
        }
    };

    const handleSimulateReply = async () => {
        setSimulating(true);
        try {
            const inbound = await smsService.simulateInbound({
                customerId,
                fromNumber: phone.trim() || "(207) 555-0148",
                body: "Thanks for the heads-up! The side gate is unlocked and I'm home.",
            });
            setMessages((prev) => [...prev, inbound]);
            toast.success("Inbound customer SMS received!");
        } catch {
            toast.error("Failed to simulate customer reply.");
        } finally {
            setSimulating(false);
        }
    };

    const firstName = (customerName || "there").split(" ")[0];

    return (
        <ModalPortal>
            <div className="fixed inset-0 z-[240] flex justify-end bg-slate-900/40 backdrop-blur-[1px] animate-in fade-in">
                <div className="w-full max-w-md bg-white h-[100dvh] shadow-2xl border-l border-slate-200 flex flex-col">
                    {/* Header */}
                    <div className="px-4 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="h-9 w-9 rounded-xl bg-blue-100 text-primary flex items-center justify-center shrink-0">
                                <MessageSquare className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                                <h3 className="text-sm font-extrabold text-slate-900 truncate">{customerName || "Customer SMS"}</h3>
                                <div className="flex items-center gap-1.5 text-xs text-slate-600">
                                    <Phone className="h-3 w-3 text-slate-400" />
                                    <input
                                        type="tel"
                                        value={phone}
                                        onChange={(e) => setPhone(e.target.value)}
                                        placeholder="Enter mobile #..."
                                        className="bg-transparent border-b border-dashed border-slate-300 focus:border-primary focus:outline-none text-xs font-semibold text-slate-700 w-36"
                                    />
                                </div>
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={handleSimulateReply}
                                disabled={simulating}
                                title="Simulate an inbound text reply from this customer"
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 inline-flex items-center gap-1"
                            >
                                {simulating ? <Loader2 className="h-3 w-3 animate-spin" /> : <CornerDownLeft className="h-3 w-3 text-emerald-600" />}
                                <span>Test Reply</span>
                            </button>
                            <button
                                type="button"
                                onClick={onClose}
                                className="p-2 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                    </div>

                    {/* Quick Templates */}
                    <div className="px-3 py-1.5 sm:py-2 border-b border-slate-200 bg-white flex gap-1.5 overflow-x-auto shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                        {QUICK_TEMPLATES.map((tpl) => (
                            <button
                                key={tpl.label}
                                type="button"
                                onClick={() => setDraft(tpl.text.replace("{name}", firstName))}
                                className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-primary border border-slate-200 text-xs font-bold text-slate-700 whitespace-nowrap transition-colors"
                            >
                                {tpl.label}
                            </button>
                        ))}
                    </div>

                    {/* Thread */}
                    <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/70">
                        {loading ? (
                            <div className="flex justify-center py-12">
                                <Loader2 className="h-6 w-6 animate-spin text-primary" />
                            </div>
                        ) : messages.length === 0 ? (
                            <div className="text-center py-12 px-4">
                                <MessageSquare className="h-10 w-10 text-slate-300 mx-auto mb-2" />
                                <p className="text-sm font-bold text-slate-700">Start a 2-way text conversation</p>
                                <p className="text-xs text-slate-500 mt-1">
                                    Tap a quick dispatch template above or type a message below. Customer replies appear right here and in your 2-Way SMS Inbox.
                                </p>
                            </div>
                        ) : (
                            messages.map((m) => {
                                const outbound = m.direction === "Outbound";
                                return (
                                    <div key={m.id} className={`flex flex-col ${outbound ? "items-end" : "items-start"}`}>
                                        <div
                                            className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs ${
                                                outbound
                                                    ? "bg-primary text-white rounded-br-sm"
                                                    : "bg-white text-slate-900 border border-slate-200 rounded-bl-sm"
                                            }`}
                                        >
                                            {m.category && m.category !== "Chat" && (
                                                <span
                                                    className={`inline-block text-[10px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded mb-1 ${
                                                        outbound ? "bg-white/20 text-white" : "bg-blue-50 text-primary"
                                                    }`}
                                                >
                                                    {m.category === "GoogleReview" ? "Auto Google Review" : m.category}
                                                </span>
                                            )}
                                            <p className="whitespace-pre-wrap break-words leading-snug">{m.body}</p>
                                        </div>
                                        <div className="flex items-center gap-1 mt-1 text-[11px] text-slate-500 px-1">
                                            <span>
                                                {new Date(m.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                                            </span>
                                            {outbound && (
                                                <>
                                                    <span>&middot;</span>
                                                    <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                                                    <span>{m.status}</span>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                );
                            })
                        )}
                        <div ref={endRef} />
                    </div>

                    {/* Composer */}
                    <form onSubmit={handleSend} className="p-2.5 sm:p-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-white flex items-end gap-2 shrink-0">
                        <textarea
                            rows={1}
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSend();
                                }
                            }}
                            placeholder="Type SMS to customer..."
                            className="flex-1 min-h-[40px] sm:min-h-[46px] max-h-24 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm leading-snug text-slate-900 focus:outline-none focus:border-primary resize-none"
                        />
                        <button
                            type="submit"
                            disabled={sending || !draft.trim()}
                            className="h-10 sm:h-11 px-3.5 sm:px-4 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-40 text-white font-extrabold text-sm flex items-center gap-1.5 shrink-0 transition-colors"
                        >
                            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                            <span>Send</span>
                        </button>
                    </form>
                </div>
            </div>
        </ModalPortal>
    );
};
