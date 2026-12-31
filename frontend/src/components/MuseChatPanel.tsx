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
    Minus,
    Maximize2,
    Minimize2,
    Plus,
    Copy,
    Check,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { museService, MuseProposedAction, MuseStatusResponse } from "../services/museService";
import { useAuth } from "../auth/AuthContext";
import { useTenantCustomization } from "../contexts/TenantCustomizationContext";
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

type MuseWindowMode = "minimized" | "compact" | "expanded";

interface ParsedMuseBlock {
    kind: "heading" | "bullet" | "paragraph";
    marker?: string;
    label?: string;
    text: string;
}

function stripInlineMarkdownSymbols(input: string): string {
    return input
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\*{2,3}([^*]+?)\*{2,3}/g, "$1")
        .replace(/_{2}([^_]+?)_{2}/g, "$1")
        .replace(/(\d\s*)\*(\s*\d)/g, "$1\u0000$2")
        .replace(/\*/g, "")
        .replace(/\u0000/g, "*")
        .replace(/(^|\s)#{1,6}(?=\s|$)/g, " ")
        .replace(/\(\s*Connected\s*=\s*False\s*,\s*TwoWay\s*=\s*True\s*\)/gi, "(2-way sync enabled)")
        .replace(/\(\s*Connected\s*=\s*True\s*,\s*TwoWay\s*=\s*True\s*\)/gi, "(2-way sync active)")
        .replace(/\bConnected\s*=\s*False\b/gi, "Not connected")
        .replace(/\bConnected\s*=\s*True\b/gi, "Connected")
        .replace(/\bTwoWay\s*=\s*True\b/gi, "2-way sync enabled")
        .replace(/\bTwoWay\s*=\s*False\b/gi, "manual sync")
        .replace(/ {2,}/g, " ")
        .trim();
}

