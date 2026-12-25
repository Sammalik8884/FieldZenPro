import { useState, useEffect } from "react";
import {
    X, RefreshCw, CheckCircle2, ArrowLeftRight, Download, Link2, Unlink,
    Loader2, ShieldCheck, ArrowDownLeft, ArrowUpRight, KeyRound,
} from "lucide-react";
import { ModalPortal } from "./common/ModalPortal";
import { quickbooksService, QuickBooksStatusDto } from "../services/quickbooksService";
import {
    downloadQuickBooksCustomersCsv,
    downloadQuickBooksDesktopIif,
    downloadQuickBooksOnlineInvoicesCsv,
} from "../utils/quickbooksExport";
import { customerService } from "../services/customerService";
import { InvoiceDto } from "../types/finance";
import { toast } from "react-hot-toast";

interface QuickBooksSyncModalProps {
    isOpen: boolean;
    onClose: () => void;
    invoices: InvoiceDto[];
    companyName: string;
    onDataChanged: () => void;
}

export const QuickBooksSyncModal = ({
    isOpen,
    onClose,
    invoices,
    companyName,
    onDataChanged,
}: QuickBooksSyncModalProps) => {
    const [status, setStatus] = useState<QuickBooksStatusDto | null>(null);
    const [loading, setLoading] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [simBusy, setSimBusy] = useState<string | null>(null);
    const [showTokenForm, setShowTokenForm] = useState(false);
    const [realmIdInput, setRealmIdInput] = useState("");
    const [accessTokenInput, setAccessTokenInput] = useState("");
    const [refreshTokenInput, setRefreshTokenInput] = useState("");
    const [envInput, setEnvInput] = useState<"production" | "sandbox">("production");

    const loadStatus = async () => {
        setLoading(true);
        try {
            const s = await quickbooksService.getStatus();
            setStatus(s);
        } catch {
            toast.error("Could not load QuickBooks sync status.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (isOpen) loadStatus();
    }, [isOpen]);

    if (!isOpen) return null;

    const handleConnectOneClick = async () => {
        setSyncing(true);
        try {
            const oauth = await quickbooksService.getOAuthUrl();
            if (oauth.url && oauth.mode === "oauth") {
                window.location.href = oauth.url;
                return;
            }
            const connected = await quickbooksService.connect({
                companyName: `${companyName || "FieldZenPro"} — QuickBooks Online`,
                environment: "mirror",
                twoWayEnabled: true,
                autoSyncOnChange: true,
                runInitialSync: true,
            });
            setStatus(connected);
            onDataChanged();
            toast.success("Connected Two-Way QuickBooks Online Sync & synced records!");
        } catch (err: any) {
            toast.error(err?.response?.data?.error || "Failed to connect QuickBooks.");
        } finally {
            setSyncing(false);
        }
    };

    const handleConnectCustomTokens = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!realmIdInput.trim()) {
            toast.error("Enter your QuickBooks Online Company / Realm ID.");
            return;
        }
        setSyncing(true);
        try {
            const connected = await quickbooksService.connect({
                realmId: realmIdInput.trim(),
                companyName: `${companyName || "FieldZenPro"} (QBO ${realmIdInput.trim()})`,
                environment: accessTokenInput.trim() ? envInput : "mirror",
                accessToken: accessTokenInput.trim() || undefined,
                refreshToken: refreshTokenInput.trim() || undefined,
                twoWayEnabled: true,
                autoSyncOnChange: true,
                runInitialSync: true,
            });
            setStatus(connected);
            setShowTokenForm(false);
            onDataChanged();
            toast.success("QuickBooks Online credentials saved & 2-way sync completed!");
        } catch {
            toast.error("Could not connect QuickBooks Online.");
        } finally {
            setSyncing(false);
        }
    };

    const handleRunTwoWaySync = async () => {
        setSyncing(true);
        try {
            const res = await quickbooksService.runSync("TwoWay");
            setStatus(res.status);
            onDataChanged();
            toast.success(res.log.summary || "2-Way QuickBooks Sync completed!");
        } catch (err: any) {
            toast.error(err?.response?.data?.error || "Sync failed.");
        } finally {
            setSyncing(false);
        }
    };

    const handleToggleSetting = async (field: "twoWayEnabled" | "autoSyncOnChange", val: boolean) => {
        try {
            const updated = await quickbooksService.updateSettings({ [field]: val });
            setStatus(updated);
            toast.success("QuickBooks sync preference updated.");
        } catch {
            toast.error("Failed to update sync setting.");
        }
    };

    const handleSimulateInbound = async (eventType: "payment" | "customer") => {
        setSimBusy(eventType);
        try {
            const unpaid = invoices.find((i) => i.status !== 2);
            const res = await quickbooksService.simulateRemoteEvent({
                eventType,
                invoiceId: unpaid?.id,
            });
            setStatus(res.status);
            onDataChanged();
            toast.success(res.log.summary);
        } catch (err: any) {
            toast.error(err?.response?.data?.error || "Create an unpaid invoice first to test inbound QuickBooks payment sync.");
        } finally {
            setSimBusy(null);
        }
    };

    const handleDisconnect = async () => {
        setSyncing(true);
        try {
            const s = await quickbooksService.disconnect();
            setStatus(s);
            toast.success("Disconnected QuickBooks Online.");
        } finally {
            setSyncing(false);
        }
    };

    return (
        <ModalPortal>
            <div className="fixed inset-0 z-[230] flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-3 sm:p-4 animate-in fade-in">
                <div className="bg-white border border-slate-300 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
                    {/* Header */}
                    <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="h-10 w-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                                <ArrowLeftRight className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                                        Two-Way QuickBooks Online Sync
                                    </h2>
                                    {status?.isConnected ? (
                                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                            <CheckCircle2 className="h-3.5 w-3.5" /> Connected (2-Way Live)
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-200 text-slate-700">
                                            Not Connected
                                        </span>
                                    )}
                                </div>
                                <p className="text-xs text-slate-600 truncate">
                                    Customers, Invoices &amp; Payments sync both ways between FieldZenPro and QuickBooks Online.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>

                    {/* Body */}
                    <div className="flex-1 overflow-y-auto p-5 space-y-5">
                        {loading ? (
                            <div className="flex justify-center py-12">
                                <Loader2 className="h-7 w-7 animate-spin text-emerald-700" />
                            </div>
                        ) : (
                            <>
                                {/* Connection Card */}
                                <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
                                    {!status?.isConnected ? (
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                            <div>
                                                <p className="text-sm font-extrabold text-slate-900">
                                                    Connect QuickBooks Online in 1 Click
                                                </p>
                                                <p className="text-xs text-slate-600 mt-0.5">
                                                    Automatically pushes new invoices &amp; payments to QBO and pulls bookkeeper payments &amp; customers back into FieldZenPro.
                                                </p>
                                            </div>
                                            <div className="flex flex-wrap gap-2 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={handleConnectOneClick}
                                                    disabled={syncing}
                                                    className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 shadow-xs disabled:opacity-50"
                                                >
                                                    {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
                                                    <span>Connect QuickBooks 2-Way</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setShowTokenForm((v) => !v)}
                                                    className="px-3 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
                                                >
                                                    <KeyRound className="h-3.5 w-3.5" />
                                                    <span>Intuit API Keys</span>
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-3">
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                                <div>
                                                    <p className="text-sm font-extrabold text-slate-900">{status.companyName}</p>
                                                    <p className="text-xs text-slate-600">
                                                        Realm ID: <span className="font-mono font-semibold">{status.realmId}</span>
                                                        {status.lastOutboundSyncAt && (
                                                            <> &middot; Last synced {new Date(status.lastOutboundSyncAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</>
                                                        )}
                                                    </p>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={handleRunTwoWaySync}
                                                        disabled={syncing}
                                                        className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 shadow-xs disabled:opacity-50"
                                                    >
                                                        <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
                                                        <span>{syncing ? "Syncing..." : "Sync Both Ways Now"}</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={handleDisconnect}
                                                        disabled={syncing}
                                                        title="Disconnect QuickBooks"
                                                        className="p-2.5 rounded-xl border border-slate-300 bg-white hover:bg-red-50 hover:text-red-700 text-slate-600"
                                                    >
                                                        <Unlink className="h-4 w-4" />
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Sync KPI counters */}
                                            <div className="grid grid-cols-3 gap-2.5 pt-1">
                                                <div className="bg-white border border-slate-200 rounded-xl p-2.5 text-center">
                                                    <div className="text-lg font-extrabold text-slate-900">{status.mappedCustomersCount}</div>
                                                    <div className="text-[11px] font-bold text-slate-500">Synced Customers</div>
                                                </div>
                                                <div className="bg-white border border-slate-200 rounded-xl p-2.5 text-center">
                                                    <div className="text-lg font-extrabold text-slate-900">{status.mappedInvoicesCount}</div>
                                                    <div className="text-[11px] font-bold text-slate-500">Synced Invoices</div>
                                                </div>
                                                <div className="bg-white border border-slate-200 rounded-xl p-2.5 text-center">
                                                    <div className="text-lg font-extrabold text-emerald-700">{status.mappedPaymentsCount}</div>
                                                    <div className="text-[11px] font-bold text-slate-500">Synced Payments</div>
                                                </div>
                                            </div>

                                            {/* Toggles */}
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                                                <label className="flex items-center justify-between bg-white border border-slate-200 rounded-xl px-3 py-2 cursor-pointer">
                                                    <span className="text-xs font-bold text-slate-800">2-Way Inbound Pull (QBO &rarr; FZP)</span>
                                                    <input
                                                        type="checkbox"
                                                        checked={status.twoWayEnabled}
                                                        onChange={(e) => handleToggleSetting("twoWayEnabled", e.target.checked)}
                                                        className="h-4 w-4 accent-emerald-700"
                                                    />
                                                </label>
                                                <label className="flex items-center justify-between bg-white border border-slate-200 rounded-xl px-3 py-2 cursor-pointer">
                                                    <span className="text-xs font-bold text-slate-800">Auto-Sync on Invoice / Payment</span>
                                                    <input
                                                        type="checkbox"
                                                        checked={status.autoSyncOnChange}
                                                        onChange={(e) => handleToggleSetting("autoSyncOnChange", e.target.checked)}
                                                        className="h-4 w-4 accent-emerald-700"
                                                    />
                                                </label>
                                            </div>
                                        </div>
                                    )}

                                    {showTokenForm && (
                                        <form onSubmit={handleConnectCustomTokens} className="pt-3 border-t border-slate-200 space-y-2.5">
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                                <input
                                                    type="text"
                                                    value={realmIdInput}
                                                    onChange={(e) => setRealmIdInput(e.target.value)}
                                                    placeholder="Intuit Realm / Company ID *"
                                                    className="bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900"
                                                />
                                                <select
                                                    value={envInput}
                                                    onChange={(e) => setEnvInput(e.target.value as any)}
                                                    className="bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900"
                                                >
                                                    <option value="production">QuickBooks Production</option>
                                                    <option value="sandbox">QuickBooks Developer Sandbox</option>
                                                </select>
                                            </div>
                                            <input
                                                type="password"
                                                value={accessTokenInput}
                                                onChange={(e) => setAccessTokenInput(e.target.value)}
                                                placeholder="OAuth 2.0 Bearer Access Token (optional for sandbox mirror)"
                                                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900"
                                            />
                                            <input
                                                type="password"
                                                value={refreshTokenInput}
                                                onChange={(e) => setRefreshTokenInput(e.target.value)}
                                                placeholder="OAuth 2.0 Refresh Token (auto-renews access token)"
                                                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900"
                                            />
                                            <div className="flex justify-end">
                                                <button
                                                    type="submit"
                                                    disabled={syncing}
                                                    className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-extrabold"
                                                >
                                                    Save &amp; Run 2-Way Sync
                                                </button>
                                            </div>
                                        </form>
                                    )}
                                </div>

                                {/* Test Inbound QBO -> FieldZenPro Sync */}
                                <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 space-y-2.5">
                                    <div className="flex items-center gap-2">
                                        <ShieldCheck className="h-4 w-4 text-primary" />
                                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-primary">
                                            Verify Inbound Sync (QuickBooks Online &rarr; FieldZenPro)
                                        </h3>
                                    </div>
                                    <p className="text-xs text-slate-600">
                                        Test what happens when your bookkeeper records a payment or adds a client inside QuickBooks Online:
                                    </p>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                        <button
                                            type="button"
                                            onClick={() => handleSimulateInbound("payment")}
                                            disabled={simBusy !== null}
                                            className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-blue-50 border border-blue-300 text-left flex items-center gap-2.5 transition-colors"
                                        >
                                            {simBusy === "payment" ? (
                                                <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
                                            ) : (
                                                <ArrowDownLeft className="h-4 w-4 text-emerald-700 shrink-0" />
                                            )}
                                            <div>
                                                <span className="text-xs font-extrabold text-slate-900 block">
                                                    Pull QBO Payment &rarr; Mark Paid
                                                </span>
                                                <span className="text-[11px] text-slate-500">
                                                    Reconciles open invoice from QBO
                                                </span>
                                            </div>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleSimulateInbound("customer")}
                                            disabled={simBusy !== null}
                                            className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-blue-50 border border-blue-300 text-left flex items-center gap-2.5 transition-colors"
                                        >
                                            {simBusy === "customer" ? (
                                                <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
                                            ) : (
                                                <ArrowDownLeft className="h-4 w-4 text-primary shrink-0" />
                                            )}
                                            <div>
                                                <span className="text-xs font-extrabold text-slate-900 block">
                                                    Pull New QBO Customer &rarr; CRM
                                                </span>
                                                <span className="text-[11px] text-slate-500">
                                                    Imports QBO account into Customers
                                                </span>
                                            </div>
                                        </button>
                                    </div>
                                </div>

                                {/* Recent Bi-Directional Activity Log */}
                                {status && status.recentLogs.length > 0 && (
                                    <div className="space-y-2">
                                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                                            Recent 2-Way Sync Log
                                        </h3>
                                        <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-44 overflow-y-auto bg-white">
                                            {status.recentLogs.map((log) => (
                                                <div key={log.id} className="px-3.5 py-2.5 text-xs flex items-start justify-between gap-3">
                                                    <div className="flex items-start gap-2 min-w-0">
                                                        {log.direction === "Inbound" ? (
                                                            <ArrowDownLeft className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                                                        ) : log.direction === "Outbound" ? (
                                                            <ArrowUpRight className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                                                        ) : (
                                                            <ArrowLeftRight className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                                                        )}
                                                        <div className="min-w-0">
                                                            <p className="font-bold text-slate-900 leading-snug">{log.summary}</p>
                                                            <p className="text-[11px] text-slate-500 mt-0.5">
                                                                {log.direction} &middot; {log.triggerSource}
                                                            </p>
                                                        </div>
                                                    </div>
                                                    <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                                                        {new Date(log.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Direct File Exports Fallback (QBO CSV & Desktop IIF) */}
                                <div className="pt-2 border-t border-slate-200">
                                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                                        Offline / QuickBooks Desktop Batch Exports
                                    </p>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                downloadQuickBooksOnlineInvoicesCsv(invoices as any);
                                                toast.success("Downloaded QuickBooks Online (.CSV)!");
                                            }}
                                            className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5"
                                        >
                                            <Download className="h-3.5 w-3.5 text-emerald-700" />
                                            <span>QBO Invoices (.CSV)</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                downloadQuickBooksDesktopIif(invoices as any, companyName || "FieldZenPro");
                                                toast.success("Downloaded QuickBooks Desktop (.IIF)!");
                                            }}
                                            className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5"
                                        >
                                            <Download className="h-3.5 w-3.5 text-primary" />
                                            <span>QB Desktop (.IIF)</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                const custs = await customerService.getAll().catch(() => []);
                                                downloadQuickBooksCustomersCsv(custs);
                                                toast.success("Downloaded QuickBooks Customers (.CSV)!");
                                            }}
                                            className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5"
                                        >
                                            <Download className="h-3.5 w-3.5 text-slate-600" />
                                            <span>Customers (.CSV)</span>
                                        </button>
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>
        </ModalPortal>
    );
};
