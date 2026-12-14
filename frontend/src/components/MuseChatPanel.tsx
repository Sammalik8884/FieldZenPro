import { useState, useEffect, useRef } from "react";
import { X, Send, Sparkles, RefreshCw, CheckCircle2, Play, Mic, MicOff } from "lucide-react";
import { museService, MuseProposedAction } from "../services/museService";
import { toast } from "react-hot-toast";

interface Message {
    id: number;
    role: "user" | "muse";
    content: string;
    timestamp: Date;
    actions?: MuseProposedAction[];
    executedIds?: string[];
}

export const MuseChatPanel = () => {
    const [isOpen, setIsOpen] = useState(false);
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState("");
    const [loading, setLoading] = useState(false);
    const [executingId, setExecutingId] = useState<string | null>(null);
    const [listening, setListening] = useState(false);
    const [liveContext, setLiveContext] = useState<string | null>(null);
    const [msgId, setMsgId] = useState(0);
    const bottomRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const onToggle = () => setIsOpen((o) => !o);
        window.addEventListener("fzp-toggle-muse", onToggle);
        return () => window.removeEventListener("fzp-toggle-muse", onToggle);
    }, []);

    useEffect(() => {
        if (isOpen && liveContext === null) {
            museService
                .getContext()
                .then((ctx) => setLiveContext(ctx))
                .catch(() => setLiveContext(""));
        }
        if (isOpen) {
            setTimeout(() => inputRef.current?.focus(), 120);
        }
    }, [isOpen, liveContext]);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages, loading]);

    const sendCommandText = async (rawText?: string) => {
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
            const res = await museService.chatWithActions(text, liveContext ?? undefined);
            setMessages((prev) => [
                ...prev,
                {
                    id: uid + 1,
                    role: "muse",
                    content: res.response,
                    timestamp: new Date(),
                    actions: res.proposedActions || [],
                    executedIds: [],
                },
            ]);
        } catch {
            setMessages((prev) => [
                ...prev,
                {
                    id: uid + 1,
                    role: "muse",
                    content: "I could not reach the dispatch server right now. Please try your command again.",
                    timestamp: new Date(),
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
            toast.success(res.message || "Dispatch action executed!");
            setMessages((prev) =>
                prev.map((m) =>
                    m.id === messageId
                        ? { ...m, executedIds: [...(m.executedIds || []), action.actionId] }
                        : m
                )
            );
            // Notify 1-Screen Cockpit & WorkOrdersPage to reload fresh data!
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

    return (
        <>
            {!isOpen && (
                <button
                    onClick={() => setIsOpen(true)}
                    className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-[60] h-14 px-5 bg-primary text-white rounded-full shadow-xl flex items-center gap-2.5 hover:bg-primary/95 active:scale-95 transition-all font-extrabold text-sm border-2 border-white"
                    title="Open Muse AI Dispatch Copilot"
                >
                    <Sparkles className="h-5 w-5 text-orange-400" />
                    <span className="hidden sm:inline">Muse AI Dispatch</span>
                </button>
            )}

            {isOpen && (
                <div className="fixed bottom-20 right-3 md:bottom-6 md:right-6 z-[60] w-[94vw] max-w-md h-[540px] bg-white border-2 border-slate-300 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-slide-up">
                    {/* Header */}
                    <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 bg-slate-50">
                        <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center text-white">
                                <Sparkles className="h-4 w-4 text-orange-300" />
                            </div>
                            <div>
                                <p className="text-sm font-extrabold text-slate-900">Muse AI Action Copilot</p>
                                <p className="text-xs text-emerald-700 font-bold">Ready &middot; Dispatch, Schedule &amp; Create by Command</p>
                            </div>
                        </div>
                        <button
                            onClick={() => setIsOpen(false)}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                            aria-label="Close Muse Copilot"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>

                    {/* Messages */}
                    <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar bg-white">
                        {messages.length === 0 && (
                            <div className="space-y-3">
                                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3.5 text-sm text-slate-800">
                                    <p className="font-extrabold text-primary mb-1">Command your shop in plain English:</p>
                                    <p className="text-xs text-slate-600">Tap a quick command below or type/dictate your own instruction.</p>
                                </div>
                                <div className="space-y-1.5">
                                    {[
                                        "What's on today's schedule?",
                                        "Assign unassigned jobs to Mike",
                                        "Schedule parts-ready jobs for tomorrow",
                                        "Create job for Harbor Grill: walk-in cooler repair",
                                        "Show unpaid invoices",
                                    ].map((cmd) => (
                                        <button
                                            key={cmd}
                                            type="button"
                                            onClick={() => sendCommandText(cmd)}
                                            className="w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-sm font-semibold text-slate-800 transition-colors"
                                        >
                                            &rarr; {cmd}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {messages.map((msg) => (
                            <div key={msg.id} className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}>
                                <div
                                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                                        msg.role === "user"
                                            ? "bg-primary text-white rounded-br-xs font-medium"
                                            : "bg-slate-100 text-slate-900 border border-slate-200 rounded-bl-xs"
                                    }`}
                                >
                                    <p className="whitespace-pre-wrap">{msg.content}</p>
                                </div>

                                {/* 1-Click Executable Action Cards */}
                                {msg.actions && msg.actions.length > 0 && (
                                    <div className="w-full max-w-[92%] mt-2 space-y-2">
                                        {msg.actions.map((act) => {
                                            const done = (msg.executedIds || []).includes(act.actionId);
                                            const busy = executingId === act.actionId;
                                            return (
                                                <div
                                                    key={act.actionId}
                                                    className="rounded-xl border-2 border-blue-200 bg-blue-50/80 p-3 flex flex-col gap-2"
                                                >
                                                    <p className="text-xs font-extrabold uppercase tracking-wider text-primary">
                                                        Muse Dispatch Action
                                                    </p>
                                                    <p className="text-sm font-bold text-slate-900">{act.summary}</p>
                                                    {done ? (
                                                        <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700">
                                                            <CheckCircle2 className="h-4 w-4" />
                                                            <span>Executed on Live Board</span>
                                                        </div>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            disabled={busy}
                                                            onClick={() => handleExecuteAction(msg.id, act)}
                                                            className="w-full py-2.5 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                                                        >
                                                            {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}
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
                                <span>Muse is analyzing your board...</span>
                            </div>
                        )}
                        <div ref={bottomRef} />
                    </div>

                    {/* Input + Voice Mic */}
                    <div className="p-3 border-t border-slate-200 bg-slate-50">
                        <div className="flex items-center gap-2 bg-white border border-slate-300 rounded-xl px-3 py-2 focus-within:border-primary">
                            <button
                                type="button"
                                onClick={toggleVoiceInput}
                                className={`p-1.5 rounded-lg transition-colors ${
                                    listening ? "bg-red-100 text-red-600 animate-pulse" : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                }`}
                                title="Speak command aloud"
                            >
                                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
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
                                placeholder="Type or speak a dispatch command..."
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
                    </div>
                </div>
            )}
        </>
    );
};