function parseCleanMuseBlocks(raw?: string): ParsedMuseBlock[] {
    if (!raw) return [];
    let normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    // Unwrap soft-wrapped multi-line **bold** spans without merging separate bullets
    normalized = normalized.replace(
        /\*{2,3}([^*\n]+(?:\n(?!\s*(?:[*#•\-]|\d+[.)]|$))[^*\n]+)?)\*{2,3}/g,
        (_, inner: string) => inner.replace(/\s*\n\s*/g, " ").trim()
    );

    const blocks: ParsedMuseBlock[] = [];
    for (const rawLine of normalized.split("\n")) {
        const trimmed = rawLine.trim();
        if (!trimmed) continue;
        // Skip markdown horizontal dividers (---, ***, ___)
        if (/^([-*_]\s*){3,}$/.test(trimmed)) continue;

        // 1. Markdown headings (#, ##, ###)
        const headingMatch = trimmed.match(/^#{1,6}\s*(.+)$/);
        if (headingMatch) {
            const cleanHeading = stripInlineMarkdownSymbols(headingMatch[1])
                .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, "")
                .replace(/:$/, "")
                .trim();
            if (cleanHeading) {
                blocks.push({ kind: "heading", text: cleanHeading });
            }
            continue;
        }

        // 2. Bullet or numbered lines (*, -, •, 1.)
        const bulletMatch = trimmed.match(/^(?:([•*\-])|(\d+[.)]))\s+(.+)$/);
        if (bulletMatch) {
            const marker = bulletMatch[2] ? bulletMatch[2] : "•";
            const body = stripInlineMarkdownSymbols(bulletMatch[3]).trim();
            const colonIdx = body.indexOf(":");
            if (colonIdx > 1 && colonIdx <= 54 && !body.slice(0, colonIdx).includes("http")) {
                blocks.push({
                    kind: "bullet",
                    marker,
                    label: body.slice(0, colonIdx).trim(),
                    text: body.slice(colonIdx + 1).trim(),
                });
            } else {
                blocks.push({ kind: "bullet", marker, text: body });
            }
            continue;
        }

        // 3. Short standalone section title line ending with ":" (e.g. "Shop Overview:")
        const cleanLine = stripInlineMarkdownSymbols(trimmed)
            .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, "")
            .trim();
        if (!cleanLine) continue;

        const wordCount = cleanLine.split(/\s+/).length;
        if (cleanLine.endsWith(":") && cleanLine.length <= 52 && wordCount <= 6) {
            blocks.push({ kind: "heading", text: cleanLine.slice(0, -1).trim() });
            continue;
        }

        blocks.push({ kind: "paragraph", text: cleanLine });
    }
    return blocks;
}

function cleanMusePlainText(raw?: string): string {
    const blocks = parseCleanMuseBlocks(raw);
    if (blocks.length === 0) return (raw || "").trim();
    const lines: string[] = [];
    blocks.forEach((b, idx) => {
        if (b.kind === "heading") {
            if (idx > 0) lines.push("");
            lines.push(`${b.text}:`);
        } else if (b.kind === "bullet") {
            lines.push(
                b.label ? `${b.marker || "•"} ${b.label}: ${b.text}` : `${b.marker || "•"} ${b.text}`
            );
        } else {
            lines.push(b.text);
        }
    });
    return lines.join("\n").trim();
}

const OWNER_QUICK_COMMANDS = [
    { tag: "Shop & Customers", text: "How many total customers, open jobs, and unpaid invoices are in our database?" },
    { tag: "Dispatch", text: "Dispatch unassigned jobs to our first available technician today" },
    { tag: "3-Tier Quote", text: "Create a 3-tier Good/Better/Best estimate for $480 HVAC repair" },
    { tag: "Invoicing", text: "Show unpaid invoices and total balance due across all customers" },
    { tag: "Company Setup", text: "Show our current company email, tax rate, and enabled workspace modules" },
    { tag: "Team & Payroll", text: "Which technician completed the most jobs in the last 6 months?" },
    { tag: "QuickBooks", text: "Run 2-way QuickBooks Online sync now" },
];

const TECH_QUICK_COMMANDS = [
    { tag: "My Route", text: "Show my assigned stops for today" },
    { tag: "Job Status", text: "Update my active work order status to InProgress" },
    { tag: "Pricebook", text: "Look up capacitor and diagnostic rates in our pricebook" },
];

const CUSTOMER_QUICK_COMMANDS = [
    { tag: "My Jobs", text: "Show the status of my open service calls" },
    { tag: "My Estimates", text: "Show my active estimates and quotes" },
    { tag: "My Invoices", text: "Check my invoices and open balance due" },
];

export const MuseChatPanel = () => {
    const navigate = useNavigate();
    const { isGuestSandbox, setSaveModalOpen, hasRole } = useAuth();
    const { refreshCustomization } = useTenantCustomization();
    const isOwnerOrManager = hasRole(["Admin", "Manager", "SuperAdmin"]);
    const isCustomerRole = !isOwnerOrManager && hasRole(["Customers", "Customer"]);

    const [isOpen, setIsOpen] = useState(false);
    const [windowMode, setWindowMode] = useState<MuseWindowMode>("compact");
    const [panelWidth, setPanelWidth] = useState<number>(430);
    const [isResizing, setIsResizing] = useState(false);
    const [unreadMinimized, setUnreadMinimized] = useState(false);
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState("");
    const [loading, setLoading] = useState(false);
    const [executingId, setExecutingId] = useState<string | null>(null);
    const [listening, setListening] = useState(false);
    const [quota, setQuota] = useState<MuseStatusResponse | null>(null);
    const [msgId, setMsgId] = useState(0);
    const [copiedId, setCopiedId] = useState<number | null>(null);

    const bottomRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const modeRef = useRef<MuseWindowMode>(windowMode);

    useEffect(() => {
        modeRef.current = windowMode;
        if (windowMode !== "minimized") {
            setUnreadMinimized(false);
        }
    }, [windowMode]);

    useEffect(() => {
        const onToggle = () => {
            setIsOpen((prev) => {
                if (!prev) {
                    if (modeRef.current === "minimized") setWindowMode("compact");
                    return true;
                }
                if (modeRef.current === "minimized") {
                    setWindowMode("compact");
                    return true;
                }
                return false;
            });
        };
        window.addEventListener("fzp-toggle-muse", onToggle);
        return () => window.removeEventListener("fzp-toggle-muse", onToggle);
    }, []);

    // Smooth drag-to-resize on desktop
    useEffect(() => {
        if (!isResizing) return;
        const onMove = (e: MouseEvent) => {
            const w = Math.min(860, Math.max(360, window.innerWidth - e.clientX - 16));
            setPanelWidth(w);
        };
        const onUp = () => setIsResizing(false);
        document.body.style.userSelect = "none";
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
        return () => {
            document.body.style.userSelect = "";
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
        };
    }, [isResizing]);

    // Auto-grow textarea
    useEffect(() => {
        const el = inputRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(Math.max(el.scrollHeight, 36), 116)}px`;
    }, [input, isOpen, windowMode]);

    const refreshQuotaStatus = async () => {
        if (isGuestSandbox) return;
        try {
            const st = await museService.getStatus();
            setQuota(st);
        } catch {
            // ignore transient check
        }
    };

    useEffect(() => {
        if (isOpen && windowMode !== "minimized" && !isGuestSandbox) {
            refreshQuotaStatus();
            setTimeout(() => inputRef.current?.focus(), 120);
        }
    }, [isOpen, windowMode, isGuestSandbox]);

    useEffect(() => {
        if (windowMode !== "minimized") {
            bottomRef.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [messages, loading, windowMode]);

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
            if (modeRef.current === "minimized") setUnreadMinimized(true);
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
            if (modeRef.current === "minimized") setUnreadMinimized(true);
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
            if (res.refreshSettings || action.actionType === "update_company_settings") {
                await refreshCustomization();
            }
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
                setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
                inputRef.current?.focus();
            }
        };
        rec.start();
    };

    if (!isOpen) return null;

    // ── MODE 1: MINIMIZED FLOATING PILL ──
    if (windowMode === "minimized") {
        return (
            <div className="fixed bottom-20 md:bottom-4 right-4 z-[85] flex items-center gap-1.5 rounded-full bg-primary text-white pl-3.5 pr-2 py-2 shadow-2xl border border-blue-400/30">
                <button
                    type="button"
                    onClick={() => setWindowMode("compact")}
                    className="flex items-center gap-2 text-left pr-1"
                    title="Restore Muse AI"
                >
                    {loading ? (
                        <RefreshCw className="h-4 w-4 text-orange-300 animate-spin shrink-0" />
                    ) : (
                        <Sparkles className="h-4 w-4 text-orange-300 shrink-0" />
                    )}
                    <span className="text-xs font-extrabold">Muse AI</span>
                    <span className="text-[11px] text-blue-100 hidden sm:inline">
                        {loading
                            ? "· Working..."
                            : unreadMinimized
                            ? "· Action ready!"
                            : messages.length > 0
                            ? `· ${messages.length} msgs`
                            : "· Click to open"}
                    </span>
                    {unreadMinimized && <span className="h-2 w-2 rounded-full bg-orange-400 animate-pulse" />}
                </button>
                <button
                    type="button"
                    onClick={() => setWindowMode("expanded")}
                    className="p-1.5 rounded-full hover:bg-white/15 text-blue-100 hover:text-white transition-colors"
                    title="Expand Muse AI"
                >
                    <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="p-1.5 rounded-full hover:bg-white/15 text-blue-100 hover:text-white transition-colors"
                    title="Close Muse AI"
                >
                    <X className="h-3.5 w-3.5" />
                </button>
            </div>
        );
    }

    const isExpanded = windowMode === "expanded";
    const quotaReached =
        !isGuestSandbox &&
        quota &&
        (quota.allowed === false || (typeof quota.remainingThisMonth === "number" && quota.remainingThisMonth <= 0));

    return (
        <div
            className={
                isExpanded
                    ? "fixed inset-0 z-[85] bg-slate-900/35 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-5"
                    : "fixed inset-0 z-[85] pointer-events-none flex justify-end items-end"
            }
            onMouseDown={(e) => {
                if (isExpanded && e.target === e.currentTarget) {
                    setWindowMode("compact");
                }
            }}
        >
            <div
                style={
                    !isExpanded && typeof window !== "undefined" && window.innerWidth >= 768
                        ? { width: `${panelWidth}px`, maxWidth: "calc(100vw - 1.5rem)" }
                        : undefined
                }
                className={
                    isExpanded
                        ? "pointer-events-auto relative w-full max-w-4xl h-[88vh] max-h-[860px] bg-white border border-slate-300 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
                        : "pointer-events-auto relative w-[94vw] max-w-md md:max-w-none h-[min(630px,calc(100dvh-5.5rem))] mb-20 mr-3 md:mb-4 md:mr-4 bg-white border border-slate-300 rounded-2xl shadow-[0_20px_50px_rgba(15,23,42,0.22)] flex flex-col overflow-hidden"
                }
            >
                {/* Desktop Drag-to-Resize Left Edge */}
                {!isExpanded && (
                    <div
                        onMouseDown={(e) => {
                            e.preventDefault();
                            setIsResizing(true);
                        }}
                        title="Drag edge to resize Muse AI"
                        className="hidden md:flex absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize z-30 hover:bg-blue-500/10 transition-colors"
                    />
                )}

                {/* Friendly Header with Minimize, Expand & Close */}
                <div
                    onDoubleClick={() => setWindowMode(isExpanded ? "compact" : "expanded")}
                    className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-[#1E3A8A] to-[#1D4ED8] text-white select-none shrink-0"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center text-white shrink-0">
                            <Sparkles className="h-4 w-4 text-orange-300" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-sm font-extrabold truncate">Muse AI Shop Copilot</p>
                            {isGuestSandbox ? (
                                <p className="text-[11px] text-amber-200 font-semibold truncate">
                                    Preview Locked &middot; Trial &amp; Paid Accounts
                                </p>
                            ) : quota && typeof quota.monthlyLimit === "number" ? (
                                <p className="text-[11px] text-blue-100 font-medium truncate">
                                    {quota.isPaid
                                        ? `${quota.planTier} Plan`
                                        : isOwnerOrManager
                                        ? "Free Trial"
                                        : "Technician"}{" "}
                                    &middot; {quota.remainingThisMonth ?? 0} of {quota.monthlyLimit} left
                                </p>
                            ) : (
                                <p className="text-[11px] text-blue-100 font-medium truncate">
                                    Dispatch, Quotes, Invoices, SMS &amp; QuickBooks
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        {!isGuestSandbox && messages.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setMessages([])}
                                className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                                title="Start a fresh chat"
                            >
                                <Plus className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">New</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setWindowMode("minimized")}
                            className="h-7 w-7 rounded-lg hover:bg-white/20 text-white/90 hover:text-white inline-flex items-center justify-center transition-colors"
                            title="Minimize to corner pill"
                            aria-label="Minimize Muse AI"
                        >
                            <Minus className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => setWindowMode(isExpanded ? "compact" : "expanded")}
                            className="h-7 w-7 rounded-lg hover:bg-white/20 text-white/90 hover:text-white inline-flex items-center justify-center transition-colors"
                            title={isExpanded ? "Restore compact window" : "Expand to wide view"}
                            aria-label={isExpanded ? "Restore Muse AI" : "Expand Muse AI"}
                        >
                            {isExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                        </button>
                        <button
                            type="button"
                            onClick={() => setIsOpen(false)}
                            className="h-7 w-7 rounded-lg hover:bg-white/20 text-white/90 hover:text-white inline-flex items-center justify-center transition-colors"
                            title="Close Muse AI"
                            aria-label="Close Muse Copilot"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                </div>

                {/* TIER 1: /try Guest Sandbox Lock Screen */}
                {isGuestSandbox ? (
                    <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-white">
                        <div className={isExpanded ? "max-w-2xl mx-auto space-y-4 pt-3" : "space-y-4"}>
                            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-2">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-extrabold">
                                    <Lock className="h-3.5 w-3.5" />
                                    <span>Reserved for Registered Trial &amp; Paid Shops</span>
                                </div>
                                <h3 className="text-base font-extrabold text-slate-900">
                                    Run Your Entire Shop by Voice or Plain English
                                </h3>
                                <p className="text-xs text-slate-700 leading-relaxed">
                                    Live Muse AI is turned off on the anonymous <strong>/try</strong> preview. Save your
                                    free trial workspace in 15 seconds to unlock moderate test commands, or upgrade to a
                                    paid plan for full monthly shop automation.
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
                                    className="w-full py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-extrabold flex items-center justify-center gap-1.5"
                                >
                                    <Crown className="h-3.5 w-3.5 text-primary" />
                                    <span>View Paid Plans ($49.99 &ndash; $249.99/mo)</span>
                                </button>
                            </div>
                        </div>
                    </div>
                ) : (
                    <>
                        {/* Subtle Trial Banner */}
                        {quota && !quota.isPaid && (
                            <div className="px-4 py-2 bg-blue-50 border-b border-blue-200 flex items-center justify-between gap-2 shrink-0">
                                <span className="text-[11px] font-semibold text-slate-800">
                                    Free Trial: <strong>{quota.remainingThisMonth ?? 0}</strong> of{" "}
                                    <strong>{quota.monthlyLimit ?? 12}</strong> test commands remaining
                                </span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setWindowMode("minimized");
                                        navigate("/subscription/plans");
                                    }}
                                    className="text-[11px] font-extrabold text-primary hover:underline whitespace-nowrap"
                                >
                                    Upgrade &rarr;
                                </button>
                            </div>
                        )}

                        {/* Messages */}
                        <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar bg-slate-50/40">
                            {messages.length === 0 && (
                                <div className={isExpanded ? "max-w-3xl mx-auto space-y-3.5 pt-2" : "space-y-3"}>
                                    <div>
                                        <h3 className="text-base font-extrabold text-slate-900">
                                            {isOwnerOrManager
                                                ? "What would you like to get done?"
                                                : isCustomerRole
                                                ? "Customer Service Assistant"
                                                : "Technician Route Copilot"}
                                        </h3>
                                        <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                                            {isOwnerOrManager
                                                ? "Ask across your full live database (all customers, jobs, quotes, invoices, inventory & team) or run 1-click actions."
                                                : isCustomerRole
                                                ? "Check the live status of your service calls, estimates, and invoices."
                                                : "Check your assigned stops, update job statuses or field notes, or look up pricebook parts."}
                                        </p>
                                    </div>

                                    <div
                                        className={`grid gap-2 ${
                                            isExpanded || panelWidth >= 540
                                                ? "grid-cols-1 sm:grid-cols-2"
                                                : "grid-cols-1"
                                        }`}
                                    >
                                        {(isOwnerOrManager
                                            ? OWNER_QUICK_COMMANDS
                                            : isCustomerRole
                                            ? CUSTOMER_QUICK_COMMANDS
                                            : TECH_QUICK_COMMANDS
                                        ).map((cmd) => (
                                            <button
                                                key={cmd.text}
                                                type="button"
                                                disabled={!!quotaReached}
                                                onClick={() => sendCommandText(cmd.text)}
                                                className="group w-full text-left p-3 rounded-xl border border-slate-200 bg-white hover:bg-blue-50/60 hover:border-blue-300 disabled:opacity-50 flex items-center justify-between gap-2 transition-all shadow-2xs"
                                            >
                                                <div className="min-w-0">
                                                    <span className="block text-[10px] font-extrabold uppercase tracking-wider text-primary/80">
                                                        {cmd.tag}
                                                    </span>
                                                    <span className="text-xs sm:text-[13px] font-semibold text-slate-900 leading-snug">
                                                        {cmd.text}
                                                    </span>
                                                </div>
                                                <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-primary shrink-0" />
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className={isExpanded ? "max-w-3xl mx-auto space-y-3" : "space-y-3"}>
                                {messages.map((msg) => (
                                    <div
                                        key={msg.id}
                                        className={`flex flex-col ${
                                            msg.role === "user" ? "items-end" : "items-start"
                                        }`}
                                    >
                                        <div
                                            className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-2xs ${
                                                msg.role === "user"
                                                    ? "bg-primary text-white rounded-br-xs font-medium"
                                                    : "bg-white text-slate-900 border border-slate-200 rounded-bl-xs"
                                            }`}
                                        >
                                            {msg.role === "muse" && (
                                                <div className="flex items-center justify-between gap-3 mb-1">
                                                    <span className="text-[11px] font-extrabold text-primary flex items-center gap-1">
                                                        <Sparkles className="h-3 w-3 text-orange-500" />
                                                        Muse AI
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            navigator.clipboard
                                                                .writeText(cleanMusePlainText(msg.content))
                                                                .then(() => {
                                                                    setCopiedId(msg.id);
                                                                    setTimeout(() => setCopiedId(null), 1500);
                                                                })
                                                                .catch(() => undefined);
                                                        }}
                                                        className="text-[10px] font-semibold text-slate-400 hover:text-slate-700 inline-flex items-center gap-1"
                                                    >
                                                        {copiedId === msg.id ? (
                                                            <>
                                                                <Check className="h-3 w-3 text-emerald-600" />
                                                                <span className="text-emerald-600">Copied</span>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Copy className="h-3 w-3" />
                                                                <span>Copy</span>
                                                            </>
                                                        )}
                                                    </button>
                                                </div>
                                            )}
                                            {msg.role === "user" ? (
                                                <p className="whitespace-pre-wrap text-xs sm:text-sm">{msg.content}</p>
                                            ) : (
                                                <div className="space-y-1.5 text-xs sm:text-sm">
                                                    {parseCleanMuseBlocks(msg.content).map((blk, bIdx) => {
                                                        if (blk.kind === "heading") {
                                                            return (
                                                                <p
                                                                    key={bIdx}
                                                                    className={`text-xs sm:text-[13px] font-extrabold text-primary tracking-tight ${
                                                                        bIdx > 0 ? "pt-2 border-t border-slate-100" : ""
                                                                    }`}
                                                                >
                                                                    {blk.text}
                                                                </p>
                                                            );
                                                        }
                                                        if (blk.kind === "bullet") {
                                                            return (
                                                                <div key={bIdx} className="flex items-start gap-2 leading-relaxed">
                                                                    <span className="text-primary font-extrabold select-none shrink-0">
                                                                        {blk.marker || "•"}
                                                                    </span>
                                                                    <span className="text-slate-700">
                                                                        {blk.label ? (
                                                                            <>
                                                                                <strong className="font-bold text-slate-900">
                                                                                    {blk.label}:
                                                                                </strong>{" "}
                                                                                {blk.text}
                                                                            </>
                                                                        ) : (
                                                                            blk.text
                                                                        )}
                                                                    </span>
                                                                </div>
                                                            );
                                                        }
                                                        return (
                                                            <p key={bIdx} className="text-slate-800 leading-relaxed">
                                                                {blk.text}
                                                            </p>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                            {msg.showUpgradeCta && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setWindowMode("minimized");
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
                                                            className="rounded-xl border border-blue-200 bg-blue-50/80 p-3 flex flex-col gap-2"
                                                        >
                                                            <p className="text-[11px] font-extrabold uppercase tracking-wider text-primary">
                                                                {act.moduleBadge || "Muse Shop Action"}
                                                            </p>
                                                            <p className="text-xs sm:text-sm font-bold text-slate-900">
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
                                                                                setWindowMode("minimized");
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
                                    <div className="inline-flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-600 text-xs font-bold shadow-2xs">
                                        <RefreshCw className="h-3.5 w-3.5 animate-spin text-primary" />
                                        <span>Muse is preparing your shop action...</span>
                                        <button
                                            type="button"
                                            onClick={() => setWindowMode("minimized")}
                                            className="text-[11px] font-semibold text-primary hover:underline"
                                        >
                                            Minimize
                                        </button>
                                    </div>
                                )}
                            </div>
                            <div ref={bottomRef} />
                        </div>

                        {/* Unified Auto-Expanding Input + Voice Mic */}
                        <div className="p-3 border-t border-slate-200 bg-white shrink-0">
                            {quotaReached ? (
                                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                                    <p className="text-xs font-bold text-amber-950">
                                        {quota?.blockMessage ||
                                            "You have reached your Muse AI command limit for this billing period."}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setWindowMode("minimized");
                                            navigate("/subscription/plans");
                                        }}
                                        className="w-full py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                                    >
                                        <Crown className="h-3.5 w-3.5" />
                                        <span>Upgrade to Paid Plan for Higher Muse AI Limits</span>
                                    </button>
                                </div>
                            ) : (
                                <div
                                    className={`flex items-end gap-1.5 bg-slate-50 border border-slate-300 rounded-2xl px-2.5 py-1.5 focus-within:border-primary focus-within:bg-white transition-all ${
                                        isExpanded ? "max-w-3xl mx-auto" : ""
                                    }`}
                                >
                                    <button
                                        type="button"
                                        onClick={toggleVoiceInput}
                                        className={`h-8 w-8 rounded-xl inline-flex items-center justify-center shrink-0 transition-colors ${
                                            listening
                                                ? "bg-red-100 text-red-600 animate-pulse"
                                                : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                                        }`}
                                        title="Speak command aloud"
                                    >
                                        {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                                    </button>
                                    <textarea
                                        ref={inputRef}
                                        rows={1}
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
                                                ? "Ask anything or tell Muse to dispatch, quote, invoice, text..."
                                                : "Ask about your route stops or pricebook..."
                                        }
                                        disabled={loading}
                                        className="flex-1 resize-none bg-transparent py-1.5 px-1 text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 outline-none max-h-28"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => sendCommandText()}
                                        disabled={!input.trim() || loading}
                                        className="h-8 px-3 rounded-xl bg-primary text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 hover:bg-primary/90 shrink-0"
                                    >
                                        <Send className="h-3.5 w-3.5" />
                                        <span className="hidden sm:inline">Send</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};
