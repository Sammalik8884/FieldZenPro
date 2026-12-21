import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
    ArrowRight, Banknote, Building2, CheckCircle2, ChevronDown, ChevronRight, CircleDashed, ExternalLink,
    Landmark, Layers, Link2, Loader2, PlayCircle, RefreshCw, Server, ShieldCheck, Sparkles, Users, XCircle,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { useAuth } from "../auth/AuthContext";
import {
    HRM_EVENT_LABELS, hrmIntegrationService,
    type HrmStatus, type HrmVoucher, type HrmWorkflowResult,
} from "../services/hrmIntegrationService";

const money = (v: number, cur = "USD") => {
    const sym = cur === "USD" ? "$" : `${cur} `;
    return `${sym}${Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const errMsg = (e: any, fallback: string) =>
    e?.response?.data?.error || e?.response?.data?.message || e?.message || fallback;

const PIPELINE = [
    { icon: Link2, title: "Isolated company link", hint: "Creates a private HRM workspace isolated from every other company" },
    { icon: Users, title: "Field crew & cost-center sync", hint: "Technicians, office staff & base salaries sync automatically" },
    { icon: Landmark, title: "Truck TimeLogs & bonuses → payroll", hint: "Verified GPS check-in hours & job bonuses feed payroll" },
    { icon: ShieldCheck, title: "13-step statutory payroll & advances", hint: "Taxes, benefits, loans & salary advances calculated in HRM" },
    { icon: Building2, title: "Balanced double-entry vouchers", hint: "Posts balanced Dr = Cr journal vouchers & updates Payslips" },
    { icon: Banknote, title: "ACH / cheque payout reconciliation", hint: "Release payout here; HRM updates with bank reference instantly" },
];

export const EnterpriseHrmHubPage = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const activeTab = searchParams.get("tab") === "erp" ? "erp" : "hrm";
    const { isGuestSandbox, setSaveModalOpen } = useAuth();

    const [status, setStatus] = useState<HrmStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState<string | null>(null);
    const [workflow, setWorkflow] = useState<HrmWorkflowResult | null>(null);
    const [expanded, setExpanded] = useState<number | null>(null);
    const [payTarget, setPayTarget] = useState<HrmVoucher | null>(null);
    const [bankRef, setBankRef] = useState("");
    const [payMode, setPayMode] = useState<"Transfer" | "Cheque">("Transfer");
    const [payRemarks, setPayRemarks] = useState("");

    const [seedDemo, setSeedDemo] = useState(true);
    const [withAdvance, setWithAdvance] = useState(true);
    const [autoRelease, setAutoRelease] = useState(false);

    const [showRemoteCfg, setShowRemoteCfg] = useState(false);
    const [remoteApiUrl, setRemoteApiUrl] = useState("");
    const [remoteFrontUrl, setRemoteFrontUrl] = useState("");
    const [remoteBootstrapKey, setRemoteBootstrapKey] = useState("");
    const [erpPortalUrl, setErpPortalUrl] = useState(() => {
        const saved = localStorage.getItem("fzp_mytecherp_url");
        if (saved && !saved.includes("austriaeast-01.azurewebsites.net")) return saved;
        return "https://erp.fieldzenpro.com/login";
    });

    const load = useCallback(async () => {
        try {
            const sData = await hrmIntegrationService.status();
            setStatus(sData);
            setRemoteApiUrl((prev) => prev || sData.hrmApiBaseUrl || "");
            setRemoteFrontUrl((prev) => prev || sData.hrmFrontendUrl || "");
            if (
                sData.mytechErpPortalUrl &&
                !sData.mytechErpPortalUrl.includes("austriaeast-01.azurewebsites.net") &&
                !localStorage.getItem("fzp_mytecherp_url")
            ) {
                setErpPortalUrl(sData.mytechErpPortalUrl);
            }
            if (!sData.isConnected && !sData.serverDefaultsConfigured) {
                setShowRemoteCfg(true);
            }
        } catch (e: any) {
            toast.error(errMsg(e, "Could not load the Product Suite hub."));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const run = async (key: string, fn: () => Promise<void>) => {
        setBusy(key);
        try { await fn(); } catch (e: any) { toast.error(errMsg(e, "Action failed.")); } finally { setBusy(null); }
    };

    const connect = () => run("connect", async () => {
        const sData = await hrmIntegrationService.connect({
            hrmApiBaseUrl: remoteApiUrl.trim() || undefined,
            hrmFrontendUrl: remoteFrontUrl.trim() || undefined,
            bootstrapKey: remoteBootstrapKey.trim() || undefined,
        });
        setStatus(sData);
        setShowRemoteCfg(false);
        toast.success("Connected to your company's isolated Enterprise HRM workspace.");
    });

    const sync = () => run("sync", async () => {
        const r = await hrmIntegrationService.syncWorkforce(false);
        toast.success(`Crew synced — ${r.employeesSent} sent, ${r.hrmTotalEmployees} active in HRM.`);
        await load();
    });

    const pull = () => run("pull", async () => {
        const r = await hrmIntegrationService.pullFinances();
        toast.success(`${r.vouchersPosted} new voucher(s) posted, ${r.alreadyPosted} already reconciled.`);
        await load();
    });

    const openHrm = () => {
        if (isGuestSandbox) {
            setSaveModalOpen(true);
            toast("Verify your email to open your permanent Enterprise HRM SSO workspace.");
            return;
        }
        run("sso", async () => {
            const r = await hrmIntegrationService.ssoLaunch();
            window.open(r.url, "_blank", "noopener");
        });
    };

    const runWorkflow = () => run("workflow", async () => {
        setWorkflow(null);
        const r = await hrmIntegrationService.runCompleteWorkflow({
            seedDemoStaffIfEmpty: seedDemo,
            createSalaryAdvance: withAdvance,
            autoDisburseInAccounts: autoRelease,
        });
        setWorkflow(r);
        r.success ? toast.success("1-Click HR-to-Finance workflow completed.") : toast.error(r.error || "Workflow stopped.");
        await load();
    });

    const confirmDisburse = () => {
        if (!payTarget) return;
        run(`pay-${payTarget.id}`, async () => {
            await hrmIntegrationService.disburse(payTarget.id, {
                modeOfPayment: payMode,
                bankReference: bankRef.trim() || undefined,
                remarks: payRemarks.trim() || undefined,
            });
            toast.success(`Released ${payTarget.voucherNumber} and reconciled back to Enterprise HRM.`);
            setPayTarget(null);
            setBankRef("");
            setPayRemarks("");
            await load();
        });
    };

    const s = status?.summary;
    const connected = !!status?.isConnected;
    const cur = status?.vouchers?.[0]?.currency || "USD";
    const cards = useMemo(() => s ? [
        { label: "Gross payroll posted", value: money(s.totalGrossPosted, cur), sub: "Finalized statutory runs" },
        { label: "Statutory & benefit liabilities", value: money(s.totalStatutoryLiabilities, cur), sub: "Taxes · EOBI/SESSI · Funds" },
        { label: "Advances & loans receivable", value: money(s.advancesAndLoansReceivable, cur), sub: "Auto-recovered in payroll" },
        { label: "Disbursed vs pending", value: `${money(s.disbursed, cur)} / ${money(s.pendingDisbursement, cur)}`, sub: `${s.disbursedVouchers} paid · ${s.pendingVouchers} waiting` },
    ] : [], [s, cur]);

    if (loading) {
        return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
    }

    return (
        <div className="space-y-4">
            {/* Suite Top Banner + Product Switcher Tabs */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-primary bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-full mb-1.5">
                        <Layers className="h-3.5 w-3.5" /> Connected Enterprise Suite
                    </div>
                    <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                        FieldZenPro + Enterprise HRM + MytechERP Cloud
                    </h1>
                    <p className="text-sm text-slate-600 mt-0.5">
                        Each product runs on its own dedicated server with strict per-company isolation — and syncs workforce &amp; double-entry finances in one click.
                    </p>
                </div>

                <div className="inline-flex bg-slate-100 border border-slate-200 p-1 rounded-xl shrink-0">
                    <button
                        type="button"
                        onClick={() => setSearchParams({ tab: "hrm" })}
                        className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-extrabold transition-colors ${
                            activeTab === "hrm" ? "bg-white text-primary shadow-xs border border-slate-200" : "text-slate-600 hover:text-slate-900"
                        }`}
                    >
                        Enterprise HRM &amp; Payroll
                    </button>
                    <button
                        type="button"
                        onClick={() => setSearchParams({ tab: "erp" })}
                        className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-extrabold transition-colors ${
                            activeTab === "erp" ? "bg-white text-primary shadow-xs border border-slate-200" : "text-slate-600 hover:text-slate-900"
                        }`}
                    >
                        MytechERP Cloud
                    </button>
                </div>
            </div>

            {activeTab === "erp" ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-200 pb-4">
                        <div>
                            <span className="text-xs font-extrabold uppercase tracking-wider text-orange-700 bg-orange-50 border border-orange-200 px-2.5 py-0.5 rounded-full">
                                Dedicated Cloud Server · Multi-Branch Industrial ERP
                            </span>
                            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 mt-2">
                                MytechERP Cloud — Full Procurement, Multi-Warehouse, AMCs &amp; Accounts Payable
                            </h2>
                            <p className="text-sm text-slate-600 mt-1 max-w-3xl">
                                Run fast 1-Screen field dispatches in <strong>FieldZenPro</strong>, manage statutory payroll in <strong>Enterprise HRM</strong>, and operate full multi-branch quotations, warehouse stock transfers, vendor purchase orders, Amount Request Forms (ARF), and cheque ledgers on your dedicated <strong>MytechERP Cloud</strong> server.
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-2 shrink-0">
                            <a
                                href={erpPortalUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="h-10 px-4 rounded-xl bg-primary hover:bg-blue-900 text-white text-sm font-extrabold inline-flex items-center gap-2"
                            >
                                <ExternalLink className="h-4 w-4" /> Open MytechERP Cloud
                            </a>
                            <a
                                href="/enterprise-erp"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="h-10 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-bold inline-flex items-center gap-1.5"
                            >
                                Product Overview
                            </a>
                        </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                            <div className="font-extrabold text-sm text-slate-900">1. Multi-Server Isolation</div>
                            <p className="text-xs text-slate-600 mt-1">
                                FieldZenPro (`fieldzenpro`), MytechERP (`mytecherp`), and Enterprise HRM run on independent servers and databases with per-company 256-bit HMAC keys.
                            </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                            <div className="font-extrabold text-sm text-slate-900">2. Accounts Payable (ARF) &amp; Cheques</div>
                            <p className="text-xs text-slate-600 mt-1">
                                Director &amp; CEO fund approvals, cheque limit controls, expense auditing, and closed-loop bank disbursement reconciliation back to HRM.
                            </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                            <div className="font-extrabold text-sm text-slate-900">3. Multi-Warehouse &amp; AMCs</div>
                            <p className="text-xs text-slate-600 mt-1">
                                Engineering estimations, supply &amp; service quotations, recurring preventive maintenance contracts, and regional store inventory transfers.
                            </p>
                        </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-end gap-3">
                        <label className="flex-1 text-xs font-bold text-slate-700 space-y-1">
                            <span>Your Company&apos;s MytechERP Cloud Server URL</span>
                            <input
                                value={erpPortalUrl}
                                onChange={(e) => {
                                    setErpPortalUrl(e.target.value);
                                    localStorage.setItem("fzp_mytecherp_url", e.target.value);
                                }}
                                placeholder="https://erp.fieldzenpro.com/login"
                                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900"
                            />
                        </label>
                        <button
                            type="button"
                            onClick={() => toast.success("Saved MytechERP Cloud portal URL.")}
                            className="h-9 px-4 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-extrabold text-slate-800"
                        >
                            Save Portal URL
                        </button>
                    </div>
                </div>
            ) : (
                <>
                    {/* HRM Connection Bar */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center gap-4">
                        <div className={`h-11 w-11 rounded-xl flex items-center justify-center ${connected ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-600"}`}>
                            <Link2 className="h-5 w-5" />
                        </div>
                        <div className="flex-1 min-w-[240px]">
                            <div className="font-extrabold text-slate-900 text-sm sm:text-base">
                                {connected
                                    ? `Connected — ${status?.tenantName} ↔ Isolated HRM Company “${status?.hrmCompanyName}” (#${status?.hrmCompanyId})`
                                    : "Enterprise HRM & Payroll — Not linked yet"}
                            </div>
                            <div className="text-xs sm:text-sm text-slate-600 mt-0.5">
                                {connected
                                    ? (status?.hrmReachable
                                        ? `Remote HRM server (${status?.hrmApiBaseUrl}) is online. Strict per-company data isolation active.`
                                        : (status?.hrmError || "Remote HRM server is currently unreachable — HRM continues standalone and syncs when online."))
                                    : "Connect to your Enterprise HRM server in one click. Your company gets its own isolated HR & Payroll workspace and 256-bit HMAC bridge."}
                            </div>
                            {connected && status?.lastSyncSummary && (
                                <div className="text-xs text-slate-500 mt-1">{status.lastSyncSummary}</div>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setShowRemoteCfg((v) => !v)}
                                className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
                            >
                                <Server className="h-3.5 w-3.5 text-slate-500" />
                                <span>{showRemoteCfg ? "Hide Server URL" : "Remote HRM Server"}</span>
                            </button>
                            {!connected ? (
                                <button
                                    type="button"
                                    onClick={connect}
                                    disabled={!!busy}
                                    className="h-9 px-4 rounded-lg bg-primary hover:bg-blue-900 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"
                                >
                                    {busy === "connect" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
                                    <span>Connect in 1 Click</span>
                                </button>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        onClick={sync}
                                        disabled={!!busy}
                                        className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-extrabold text-slate-800 inline-flex items-center gap-1.5 disabled:opacity-60"
                                    >
                                        <Users className="h-3.5 w-3.5 text-primary" />
                                        <span>Sync Crew ({status?.erpEmployeeCount})</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={pull}
                                        disabled={!!busy}
                                        className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-extrabold text-slate-800 inline-flex items-center gap-1.5 disabled:opacity-60"
                                    >
                                        <RefreshCw className={`h-3.5 w-3.5 ${busy === "pull" ? "animate-spin" : ""}`} />
                                        <span>Pull Vouchers</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={openHrm}
                                        disabled={busy === "sso"}
                                        className="h-9 px-4 rounded-lg bg-primary hover:bg-blue-900 text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"
                                    >
                                        {busy === "sso" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
                                        <span>Open Enterprise HRM (SSO)</span>
                                    </button>
                                </>
                            )}
                        </div>
                    </div>

                    {/* Remote HRM Server Configuration Drawer */}
                    {showRemoteCfg && (
                        <div className="bg-white border border-blue-200 rounded-2xl p-4 sm:p-5 space-y-3">
                            <div>
                                <h3 className="font-extrabold text-sm text-slate-900">Remote Enterprise HRM Cloud Server Settings</h3>
                                <p className="text-xs text-slate-600">
                                    FieldZenPro and Enterprise HRM run on separate servers. Paste your HRM server&apos;s HTTPS URLs below whenever you deploy or move HRM — zero code changes required.
                                </p>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-3">
                                <label className="text-xs font-bold text-slate-700 space-y-1">
                                    <span>HRM Backend API URL</span>
                                    <input
                                        value={remoteApiUrl}
                                        onChange={(e) => setRemoteApiUrl(e.target.value)}
                                        placeholder="https://your-hrm-api.azurewebsites.net"
                                        className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900"
                                    />
                                </label>
                                <label className="text-xs font-bold text-slate-700 space-y-1">
                                    <span>HRM Frontend Portal URL</span>
                                    <input
                                        value={remoteFrontUrl}
                                        onChange={(e) => setRemoteFrontUrl(e.target.value)}
                                        placeholder="https://your-hrm-portal.com"
                                        className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900"
                                    />
                                </label>
                                <label className="text-xs font-bold text-slate-700 space-y-1">
                                    <span>Bootstrap Key {status?.serverDefaultsConfigured ? "(optional override)" : ""}</span>
                                    <input
                                        type="password"
                                        value={remoteBootstrapKey}
                                        onChange={(e) => setRemoteBootstrapKey(e.target.value)}
                                        placeholder={status?.serverDefaultsConfigured ? "Using server configured key" : "IntegrationSettings:BootstrapKey"}
                                        className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900"
                                    />
                                </label>
                            </div>
                            <div className="flex justify-end">
                                <button
                                    type="button"
                                    onClick={connect}
                                    disabled={!!busy}
                                    className="h-9 px-4 rounded-lg bg-primary hover:bg-blue-900 text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"
                                >
                                    {busy === "connect" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                                    <span>Save &amp; Provision Isolated HRM Workspace</span>
                                </button>
                            </div>
                        </div>
                    )}

                    {/* 1-Click Complete Enterprise Workflow */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
                        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                            <div>
                                <h2 className="font-extrabold text-slate-900 text-base flex items-center gap-2">
                                    <Sparkles className="h-4 w-4 text-orange-500" />
                                    <span>1-Click Complete HR-to-Finance Enterprise Workflow</span>
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-600">
                                    Provisions your isolated HRM workspace, syncs field crew, runs 13-step statutory payroll &amp; advances, and posts balanced double-entry vouchers.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={runWorkflow}
                                disabled={!!busy}
                                className="h-10 px-4 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 disabled:opacity-60"
                            >
                                {busy === "workflow" ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
                                <span>Run Complete 1-Click Workflow</span>
                            </button>
                        </div>

                        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs sm:text-sm font-semibold text-slate-700 mb-3.5">
                            <label className="inline-flex items-center gap-2">
                                <input type="checkbox" checked={seedDemo} onChange={(e) => setSeedDemo(e.target.checked)} />
                                Seed 3 sample field techs if roster is empty
                            </label>
                            <label className="inline-flex items-center gap-2">
                                <input type="checkbox" checked={withAdvance} onChange={(e) => setWithAdvance(e.target.checked)} />
                                Include an approved salary advance
                            </label>
                            <label className="inline-flex items-center gap-2">
                                <input type="checkbox" checked={autoRelease} onChange={(e) => setAutoRelease(e.target.checked)} />
                                Auto-release ACH payout &amp; reconcile back to HRM
                            </label>
                        </div>

                        <ol className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                            {PIPELINE.map((p, i) => {
                                const st = (workflow?.stages || []).find((x) => x.stage === i + 1);
                                const Icon = p.icon;
                                return (
                                    <li
                                        key={p.title}
                                        className={`rounded-xl border p-3 ${
                                            st?.status === "failed"
                                                ? "border-red-300 bg-red-50"
                                                : st?.status === "done"
                                                ? "border-emerald-200 bg-emerald-50/50"
                                                : "border-slate-200 bg-slate-50/60"
                                        }`}
                                    >
                                        <div className="flex items-start gap-2.5">
                                            <div className="h-8 w-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                                                <Icon className="h-4 w-4 text-primary" />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                                                    <span className="text-slate-400">{i + 1}.</span>
                                                    <span className="truncate">{p.title}</span>
                                                    {st?.status === "done" && <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />}
                                                    {st?.status === "failed" && <XCircle className="h-4 w-4 text-red-600 shrink-0" />}
                                                    {st?.status === "skipped" && <CircleDashed className="h-4 w-4 text-slate-400 shrink-0" />}
                                                </div>
                                                <div className="text-xs text-slate-600 mt-0.5">
                                                    {st ? st.detail.replace("(skipped) ", "") : p.hint}
                                                </div>
                                            </div>
                                        </div>
                                    </li>
                                );
                            })}
                        </ol>

                        {workflow?.success && (
                            <div className="mt-3.5 flex flex-wrap gap-2 text-xs font-extrabold">
                                <Link to="/dashboard" className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 inline-flex items-center gap-1.5">
                                    1-Screen Cockpit <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                                <Link to="/weekly-report" className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 inline-flex items-center gap-1.5">
                                    Weekly Accounting Summary <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                            </div>
                        )}
                    </div>

                    {/* Financial KPI Summary */}
                    {s && s.voucherCount > 0 && (
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            {cards.map((c) => (
                                <div key={c.label} className="bg-white border border-slate-200 rounded-2xl p-4">
                                    <div className="text-xs font-bold text-slate-500">{c.label}</div>
                                    <div className="text-lg font-extrabold text-slate-900 mt-1">{c.value}</div>
                                    <div className="text-xs text-slate-500 mt-0.5">{c.sub}</div>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Balanced Double-Entry Journal Vouchers Table */}
                    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                            <div>
                                <h2 className="font-extrabold text-slate-900 text-sm sm:text-base">Posted HRM Double-Entry Financial Vouchers</h2>
                                <p className="text-xs text-slate-500">Every voucher enforces Total Debit = Total Credit before posting.</p>
                            </div>
                        </div>

                        {!status?.vouchers.length ? (
                            <div className="p-8 text-center text-sm text-slate-500">
                                No HRM financial vouchers posted yet. Click <strong>Run Complete 1-Click Workflow</strong> above to generate a live statutory payroll cycle.
                            </div>
                        ) : (
                            <div className="divide-y divide-slate-200">
                                {status.vouchers.map((v) => {
                                    const open = expanded === v.id;
                                    const canDisburse = v.netPayableAmount > 0 && v.paymentStatus !== "DisbursedAndReconciled";
                                    return (
                                        <div key={v.id}>
                                            <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center gap-3 hover:bg-slate-50/80">
                                                <button
                                                    type="button"
                                                    onClick={() => setExpanded(open ? null : v.id)}
                                                    className="inline-flex items-center gap-1.5 font-extrabold text-sm text-primary"
                                                >
                                                    {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                                                    <span>{v.voucherNumber}</span>
                                                </button>
                                                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                                                    {HRM_EVENT_LABELS[v.eventType] || v.eventType}
                                                </span>
                                                <span className="text-xs text-slate-500">{v.hrmReferenceCode}</span>
                                                <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                                    {v.isBalanced ? `Balanced · Dr = Cr ${money(v.totalDebit, v.currency)}` : "Unbalanced"}
                                                </span>
                                                <div className="ml-auto flex flex-wrap items-center gap-2">
                                                    <span className="text-xs font-extrabold text-slate-800">
                                                        Net Payable: {money(v.netPayableAmount, v.currency)}
                                                    </span>
                                                    {v.paymentStatus === "DisbursedAndReconciled" ? (
                                                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                            Paid &amp; Reconciled to HRM
                                                        </span>
                                                    ) : (
                                                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                                            Pending Payout
                                                        </span>
                                                    )}
                                                    {canDisburse && (
                                                        <button
                                                            type="button"
                                                            onClick={() => { setPayTarget(v); setBankRef(`ACH-${v.hrmReferenceCode}`); }}
                                                            className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold"
                                                        >
                                                            Release Payout
                                                        </button>
                                                    )}
                                                </div>
                                            </div>

                                            {open && (
                                                <div className="px-4 sm:px-6 pb-4 bg-slate-50/70 border-t border-slate-100">
                                                    {v.paymentReference && (
                                                        <div className="py-2 text-xs font-semibold text-emerald-800">
                                                            Disbursement Reference Synced to HRM: <strong>{v.paymentReference}</strong>
                                                        </div>
                                                    )}
                                                    <div className="overflow-x-auto">
                                                        <table className="w-full text-xs border-collapse mt-1 bg-white rounded-xl overflow-hidden border border-slate-200">
                                                            <thead>
                                                                <tr className="bg-slate-100 text-slate-600 uppercase">
                                                                    <th className="p-2.5 text-left">GL Account</th>
                                                                    <th className="p-2.5 text-left">Category</th>
                                                                    <th className="p-2.5 text-left">Cost Center / Crew</th>
                                                                    <th className="p-2.5 text-right">Debit</th>
                                                                    <th className="p-2.5 text-right">Credit</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody className="divide-y divide-slate-100">
                                                                {v.lines.map((l, idx) => (
                                                                    <tr key={idx}>
                                                                        <td className="p-2.5 font-semibold text-slate-900">{l.accountCode} · {l.accountName}</td>
                                                                        <td className="p-2.5 text-slate-600">{l.accountCategory}</td>
                                                                        <td className="p-2.5 text-slate-600">{[l.costCenterOrDepartment, l.employeeName].filter(Boolean).join(" · ") || "—"}</td>
                                                                        <td className="p-2.5 text-right font-mono">{l.debit > 0 ? money(l.debit, v.currency) : "—"}</td>
                                                                        <td className="p-2.5 text-right font-mono">{l.credit > 0 ? money(l.credit, v.currency) : "—"}</td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </>
            )}

            {/* Disbursement Modal */}
            {payTarget && (
                <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
                    <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
                        <div>
                            <h3 className="font-extrabold text-base text-slate-900">Release Payout &amp; Reconcile to HRM</h3>
                            <p className="text-xs text-slate-600 mt-0.5">
                                {payTarget.voucherNumber} ({payTarget.hrmReferenceCode}) · Net Payable <strong>{money(payTarget.netPayableAmount, payTarget.currency)}</strong>
                            </p>
                        </div>
                        <div className="space-y-3">
                            <label className="block text-xs font-bold text-slate-700 space-y-1">
                                <span>Payment Method</span>
                                <select
                                    value={payMode}
                                    onChange={(e) => setPayMode(e.target.value as "Transfer" | "Cheque")}
                                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold"
                                >
                                    <option value="Transfer">ACH / Bank Transfer</option>
                                    <option value="Cheque">Company Cheque</option>
                                </select>
                            </label>
                            <label className="block text-xs font-bold text-slate-700 space-y-1">
                                <span>Bank Transaction / Cheque Reference</span>
                                <input
                                    value={bankRef}
                                    onChange={(e) => setBankRef(e.target.value)}
                                    placeholder="e.g. ACH-BATCH-2026-12"
                                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                                />
                            </label>
                            <label className="block text-xs font-bold text-slate-700 space-y-1">
                                <span>Notes (Optional)</span>
                                <input
                                    value={payRemarks}
                                    onChange={(e) => setPayRemarks(e.target.value)}
                                    placeholder="Monthly crew payroll batch released"
                                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                                />
                            </label>
                        </div>
                        <div className="flex justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setPayTarget(null)}
                                className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={confirmDisburse}
                                disabled={!!busy}
                                className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                            >
                                {busy?.startsWith("pay-") && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                <span>Confirm &amp; Notify HRM</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
