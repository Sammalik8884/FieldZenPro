import React, { useEffect, useState, useCallback } from "react";
import { apiClient } from "../services/apiClient";
import {
    Loader2, RefreshCw, Search, Mail, Megaphone, Globe, Compass,
    AlertTriangle, CheckCircle2, Radio, Copy, ChevronDown, ChevronUp,
    Building2, UserX, Phone, MapPin, ArrowRight, Flame,
} from "lucide-react";
import { toast } from "react-hot-toast";

interface TrackerSummary {
    todayDate: string;
    totalSessions: number;
    activeNow: number;
    unsavedDropOffs: number;
    otpHotLeads: number;
    savedConversions: number;
    withCompanyOrEmail: number;
    anonymousVisitors: number;
    byChannel: {
        coldEmail: number;
        paidAds: number;
        organic: number;
        direct: number;
    };
}

interface TrialSessionItem {
    id: number;
    date: string;
    sessionId: string;
    fullSessionId: string;
    companyName: string;
    companyEmail: string;
    contactPerson: string;
    phone: string;
    locationHint: string;
    tradePreset: string;
    hasCompanyOrEmail: boolean;
    trafficChannel: "cold_email" | "paid_ads" | "organic" | "direct" | string;
    trafficDetail: string;
    pagePath: string;
    exitScreen: string;
    lastFeature: string;
    effectiveStatus: "active_now" | "otp_in_progress" | "otp_dropped_off" | "dropped_off" | "saved" | string;
    workspaceStatus: string;
    unsavedEdits: number;
    clicks: number;
    seconds: number;
    journeySteps: string[];
    startedAt: string;
    closedAt: string | null;
    updatedAt: string;
}

interface TrackerResponse {
    summary: TrackerSummary;
    sessions: TrialSessionItem[];
}

const CHANNEL_META: Record<string, { label: string; badge: string }> = {
    cold_email: { label: "Cold Email", badge: "bg-blue-50 text-blue-800 border-blue-200" },
    paid_ads: { label: "Paid Ads", badge: "bg-purple-50 text-purple-800 border-purple-200" },
    organic: { label: "Organic / SEO", badge: "bg-emerald-50 text-emerald-800 border-emerald-200" },
    direct: { label: "Direct", badge: "bg-slate-100 text-slate-700 border-slate-300" },
};

const STATUS_META: Record<string, { label: string; badge: string }> = {
    otp_dropped_off: { label: "Closed Tab · OTP Unverified", badge: "bg-red-50 text-red-800 border-red-200" },
    dropped_off: { label: "Closed Tab · Unsaved", badge: "bg-amber-50 text-amber-900 border-amber-300" },
    otp_in_progress: { label: "Entering OTP Now", badge: "bg-orange-50 text-orange-800 border-orange-300" },
    active_now: { label: "Live in /try Now", badge: "bg-emerald-50 text-emerald-800 border-emerald-300" },
    saved: { label: "Saved & Verified", badge: "bg-blue-50 text-primary border-blue-200" },
};

const fmtDuration = (sec: number) => {
    if (!sec || sec < 1) return "< 5s";
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
};

const fmtAgo = (iso?: string | null) => {
    if (!iso) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return `${diffSec}s ago`;
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
};

