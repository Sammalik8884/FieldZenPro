import React, { useEffect, useState, useCallback } from "react";
import { apiClient } from "../services/apiClient";
import { Loader2, RefreshCw, PlayCircle, MousePointerClick, FlaskConical, Users } from "lucide-react";

interface SourceSum { clicks: number; seconds: number }
interface DayRow { date: string; pip: SourceSum; sandbox: SourceSum; trial: SourceSum; sessions: number; totalClicks: number; totalSeconds: number }
interface FeatureRow { source: string; featureKey: string; label: string; clicks: number; totalSeconds: number }
interface SessionRow { date: string; sessionId: string; source: string; pagePath: string; companyHint: string; clicks: number; seconds: number; lastFeature: string; updatedAt: string }
interface EngagementData {
    todayDate: string;
    todaySummary: { pip: SourceSum; sandbox: SourceSum; trial: SourceSum; activeSessions: number };
    dailySeries: DayRow[];
    featureBreakdown: FeatureRow[];
    recentSessions: SessionRow[];
}

const SOURCE_LABEL: Record<string, string> = { pip_video: "PiP Video", landing_sandbox: "Landing Sandbox", instant_trial: "Instant Trial (/try)" };
const SOURCE_STYLE: Record<string, string> = {
    pip_video: "bg-purple-50 text-purple-800 border-purple-200",
    landing_sandbox: "bg-blue-50 text-blue-800 border-blue-200",
    instant_trial: "bg-emerald-50 text-emerald-800 border-emerald-200",
};

const fmtTime = (sec: number) => {
    if (!sec) return "0s";
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
};

