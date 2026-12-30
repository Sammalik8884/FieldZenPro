import React, { useEffect, useState } from "react";
import { Sparkles, Lock, Save, Loader2, ShieldCheck, Building2 } from "lucide-react";
import { apiClient } from "../services/apiClient";
import { toast } from "react-hot-toast";

interface TenantMuseUsageRow {
    tenantId: number;
    companyName: string;
    subscriptionPlan: string;
    requestCount: number;
    actionsExecuted: number;
    updatedAt: string;
}

interface MuseGlobalLimitsResponse {
    museGlobalEnabled: boolean;
    allowGuestTrySandbox: boolean;
    trialMonthlyLimit: number;
    basicMonthlyLimit: number;
    proMonthlyLimit: number;
    enterpriseMonthlyLimit: number;
    technicianMonthlyLimit: number;
    updatedAt: string;
    yearMonth: string;
    totalRequestsThisMonth: number;
    totalActionsExecutedThisMonth: number;
    topTenants: TenantMuseUsageRow[];
}

export const SuperAdminMuseLimits: React.FC = () => {
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [data, setData] = useState<MuseGlobalLimitsResponse | null>(null);

    const [museGlobalEnabled, setMuseGlobalEnabled] = useState(true);
    const [allowGuestTrySandbox, setAllowGuestTrySandbox] = useState(false);
    const [trialMonthlyLimit, setTrialMonthlyLimit] = useState(12);
    const [basicMonthlyLimit, setBasicMonthlyLimit] = useState(150);
    const [proMonthlyLimit, setProMonthlyLimit] = useState(500);
    const [enterpriseMonthlyLimit, setEnterpriseMonthlyLimit] = useState(2000);
    const [technicianMonthlyLimit, setTechnicianMonthlyLimit] = useState(40);

    const fetchLimits = async () => {
        try {
            setLoading(true);
            const res = await apiClient.get<MuseGlobalLimitsResponse>("/super-admin/muse-limits");
            const d = res.data;
            setData(d);
            setMuseGlobalEnabled(d.museGlobalEnabled);
            setAllowGuestTrySandbox(d.allowGuestTrySandbox);
            setTrialMonthlyLimit(d.trialMonthlyLimit);
            setBasicMonthlyLimit(d.basicMonthlyLimit);
            setProMonthlyLimit(d.proMonthlyLimit);
            setEnterpriseMonthlyLimit(d.enterpriseMonthlyLimit);
            setTechnicianMonthlyLimit(d.technicianMonthlyLimit);
        } catch (err: any) {
            toast.error(err?.response?.data?.error || "Failed to load Muse AI plan limits.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchLimits();
    }, []);

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        try {
            const res = await apiClient.put<MuseGlobalLimitsResponse>("/super-admin/muse-limits", {
                museGlobalEnabled,
                allowGuestTrySandbox,
                trialMonthlyLimit: Math.max(0, Number(trialMonthlyLimit) || 0),
                basicMonthlyLimit: Math.max(0, Number(basicMonthlyLimit) || 0),
                proMonthlyLimit: Math.max(0, Number(proMonthlyLimit) || 0),
                enterpriseMonthlyLimit: Math.max(0, Number(enterpriseMonthlyLimit) || 0),
                technicianMonthlyLimit: Math.max(0, Number(technicianMonthlyLimit) || 0),
            });
            setData(res.data);
            toast.success("Saved global Muse AI plan limits across all FieldZenPro workspaces!");
        } catch (err: any) {
            toast.error(err?.response?.data?.error || "Failed to save Muse AI plan limits.");
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="bg-white border-2 border-slate-200 rounded-2xl p-16 flex justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
        );
    }

    return (
        <div className="space-y-5">
            {/* Summary KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <p className="text-xs font-extrabold uppercase text-slate-500">Muse AI Engine</p>
                    <p className={`text-2xl font-extrabold mt-1 ${museGlobalEnabled ? "text-emerald-700" : "text-red-600"}`}>
                        {museGlobalEnabled ? "Active (Live)" : "Paused"}
                    </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <p className="text-xs font-extrabold uppercase text-slate-500">/try Guest Access</p>
                    <p className={`text-2xl font-extrabold mt-1 ${!allowGuestTrySandbox ? "text-primary" : "text-amber-600"}`}>
                        {!allowGuestTrySandbox ? "Locked (0 Cmds)" : "Unlocked"}
                    </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <p className="text-xs font-extrabold uppercase text-slate-500">
                        Commands ({data?.yearMonth || "This Month"})
                    </p>
                    <p className="text-3xl font-extrabold text-slate-900 mt-1">
                        {data?.totalRequestsThisMonth ?? 0}
                    </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <p className="text-xs font-extrabold uppercase text-slate-500">
                        Live Shop Actions Executed
                    </p>
                    <p className="text-3xl font-extrabold text-orange-600 mt-1">
                        {data?.totalActionsExecutedThisMonth ?? 0}
                    </p>
                </div>
            </div>

            {/* Plan Limits Configuration Card */}
            <form onSubmit={handleSave} className="bg-white border-2 border-slate-200 rounded-2xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                    <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-xl bg-primary text-white flex items-center justify-center">
                            <Sparkles className="h-5 w-5 text-orange-300" />
                        </div>
                        <div>
                            <h2 className="text-lg font-extrabold text-slate-900">
                                Muse AI Monthly Plan Quotas &amp; Access Rules
                            </h2>
                            <p className="text-xs text-slate-600">
                                Control exactly how many monthly Muse AI commands Trial users vs Paid Plan subscribers receive. You can also set a per-company override inside any company&apos;s Customize drawer.
                            </p>
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={saving}
                        className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-extrabold inline-flex items-center gap-2 shadow-xs"
                    >
                        <Save className="h-4 w-4" />
                        <span>{saving ? "Saving..." : "Save Plan Limits"}</span>
                    </button>
                </div>

                {/* Master Switches */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <label className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={museGlobalEnabled}
                            onChange={(e) => setMuseGlobalEnabled(e.target.checked)}
                            className="h-5 w-5 accent-primary mt-0.5"
                        />
                        <div>
                            <p className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                                <span>Enable Muse AI Copilot Globally</span>
                            </p>
                            <p className="text-xs text-slate-600 mt-0.5">
                                Master kill-switch across all workspaces. Uncheck to pause all Gemini calls immediately.
                            </p>
                        </div>
                    </label>

                    <label className="flex items-start gap-3 p-4 rounded-xl border border-amber-200 bg-amber-50/60 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={!allowGuestTrySandbox}
                            onChange={(e) => setAllowGuestTrySandbox(!e.target.checked)}
                            className="h-5 w-5 accent-primary mt-0.5"
                        />
                        <div>
                            <p className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                                <Lock className="h-4 w-4 text-amber-700" />
                                <span>Lock Muse AI on /try Anonymous Guest Sandbox (Recommended)</span>
                            </p>
                            <p className="text-xs text-slate-700 mt-0.5">
                                Visitors on <strong>/try</strong> get 0 AI commands and are prompted to register a Trial workspace or purchase a Paid Plan.
                            </p>
                        </div>
                    </label>
                </div>

                {/* Per-Plan Numeric Caps */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-2">
                    <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5">
                        <label className="block text-xs font-extrabold uppercase text-blue-900 mb-1">
                            14-Day Free Trial Cap
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={5000}
                            value={trialMonthlyLimit}
                            onChange={(e) => setTrialMonthlyLimit(Number(e.target.value))}
                            className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-base font-extrabold text-slate-900"
                        />
                        <p className="text-[11px] text-slate-600 mt-1">
                            Moderate test cap (e.g. 10&ndash;15 cmds) before upgrade prompt.
                        </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                        <label className="block text-xs font-extrabold uppercase text-slate-700 mb-1">
                            Starter / Basic ($49.99)
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={50000}
                            value={basicMonthlyLimit}
                            onChange={(e) => setBasicMonthlyLimit(Number(e.target.value))}
                            className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-base font-extrabold text-slate-900"
                        />
                        <p className="text-[11px] text-slate-600 mt-1">Monthly commands / shop.</p>
                    </div>

                    <div className="rounded-xl border-2 border-primary/30 bg-blue-50/30 p-3.5">
                        <label className="block text-xs font-extrabold uppercase text-primary mb-1">
                            Pro Plan ($149.99)
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={100000}
                            value={proMonthlyLimit}
                            onChange={(e) => setProMonthlyLimit(Number(e.target.value))}
                            className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-base font-extrabold text-slate-900"
                        />
                        <p className="text-[11px] text-slate-600 mt-1">Monthly commands / shop.</p>
                    </div>

                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                        <label className="block text-xs font-extrabold uppercase text-emerald-900 mb-1">
                            Enterprise ($249.99)
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={200000}
                            value={enterpriseMonthlyLimit}
                            onChange={(e) => setEnterpriseMonthlyLimit(Number(e.target.value))}
                            className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-base font-extrabold text-slate-900"
                        />
                        <p className="text-[11px] text-slate-600 mt-1">Monthly commands / shop.</p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                        <label className="block text-xs font-extrabold uppercase text-slate-700 mb-1">
                            Technician Role Sub-Cap
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={10000}
                            value={technicianMonthlyLimit}
                            onChange={(e) => setTechnicianMonthlyLimit(Number(e.target.value))}
                            className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-base font-extrabold text-slate-900"
                        />
                        <p className="text-[11px] text-slate-600 mt-1">
                            Field techs stay capped &amp; blocked from owner billing/dispatch.
                        </p>
                    </div>
                </div>
            </form>

            {/* Monthly Tenant Usage Table */}
            <div className="bg-white border-2 border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-700">
                        Monthly Muse AI Usage by Client Company ({data?.yearMonth})
                    </h3>
                </div>
                {!data?.topTenants || data.topTenants.length === 0 ? (
                    <div className="p-10 text-center text-sm font-semibold text-slate-600">
                        No Muse AI commands recorded yet this month.
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-sm">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase font-extrabold text-slate-600">
                                    <th className="py-3 px-4">Company</th>
                                    <th className="py-3 px-4">Plan Tier</th>
                                    <th className="py-3 px-4">Commands Used</th>
                                    <th className="py-3 px-4">Live Actions Executed</th>
                                    <th className="py-3 px-4">Last Command</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                                {data.topTenants.map((row) => (
                                    <tr key={row.tenantId} className="hover:bg-slate-50/80">
                                        <td className="py-3 px-4 font-extrabold text-slate-900 flex items-center gap-2">
                                            <Building2 className="h-4 w-4 text-primary" />
                                            <span>{row.companyName}</span>
                                            <span className="font-mono text-xs text-slate-400">#{row.tenantId}</span>
                                        </td>
                                        <td className="py-3 px-4 font-bold text-slate-700">{row.subscriptionPlan}</td>
                                        <td className="py-3 px-4 font-extrabold text-primary">{row.requestCount}</td>
                                        <td className="py-3 px-4 font-extrabold text-emerald-700">{row.actionsExecuted}</td>
                                        <td className="py-3 px-4 text-xs text-slate-500">
                                            {new Date(row.updatedAt).toLocaleString()}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
};
