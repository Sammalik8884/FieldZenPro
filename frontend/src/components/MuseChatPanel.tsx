import { useState, useEffect, useRef } from "react";
import {
    X,
    Send,
    Sparkles,
    RefreshCw,
    CheckCircle2,
    Play,
    Mic,
    MicOff,
    Lock,
    ArrowRight,
    Crown,
    ExternalLink,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { museService, MuseProposedAction, MuseStatusResponse } from "../services/museService";
import { useAuth } from "../auth/AuthContext";
import { toast } from "react-hot-toast";

interface Message {
    id: number;
    role: "user" | "muse";
    content: string;
    timestamp: Date;
    actions?: MuseProposedAction[];
    executedIds?: string[];
    navigationMap?: Record<string, string>;
    showUpgradeCta?: boolean;
}

const OWNER_QUICK_COMMANDS = [
    "Summarize today's open jobs, unpaid invoices & shop status",
    "Dispatch unassigned jobs to our first available technician today",
    "Create a 3-tier Good/Better/Best estimate for $480 HVAC repair",
    "Issue a $295 service invoice for our latest customer",
    "Send a 2-way SMS ETA update to our next scheduled customer",
    "Run 2-way QuickBooks Online sync now",
];

const TECH_QUICK_COMMANDS = [
    "Show my assigned stops for today",
    "Update my active work order status to InProgress",
    "Look up capacitor and diagnostic rates in our pricebook",
];

export const MuseChatPanel = () => {
    const navigate = useNavigate();
    const { isGuestSandbox, setSaveModalOpen, hasRole } = useAuth();
    const isOwnerOrManager = hasRole(["Admin", "Manager", "SuperAdmin"]);

    const [isOpen, setIsOpen] = useState(false);
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState("");
    const [loading, setLoading] = useState(false);
    const [executingId, setExecutingId] = useState<string | null>(null);
    const [listening, setListening] = useState(false);
    const [quota, setQuota] = useState<MuseStatusResponse | null>(null);
    const [msgId, setMsgId] = useState(0);
    const bottomRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const onToggle = () => setIsOpen((o) => !o);
        window.addEventListener("fzp-toggle-muse", onToggle);
        return () => window.removeEventListener("fzp-toggle-muse", onToggle);
    }, []);

    const refreshQuotaStatus = async () => {
        if (isGuestSandbox) return;
        try {
            const st = await museService.getStatus();
            setQuota(st);
        } catch {
            // ignore transient network check
        }
    };

    useEffect(() => {
        if (isOpen && !isGuestSandbox) {
            refreshQuotaStatus();
            setTimeout(() => inputRef.current?.focus(), 120);
        }
    }, [isOpen, isGuestSandbox]);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages, loading]);

    const sendCommandText = async (rawText?: string) => {
        if (isGuestSandbox) return;
        const text = (rawText ?? input).trim();
        if (!text || loading) return;
        setInput("");

        const uid = msgId + 1;
        setMsgId(uid + 1);
        setMessages((prev) => [
            ...prev,
            { id: uid, role: "user", content: text, timestamp: new Date() },
        ]);
        setLoading(true);

        try {
            const res = await museService.chatWithActions(text);
            if (typeof res.monthlyLimit === "number") {
                setQuota((prev) => ({
                    configured: true,
                    ...(prev || {}),
                    allowed: (res.remainingThisMonth ?? 1) > 0,
                    planTier: res.planTier ?? prev?.planTier,
                    isPaid: res.isPaid ?? prev?.isPaid,
                    monthlyLimit: res.monthlyLimit,
                    usedThisMonth: res.usedThisMonth,
                    remainingThisMonth: res.remainingThisMonth,
                }));
            }
            setMessages((prev) => [
                ...prev,
                {
                    id: uid + 1,
                    role: "muse",
                    content: res.response,
                    timestamp: new Date(),
                    actions: res.proposedActions || [],
                    executedIds: [],
                    navigationMap: {},
                },
            ]);
        } catch (err: any) {
            const status = err?.response?.status;
            const errMsg =
                err?.response?.data?.error ||
                "I could not reach the Muse AI server right now. Please try your command again.";
            const isQuotaOrLock = status === 403 || status === 429;
            if (isQuotaOrLock) {
                refreshQuotaStatus();
            }
            setMessages((prev) => [
                ...prev,
                {
                    id: uid + 1,
                    role: "muse",
                    content: errMsg,
                    timestamp: new Date(),
                    showUpgradeCta: isQuotaOrLock,
                },
            ]);
        } finally {
            setLoading(false);
        }
    };

    const handleExecuteAction = async (messageId: number, action: MuseProposedAction) => {
        setExecutingId(action.actionId);
        try {
            const res = await museService.executeAction(action);
            toast.success(res.message || "Shop action executed!");
            setMessages((prev) =>
                prev.map((m) =>
                    m.id === messageId
                        ? {
                              ...m,
                              executedIds: [...(m.executedIds || []), action.actionId],
                              navigationMap: res.navigationPath
                                  ? { ...(m.navigationMap || {}), [action.actionId]: res.navigationPath }
                                  : m.navigationMap,
                          }
                        : m
                )
            );
            window.dispatchEvent(new CustomEvent("fzp-data-refresh"));
        } catch (err: any) {
            toast.error(err.response?.data?.error || "Could not execute action.");
        } finally {
            setExecutingId(null);
        }
    };

    const toggleVoiceInput = () => {
        const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SpeechRec) {
            toast.error("Voice dictation is supported in Chrome, Edge, and Safari.");
            return;
        }
        if (listening) {
            setListening(false);
            return;
        }
        const rec = new SpeechRec();
        rec.lang = "en-US";
        rec.interimResults = false;
        rec.onstart = () => setListening(true);
        rec.onend = () => setListening(false);
        rec.onerror = () => setListening(false);
        rec.onresult = (e: any) => {
            const transcript = e.results?.[0]?.[0]?.transcript || "";
            if (transcript) {
                setInput(transcript);
                inputRef.current?.focus();
            }
        };
        rec.start();
    };

    const quotaReached =
        !isGuestSandbox &&
        quota &&
        (quota.allowed === false || (typeof quota.remainingThisMonth === "number" && quota.remainingThisMonth <= 0));

    return (
        <>
            {isOpen && (
                <div className="fixed bottom-20 right-3 top-14 md:bottom-4 md:right-4 md:top-14 z-[80] w-[94vw] max-w-md md:h-auto bg-white border-2 border-slate-300 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-slide-up">
                    {/* Header */}
                    <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 bg-slate-50">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center text-white shrink-0">
                                <Sparkles className="h-4 w-4 text-orange-300" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-sm font-extrabold text-slate-900 truncate">
                                    Muse AI Full-Shop Copilot
                                </p>
                                {isGuestSandbox ? (
                                    <p className="text-xs text-amber-700 font-bold truncate">
                                        Locked on /try Preview &middot; Trial &amp; Paid Accounts Only
                                    </p>
                                ) : quota && typeof quota.monthlyLimit === "number" ? (
                                    <p
                                        className={`text-xs font-bold truncate ${
                                            (quota.remainingThisMonth ?? 1) <= 0
                                                ? "text-red-600"
                                                : quota.isPaid
                                                ? "text-emerald-700"
                                                : "text-blue-700"
                                        }`}
                                    >
                                        {quota.isPaid
                                            ? `${quota.planTier} Plan`
                                            : isOwnerOrManager
                                            ? "Trial Test Cap"
                                            : "Technician Cap"}{" "}
                                        &middot; {quota.remainingThisMonth ?? 0} / {quota.monthlyLimit} commands left
                                    </p>
                                ) : (
                                    <p className="text-xs text-emerald-700 font-bold truncate">
                                        Dispatch, Quotes, Invoices, SMS &amp; QuickBooks by Command
                                    </p>
                                )}
                            </div>
                        </div>
                        <button
                            onClick={() => setIsOpen(false)}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900 shrink-0"
                            aria-label="Close Muse Copilot"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>

                    {/* TIER 1: /try Guest Sandbox Lock Screen (0 AI calls allowed on /try) */}
                    {isGuestSandbox ? (
                        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-white">
                            <div className="rounded-2xl border-2 border-amber-200 bg-amber-50/70 p-4 space-y-2">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-extrabold">
                                    <Lock className="h-3.5 w-3.5" />
                                    <span>Reserved for Registered Trial &amp; Paid Shops</span>
                                </div>
                                <h3 className="text-base font-extrabold text-slate-900">
                                    Run Your Entire Shop by Voice or Plain English
                                </h3>
                                <p className="text-xs text-slate-700 leading-relaxed">
                                    Live Muse AI is turned off on the anonymous <strong>/try</strong> preview so guest
                                    traffic cannot burn live AI capacity. Save your free trial workspace in 15 seconds
                                    to unlock moderate test commands, or activate a paid plan for full monthly shop
                                    automation.
                                </p>
                            </div>

                            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                                <p className="text-xs font-extrabold uppercase tracking-wider text-primary">
                                    What Shop Owners Can Execute via Muse AI:
                                </p>
                                {[
                                    "Dispatch technicians, batch-route stops & reschedule emergency calls",
                                    "Generate 3-Tier Good / Better / Best estimates & custom quotes",
                                    "Issue Card & ACH invoices and record customer payments",
                                    "Send 2-Way Customer SMS updates & automated 5-Star Google Review texts",
                                    "Add Pricebook parts/services, create AMCs & run 2-Way QuickBooks Sync",
                                ].map((item) => (
                                    <div key={item} className="flex items-start gap-2 text-xs font-semibold text-slate-800">
                                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                                        <span>{item}</span>
                                    </div>
                                ))}
                            </div>

                            <div className="space-y-2.5 pt-1">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsOpen(false);
                                        setSaveModalOpen(true);
                                    }}
                                    className="w-full py-3 px-4 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm"
                                >
                                    <span>Save Free Trial Workspace to Test Muse AI</span>
                                    <ArrowRight className="h-4 w-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsOpen(false);
                                        navigate("/subscription/plans");
                                    }}
                                    className="w-full py-2.5 px-4 rounded-xl border-2 border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-extrabold flex items-center justify-center gap-1.5"
                                >
                                    <Crown className="h-3.5 w-3.5 text-primary" />
                                    <span>View Paid Plans ($49.99 &ndash; $249.99/mo)</span>
                                </button>
                            </div>
                        </div>
                    ) : (
                        <>
                            {/* Trial / Quota Banner */}
                            {quota && !quota.isPaid && (
                                <div className="px-4 py-2 bg-blue-50 border-b border-blue-200 flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-slate-800">
                                        Trial test mode: <strong>{quota.remainingThisMonth ?? 0}</strong> of{" "}
                                        <strong>{quota.monthlyLimit ?? 12}</strong> test commands left.
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setIsOpen(false);
                                            navigate("/subscription/plans");
                                        }}
                                        className="text-[11px] font-extrabold text-primary hover:underline whitespace-nowrap"
                                    >
                                        Upgrade Plan &rarr;
                                    </button>
                                </div>
                            )}

                            {/* Messages */}
                            <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar bg-white">
                                {messages.length === 0 && (
                                    <div className="space-y-3">
                                        <div className="bg-blue-50 border border-blue-200 rounded-xl p-3.5 text-sm text-slate-800">
                                            <p className="font-extrabold text-primary mb-1">
                                                {isOwnerOrManager
                                                    ? "Control every module in plain English:"
                                                    : "Technician Field Copilot:"}
                                            </p>
                                            <p className="text-xs text-slate-600">
                                                {isOwnerOrManager
                                                    ? "Dispatch techs, create jobs & customers, build Good/Better/Best quotes, issue invoices, send 2-way SMS, request Google reviews, or sync QuickBooks."
                                                    : "Check your assigned stops, update job statuses, or look up pricebook parts."}
                                            </p>
                                        </div>
                                        <div className="space-y-1.5">
                                            {(isOwnerOrManager ? OWNER_QUICK_COMMANDS : TECH_QUICK_COMMANDS).map(
                                                (cmd) => (
                                                    <button
                                                        key={cmd}
                                                        type="button"
                                                        disabled={!!quotaReached}
                                                        onClick={() => sendCommandText(cmd)}
                                                        className="w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 disabled:opacity-50 text-xs sm:text-sm font-semibold text-slate-800 transition-colors"
                                                    >
                                                        &rarr; {cmd}
                                                    </button>
                                                )
                                            )}
                                        </div>
                                    </div>
                                )}

                                {messages.map((msg) => (
                                    <div
                                        key={msg.id}
                                        className={`flex flex-col ${
                                            msg.role === "user" ? "items-end" : "items-start"
                                        }`}
                                    >
                                        <div
                                            className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                                                msg.role === "user"
                                                    ? "bg-primary text-white rounded-br-xs font-medium"
                                                    : "bg-slate-100 text-slate-900 border border-slate-200 rounded-bl-xs"
                                            }`}
                                        >
                                            <p className="whitespace-pre-wrap">{msg.content}</p>
                                            {msg.showUpgradeCta && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setIsOpen(false);
                                                        navigate("/subscription/plans");
                                                    }}
                                                    className="mt-2.5 w-full py-2 px-3 rounded-lg bg-primary text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                                                >
                                                    <Crown className="h-3.5 w-3.5 text-orange-300" />
                                                    <span>Upgrade to Paid Plan &rarr;</span>
                                                </button>
                                            )}
                                        </div>

                                        {/* 1-Click Executable Cross-Module Action Cards */}
                                        {msg.actions && msg.actions.length > 0 && (
                                            <div className="w-full max-w-[92%] mt-2 space-y-2">
                                                {msg.actions.map((act) => {
                                                    const done = (msg.executedIds || []).includes(act.actionId);
                                                    const busy = executingId === act.actionId;
                                                    const navPath = msg.navigationMap?.[act.actionId];
                                                    return (
                                                        <div
                                                            key={act.actionId}
                                                            className="rounded-xl border-2 border-blue-200 bg-blue-50/80 p-3 flex flex-col gap-2"
                                                        >
                                                            <p className="text-[11px] font-extrabold uppercase tracking-wider text-primary">
                                                                {act.moduleBadge || "Muse Shop Action"}
                                                            </p>
                                                            <p className="text-sm font-bold text-slate-900">
                                                                {act.summary}
                                                            </p>
                                                            {done ? (
                                                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                                                    <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700">
                                                                        <CheckCircle2 className="h-4 w-4" />
                                                                        <span>Executed Live</span>
                                                                    </div>
                                                                    {navPath && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                setIsOpen(false);
                                                                                navigate(navPath);
                                                                            }}
                                                                            className="inline-flex items-center gap-1 text-xs font-extrabold text-primary hover:underline"
                                                                        >
                                                                            <span>Open Module</span>
                                                                            <ExternalLink className="h-3 w-3" />
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    disabled={busy}
                                                                    onClick={() => handleExecuteAction(msg.id, act)}
                                                                    className="w-full py-2.5 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                                                                >
                                                                    {busy ? (
                                                                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                                                                    ) : (
                                                                        <Play className="h-3.5 w-3.5 fill-current" />
                                                                    )}
                                                                    <span>Confirm &amp; Run Now</span>
                                                                </button>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                ))}

                                {loading && (
                                    <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold">
                                        <RefreshCw className="h-3.5 w-3.5 animate-spin text-primary" />
                                        <span>Muse is preparing your shop action...</span>
                                    </div>
                                )}
                                <div ref={bottomRef} />
                            </div>

                            {/* Input + Voice Mic (or Upgrade prompt when trial/monthly cap is exhausted) */}
                            <div className="p-3 border-t border-slate-200 bg-slate-50">
                                {quotaReached ? (
                                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                                        <p className="text-xs font-bold text-amber-950">
                                            {quota?.blockMessage ||
                                                "You have reached your Muse AI command limit for this billing period."}
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setIsOpen(false);
                                                navigate("/subscription/plans");
                                            }}
                                            className="w-full py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                                        >
                                            <Crown className="h-3.5 w-3.5" />
                                            <span>Upgrade to Paid Plan for Higher Muse AI Limits</span>
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-2 bg-white border border-slate-300 rounded-xl px-3 py-2 focus-within:border-primary">
                                        <button
                                            type="button"
                                            onClick={toggleVoiceInput}
                                            className={`p-1.5 rounded-lg transition-colors ${
                                                listening
                                                    ? "bg-red-100 text-red-600 animate-pulse"
                                                    : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                            }`}
                                            title="Speak command aloud"
                                        >
                                            {listening ? (
                                                <MicOff className="h-4 w-4" />
                                            ) : (
                                                <Mic className="h-4 w-4" />
                                            )}
                                        </button>
                                        <input
                                            ref={inputRef}
                                            type="text"
                                            value={input}
                                            onChange={(e) => setInput(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter" && !e.shiftKey) {
                                                    e.preventDefault();
                                                    sendCommandText();
                                                }
                                            }}
                                            placeholder={
                                                isOwnerOrManager
                                                    ? "Dispatch, quote, invoice, text, or sync QuickBooks..."
                                                    : "Ask about your route stops or pricebook..."
                                            }
                                            disabled={loading}
                                            className="flex-1 bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 outline-none"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => sendCommandText()}
                                            disabled={!input.trim() || loading}
                                            className="p-2 rounded-lg bg-primary text-white disabled:opacity-40 hover:bg-primary/90"
                                        >
                                            <Send className="h-4 w-4" />
                                        </button>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            )}
        </>
    );
};
