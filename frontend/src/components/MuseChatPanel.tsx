import { useState, useEffect, useRef } from "react";
import { X, Send, Sparkles, AlertCircle, RefreshCw, Database } from "lucide-react";
import { museService } from "../services/museService";

interface Message {
    id: number;
    role: "user" | "muse";
    content: string;
    timestamp: Date;
}

export const MuseChatPanel = () => {
    const [isOpen, setIsOpen] = useState(false);
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState("");
    const [loading, setLoading] = useState(false);
    const [configured, setConfigured] = useState<boolean | null>(null);
    const [liveContext, setLiveContext] = useState<string | null>(null);
    const [contextLoading, setContextLoading] = useState(false);
    const [contextError, setContextError] = useState(false);
    const [msgId, setMsgId] = useState(0);
    const bottomRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    // Check Muse status + load live data context when panel first opens
    useEffect(() => {
        if (isOpen && configured === null) {
            museService
                .getStatus()
                .then((s) => setConfigured(s.configured))
                .catch(() => setConfigured(false));
        }
        if (isOpen && liveContext === null && !contextLoading) {
            setContextLoading(true);
            setContextError(false);
            museService
                .getContext()
                .then((ctx) => setLiveContext(ctx))
                .catch(() => { setContextError(true); setLiveContext(""); })
                .finally(() => setContextLoading(false));
        }
    }, [isOpen, configured, liveContext, contextLoading]);

    // Scroll to bottom on new messages
    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);

    // Focus input when opened
    useEffect(() => {
        if (isOpen) {
            setTimeout(() => inputRef.current?.focus(), 150);
        }
    }, [isOpen]);

    const refreshContext = () => {
        setLiveContext(null);
        setContextLoading(true);
        setContextError(false);
        museService
            .getContext()
            .then((ctx) => setLiveContext(ctx))
            .catch(() => { setContextError(true); setLiveContext(""); })
            .finally(() => setContextLoading(false));
    };

    const nextId = () => {
        const id = msgId + 1;
        setMsgId(id);
        return id;
    };

    const sendMessage = async () => {
        const text = input.trim();
        if (!text || loading) return;
        setInput("");

        const userMsg: Message = {
            id: nextId(),
            role: "user",
            content: text,
            timestamp: new Date(),
        };
        setMessages((prev) => [...prev, userMsg]);
        setLoading(true);

        try {
            // Always send live FieldZenPro data as context so Muse can answer
            // data-aware questions about real jobs, customers, schedules
            const response = await museService.chat(text, liveContext ?? undefined);
            const museMsg: Message = {
                id: nextId(),
                role: "muse",
                content: response,
                timestamp: new Date(),
            };
            setMessages((prev) => [...prev, museMsg]);
        } catch {
            const errMsg: Message = {
                id: nextId(),
                role: "muse",
                content: "Sorry, I encountered an error. Please try again.",
                timestamp: new Date(),
            };
            setMessages((prev) => [...prev, errMsg]);
        } finally {
            setLoading(false);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    };

    const formatTime = (d: Date) =>
        d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    return (
        <>
            {/* Floating Button */}
            {!isOpen && (
                <button
                    onClick={() => setIsOpen(true)}
                    className="fixed bottom-20 right-4 md:bottom-24 md:right-6 z-[60] w-14 h-14 bg-primary text-primary-foreground rounded-full shadow-lg flex items-center justify-center hover:bg-primary/90 active:scale-95 transition-all group"
                    title="Open Muse AI"
                >
                    <Sparkles className="h-6 w-6 group-hover:scale-110 transition-transform" />
                </button>
            )}

            {/* Chat Panel */}
            {isOpen && (
                <div className="fixed bottom-20 right-4 md:bottom-24 md:right-6 z-[60] w-[90vw] max-w-sm h-[500px] bg-card border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 duration-300">
                    {/* Header */}
                    <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-primary/5">
                        <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                                <Sparkles className="h-4 w-4 text-primary" />
                            </div>
                            <div>
                                <p className="text-sm font-semibold text-foreground">Muse AI</p>
                                <p className="text-xs text-muted-foreground flex items-center gap-1">
                                    {configured === null
                                        ? "Checking…"
                                        : configured
                                        ? "Connected"
                                        : "Not configured"}
                                    {configured && (
                                        <>
                                            <span className="mx-1">·</span>
                                            {contextLoading ? (
                                                <span className="flex items-center gap-1 text-blue-500">
                                                    <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                                                    Loading data…
                                                </span>
                                            ) : liveContext ? (
                                                <span className="flex items-center gap-1 text-green-500">
                                                    <Database className="h-2.5 w-2.5" />
                                                    Live data ready
                                                </span>
                                            ) : contextError ? (
                                                <button onClick={refreshContext} className="text-orange-500 flex items-center gap-1 hover:underline">
                                                    <RefreshCw className="h-2.5 w-2.5" />
                                                    Retry data
                                                </button>
                                            ) : null}
                                        </>
                                    )}
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-1">
                            {/* Refresh context button */}
                            {configured && liveContext && (
                                <button
                                    onClick={refreshContext}
                                    className="text-muted-foreground hover:text-foreground transition-colors p-1.5 rounded-lg hover:bg-muted"
                                    title="Refresh live data"
                                >
                                    <RefreshCw className={`h-3.5 w-3.5 ${contextLoading ? "animate-spin" : ""}`} />
                                </button>
                            )}
                            <button
                                onClick={() => setIsOpen(false)}
                                className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-lg hover:bg-muted"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                    </div>

                    {/* Not configured warning */}
                    {configured === false && (
                        <div className="mx-3 mt-3 bg-orange-500/10 border border-orange-500/20 rounded-xl p-3 flex items-start gap-2">
                            <AlertCircle className="h-4 w-4 text-orange-500 flex-shrink-0 mt-0.5" />
                            <div>
                                <p className="text-xs font-medium text-orange-600 mb-1">Muse AI not configured</p>
                                <p className="text-xs text-muted-foreground">
                                    Add <code className="font-mono bg-muted px-1 py-0.5 rounded">MuseAI__BaseUrl</code> and{" "}
                                    <code className="font-mono bg-muted px-1 py-0.5 rounded">MuseAI__ApiKey</code> in your Azure App Service settings.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Live data banner */}
                    {configured && liveContext && messages.length === 0 && (
                        <div className="mx-3 mt-3 bg-green-500/10 border border-green-500/20 rounded-xl px-3 py-2 flex items-center gap-2">
                            <Database className="h-3.5 w-3.5 text-green-600 flex-shrink-0" />
                            <p className="text-xs text-green-700">
                                Muse has access to your live work orders, customers, and schedule. Ask anything!
                            </p>
                        </div>
                    )}

                    {/* Messages */}
                    <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
                        {messages.length === 0 && (
                            <div className="h-full flex flex-col items-center justify-center text-center px-4">
                                <Sparkles className="h-10 w-10 text-primary/30 mb-3" />
                                <p className="text-sm font-medium text-foreground mb-2">Hi, I'm Muse!</p>
                                <div className="text-xs text-muted-foreground space-y-1 text-left bg-muted/50 rounded-xl p-3 w-full">
                                    <p className="font-medium text-foreground mb-2">Try asking:</p>
                                    {[
                                        "Which jobs have been waiting the longest?",
                                        "Which customers are in Scarborough?",
                                        "What parts-ready jobs should I schedule?",
                                        "How many open work orders do I have?",
                                        "What's on my schedule today?",
                                    ].map((q) => (
                                        <button
                                            key={q}
                                            onClick={() => { setInput(q); inputRef.current?.focus(); }}
                                            className="block w-full text-left hover:text-primary hover:bg-primary/5 rounded-lg px-2 py-1 transition-colors"
                                        >
                                            💬 {q}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        {messages.map((msg) => (
                            <div
                                key={msg.id}
                                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                            >
                                {msg.role === "muse" && (
                                    <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center mr-2 mt-1 flex-shrink-0">
                                        <Sparkles className="h-3 w-3 text-primary" />
                                    </div>
                                )}
                                <div
                                    className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${
                                        msg.role === "user"
                                            ? "bg-primary text-primary-foreground rounded-br-sm"
                                            : "bg-muted text-foreground rounded-bl-sm"
                                    }`}
                                >
                                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                                    <p
                                        className={`text-xs mt-1 ${
                                            msg.role === "user"
                                                ? "text-primary-foreground/60"
                                                : "text-muted-foreground"
                                        }`}
                                    >
                                        {formatTime(msg.timestamp)}
                                    </p>
                                </div>
                            </div>
                        ))}
                        {loading && (
                            <div className="flex justify-start">
                                <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center mr-2 mt-1">
                                    <Sparkles className="h-3 w-3 text-primary" />
                                </div>
                                <div className="bg-muted rounded-2xl rounded-bl-sm px-4 py-3">
                                    <div className="flex items-center gap-1">
                                        <span className="w-1.5 h-1.5 bg-muted-foreground/50 rounded-full animate-bounce [animation-delay:0ms]" />
                                        <span className="w-1.5 h-1.5 bg-muted-foreground/50 rounded-full animate-bounce [animation-delay:150ms]" />
                                        <span className="w-1.5 h-1.5 bg-muted-foreground/50 rounded-full animate-bounce [animation-delay:300ms]" />
                                    </div>
                                </div>
                            </div>
                        )}
                        <div ref={bottomRef} />
                    </div>

                    {/* Input */}
                    <div className="p-3 border-t border-border">
                        <div className="flex items-center gap-2 bg-background border border-border rounded-xl px-3 py-2 focus-within:ring-2 focus-within:ring-primary/30 focus-within:border-primary/50 transition-all">
                            <input
                                ref={inputRef}
                                type="text"
                                value={input}
                                onChange={(e) => setInput(e.target.value)}
                                onKeyDown={handleKeyDown}
                                placeholder={contextLoading ? "Loading your data…" : "Ask Muse anything about your jobs…"}
                                disabled={loading}
                                className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none disabled:opacity-50"
                            />
                            <button
                                onClick={sendMessage}
                                disabled={!input.trim() || loading}
                                className="text-primary hover:text-primary/80 disabled:text-muted-foreground disabled:cursor-not-allowed transition-colors p-1"
                            >
                                {loading ? (
                                    <RefreshCw className="h-4 w-4 animate-spin" />
                                ) : (
                                    <Send className="h-4 w-4" />
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};
