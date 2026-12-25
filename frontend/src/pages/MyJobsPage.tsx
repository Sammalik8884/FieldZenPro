import { useState, useEffect } from "react";
import { Loader2, Wrench, MapPin, Phone, Calendar, List, Camera, CheckCircle2, ChevronLeft, ChevronRight, CloudOff, Wifi } from "lucide-react";
import { startOfWeek, addDays, format, isSameDay } from "date-fns";
import { getNYDate } from "../utils/dateUtils";
import { workOrderService } from "../services/workOrderService";
import { timeTrackingService } from "../services/timeTrackingService";
import { WorkOrderDto } from "../types/field";
import { toast } from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { useTenantCustomization } from "../contexts/TenantCustomizationContext";
import { useSync } from "../contexts/SyncContext";

export const MyJobsPage = () => {
    const [jobs, setJobs] = useState<WorkOrderDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState<number | null>(null);
    const navigate = useNavigate();
    const { enabledModules } = useTenantCustomization();
    const { isOnline, isSimulatedOffline, toggleSimulatedOffline, pendingCount } = useSync();

    // Default to simple list view for 50+ truck technicians (zero tiny calendar dot hunting!)
    const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
    const [currentWeekStart, setCurrentWeekStart] = useState(() => startOfWeek(getNYDate(), { weekStartsOn: 1 }));
    const [selectedDay, setSelectedDay] = useState<Date>(() => getNYDate());
    const [activeTab, setActiveTab] = useState<"active" | "waiting" | "completed">("active");

    const fetchJobs = async () => {
        try {
            setLoading(true);
            const data = await workOrderService.getMyJobs();
            setJobs(Array.isArray(data) ? data : []);
        } catch {
            toast.error("Failed to load assigned jobs.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchJobs();
        const onSynced = () => { void fetchJobs(); };
        window.addEventListener("fzp-offline-synced", onSynced);
        return () => window.removeEventListener("fzp-offline-synced", onSynced);
    }, []);

    const handleQuickStart = async (e: React.MouseEvent, job: WorkOrderDto) => {
        e.stopPropagation();
        setBusyId(job.id);
        try {
            if (navigator.geolocation) {
                navigator.geolocation.getCurrentPosition(
                    (pos) => {
                        timeTrackingService
                            .checkIn({ workOrderId: job.id, latitude: pos.coords.latitude, longitude: pos.coords.longitude })
                            .catch(() => {});
                    },
                    () => {},
                    { timeout: 5000 }
                );
            }
            await workOrderService.update(job.id, { id: job.id, status: "InProgress" });
            toast.success(`Started WO-${String(job.id).padStart(4, "0")}`);
            fetchJobs();
        } catch {
            navigate(`/job/${job.id}`);
        } finally {
            setBusyId(null);
        }
    };

    const handleQuickComplete = async (e: React.MouseEvent, job: WorkOrderDto) => {
        e.stopPropagation();
        setBusyId(job.id);
        try {
            await workOrderService.completeJob(job.id, { notes: job.technicianNotes || "Completed from Truck Simple View", result: 1 });
            toast.success(`WO-${String(job.id).padStart(4, "0")} marked Complete!`);
            fetchJobs();
        } catch {
            navigate(`/job/${job.id}`);
        } finally {
            setBusyId(null);
        }
    };

    const activeJobs = jobs.filter((j) => ["Created", "Assigned", "Initialized", "InProgress", "NotDone"].includes(j.status));
    const waitingJobs = jobs.filter((j) => j.status === "WaitingForParts" || j.status === "PendingQuote");
    const completedJobs = jobs.filter((j) => j.status === "Completed" || j.status === "Approved");

    const tabJobs = activeTab === "active" ? activeJobs : activeTab === "waiting" ? waitingJobs : completedJobs;
    const weekDays = Array.from({ length: 7 }, (_, i) => addDays(currentWeekStart, i));
    const displayedJobs =
        viewMode === "list"
            ? tabJobs
            : tabJobs.filter((wo) => wo.scheduledDate && isSameDay(new Date(wo.scheduledDate), selectedDay));

    const statusBadge = (status: string) => {
        if (status === "Completed" || status === "Approved") return "bg-emerald-50 text-emerald-800 border-emerald-300";
        if (status === "InProgress") return "bg-blue-50 text-primary border-blue-300";
        if (status === "WaitingForParts" || status === "PendingQuote") return "bg-amber-50 text-amber-900 border-amber-300";
        return "bg-slate-100 text-slate-800 border-slate-300";
    };

    return (
        <div className="max-w-5xl mx-auto pb-20 md:pb-4 space-y-3.5">
            {/* Sunlight-High-Contrast Truck Header */}
            <div className="bg-white border-2 border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                    <p className="text-xs font-extrabold uppercase tracking-wider text-orange-700">
                        50+ Friendly Truck Simple View &middot; Zero Hidden Menus
                    </p>
                    <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 flex items-center gap-2.5 mt-0.5">
                        <Wrench className="h-7 w-7 text-primary" />
                        <span>My Service Truck Stops</span>
                    </h1>
                </div>

                <div className="inline-flex bg-slate-100 p-1.5 rounded-xl border border-slate-300 gap-1">
                    <button
                        type="button"
                        onClick={() => setViewMode("list")}
                        className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-extrabold min-h-[44px] ${
                            viewMode === "list" ? "bg-primary text-white shadow-2xs" : "text-slate-700"
                        }`}
                    >
                        <List className="h-4 w-4" /> Simple List
                    </button>
                    <button
                        type="button"
                        onClick={() => setViewMode("calendar")}
                        className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-extrabold min-h-[44px] ${
                            viewMode === "calendar" ? "bg-primary text-white shadow-2xs" : "text-slate-700"
                        }`}
                    >
                        <Calendar className="h-4 w-4" /> By Day
                    </button>
                </div>
            </div>

            {/* Offline Basement / Zero-Signal Field Banner & 1-Tap Simulator */}
            <div
                className={`rounded-2xl border-2 p-4 flex flex-wrap items-center justify-between gap-3 ${
                    !isOnline
                        ? "bg-amber-50 border-amber-400 text-amber-950"
                        : "bg-emerald-50/60 border-emerald-200 text-slate-800"
                }`}
            >
                <div className="flex items-center gap-3 min-w-0">
                    {!isOnline ? (
                        <CloudOff className="h-6 w-6 text-amber-600 shrink-0" />
                    ) : (
                        <Wifi className="h-6 w-6 text-emerald-600 shrink-0" />
                    )}
                    <div className="min-w-0">
                        <p className="text-sm font-extrabold">
                            {!isOnline
                                ? `Offline Truck Mode Active — ${pendingCount} action${pendingCount === 1 ? "" : "s"} saved locally on device`
                                : "Offline Truck Mode Ready — Saves on Your Phone With Zero Cell Service"}
                        </p>
                        <p className="text-xs text-slate-600 mt-0.5">
                            {!isOnline
                                ? "Check into stops, complete checklists, and finish jobs offline. Reconnect anytime to auto-sync."
                                : "Tap 'Test Offline Mode' to simulate zero cell bars and verify offline check-in & auto-sync."}
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => void toggleSimulatedOffline()}
                    className={`px-4 py-2.5 rounded-xl font-extrabold text-xs sm:text-sm min-h-[44px] shrink-0 transition-colors ${
                        !isOnline
                            ? "bg-amber-600 hover:bg-amber-700 text-white"
                            : "bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300"
                    }`}
                >
                    {!isOnline
                        ? isSimulatedOffline
                            ? `Reconnect & Sync (${pendingCount})`
                            : "Waiting for Signal..."
                        : "Test Offline Mode"}
                </button>
            </div>

            {/* Large High-Contrast Filter Tabs */}
            <div className="grid grid-cols-3 gap-2.5">
                {([
                    { key: "active", label: "To Do / Active", count: activeJobs.length, activeCls: "bg-primary text-white border-primary" },
                    { key: "waiting", label: "Waiting Parts", count: waitingJobs.length, activeCls: "bg-amber-600 text-white border-amber-600" },
                    { key: "completed", label: "Completed", count: completedJobs.length, activeCls: "bg-emerald-700 text-white border-emerald-700" },
                ] as const).map((tab) => (
                    <button
                        key={tab.key}
                        type="button"
                        onClick={() => setActiveTab(tab.key)}
                        className={`py-3.5 px-4 rounded-xl border-2 text-base font-extrabold flex items-center justify-center gap-2 min-h-[54px] transition-colors ${
                            activeTab === tab.key ? tab.activeCls : "bg-white text-slate-800 border-slate-300 hover:bg-slate-100"
                        }`}
                    >
                        <span>{tab.label}</span>
                        <span
                            className={`text-sm font-mono px-2.5 py-0.5 rounded-full ${
                                activeTab === tab.key ? "bg-white/20 text-white" : "bg-slate-100 text-slate-800"
                            }`}
                        >
                            {tab.count}
                        </span>
                    </button>
                ))}
            </div>

            {/* Optional Day Picker if Calendar Mode Selected */}
            {viewMode === "calendar" && (
                <div className="bg-white border-2 border-slate-200 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                        <button
                            type="button"
                            onClick={() => {
                                const p = addDays(currentWeekStart, -7);
                                setCurrentWeekStart(p);
                                setSelectedDay(p);
                            }}
                            className="p-3 rounded-xl border border-slate-300 hover:bg-slate-100 min-h-[48px] min-w-[48px] flex items-center justify-center"
                        >
                            <ChevronLeft className="h-5 w-5" />
                        </button>
                        <span className="text-base sm:text-lg font-extrabold text-slate-900">
                            {format(currentWeekStart, "MMM d")} &ndash; {format(addDays(currentWeekStart, 6), "MMM d, yyyy")}
                        </span>
                        <button
                            type="button"
                            onClick={() => {
                                const n = addDays(currentWeekStart, 7);
                                setCurrentWeekStart(n);
                                setSelectedDay(n);
                            }}
                            className="p-3 rounded-xl border border-slate-300 hover:bg-slate-100 min-h-[48px] min-w-[48px] flex items-center justify-center"
                        >
                            <ChevronRight className="h-5 w-5" />
                        </button>
                    </div>
                    <div className="grid grid-cols-7 gap-1.5">
                        {weekDays.map((d) => {
                            const sel = isSameDay(d, selectedDay);
                            return (
                                <button
                                    key={d.toISOString()}
                                    type="button"
                                    onClick={() => setSelectedDay(d)}
                                    className={`py-2.5 rounded-xl border text-center font-bold ${
                                        sel ? "bg-primary text-white border-primary" : "bg-slate-50 text-slate-800 border-slate-200"
                                    }`}
                                >
                                    <div className="text-xs">{format(d, "EEE")}</div>
                                    <div className="text-base font-extrabold">{format(d, "d")}</div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Truck Job Cards */}
            {loading ? (
                <div className="flex justify-center p-16">
                    <Loader2 className="h-10 w-10 animate-spin text-primary" />
                </div>
            ) : displayedJobs.length === 0 ? (
                <div className="bg-white border-2 border-slate-200 rounded-2xl p-12 text-center">
                    <p className="text-lg font-bold text-slate-700">No stops in this list right now.</p>
                </div>
            ) : (
                <div className="space-y-4">
                    {displayedJobs.map((job) => (
                        <div
                            key={job.id}
                            onClick={() => navigate(`/job/${job.id}`)}
                            className="bg-white border-2 border-slate-300 hover:border-primary rounded-2xl p-4 sm:p-5 shadow-xs cursor-pointer transition-colors space-y-3"
                        >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-2.5">
                                    <span className="bg-primary text-white font-mono text-sm font-extrabold px-3 py-1 rounded-lg">
                                        WO-{String(job.id).padStart(4, "0")}
                                    </span>
                                    {job.scheduledDate && (
                                        <span className="text-sm font-bold text-slate-600">
                                            {new Date(job.scheduledDate).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}
                                        </span>
                                    )}
                                </div>
                                <span className={`text-sm font-extrabold border px-3.5 py-1 rounded-full ${statusBadge(job.status)}`}>
                                    {job.status === "WaitingForParts" ? "Waiting Parts" : job.status}
                                </span>
                            </div>

                            <div>
                                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">{job.customerName}</h2>
                                <p className="text-base sm:text-lg text-slate-700 font-medium mt-1">{job.description}</p>
                                {job.customerAddress && (
                                    <p className="text-sm text-slate-600 font-medium mt-1.5 flex items-center gap-1.5">
                                        <MapPin className="h-4 w-4 text-orange-600 shrink-0" />
                                        <span>{job.customerAddress}</span>
                                    </p>
                                )}
                            </div>

                            {/* Oversized 56px Truck Buttons — Call, Navigate, Start, Complete Without Screen Hopping */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
                                {job.customerPhone && (
                                    <a
                                        href={`tel:${job.customerPhone}`}
                                        className="py-3.5 px-4 rounded-xl border-2 border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-900 font-extrabold text-base flex items-center justify-center gap-2 min-h-[54px] lg:flex-1 lg:whitespace-nowrap"
                                    >
                                        <Phone className="h-5 w-5 text-primary" />
                                        <span>Call</span>
                                    </a>
                                )}

                                {job.customerAddress && (
                                    <a
                                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(job.customerAddress)}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="py-3.5 px-4 rounded-xl border-2 border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-900 font-extrabold text-base flex items-center justify-center gap-2 min-h-[54px] lg:flex-1 lg:whitespace-nowrap"
                                    >
                                        <MapPin className="h-5 w-5 text-orange-600" />
                                        <span>Directions</span>
                                    </a>
                                )}

                                {job.status !== "InProgress" && job.status !== "Completed" && job.status !== "Approved" ? (
                                    <button
                                        type="button"
                                        disabled={busyId === job.id}
                                        onClick={(e) => handleQuickStart(e, job)}
                                        className="py-3.5 px-4 rounded-xl bg-primary hover:bg-primary/90 text-white font-extrabold text-base flex items-center justify-center gap-2 min-h-[54px] lg:flex-1 lg:whitespace-nowrap"
                                    >
                                        {busyId === job.id ? <Loader2 className="h-5 w-5 animate-spin" /> : <Wrench className="h-5 w-5" />}
                                        <span>1. Start Job</span>
                                    </button>
                                ) : null}

                                {job.status !== "Completed" && job.status !== "Approved" ? (
                                    <button
                                        type="button"
                                        disabled={busyId === job.id}
                                        onClick={(e) => handleQuickComplete(e, job)}
                                        className="py-3.5 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-base flex items-center justify-center gap-2 min-h-[54px] lg:flex-1 lg:whitespace-nowrap"
                                    >
                                        <CheckCircle2 className="h-5 w-5" />
                                        <span>Complete Stop</span>
                                    </button>
                                ) : null}

                                <button
                                    type="button"
                                    onClick={() => navigate(`/job/${job.id}`)}
                                    className="py-3.5 px-4 rounded-xl border-2 border-blue-200 bg-blue-50 hover:bg-blue-100 text-primary font-extrabold text-base flex items-center justify-center gap-2 min-h-[54px] lg:flex-1 lg:whitespace-nowrap"
                                >
                                    <Camera className="h-5 w-5" />
                                    <span>{enabledModules.checklists ? "Photos & Checklist" : "Photos & Details"}</span>
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};