export const SuperAdminEngagement: React.FC = () => {
    const [data, setData] = useState<EngagementData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [days, setDays] = useState(14);
    const [selectedDate, setSelectedDate] = useState<string>("");
    const [sourceFilter, setSourceFilter] = useState<string>("all");

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await apiClient.get<EngagementData>(`/super-admin/engagement?days=${days}${selectedDate ? `&date=${selectedDate}` : ""}`);
            setData(res.data);
        } catch (e: any) {
            setError(e.response?.data?.error || "Could not load engagement analytics (Super Admin only).");
        } finally {
            setLoading(false);
        }
    }, [days, selectedDate]);

    useEffect(() => { load(); }, [load]);

    if (loading && !data) {
        return <div className="p-16 flex justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
    }
    if (error && !data) {
        return <div className="p-8 rounded-2xl bg-red-50 border border-red-200 text-red-700 font-semibold">{error}</div>;
    }
    if (!data) return null;

    const t = data.todaySummary;
    const cards = [
        { icon: PlayCircle, label: "PiP video", s: t.pip, tone: "text-purple-700" },
        { icon: MousePointerClick, label: "Landing sandbox", s: t.sandbox, tone: "text-blue-700" },
        { icon: FlaskConical, label: "Instant trial (/try)", s: t.trial, tone: "text-emerald-700" },
    ];

    const features = data.featureBreakdown.filter((f) => sourceFilter === "all" || f.source === sourceFilter);

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-lg font-extrabold text-slate-900">Daily engagement &amp; clicks</h2>
                    <p className="text-xs text-slate-600">Today is {data.todayDate} (US Eastern). Clicks and active seconds recorded per day.</p>
                </div>
                <div className="flex items-center gap-2">
                    <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="h-9 bg-white border border-slate-300 rounded-lg px-2.5 text-sm font-bold">
                        <option value={7}>Last 7 days</option>
                        <option value={14}>Last 14 days</option>
                        <option value={30}>Last 30 days</option>
                        <option value={90}>Last 90 days</option>
                    </select>
                    <button onClick={load} className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-sm font-bold flex items-center gap-1.5">
                        <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {cards.map((c) => (
                    <div key={c.label} className="bg-white border border-slate-200 rounded-xl p-4">
                        <div className="flex items-center gap-2 text-xs font-extrabold uppercase text-slate-500"><c.icon className={`h-4 w-4 ${c.tone}`} />{c.label} today</div>
                        <p className="text-2xl font-extrabold text-slate-900 mt-1">{c.s.clicks} <span className="text-sm font-bold text-slate-500">clicks</span></p>
                        <p className="text-sm font-semibold text-slate-600">{fmtTime(c.s.seconds)} active</p>
                    </div>
                ))}
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="flex items-center gap-2 text-xs font-extrabold uppercase text-slate-500"><Users className="h-4 w-4 text-slate-700" />Visitors today</div>
                    <p className="text-2xl font-extrabold text-slate-900 mt-1">{t.activeSessions}</p>
                    <p className="text-sm font-semibold text-slate-600">active sessions</p>
                </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase text-slate-600">Daily history (click a day to filter features and sessions)</div>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                        <thead>
                            <tr className="text-xs uppercase text-slate-500 border-b border-slate-200">
                                <th className="py-2 px-4">Date</th><th className="py-2 px-3">Visitors</th><th className="py-2 px-3">PiP video</th><th className="py-2 px-3">Landing sandbox</th><th className="py-2 px-3">Instant trial</th><th className="py-2 px-3">Total time</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {data.dailySeries.length === 0 && (
                                <tr><td colSpan={6} className="py-8 text-center text-slate-500">No engagement recorded yet. It appears as soon as visitors click the PiP video, landing sandbox or /try.</td></tr>
                            )}
                            {data.dailySeries.map((d) => (
                                <tr key={d.date} onClick={() => setSelectedDate(selectedDate === d.date ? "" : d.date)} className={`cursor-pointer hover:bg-slate-50 ${selectedDate === d.date ? "bg-blue-50" : ""}`}>
                                    <td className="py-2 px-4 font-mono font-bold">{d.date}</td>
                                    <td className="py-2 px-3">{d.sessions}</td>
                                    <td className="py-2 px-3">{d.pip.clicks} clicks &middot; {fmtTime(d.pip.seconds)}</td>
                                    <td className="py-2 px-3">{d.sandbox.clicks} clicks &middot; {fmtTime(d.sandbox.seconds)}</td>
                                    <td className="py-2 px-3">{d.trial.clicks} clicks &middot; {fmtTime(d.trial.seconds)}</td>
                                    <td className="py-2 px-3 font-bold">{fmtTime(d.totalSeconds)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase text-slate-600">
                        Feature clicks &amp; time spent {selectedDate ? `on ${selectedDate}` : `(last ${days} days)`}
                    </span>
                    <div className="flex items-center gap-1.5">
                        {selectedDate && <button onClick={() => setSelectedDate("")} className="h-7 px-2 rounded-md text-xs font-bold border border-slate-300 bg-white">Clear day</button>}
                        <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="h-7 bg-white border border-slate-300 rounded-md px-2 text-xs font-bold">
                            <option value="all">All sources</option>
                            <option value="pip_video">PiP video</option>
                            <option value="landing_sandbox">Landing sandbox</option>
                            <option value="instant_trial">Instant trial</option>
                        </select>
                    </div>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                        <thead>
                            <tr className="text-xs uppercase text-slate-500 border-b border-slate-200">
                                <th className="py-2 px-4">Source</th><th className="py-2 px-3">Feature</th><th className="py-2 px-3 text-right">Clicks</th><th className="py-2 px-3 text-right">Time spent</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {features.length === 0 && <tr><td colSpan={4} className="py-8 text-center text-slate-500">No feature activity for this filter.</td></tr>}
                            {features.map((f) => (
                                <tr key={f.source + f.featureKey}>
                                    <td className="py-2 px-4"><span className={`inline-block text-[11px] font-extrabold px-2 py-0.5 rounded-full border whitespace-nowrap ${SOURCE_STYLE[f.source] || ""}`}>{SOURCE_LABEL[f.source] || f.source}</span></td>
                                    <td className="py-2 px-3 font-semibold text-slate-900">{f.label || f.featureKey}</td>
                                    <td className="py-2 px-3 text-right font-bold">{f.clicks}</td>
                                    <td className="py-2 px-3 text-right font-bold">{fmtTime(f.totalSeconds)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase text-slate-600">Recent visitor &amp; Magic Link activity</div>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                        <thead>
                            <tr className="text-xs uppercase text-slate-500 border-b border-slate-200">
                                <th className="py-2 px-4">Date</th><th className="py-2 px-3">Visitor</th><th className="py-2 px-3">Source</th><th className="py-2 px-3">Page</th><th className="py-2 px-3 text-right">Clicks</th><th className="py-2 px-3 text-right">Time</th><th className="py-2 px-3">Last feature</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {data.recentSessions.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-slate-500">No sessions yet.</td></tr>}
                            {data.recentSessions.map((s, i) => (
                                <tr key={s.sessionId + s.source + i}>
                                    <td className="py-2 px-4 font-mono text-xs">{s.date}</td>
                                    <td className="py-2 px-3">{s.companyHint ? <strong>{s.companyHint}</strong> : <span className="text-slate-500 font-mono text-xs">anon-{s.sessionId}</span>}</td>
                                    <td className="py-2 px-3"><span className={`inline-block text-[11px] font-extrabold px-2 py-0.5 rounded-full border whitespace-nowrap ${SOURCE_STYLE[s.source] || ""}`}>{SOURCE_LABEL[s.source] || s.source}</span></td>
                                    <td className="py-2 px-3 text-xs text-slate-600">{s.pagePath}</td>
                                    <td className="py-2 px-3 text-right font-bold">{s.clicks}</td>
                                    <td className="py-2 px-3 text-right font-bold">{fmtTime(s.seconds)}</td>
                                    <td className="py-2 px-3 text-xs text-slate-700">{s.lastFeature}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};
