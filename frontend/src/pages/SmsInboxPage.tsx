import { useState, useEffect, useRef } from "react";
import {
    MessageSquare, Search, Send, Phone, Loader2, CheckCheck,
    CornerDownLeft, Plus, RefreshCw, Sparkles, ChevronLeft, ChevronRight,
} from "lucide-react";
import { smsService, SmsThreadDto, SmsMessageDto } from "../services/smsService";
import { toast } from "react-hot-toast";

const QUICK_REPLIES = [
    "Hi! Your technician is on the way and will arrive in ~15 minutes.",
    "Our technician has arrived on site.",
    "Your service is complete — thank you for choosing us!",
    "Just following up on the estimate we sent over — let us know if you have any questions!",
];

export const SmsInboxPage = () => {
    const [threads, setThreads] = useState<SmsThreadDto[]>([]);
    const [selectedKey, setSelectedKey] = useState<string>("");
    const [mobileView, setMobileView] = useState<"list" | "chat">("chat");
    const [messages, setMessages] = useState<SmsMessageDto[]>([]);
    const [loadingThreads, setLoadingThreads] = useState(true);
    const [loadingMessages, setLoadingMessages] = useState(false);
    const [sending, setSending] = useState(false);
    const [simulating, setSimulating] = useState(false);
    const [search, setSearch] = useState("");
    const [draft, setDraft] = useState("");
    const [newPhoneOpen, setNewPhoneOpen] = useState(false);
    const [customPhone, setCustomPhone] = useState("");
    const bottomRef = useRef<HTMLDivElement>(null);

    const activeThread = threads.find((t) => t.threadKey === selectedKey) || null;
    const totalUnread = threads.reduce((sum, t) => sum + (t.unreadCount || 0), 0);

    const loadThreads = async (preserveSelection = true) => {
        try {
            const list = await smsService.getThreads();
            setThreads(list);
            if (list.length > 0 && (!preserveSelection || !selectedKey)) {
                setSelectedKey(list[0].threadKey);
                setMobileView("chat");
            } else if (list.length === 0) {
                setMobileView("list");
            }
        } catch {
            toast.error("Failed to load SMS conversations.");
        } finally {
            setLoadingThreads(false);
        }
    };

    useEffect(() => {
        loadThreads(false);
    }, []);

    useEffect(() => {
        if (!activeThread) {
            setMessages([]);
            return;
        }
        let cancelled = false;
        (async () => {
            setLoadingMessages(true);
            try {
                const list = await smsService.getMessages({
                    customerId: activeThread.customerId ?? undefined,
                    phone: activeThread.phone || undefined,
                });
                if (!cancelled) {
                    setMessages(list);
                    setThreads((prev) =>
                        prev.map((t) => (t.threadKey === activeThread.threadKey ? { ...t, unreadCount: 0 } : t))
                    );
                }
            } catch {
                /* ignore */
            } finally {
                if (!cancelled) setLoadingMessages(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [selectedKey]);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, [messages.length]);

    const handleSend = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!draft.trim()) return;
        const targetPhone = newPhoneOpen ? customPhone.trim() : activeThread?.phone;
        if (!targetPhone && !activeThread?.customerId) {
            toast.error("Select a customer or enter a mobile phone number.");
            return;
        }
        setSending(true);
        try {
            const sent = await smsService.send({
                customerId: newPhoneOpen ? undefined : (activeThread?.customerId ?? undefined),
                toNumber: targetPhone || undefined,
                body: draft.trim(),
                category: "Chat",
            });
            setDraft("");
            if (newPhoneOpen) {
                setNewPhoneOpen(false);
                setCustomPhone("");
                await loadThreads(false);
                setMobileView("chat");
            } else {
                setMessages((prev) => [...prev, sent]);
                loadThreads(true);
            }
            toast.success("SMS delivered!");
        } catch (err: any) {
            toast.error(err?.response?.data?.error || "Could not send SMS.");
        } finally {
            setSending(false);
        }
    };

    const handleSimulateInbound = async () => {
        if (!activeThread) return;
        setSimulating(true);
        try {
            const msg = await smsService.simulateInbound({
                customerId: activeThread.customerId ?? undefined,
                fromNumber: activeThread.phone || "(207) 555-0148",
                body: "Yes, thank you! Gate code is #4481 and our dog is inside.",
            });
            setMessages((prev) => [...prev, msg]);
            loadThreads(true);
            toast.success(`Inbound SMS received from ${activeThread.customerName}!`);
        } catch {
            toast.error("Could not simulate inbound reply.");
        } finally {
            setSimulating(false);
        }
    };

    const filteredThreads = threads.filter(
        (t) =>
            t.customerName.toLowerCase().includes(search.toLowerCase()) ||
            (t.phone || "").toLowerCase().includes(search.toLowerCase()) ||
            (t.lastMessageBody || "").toLowerCase().includes(search.toLowerCase())
    );

    const showMobileChat = newPhoneOpen || (mobileView === "chat" && (Boolean(activeThread) || threads.length > 0));

    return (
        <div className="flex-1 min-h-0 h-full flex flex-col">
            {/* Top Bar — hidden on mobile while inside an active chat so messages + composer have full viewport room */}
            <div
                className={`${
                    showMobileChat ? "hidden md:flex" : "flex"
                } flex-wrap items-center justify-between gap-2 sm:gap-3 mb-2 sm:mb-3 shrink-0`}
            >
                <div className="min-w-0">
                    <h1 className="text-lg sm:text-2xl font-extrabold text-slate-900 flex items-center gap-2">
                        <MessageSquare className="h-5 w-5 sm:h-6 sm:w-6 text-primary shrink-0" />
                        <span className="truncate">2-Way Customer SMS</span>
                    </h1>
                    <p className="hidden sm:block text-xs sm:text-sm text-slate-600">
                        Text customers ETA updates, estimates, payment links, and automated Google review requests from one screen.
                    </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => {
                            setNewPhoneOpen((v) => {
                                const next = !v;
                                if (next) setMobileView("chat");
                                return next;
                            });
                        }}
                        className="px-3 sm:px-3.5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5"
                    >
                        <Plus className="h-4 w-4" />
                        <span>New Text</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => loadThreads(true)}
                        className="p-2 sm:p-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
                        title="Refresh threads"
                    >
                        <RefreshCw className="h-4 w-4" />
                    </button>
                </div>
            </div>

            {/* 1-Screen Split Inbox (Master-Detail on mobile < md, Split 4/8 on desktop >= md) */}
            <div className="flex-1 min-h-0 bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden flex flex-col md:grid md:grid-cols-12">
                {/* Left Thread List */}
                <div
                    className={`${
                        showMobileChat ? "hidden md:flex" : "flex flex-1"
                    } md:col-span-4 md:border-r border-slate-200 flex-col min-h-0`}
                >
                    <div className="p-2.5 sm:p-3 border-b border-slate-200 bg-slate-50/70 shrink-0">
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search customer or phone..."
                                className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-primary"
                            />
                        </div>
                    </div>

                    <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
                        {loadingThreads ? (
                            <div className="flex justify-center py-10">
                                <Loader2 className="h-6 w-6 animate-spin text-primary" />
                            </div>
                        ) : filteredThreads.length === 0 ? (
                            <div className="p-6 text-center text-xs text-slate-500">
                                No customer phone threads yet. Click <strong>New Text</strong> to send an SMS.
                            </div>
                        ) : (
                            filteredThreads.map((t) => {
                                const active = !newPhoneOpen && t.threadKey === selectedKey;
                                return (
                                    <button
                                        key={t.threadKey}
                                        type="button"
                                        onClick={() => {
                                            setNewPhoneOpen(false);
                                            setSelectedKey(t.threadKey);
                                            setMobileView("chat");
                                        }}
                                        className={`w-full text-left px-3.5 py-3 transition-colors flex items-center justify-between gap-2 ${
                                            active ? "bg-blue-50/90 border-l-4 border-primary" : "hover:bg-slate-50"
                                        }`}
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-2">
                                                <span className="font-extrabold text-sm text-slate-900 truncate">
                                                    {t.customerName}
                                                </span>
                                                {t.unreadCount > 0 && (
                                                    <span className="px-2 py-0.5 rounded-full bg-orange-500 text-white text-[10px] font-extrabold">
                                                        {t.unreadCount} new
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-xs text-slate-500 font-medium">{t.phone}</p>
                                            <p className="text-xs text-slate-600 truncate mt-0.5">{t.lastMessageBody}</p>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            {t.lastMessageAt && (
                                                <span className="text-[11px] text-slate-400 whitespace-nowrap">
                                                    {new Date(t.lastMessageAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                                                </span>
                                            )}
                                            <ChevronRight className="h-4 w-4 text-slate-400 md:hidden" />
                                        </div>
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>

                {/* Right Active Conversation */}
                <div
                    className={`${
                        showMobileChat ? "flex flex-1" : "hidden md:flex"
                    } md:col-span-8 flex-col min-h-0`}
                >
                    {/* Thread Header */}
                    <div className="px-2.5 sm:px-4 py-2 sm:py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                            {/* Mobile Back to Thread List button */}
                            <button
                                type="button"
                                onClick={() => {
                                    setNewPhoneOpen(false);
                                    setMobileView("list");
                                }}
                                className="md:hidden inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-extrabold text-slate-700 shrink-0"
                                title="All SMS conversations"
                            >
                                <ChevronLeft className="h-3.5 w-3.5 text-primary" />
                                <span>Chats</span>
                                <span className="px-1.5 py-0.2 rounded-full bg-slate-100 text-[10px] font-extrabold text-slate-600">
                                    {threads.length}
                                </span>
                                {totalUnread > 0 && (
                                    <span className="h-2 w-2 rounded-full bg-orange-500" />
                                )}
                            </button>

                            {newPhoneOpen ? (
                                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                    <span className="text-[11px] sm:text-xs font-extrabold uppercase text-primary shrink-0">To #:</span>
                                    <input
                                        type="tel"
                                        autoFocus
                                        value={customPhone}
                                        onChange={(e) => setCustomPhone(e.target.value)}
                                        placeholder="e.g. (512) 555-0199"
                                        className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs sm:text-sm text-slate-900 min-w-0 flex-1 max-w-56"
                                    />
                                </div>
                            ) : activeThread ? (
                                <div className="min-w-0 flex-1">
                                    <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate leading-tight">
                                        {activeThread.customerName}
                                    </h2>
                                    <div className="flex items-center gap-1 text-[11px] sm:text-xs text-slate-600 truncate">
                                        <Phone className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-primary shrink-0" />
                                        <span className="truncate">{activeThread.phone}</span>
                                    </div>
                                </div>
                            ) : (
                                <span className="text-xs sm:text-sm font-bold text-slate-500 truncate">Select a conversation</span>
                            )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                            {!newPhoneOpen && activeThread && (
                                <button
                                    type="button"
                                    onClick={handleSimulateInbound}
                                    disabled={simulating}
                                    className="px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-[11px] sm:text-xs font-bold text-slate-700 inline-flex items-center gap-1 sm:gap-1.5 shrink-0"
                                >
                                    {simulating ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <CornerDownLeft className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                    )}
                                    <span className="hidden sm:inline">Simulate Customer Reply</span>
                                    <span className="sm:hidden">Test Reply</span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setNewPhoneOpen((v) => !v)}
                                className="md:hidden p-1.5 rounded-lg bg-primary text-white hover:bg-primary/90 shrink-0"
                                title="New SMS to mobile number"
                            >
                                <Plus className="h-4 w-4" />
                            </button>
                        </div>
                    </div>

                    {/* Quick Templates Strip (clean touch scroll, hidden scrollbar) */}
                    <div className="px-2.5 sm:px-3 py-1.5 sm:py-2 border-b border-slate-100 bg-white flex items-center gap-1.5 overflow-x-auto shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                        <Sparkles className="h-3.5 w-3.5 text-orange-500 shrink-0" />
                        {QUICK_REPLIES.map((txt, idx) => (
                            <button
                                key={idx}
                                type="button"
                                onClick={() => setDraft(txt)}
                                className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-primary border border-slate-200 text-[11px] sm:text-xs font-bold text-slate-700 whitespace-nowrap shrink-0"
                            >
                                {txt.slice(0, 32)}...
                            </button>
                        ))}
                    </div>

                    {/* Messages Area */}
                    <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-2.5 sm:space-y-3 bg-slate-50/50">
                        {loadingMessages ? (
                            <div className="flex justify-center py-8 sm:py-12">
                                <Loader2 className="h-6 w-6 animate-spin text-primary" />
                            </div>
                        ) : messages.length === 0 || newPhoneOpen ? (
                            <div className="text-center py-8 sm:py-14 px-3 text-slate-500">
                                <MessageSquare className="h-8 w-8 sm:h-10 sm:w-10 mx-auto text-slate-300 mb-2" />
                                <p className="text-xs sm:text-sm font-bold text-slate-700">No messages in this thread yet</p>
                                <p className="text-[11px] sm:text-xs mt-1">Tap a 1-tap dispatch template above or type below to text this customer.</p>
                            </div>
                        ) : (
                            messages.map((m) => {
                                const outbound = m.direction === "Outbound";
                                return (
                                    <div key={m.id} className={`flex flex-col ${outbound ? "items-end" : "items-start"}`}>
                                        <div
                                            className={`max-w-[88%] sm:max-w-[80%] rounded-2xl px-3.5 sm:px-4 py-2 sm:py-2.5 text-sm shadow-xs ${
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
                                                    {m.category === "GoogleReview" ? "Automated Google Review" : m.category}
                                                </span>
                                            )}
                                            <p className="whitespace-pre-wrap break-words leading-relaxed">{m.body}</p>
                                        </div>
                                        <div className="flex items-center gap-1 mt-1 text-[11px] text-slate-500 px-1">
                                            <span>{new Date(m.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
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
                        <div ref={bottomRef} />
                    </div>

                    {/* Composer — single-row default on mobile so messages & input fit simultaneously */}
                    <form onSubmit={handleSend} className="p-2 sm:p-3 border-t border-slate-200 bg-white flex items-end gap-2 shrink-0">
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
                            placeholder="Write a text message..."
                            className="flex-1 min-h-[40px] sm:min-h-[48px] max-h-24 bg-slate-50 border border-slate-300 rounded-xl px-3 sm:px-3.5 py-2 sm:py-2.5 text-sm leading-snug text-slate-900 focus:outline-none focus:border-primary resize-none"
                        />
                        <button
                            type="submit"
                            disabled={sending || !draft.trim()}
                            className="h-10 sm:h-12 px-3.5 sm:px-5 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-40 text-white font-extrabold text-xs sm:text-sm inline-flex items-center gap-1.5 sm:gap-2 shrink-0"
                        >
                            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                            <span className="hidden sm:inline">Send SMS</span>
                            <span className="sm:hidden">Send</span>
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
};