export const SuperAdminTrialTracker: React.FC = () => {
    const [data, setData] = useState<TrackerResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [days, setDays] = useState(14);
    const [autoLive, setAutoLive] = useState(true);

    const [channelFilter, setChannelFilter] = useState<string>("all");
    const [statusFilter, setStatusFilter] = useState<string>("all");
    const [identityFilter, setIdentityFilter] = useState<"all" | "known" | "anonymous">("all");
    const [search, setSearch] = useState("");
    const [expandedId, setExpandedId] = useState<number | null>(null);

    const load = useCallback(async (silent = false) => {
        if (!silent) setLoading(true);
        setError("");
        try {
            const res = await apiClient.get<TrackerResponse>(`/super-admin/trial-tracker?days=${days}`);
            setData(res.data);
        } catch (e: any) {
            setError(e.response?.data?.error || "Could not load /try drop-off tracker (Super Admin only).");
        } finally {
            if (!silent) setLoading(false);
        }
    }, [days]);

    useEffect(() => {
        void load(false);
    }, [load]);

    useEffect(() => {
        if (!autoLive) return;
        const timer = window.setInterval(() => {
            void load(true);
        }, 15000);
        return () => window.clearInterval(timer);
    }, [autoLive, load]);

    if (loading && !data) {
        return (
            <div className="p-16 flex justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
        );
    }
    if (error && !data) {
        return (
            <div className="p-8 rounded-2xl bg-red-50 border border-red-200 text-red-700 font-semibold">
                {error}
            </div>
        );
    }
    if (!data) return null;

    const sum = data.summary;
    const filtered = data.sessions.filter((s) => {
        if (channelFilter !== "all" && s.trafficChannel !== channelFilter) return false;
        if (statusFilter === "unsaved" && s.effectiveStatus !== "dropped_off" && s.effectiveStatus !== "otp_dropped_off") return false;
        if (statusFilter === "otp_hot" && s.effectiveStatus !== "otp_dropped_off" && s.effectiveStatus !== "otp_in_progress") return false;
        if (statusFilter === "active" && s.effectiveStatus !== "active_now" && s.effectiveStatus !== "otp_in_progress") return false;
        if (statusFilter === "saved" && s.effectiveStatus !== "saved") return false;
        if (identityFilter === "known" && !s.hasCompanyOrEmail) return false;
        if (identityFilter === "anonymous" && s.hasCompanyOrEmail) return false;

        if (search.trim()) {
            const q = search.toLowerCase();
            const hay = [
                s.companyName,
                s.companyEmail,
                s.contactPerson,
                s.phone,
                s.locationHint,
                s.tradePreset,
                s.trafficDetail,
                s.exitScreen,
                s.lastFeature,
                s.sessionId,
            ]
                .join(" ")
                .toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    const copyText = (txt: string, label: string) => {
        navigator.clipboard.writeText(txt);
        toast.success(`Copied ${label}!`);
    };

    return (
        <div className="space-y-4">
            {/* Header & Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                        <span>Instant Trial (/try) Drop-Off &amp; Visitor Tracker</span>
                        {sum.activeNow > 0 && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-extrabold">
                                <span className="h-2 w-2 rounded-full bg-emerald-600 animate-ping" />
                                {sum.activeNow} Live Now
                            </span>
                        )}
                    </h2>
                    <p className="text-xs text-slate-600">
                        See exact drop-off screens when visitors close `/try` without saving — across Cold Email Magic Links, Paid Ads, and Organic traffic (with or without company name/email).
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setAutoLive((v) => !v)}
                        className={`h-9 px-3 rounded-lg border text-xs font-extrabold inline-flex items-center gap-1.5 ${
                            autoLive
                                ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                                : "bg-white border-slate-300 text-slate-600"
                        }`}
                    >
                        <Radio className="h-3.5 w-3.5" />
                        <span>{autoLive ? "Live 15s ON" : "Live Paused"}</span>
                    </button>
                    <select
                        value={days}
                        onChange={(e) => setDays(Number(e.target.value))}
                        className="h-9 bg-white border border-slate-300 rounded-lg px-2.5 text-sm font-bold text-slate-800"
                    >
                        <option value={7}>Last 7 days</option>
                        <option value={14}>Last 14 days</option>
                        <option value={30}>Last 30 days</option>
                        <option value={90}>Last 90 days</option>
                    </select>
                    <button
                        type="button"
                        onClick={() => load(false)}
                        className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-sm font-bold flex items-center gap-1.5"
                    >
                        <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                        <span>Refresh</span>
                    </button>
                </div>
            </div>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="bg-white border-2 border-amber-200 rounded-xl p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase text-amber-800">
                        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                        <span>Closed Tab · Unsaved</span>
                    </div>
                    <p className="text-2xl font-extrabold text-slate-900 mt-1">{sum.unsavedDropOffs}</p>
                    <p className="text-xs font-semibold text-slate-600">
                        {sum.otpHotLeads > 0 ? `${sum.otpHotLeads} entered email / OTP` : `of ${sum.totalSessions} total sessions`}
                    </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase text-blue-800">
                        <Mail className="h-4 w-4 text-blue-700 shrink-0" />
                        <span>Cold Email / Magic</span>
                    </div>
                    <p className="text-2xl font-extrabold text-slate-900 mt-1">{sum.byChannel.coldEmail}</p>
                    <p className="text-xs font-semibold text-slate-600">{sum.withCompanyOrEmail} identified companies/emails</p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase text-purple-800">
                        <Megaphone className="h-4 w-4 text-purple-700 shrink-0" />
                        <span>Paid Ads (/try)</span>
                    </div>
                    <p className="text-2xl font-extrabold text-slate-900 mt-1">{sum.byChannel.paidAds}</p>
                    <p className="text-xs font-semibold text-slate-600">Google, Meta &amp; CPC clicks</p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase text-emerald-800">
                        <Globe className="h-4 w-4 text-emerald-700 shrink-0" />
                        <span>Organic &amp; Direct</span>
                    </div>
                    <p className="text-2xl font-extrabold text-slate-900 mt-1">
                        {sum.byChannel.organic + sum.byChannel.direct}
                    </p>
                    <p className="text-xs font-semibold text-slate-600">
                        {sum.byChannel.organic} SEO/Blog &middot; {sum.anonymousVisitors} no-company
                    </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5 col-span-2 lg:col-span-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase text-primary">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                        <span>Saved Workspaces</span>
                    </div>
                    <p className="text-2xl font-extrabold text-emerald-700 mt-1">{sum.savedConversions}</p>
                    <p className="text-xs font-semibold text-slate-600">
                        {sum.totalSessions > 0 ? `${Math.round((sum.savedConversions / sum.totalSessions) * 100)}% save rate` : "Verified via OTP"}
                    </p>
                </div>
            </div>

            {/* Filter Bar */}
            <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    {/* Traffic Channel Filter */}
                    <div className="flex flex-wrap items-center gap-1.5">
                        {[
                            { id: "all", label: `All Traffic (${sum.totalSessions})` },
                            { id: "cold_email", label: `Cold Email (${sum.byChannel.coldEmail})` },
                            { id: "paid_ads", label: `Paid Ads (${sum.byChannel.paidAds})` },
                            { id: "organic", label: `Organic / SEO (${sum.byChannel.organic})` },
                            { id: "direct", label: `Direct (${sum.byChannel.direct})` },
                        ].map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setChannelFilter(tab.id)}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-extrabold border transition-colors ${
                                    channelFilter === tab.id
                                        ? "bg-primary text-white border-primary"
                                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    {/* Status Filter */}
                    <div className="flex flex-wrap items-center gap-1.5">
                        {[
                            { id: "all", label: "All Statuses" },
                            { id: "unsaved", label: "Dropped Off (Unsaved)" },
                            { id: "otp_hot", label: "OTP Sent (Hot Lead)" },
                            { id: "active", label: "Active Now" },
                            { id: "saved", label: "Saved" },
                        ].map((st) => (
                            <button
                                key={st.id}
                                type="button"
                                onClick={() => setStatusFilter(st.id)}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                                    statusFilter === st.id
                                        ? "bg-orange-500 text-white border-orange-500"
                                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                                }`}
                            >
                                {st.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative flex-1 min-w-[220px]">
                        <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search company name, email, phone, trade niche, campaign, or exit screen..."
                            className="w-full bg-slate-50 border border-slate-300 rounded-lg pl-9 pr-3 py-2 text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:bg-white focus:border-primary"
                        />
                    </div>
                    <select
                        value={identityFilter}
                        onChange={(e) => setIdentityFilter(e.target.value as any)}
                        className="h-9 bg-white border border-slate-300 rounded-lg px-2.5 text-xs font-extrabold text-slate-700"
                    >
                        <option value="all">With &amp; Without Company Name ({sum.totalSessions})</option>
                        <option value="known">With Company / Email ({sum.withCompanyOrEmail})</option>
                        <option value="anonymous">Without Company Name ({sum.anonymousVisitors})</option>
                    </select>
                </div>
            </div>

            {/* Main Sessions & Drop-Off Table */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase text-slate-600">
                        Showing {filtered.length} `/try` trial visitor{filtered.length === 1 ? "" : "s"} (click any row to view full screen-by-screen journey)
                    </span>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                        <thead>
                            <tr className="text-[11px] uppercase text-slate-500 border-b border-slate-200 bg-slate-50/50">
                                <th className="py-2.5 px-4">Company / Email / Visitor</th>
                                <th className="py-2.5 px-3">Traffic Source</th>
                                <th className="py-2.5 px-3">Workspace Status</th>
                                <th className="py-2.5 px-3">Where They Left Off</th>
                                <th className="py-2.5 px-3 text-right">Engagement</th>
                                <th className="py-2.5 px-3 text-right">Last Seen / Closed</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {filtered.length === 0 && (
                                <tr>
                                    <td colSpan={6} className="py-12 text-center text-slate-500">
                                        No `/try` sessions match this filter yet. Open `/try` in a new tab (with or without a Magic Link) to watch live tracking appear here.
                                    </td>
                                </tr>
                            )}
                            {filtered.map((s) => {
                                const ch = CHANNEL_META[s.trafficChannel] || CHANNEL_META.direct;
                                const st = STATUS_META[s.effectiveStatus] || STATUS_META.dropped_off;
                                const isExpanded = expandedId === s.id;
                                const isHot = s.effectiveStatus === "otp_dropped_off";

                                return (
                                    <React.Fragment key={s.id}>
                                        <tr
                                            onClick={() => setExpandedId(isExpanded ? null : s.id)}
                                            className={`cursor-pointer transition-colors ${
                                                isHot
                                                    ? "bg-red-50/40 hover:bg-red-50/70"
                                                    : isExpanded
                                                    ? "bg-blue-50/50"
                                                    : "hover:bg-slate-50"
                                            }`}
                                        >
                                            {/* 1. Company / Email / Anonymous */}
                                            <td className="py-3 px-4 align-top">
                                                {s.hasCompanyOrEmail ? (
                                                    <div className="space-y-0.5">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <Building2 className="h-3.5 w-3.5 text-primary shrink-0" />
                                                            <span className="font-extrabold text-slate-900">
                                                                {s.companyName || "Email Lead (No Company Name Yet)"}
                                                            </span>
                                                            {s.tradePreset && s.tradePreset !== "general" && (
                                                                <span className="px-1.5 py-0.2 rounded bg-blue-50 border border-blue-200 text-[10px] font-extrabold uppercase text-primary">
                                                                    {s.tradePreset.replace(/_/g, " ")}
                                                                </span>
                                                            )}
                                                        </div>
                                                        {s.companyEmail ? (
                                                            <div className="flex items-center gap-1.5 text-xs text-slate-700 font-semibold">
                                                                <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                                                                <span>{s.companyEmail}</span>
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        copyText(s.companyEmail, "email");
                                                                    }}
                                                                    className="p-0.5 rounded hover:bg-slate-200 text-slate-500"
                                                                    title="Copy lead email"
                                                                >
                                                                    <Copy className="h-3 w-3" />
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <p className="text-[11px] text-slate-500 italic">No email entered yet</p>
                                                        )}
                                                        {(s.contactPerson || s.phone || s.locationHint) && (
                                                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                                                {s.contactPerson && <span>{s.contactPerson}</span>}
                                                                {s.phone && (
                                                                    <span className="inline-flex items-center gap-0.5">
                                                                        <Phone className="h-2.5 w-2.5" />
                                                                        {s.phone}
                                                                    </span>
                                                                )}
                                                                {s.locationHint && (
                                                                    <span className="inline-flex items-center gap-0.5">
                                                                        <MapPin className="h-2.5 w-2.5" />
                                                                        {s.locationHint}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <div className="space-y-0.5">
                                                        <div className="flex items-center gap-1.5 text-slate-700 font-bold">
                                                            <UserX className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                                            <span>Without Company Name</span>
                                                        </div>
                                                        <p className="text-[11px] font-mono text-slate-500">
                                                            Visitor #{s.sessionId} &middot; No email entered
                                                        </p>
                                                    </div>
                                                )}
                                            </td>

                                            {/* 2. Traffic Channel */}
                                            <td className="py-3 px-3 align-top">
                                                <span className={`inline-block text-[11px] font-extrabold px-2 py-0.5 rounded-full border whitespace-nowrap ${ch.badge}`}>
                                                    {ch.label}
                                                </span>
                                                <p className="text-[11px] text-slate-600 mt-1 max-w-[200px] break-words">
                                                    {s.trafficDetail}
                                                </p>
                                            </td>

                                            {/* 3. Status */}
                                            <td className="py-3 px-3 align-top">
                                                <span className={`inline-flex items-center gap-1 text-[11px] font-extrabold px-2 py-0.5 rounded-full border whitespace-nowrap ${st.badge}`}>
                                                    {isHot && <Flame className="h-3 w-3 text-red-600" />}
                                                    {st.label}
                                                </span>
                                                {s.unsavedEdits > 0 && s.effectiveStatus !== "saved" && (
                                                    <p className="text-[11px] font-bold text-orange-700 mt-1">
                                                        {s.unsavedEdits} unsaved change{s.unsavedEdits === 1 ? "" : "s"} left on board
                                                    </p>
                                                )}
                                            </td>

                                            {/* 4. Where They Left Off */}
                                            <td className="py-3 px-3 align-top">
                                                <div className="inline-flex items-center gap-1 font-extrabold text-xs text-slate-900 bg-slate-100 border border-slate-200 px-2 py-1 rounded-lg">
                                                    <Compass className="h-3.5 w-3.5 text-primary shrink-0" />
                                                    <span>{s.exitScreen}</span>
                                                </div>
                                                {s.lastFeature && (
                                                    <p className="text-[11px] text-slate-600 mt-1">
                                                        Last action: <strong className="text-slate-800">{s.lastFeature}</strong>
                                                    </p>
                                                )}
                                            </td>

                                            {/* 5. Engagement */}
                                            <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                                                <p className="font-extrabold text-slate-900">{fmtDuration(s.seconds)}</p>
                                                <p className="text-xs text-slate-500 font-semibold">{s.clicks} clicks</p>
                                            </td>

                                            {/* 6. Timestamp + Expand chevron */}
                                            <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                                                <div className="inline-flex items-center gap-1.5 justify-end">
                                                    <div>
                                                        <p className="text-xs font-extrabold text-slate-800">
                                                            {fmtAgo(s.closedAt || s.updatedAt)}
                                                        </p>
                                                        <p className="text-[11px] font-mono text-slate-500">{s.date}</p>
                                                    </div>
                                                    {isExpanded ? (
                                                        <ChevronUp className="h-4 w-4 text-slate-400" />
                                                    ) : (
                                                        <ChevronDown className="h-4 w-4 text-slate-400" />
                                                    )}
                                                </div>
                                            </td>
                                        </tr>

                                        {isExpanded && (
                                            <tr className="bg-slate-50/90 border-b border-slate-200">
                                                <td colSpan={6} className="px-4 py-3.5">
                                                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                                                        <span className="text-xs font-extrabold uppercase tracking-wider text-primary">
                                                            Step-by-Step Session Breadcrumb Trail (Where Visitor Explored Before Leaving)
                                                        </span>
                                                        <span className="text-[11px] font-mono text-slate-500">
                                                            Session ID: {s.fullSessionId}
                                                            {s.closedAt ? ` · Tab closed ${new Date(s.closedAt).toLocaleString()}` : ` · Last heartbeat ${new Date(s.updatedAt).toLocaleString()}`}
                                                        </span>
                                                    </div>
                                                    {s.journeySteps && s.journeySteps.length > 0 ? (
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            {s.journeySteps.map((step, idx) => {
                                                                const isLast = idx === s.journeySteps.length - 1;
                                                                return (
                                                                    <React.Fragment key={idx}>
                                                                        <span
                                                                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                                                                isLast
                                                                                    ? "bg-amber-50 border-amber-300 text-amber-950 font-extrabold"
                                                                                    : "bg-white border-slate-200 text-slate-700"
                                                                            }`}
                                                                        >
                                                                            {idx + 1}. {step}
                                                                        </span>
                                                                        {!isLast && <ArrowRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                                                                    </React.Fragment>
                                                                );
                                                            })}
                                                        </div>
                                                    ) : (
                                                        <p className="text-xs text-slate-500">
                                                            Opened {s.exitScreen} ({s.clicks} clicks, {fmtDuration(s.seconds)} active).
                                                        </p>
                                                    )}
                                                </td>
                                            </tr>
                                        )}
                                    </React.Fragment>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};
