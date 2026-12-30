import { useState, useEffect } from "react";
import {
    X, Sparkles, AlertTriangle, CheckSquare, Square,
    Download, RefreshCw, Package, Calendar, MapPin,
    Clock, ChevronDown, ChevronUp, Bookmark, BookmarkCheck, Bell,
} from "lucide-react";
import { museService, RoutingJob } from "../services/museService";
import { useHeldJobs, HeldJob } from "../utils/useHeldJobs";

interface Props {
    isOpen: boolean;
    onClose: () => void;
}

type DayKey = "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday";
const DAYS: DayKey[] = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const MAX_STOPS = 35;
const PER_DAY = 7;

function downloadCsv(filename: string, headers: string[], rows: string[][]) {
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))];
    const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
}

export const StopSelectorModal = ({ isOpen, onClose }: Props) => {
    const [jobs, setJobs] = useState<RoutingJob[]>([]);
    const [selected, setSelected] = useState<Set<number>>(new Set());
    const [outlierIds, setOutlierIds] = useState<Set<number>>(new Set());
    const [outlierReason, setOutlierReason] = useState("");
    const [weekPlan, setWeekPlan] = useState<Record<DayKey, RoutingJob[]> | null>(null);
    const [loading, setLoading] = useState(false);
    const [outlierLoading, setOutlierLoading] = useState(false);
    const [nearbyLoading, setNearbyLoading] = useState(false);
    const [nearbyResult, setNearbyResult] = useState<string | null>(null);
    const [step, setStep] = useState<"select" | "review">("select");
    const [error, setError] = useState<string | null>(null);
    const [expandedOutlier, setExpandedOutlier] = useState(false);
    const [showHeld, setShowHeld] = useState(true);

    const { heldJobs, holdJob, releaseJob, isHeld, daysHeld, isOverdue } = useHeldJobs();

    // IDs already in the held list — excluded from main list display
    const heldIds = new Set(heldJobs.map((h) => h.id));

    // Overdue held jobs (>= 14 days)
    const overdueHeld = heldJobs.filter(isOverdue);

    useEffect(() => {
        if (isOpen) {
            setStep("select");
            setSelected(new Set());
            setOutlierIds(new Set());
            setOutlierReason("");
            setWeekPlan(null);
            setError(null);
            setNearbyResult(null);
            fetchCandidates();
        }
    }, [isOpen]);

    const fetchCandidates = async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await museService.getRoutingCandidates();
            setJobs(Array.isArray(data) ? data : []);
        } catch {
            setError("Failed to load routing candidates.");
        } finally {
            setLoading(false);
        }
    };

    const toggleSelect = (id: number) => {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) { next.delete(id); }
            else { if (next.size >= MAX_STOPS) return prev; next.add(id); }
            return next;
        });
    };

    const selectAll = () => {
        const toSelect = jobs.filter((j) => !heldIds.has(j.id)).slice(0, MAX_STOPS).map((j) => j.id);
        setSelected(new Set(toSelect));
    };

    const clearAll = () => setSelected(new Set());

    const handleSaveForLater = (job: RoutingJob) => {
        holdJob(job);
        // Remove from selection if it was selected
        setSelected((prev) => { const next = new Set(prev); next.delete(job.id); return next; });
    };

    const handleRestoreHeld = (job: HeldJob) => {
        releaseJob(job.id);
    };

    const handleIdentifyOutliers = async () => {
        const selectedJobs = jobs.filter((j) => selected.has(j.id));
        if (selectedJobs.length === 0) return;
        setOutlierLoading(true);
        setError(null);
        try {
            const result = await museService.identifyOutliers(selectedJobs);
            setOutlierIds(new Set(Array.isArray(result?.outlierIds) ? result.outlierIds : []));
            setOutlierReason(result.reasoning);
            setExpandedOutlier(true);
        } catch (err: any) {
            setError(err?.response?.data?.error || "Muse could not identify outliers. Save your trial workspace or upgrade to a paid plan to use Muse AI.");
        } finally {
            setOutlierLoading(false);
        }
    };

    const handleCheckNearby = async () => {
        if (heldJobs.length === 0 || selected.size === 0) return;
        setNearbyLoading(true);
        setNearbyResult(null);
        try {
            const selectedJobs = jobs.filter((j) => selected.has(j.id));
            const selectedAddrs = selectedJobs.map((j) => `WO-${j.woNumber}: ${j.customerName} @ ${j.address}`).join("\n");
            const heldAddrs = heldJobs.map((h) => `WO-${h.woNumber}: ${h.customerName} @ ${h.address} (held ${daysHeld(h)} days)`).join("\n");
            const prompt = `I have saved the following jobs for later because they were outliers:\n${heldAddrs}\n\nThis week's selected stops are:\n${selectedAddrs}\n\nAre any of the saved jobs geographically close to this week's stops, making it worth including them this week? Answer concisely — list which saved jobs (if any) are worth considering and why.`;
            const result = await museService.chat(prompt);
            setNearbyResult(result);
        } catch (err: any) {
            setNearbyResult(err?.response?.data?.error || "Could not reach Muse. Save your trial workspace or upgrade to a paid plan to use Muse AI.");
        } finally {
            setNearbyLoading(false);
        }
    };

    const handleAssignWeek = () => {
        const selectedJobs = jobs.filter((j) => selected.has(j.id));
        if (selectedJobs.length === 0) return;
        const sorted = [...selectedJobs].sort((a, b) => {
            if (a.hasPartsReady && !b.hasPartsReady) return -1;
            if (!a.hasPartsReady && b.hasPartsReady) return 1;
            const da = a.scheduledDate ? new Date(a.scheduledDate).getTime() : 0;
            const db = b.scheduledDate ? new Date(b.scheduledDate).getTime() : 0;
            return da - db;
        });
        const plan: Record<DayKey, RoutingJob[]> = { Monday: [], Tuesday: [], Wednesday: [], Thursday: [], Friday: [] };
        sorted.forEach((job, i) => {
            const dayIdx = Math.floor(i / PER_DAY);
            if (dayIdx < DAYS.length) plan[DAYS[dayIdx]].push(job);
        });
        setWeekPlan(plan);
        setStep("review");
    };

    const exportDay = (day: DayKey) => {
        if (!weekPlan) return;
        const rows = weekPlan[day].map((j) => [j.customerName, j.address, j.phone, j.description, `WO-${j.woNumber}`]);
        downloadCsv(`route-${day.toLowerCase()}.csv`, ["Name", "Address", "Phone", "Notes", "Order ID"], rows);
    };

    const exportAll = () => DAYS.forEach((day) => { if (weekPlan && weekPlan[day].length > 0) exportDay(day); });

    if (!isOpen) return null;

    // Jobs visible in main list (exclude held ones)
    const visibleJobs = jobs.filter((j) => !heldIds.has(j.id));
    const selectedCount = selected.size;
    const partsReadySelected = jobs.filter((j) => selected.has(j.id) && j.hasPartsReady).length;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm">
            <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-border">
                    <div>
                        <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                            <Calendar className="h-5 w-5 text-primary" />
                            {step === "select" ? "Build Weekly Route" : "Week Plan — Review & Export"}
                        </h2>
                        <p className="text-sm text-muted-foreground mt-0.5">
                            {step === "select"
                                ? `Select up to ${MAX_STOPS} stops · Parts-ready jobs float to top`
                                : "7 stops per day · Export each day to Circuit/Spoke"}
                        </p>
                    </div>
                    <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-2 rounded-xl hover:bg-muted transition-colors">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Error */}
                {error && (
                    <div className="mx-6 mt-4 bg-red-500/10 border border-red-500/20 rounded-xl p-3 flex items-center gap-2 text-sm text-red-600">
                        <AlertTriangle className="h-4 w-4 flex-shrink-0" />{error}
                    </div>
                )}

                {/* ── STEP 1: SELECT ── */}
                {step === "select" && (
                    <>
                        {/* ── HELD JOBS SECTION ── */}
                        {heldJobs.length > 0 && (
                            <div className="mx-6 mt-4 border border-border rounded-xl overflow-hidden">
                                <button
                                    onClick={() => setShowHeld(!showHeld)}
                                    className="w-full flex items-center justify-between px-4 py-3 bg-muted/40 text-sm font-semibold text-foreground hover:bg-muted/60 transition-colors"
                                >
                                    <span className="flex items-center gap-2">
                                        <Bookmark className="h-4 w-4 text-primary" />
                                        Saved for Later ({heldJobs.length} jobs)
                                        {overdueHeld.length > 0 && (
                                            <span className="inline-flex items-center gap-1 text-xs font-medium text-orange-600 bg-orange-500/10 px-2 py-0.5 rounded-full border border-orange-500/20">
                                                <Bell className="h-3 w-3" />
                                                {overdueHeld.length} overdue 2-week reminder!
                                            </span>
                                        )}
                                    </span>
                                    {showHeld ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                </button>

                                {showHeld && (
                                    <>
                                        <div className="divide-y divide-border max-h-40 overflow-y-auto">
                                            {heldJobs.map((job) => (
                                                <div key={job.id} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${isOverdue(job) ? "bg-orange-500/5" : ""}`}>
                                                    <div className="flex-1 min-w-0">
                                                        <span className="font-medium text-foreground">{job.customerName}</span>
                                                        <span className="text-xs font-mono text-muted-foreground ml-2">WO-{job.woNumber}</span>
                                                        <span className="text-xs text-muted-foreground ml-2">· {job.address}</span>
                                                    </div>
                                                    <div className="flex items-center gap-2 flex-shrink-0">
                                                        {isOverdue(job) ? (
                                                            <span className="inline-flex items-center gap-1 text-xs text-orange-600 bg-orange-500/10 px-2 py-0.5 rounded-full border border-orange-500/20">
                                                                <Bell className="h-3 w-3" />
                                                                {daysHeld(job)}d — 2-week reminder!
                                                            </span>
                                                        ) : (
                                                            <span className="text-xs text-muted-foreground">{daysHeld(job)}d saved</span>
                                                        )}
                                                        <button
                                                            onClick={() => handleRestoreHeld(job)}
                                                            className="text-xs px-2 py-1 rounded-lg border border-border hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                                                            title="Restore to main list"
                                                        >
                                                            Restore
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        {/* Ask Muse: nearby? */}
                                        {selected.size > 0 && (
                                            <div className="px-4 py-2.5 border-t border-border bg-primary/5">
                                                <div className="flex items-center justify-between gap-3">
                                                    <p className="text-xs text-muted-foreground">
                                                        You have {selectedCount} stops selected — ask Muse if any saved jobs are nearby.
                                                    </p>
                                                    <button
                                                        onClick={handleCheckNearby}
                                                        disabled={nearbyLoading}
                                                        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/20 text-primary hover:bg-primary/20 transition-colors disabled:opacity-50 font-medium flex-shrink-0"
                                                    >
                                                        {nearbyLoading ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                                                        Ask Muse: Any nearby?
                                                    </button>
                                                </div>
                                                {nearbyResult && (
                                                    <div className="mt-2 text-xs text-foreground bg-card border border-border rounded-lg p-3 leading-relaxed">
                                                        <p className="font-medium text-primary mb-1 flex items-center gap-1">
                                                            <Sparkles className="h-3 w-3" /> Muse says:
                                                        </p>
                                                        {nearbyResult}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        )}

                        {/* Toolbar */}
                        <div className="flex flex-wrap items-center gap-3 px-6 py-3 border-b border-border bg-muted/30 mt-3">
                            <span className="text-sm font-semibold text-foreground">
                                {selectedCount} / {MAX_STOPS} selected
                                {partsReadySelected > 0 && <span className="ml-2 text-green-600">({partsReadySelected} parts-ready)</span>}
                            </span>
                            <div className="flex gap-2 ml-auto flex-wrap">
                                <button onClick={selectAll} className="text-xs px-3 py-1.5 rounded-lg border border-border hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
                                    Select {Math.min(MAX_STOPS, visibleJobs.length)}
                                </button>
                                <button onClick={clearAll} className="text-xs px-3 py-1.5 rounded-lg border border-border hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
                                    Clear
                                </button>
                                <button
                                    onClick={handleIdentifyOutliers}
                                    disabled={outlierLoading || selectedCount === 0}
                                    className="text-xs px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/20 text-primary hover:bg-primary/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
                                >
                                    {outlierLoading ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                                    Ask Muse: Identify Outliers
                                </button>
                            </div>
                        </div>

                        {/* Outlier Reasoning */}
                        {outlierReason && (
                            <div className="mx-6 mt-3 bg-orange-500/10 border border-orange-500/20 rounded-xl overflow-hidden">
                                <button
                                    onClick={() => setExpandedOutlier(!expandedOutlier)}
                                    className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-medium text-orange-700"
                                >
                                    <span className="flex items-center gap-2">
                                        <Sparkles className="h-4 w-4" />
                                        Muse says: {outlierIds.size} outlier{outlierIds.size !== 1 ? "s" : ""} found — click to save them for later
                                    </span>
                                    {expandedOutlier ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                </button>
                                {expandedOutlier && (
                                    <div className="px-4 pb-3 text-xs text-orange-600 border-t border-orange-500/20 pt-2">
                                        {outlierReason}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Job List */}
                        <div className="flex-1 overflow-y-auto custom-scrollbar">
                            {loading ? (
                                <div className="flex items-center justify-center h-48">
                                    <RefreshCw className="h-8 w-8 text-primary animate-spin" />
                                </div>
                            ) : visibleJobs.length === 0 && heldJobs.length === 0 ? (
                                <div className="flex flex-col items-center justify-center h-48 text-muted-foreground">
                                    <Calendar className="h-10 w-10 mb-3 opacity-30" />
                                    <p className="text-sm">No pending work orders found.</p>
                                </div>
                            ) : visibleJobs.length === 0 ? (
                                <div className="flex flex-col items-center justify-center h-48 text-muted-foreground">
                                    <BookmarkCheck className="h-10 w-10 mb-3 opacity-30" />
                                    <p className="text-sm">All jobs have been saved for later.</p>
                                    <p className="text-xs mt-1">Restore some from the Saved section above.</p>
                                </div>
                            ) : (
                                <table className="w-full text-sm">
                                    <thead className="bg-muted/50 border-b border-border sticky top-0">
                                        <tr>
                                            <th className="w-10 px-4 py-2.5"></th>
                                            <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">WO #</th>
                                            <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Customer</th>
                                            <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide hidden md:table-cell">Address</th>
                                            <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide hidden lg:table-cell">Description</th>
                                            <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Age</th>
                                            <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Status</th>
                                            <th className="w-10 px-3 py-2.5"></th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {visibleJobs.map((job) => {
                                            const isSel = selected.has(job.id);
                                            const isOut = outlierIds.has(job.id);
                                            return (
                                                <tr
                                                    key={job.id}
                                                    className={`transition-colors ${isSel ? "bg-primary/5 hover:bg-primary/10" : "hover:bg-muted/30"} ${isOut ? "border-l-2 border-l-orange-400" : ""}`}
                                                >
                                                    <td className="px-4 py-3 text-center cursor-pointer" onClick={() => toggleSelect(job.id)}>
                                                        {isSel ? <CheckSquare className="h-4 w-4 text-primary mx-auto" /> : <Square className="h-4 w-4 text-muted-foreground mx-auto" />}
                                                    </td>
                                                    <td className="px-3 py-3 font-mono text-xs text-muted-foreground whitespace-nowrap cursor-pointer" onClick={() => toggleSelect(job.id)}>
                                                        WO-{job.woNumber}
                                                    </td>
                                                    <td className="px-3 py-3 font-medium text-foreground whitespace-nowrap cursor-pointer" onClick={() => toggleSelect(job.id)}>
                                                        {job.customerName}
                                                        {isOut && (
                                                            <span className="ml-2 inline-flex items-center gap-1 text-xs text-orange-600 bg-orange-500/10 px-1.5 py-0.5 rounded-full">
                                                                <AlertTriangle className="h-2.5 w-2.5" />Outlier
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-3 text-muted-foreground text-xs max-w-[160px] truncate hidden md:table-cell cursor-pointer" onClick={() => toggleSelect(job.id)}>
                                                        <span className="flex items-center gap-1"><MapPin className="h-3 w-3 flex-shrink-0" />{job.address}</span>
                                                    </td>
                                                    <td className="px-3 py-3 text-muted-foreground text-xs max-w-[180px] truncate hidden lg:table-cell cursor-pointer" onClick={() => toggleSelect(job.id)}>
                                                        {job.description}
                                                    </td>
                                                    <td className="px-3 py-3 text-xs text-muted-foreground whitespace-nowrap cursor-pointer" onClick={() => toggleSelect(job.id)}>
                                                        <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{job.daysSinceCreated}d</span>
                                                    </td>
                                                    <td className="px-3 py-3 cursor-pointer" onClick={() => toggleSelect(job.id)}>
                                                        {job.hasPartsReady ? (
                                                            <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700 bg-green-500/10 border border-green-500/20 px-2 py-0.5 rounded-full">
                                                                <Package className="h-3 w-3" />Parts Ready
                                                            </span>
                                                        ) : (
                                                            <span className="text-xs text-muted-foreground">{job.status}</span>
                                                        )}
                                                    </td>
                                                    {/* Save for Later button */}
                                                    <td className="px-3 py-3">
                                                        <button
                                                            onClick={(e) => { e.stopPropagation(); handleSaveForLater(job); }}
                                                            className={`p-1.5 rounded-lg transition-colors ${isHeld(job.id) ? "text-primary" : "text-muted-foreground hover:text-primary hover:bg-primary/10"}`}
                                                            title={isOut ? "Save outlier for later (will remind you in 2 weeks)" : "Save for later"}
                                                        >
                                                            <Bookmark className="h-4 w-4" />
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            )}
                        </div>

                        {/* Footer */}
                        <div className="flex items-center justify-between px-6 py-4 border-t border-border">
                            <button onClick={onClose} className="px-5 py-2.5 rounded-xl border border-border text-sm text-muted-foreground hover:text-foreground transition-all">
                                Cancel
                            </button>
                            <button
                                onClick={handleAssignWeek}
                                disabled={selectedCount === 0}
                                className="bg-primary text-primary-foreground px-6 py-2.5 rounded-xl flex items-center gap-2 font-semibold text-sm hover:bg-primary/90 active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                            >
                                <Calendar className="h-4 w-4" />
                                Assign {selectedCount} Stops to Week
                            </button>
                        </div>
                    </>
                )}

                {/* ── STEP 2: REVIEW & EXPORT ── */}
                {step === "review" && weekPlan && (
                    <>
                        <div className="flex-1 overflow-y-auto custom-scrollbar p-6 space-y-4">
                            {DAYS.map((day) => (
                                <div key={day} className="bg-background border border-border rounded-xl overflow-hidden">
                                    <div className="flex items-center justify-between px-4 py-3 bg-muted/40 border-b border-border">
                                        <div>
                                            <span className="font-semibold text-foreground text-sm">{day}</span>
                                            <span className="text-xs text-muted-foreground ml-2">{weekPlan[day].length} stop{weekPlan[day].length !== 1 ? "s" : ""}</span>
                                        </div>
                                        {weekPlan[day].length > 0 && (
                                            <button onClick={() => exportDay(day)} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/20 text-primary hover:bg-primary/20 transition-colors font-medium">
                                                <Download className="h-3 w-3" />Export CSV
                                            </button>
                                        )}
                                    </div>
                                    {weekPlan[day].length === 0 ? (
                                        <p className="text-xs text-muted-foreground px-4 py-3">No stops assigned.</p>
                                    ) : (
                                        <div className="divide-y divide-border">
                                            {weekPlan[day].map((job, i) => (
                                                <div key={job.id} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/20">
                                                    <span className="text-xs text-muted-foreground font-mono w-5 text-right">{i + 1}.</span>
                                                    <div className="flex-1 min-w-0">
                                                        <span className="font-medium text-foreground">{job.customerName}</span>
                                                        <span className="text-xs text-muted-foreground ml-2 font-mono">WO-{job.woNumber}</span>
                                                        {job.hasPartsReady && <span className="ml-2 text-xs text-green-600 font-medium">· Parts Ready</span>}
                                                    </div>
                                                    <span className="text-xs text-muted-foreground truncate max-w-[180px] hidden md:block">{job.address}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                        <div className="flex items-center justify-between px-6 py-4 border-t border-border">
                            <button onClick={() => setStep("select")} className="px-5 py-2.5 rounded-xl border border-border text-sm text-muted-foreground hover:text-foreground transition-all">
                                ← Back to Selection
                            </button>
                            <button onClick={exportAll} className="bg-primary text-primary-foreground px-6 py-2.5 rounded-xl flex items-center gap-2 font-semibold text-sm hover:bg-primary/90 active:scale-95 transition-all shadow-sm">
                                <Download className="h-4 w-4" />Export All Days
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};
