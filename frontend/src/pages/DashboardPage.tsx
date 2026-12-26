import React, { useEffect, useState, useCallback } from "react";
import { useAuth } from "../auth/AuthContext";
import { useTenantCustomization } from "../contexts/TenantCustomizationContext";
import { PremiumChart } from "../components/dashboard/PremiumChart";
import { CreateInvoiceModal } from "../components/CreateInvoiceModal";
import { CustomerSearchSelect } from "../components/common/CustomerSearchSelect";
import { apiClient } from "../services/apiClient";
import { workOrderService } from "../services/workOrderService";
import { customerService } from "../services/customerService";
import { authService } from "../services/authService";
import { invoiceService } from "../services/invoiceService";
import { WorkOrderDto } from "../types/field";
import { CustomerDto } from "../types/customer";
import {
    RefreshCw, PlusCircle, Phone, MapPin, Receipt, Search,
    Wrench, BarChart3, LayoutGrid, Save, UserPlus, Sparkles, Clock, CalendarRange, Upload, Download
} from "lucide-react";
import { format, subMonths } from "date-fns";
import { toast } from "react-hot-toast";
import { useNavigate } from "react-router-dom";

interface ChartDataPoint { name: string; value: number; secondaryValue?: number }
interface DashboardMetrics {
    totalQuotations: number;
    totalQuotationValue: number;
    pendingQuotations: number;
    revenueOverTime: ChartDataPoint[];
    workOrdersByStatus: ChartDataPoint[];
    quotationsByStatus: ChartDataPoint[];
    topCustomersByRevenue: ChartDataPoint[];
    jobsCompletedOverTime: ChartDataPoint[];
    invoiceStatusBreakdown: ChartDataPoint[];
}

const statusBadgeClass = (st: string) => {
    if (st === "Completed" || st === "Approved") return "bg-emerald-50 text-emerald-800 border-emerald-300";
    if (st === "InProgress") return "bg-blue-50 text-primary border-blue-300";
    if (st === "WaitingForParts" || st === "PendingQuote") return "bg-amber-50 text-amber-900 border-amber-300";
    if (st === "NotDone") return "bg-orange-50 text-orange-900 border-orange-300";
    return "bg-slate-100 text-slate-800 border-slate-300";
};

export const DashboardPage: React.FC = () => {
    const { hasRole, isGuestSandbox, setSaveModalOpen } = useAuth();
    const { labels, customFields, profile } = useTenantCustomization();
    const navigate = useNavigate();

    const isAdminOrMgr = hasRole(["Admin", "Manager", "SuperAdmin"]);

    // Tab: 'cockpit' (default 1-screen zero-hop workspace!) vs 'charts' (executive analytics)
    const [tab, setTab] = useState<"cockpit" | "charts">("cockpit");
    const [loading, setLoading] = useState(true);
    const [workOrders, setWorkOrders] = useState<WorkOrderDto[]>([]);
    const [customers, setCustomers] = useState<CustomerDto[]>([]);
    const [technicians, setTechnicians] = useState<any[]>([]);
    const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);

    // Filter state on 1-Screen Cockpit
    const [filter, setFilter] = useState<"active" | "priority" | "today" | "waiting" | "completed">("active");
    const [searchText, setSearchText] = useState("");

    // Right split-pane state: either inspecting an existing job OR creating a new job inline (0 page leaves!)
    const [drawerMode, setDrawerMode] = useState<"inspect" | "create">("inspect");
    const [selectedJobId, setSelectedJobId] = useState<number | null>(null);

    // Inline Create Job + Optional Quick New Customer state
    const [inlineNewCustMode, setInlineNewCustMode] = useState(false);
    const [selectedCustId, setSelectedCustId] = useState<number>(0);
    const [newCustName, setNewCustName] = useState("");
    const [newCustPhone, setNewCustPhone] = useState("");
    const [newCustAddr, setNewCustAddr] = useState("");
    const [newJobDesc, setNewJobDesc] = useState("");
    const [newJobDate, setNewJobDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
    const [newJobTechId, setNewJobTechId] = useState<string>("");
    const [customFieldValues, setCustomFieldValues] = useState<Record<string, string>>({});
    const [submitting, setSubmitting] = useState(false);

    // Inspector editable notes
    const [editNotes, setEditNotes] = useState("");

    // 1-Click Invoice Modal
    const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
    const [invoiceModalProps, setInvoiceModalProps] = useState<{ workOrderId?: number; customerId?: number; laborCost?: number }>({});

    const loadAllData = useCallback(async () => {
        try {
            setLoading(true);
            if (isAdminOrMgr) {
                const startDate = format(subMonths(new Date(), 6), "yyyy-MM-dd");
                const endDate = format(new Date(), "yyyy-MM-dd");
                const [wos, custs, users, execRes] = await Promise.all([
                    workOrderService.getAll().catch(() => []),
                    customerService.getAll().catch(() => []),
                    authService.getUsers().catch(() => []),
                    apiClient.get("/Dashboard/metrics", { params: { startDate, endDate } }).catch(() => ({ data: null })),
                ]);
                const woList = Array.isArray(wos) ? wos : [];
                setWorkOrders(woList);
                const cList = Array.isArray(custs) ? custs : [];
                setCustomers(cList);
                if (cList.length > 0 && selectedCustId === 0) {
                    setSelectedCustId(cList[0].id);
                }
                const techList = Array.isArray(users)
                    ? users.filter((u: any) => !u.roles || u.roles.some((r: string) => ["Technician", "Admin", "Manager", "Engineer", "Worker"].includes(r)))
                    : [];
                setTechnicians(techList);
                setMetrics(execRes.data);

                if (woList.length > 0 && selectedJobId === null) {
                    setSelectedJobId(woList[0].id);
                    setEditNotes(woList[0].technicianNotes || "");
                }
            } else {
                const myJobs = await workOrderService.getMyJobs().catch(() => []);
                setWorkOrders(Array.isArray(myJobs) ? myJobs : []);
            }
        } finally {
            setLoading(false);
        }
    }, [isAdminOrMgr]);

    useEffect(() => {
        loadAllData();
        const onRefresh = () => loadAllData();
        window.addEventListener("fzp-data-refresh", onRefresh);
        return () => window.removeEventListener("fzp-data-refresh", onRefresh);
    }, [loadAllData]);

    const selectedJob = workOrders.find((w) => w.id === selectedJobId) || workOrders[0] || null;

    useEffect(() => {
        if (selectedJob) {
            setEditNotes(selectedJob.technicianNotes || "");
        }
    }, [selectedJob?.id]);

    // Technician-only simplified 1-screen truck dashboard
    if (!isAdminOrMgr) {
        const activeStops = workOrders.filter((w) => w.status !== "Completed" && w.status !== "Approved" && w.status !== "Cancelled");
        return (
            <div className="max-w-4xl mx-auto space-y-5">
                <div className="bg-white border-2 border-slate-200 rounded-2xl p-5 flex items-center justify-between flex-wrap gap-3">
                    <div>
                        <p className="text-xs font-extrabold uppercase tracking-wider text-primary">Truck Simple View</p>
                        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                            Today&apos;s Assigned Stops ({activeStops.length})
                        </h1>
                    </div>
                    <button
                        onClick={() => navigate("/my-jobs")}
                        className="px-5 py-3 rounded-xl bg-primary text-white font-extrabold text-base min-h-[42px]"
                    >
                        Open Full Truck Sheet &rarr;
                    </button>
                </div>

                {activeStops.length === 0 ? (
                    <div className="bg-white border-2 border-slate-200 rounded-2xl p-10 text-center text-slate-600 font-semibold">
                        No open stops assigned right now.
                    </div>
                ) : (
                    <div className="space-y-3.5">
                        {activeStops.map((job) => (
                            <div key={job.id} className="bg-white border-2 border-slate-300 rounded-2xl p-5 space-y-3 shadow-xs">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <span className="font-mono text-sm font-extrabold bg-primary text-white px-3 py-1 rounded-lg">
                                        WO-{String(job.id).padStart(4, "0")}
                                    </span>
                                    <span className={`text-sm font-extrabold border px-3 py-1 rounded-full ${statusBadgeClass(job.status)}`}>
                                        {job.status}
                                    </span>
                                </div>
                                <h2 className="text-xl font-extrabold text-slate-900">{job.customerName}</h2>
                                <p className="text-base text-slate-700 font-medium">{job.description}</p>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                                    {job.customerPhone && (
                                        <a
                                            href={`tel:${job.customerPhone}`}
                                            className="py-3.5 px-4 rounded-xl border-2 border-slate-300 text-slate-900 font-extrabold text-center flex items-center justify-center gap-2 min-h-[52px]"
                                        >
                                            <Phone className="h-5 w-5 text-primary" /> Call Customer
                                        </a>
                                    )}
                                    {job.customerAddress && (
                                        <a
                                            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(job.customerAddress)}`}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="py-3.5 px-4 rounded-xl border-2 border-slate-300 text-slate-900 font-extrabold text-center flex items-center justify-center gap-2 min-h-[52px]"
                                        >
                                            <MapPin className="h-5 w-5 text-orange-600" /> GPS Map
                                        </a>
                                    )}
                                    <button
                                        onClick={() => navigate(`/job/${job.id}`)}
                                        className="py-3.5 px-4 rounded-xl bg-primary text-white font-extrabold text-center flex items-center justify-center gap-2 min-h-[52px]"
                                    >
                                        <Wrench className="h-5 w-5" /> Open &amp; Complete
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    // Counts for 1-screen filter pills
    const todayIso = format(new Date(), "yyyy-MM-dd");
    const activeJobs = workOrders.filter((w) => !["Completed", "Approved", "Cancelled"].includes(w.status));
    const priorityJobs = workOrders.filter((w) => !["Completed", "Approved", "Cancelled"].includes(w.status) && (!w.scheduledDate || !w.technicianId || w.isPriority || w.status === "NotDone"));
    const todayJobs = workOrders.filter((w) => w.scheduledDate && w.scheduledDate.slice(0, 10) === todayIso && w.status !== "Completed");
    const waitingJobs = workOrders.filter((w) => w.status === "WaitingForParts" || w.status === "PendingQuote");
    const completedJobs = workOrders.filter((w) => w.status === "Completed" || w.status === "Approved");

    const filteredList = (
        filter === "priority" ? priorityJobs :
        filter === "today" ? todayJobs :
        filter === "waiting" ? waitingJobs :
        filter === "completed" ? completedJobs :
        activeJobs
    ).filter((w) => {
        if (!searchText.trim()) return true;
        const q = searchText.toLowerCase();
        return (
            (w.customerName || "").toLowerCase().includes(q) ||
            (w.description || "").toLowerCase().includes(q) ||
            `wo-${w.id}`.includes(q)
        );
    });

    const handleInlineUpdate = async (wo: WorkOrderDto, patch: Partial<WorkOrderDto> & { clearScheduledDate?: boolean }) => {
        try {
            await workOrderService.update(wo.id, {
                id: wo.id,
                description: patch.description ?? wo.description,
                status: patch.status ?? wo.status,
                scheduledDate: patch.scheduledDate !== undefined ? patch.scheduledDate : wo.scheduledDate,
                clearScheduledDate: patch.clearScheduledDate,
                technicianId: patch.technicianId !== undefined ? patch.technicianId : wo.technicianId,
                technicianNotes: patch.technicianNotes !== undefined ? patch.technicianNotes : wo.technicianNotes,
            });
            toast.success(`Updated WO-${String(wo.id).padStart(4, "0")}`);
            loadAllData();
        } catch (err: any) {
            toast.error(err.response?.data?.error || "Could not update job.");
        }
    };

    const handleCreateJobOnOneScreen = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newJobDesc.trim()) {
            toast.error("Please enter what service is needed.");
            return;
        }
        setSubmitting(true);
        try {
            let cid = selectedCustId;
            if (inlineNewCustMode || customers.length === 0) {
                if (!newCustName.trim()) {
                    toast.error("Please enter the customer name.");
                    setSubmitting(false);
                    return;
                }
                const createdCust = await customerService.create({
                    name: newCustName.trim(),
                    companyName: newCustName.trim(),
                    phone: newCustPhone.trim(),
                    address: newCustAddr.trim(),
                    email: "",
                    taxNumber: "",
                } as any);
                cid = createdCust.id;
            }

            const customSummary = Object.entries(customFieldValues)
                .filter(([, val]) => val && val.trim())
                .map(([k, val]) => {
                    const def = customFields.find((f) => f.key === k);
                    return `${def?.label || k}: ${val.trim()}`;
                })
                .join(" | ");

            const fullDesc = customSummary ? `${newJobDesc.trim()} [${customSummary}]` : newJobDesc.trim();

            const createdWo: any = await workOrderService.create({
                customerId: cid,
                description: fullDesc,
                scheduledDate: newJobDate ? `${newJobDate}T09:00:00` : undefined,
                technicianId: newJobTechId || null,
            });

            toast.success("Job created & added to your board!");
            setNewJobDesc("");
            setNewCustName("");
            setNewCustPhone("");
            setNewCustAddr("");
            setCustomFieldValues({});
            setInlineNewCustMode(false);
            setDrawerMode("inspect");
            await loadAllData();
            if (createdWo?.id) setSelectedJobId(createdWo.id);
        } catch (err: any) {
            toast.error(err.response?.data?.error || "Failed to create job.");
        } finally {
            setSubmitting(false);
        }
    };

    const handleOpenInvoice = async (woId: number) => {
        try {
            const preview = await invoiceService.getPreviewFromJob(woId);
            setInvoiceModalProps({
                workOrderId: woId,
                customerId: preview.customerId,
                laborCost: preview.laborCost,
            });
            setInvoiceModalOpen(true);
        } catch {
            const wo = workOrders.find((w) => w.id === woId);
            setInvoiceModalProps({ workOrderId: woId, customerId: wo?.customerId });
            setInvoiceModalOpen(true);
        }
    };

    return (
        <div className="space-y-2.5">
            <CreateInvoiceModal
                isOpen={invoiceModalOpen}
                onClose={() => setInvoiceModalOpen(false)}
                onSuccess={() => {
                    setInvoiceModalOpen(false);
                    loadAllData();
                }}
                {...invoiceModalProps}
            />

            {/* ONE compact command bar: all 5 status pills always visible & never overlapped across sidebar toggle */}
            <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                    <div className="hidden 2xl:flex items-center gap-2 shrink-0">
                        <h1 className="text-base font-extrabold text-slate-900 truncate max-w-[240px]">
                            {profile?.companyName || "Operations Command Center"}
                        </h1>
                        {isGuestSandbox && (
                            <span className="text-[11px] font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-full whitespace-nowrap">
                                Live demo
                            </span>
                        )}
                    </div>
                    {tab === "cockpit" && (
                        <div className="flex flex-wrap items-center gap-1 xl:gap-1.5">
                            {([
                                { key: "active", label: "Active", count: activeJobs.length },
                                { key: "priority", label: "Dispatch", count: priorityJobs.length },
                                { key: "today", label: "Today", count: todayJobs.length },
                                { key: "waiting", label: "Parts", count: waitingJobs.length },
                                { key: "completed", label: "Done", count: completedJobs.length },
                            ] as const).map((pill) => (
                                <button
                                    key={pill.key}
                                    type="button"
                                    onClick={() => setFilter(pill.key)}
                                    className={`shrink-0 h-8 px-2 xl:px-2.5 rounded-lg text-xs font-extrabold border transition-all inline-flex items-center gap-1 whitespace-nowrap ${
                                        filter === pill.key
                                            ? "bg-primary text-white border-primary"
                                            : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
                                    }`}
                                >
                                    <span>{pill.label}</span>
                                    <span className={`px-1.5 rounded-full text-[11px] font-mono ${filter === pill.key ? "bg-white/20 text-white" : "bg-slate-100 text-slate-800"}`}>
                                        {pill.count}
                                    </span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                    <div className="inline-flex shrink-0 bg-slate-100 border border-slate-300 rounded-lg p-0.5">
                        <button
                            type="button"
                            onClick={() => setTab("cockpit")}
                            className={`h-7 px-2 xl:px-2.5 rounded-md text-xs font-extrabold flex items-center gap-1 whitespace-nowrap ${tab === "cockpit" ? "bg-white text-primary shadow-2xs" : "text-slate-600"}`}
                        >
                            <LayoutGrid className="h-3.5 w-3.5" />
                            <span>1-Screen</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setTab("charts")}
                            className={`h-7 px-2 xl:px-2.5 rounded-md text-xs font-bold flex items-center gap-1 whitespace-nowrap ${tab === "charts" ? "bg-white text-primary shadow-2xs" : "text-slate-600"}`}
                        >
                            <BarChart3 className="h-3.5 w-3.5" />
                            <span>Charts</span>
                        </button>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate("/import")}
                        title="Test 1-Click Sample CSV Import or upload your jobs"
                        className="hidden xl:inline-flex shrink-0 h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-extrabold items-center gap-1 whitespace-nowrap"
                    >
                        <Upload className="h-3.5 w-3.5 text-primary" />
                        <span>Import CSV</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate("/invoices?qb=1")}
                        title="Export QuickBooks Online CSV or Desktop IIF"
                        className="hidden 2xl:inline-flex shrink-0 h-8 px-2.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-extrabold items-center gap-1 whitespace-nowrap"
                    >
                        <Download className="h-3.5 w-3.5 text-emerald-700" />
                        <span>QuickBooks</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate("/work-orders")}
                        className="hidden 2xl:inline-flex shrink-0 h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-extrabold items-center gap-1 whitespace-nowrap"
                    >
                        <CalendarRange className="h-3.5 w-3.5 text-primary" />
                        <span>Schedule Board</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setTab("cockpit");
                            setDrawerMode("create");
                        }}
                        className="shrink-0 h-8 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap"
                    >
                        <PlusCircle className="h-3.5 w-3.5" />
                        <span>New Job</span>
                    </button>
                    <button
                        type="button"
                        onClick={loadAllData}
                        className="shrink-0 h-8 w-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center"
                        title="Refresh board"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin text-primary" : ""}`} />
                    </button>
                </div>
            </div>

            {tab === "cockpit" ? (
                <>
                    {/* SINGLE-SCREEN SPLIT COCKPIT: Left = Live Dispatch List | Right = Inline Create / Job Inspector */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:h-[calc(100vh-9rem)] lg:min-h-[440px]">
                        {/* LEFT 7 COLS: High-Contrast Master Jobs List with Inline Controls */}
                        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col lg:h-full min-h-[320px]">
                            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
                                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 whitespace-nowrap">
                                    {labels.workOrders || "Jobs & Dispatch"} ({filteredList.length})
                                </span>
                                <div className="flex items-center gap-2 ml-auto">
                                    <div className="relative">
                                        <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                        <input
                                            type="text"
                                            value={searchText}
                                            onChange={(e) => setSearchText(e.target.value)}
                                            placeholder="Filter jobs..."
                                            className="h-7 w-28 sm:w-32 xl:w-44 2xl:w-52 bg-white border border-slate-300 rounded-lg pl-7 pr-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-primary"
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => window.dispatchEvent(new CustomEvent("fzp-toggle-muse"))}
                                        className="text-xs font-extrabold text-primary hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                                    >
                                        <Sparkles className="h-3.5 w-3.5 text-orange-500" />
                                        <span className="hidden xl:inline">Dispatch with Muse AI</span>
                                        <span className="xl:hidden">Muse AI</span>
                                    </button>
                                </div>
                            </div>

                            {filteredList.length === 0 ? (
                                <div className="p-10 text-center space-y-3">
                                    <p className="text-base font-bold text-slate-700">No jobs in this filter.</p>
                                    <button
                                        type="button"
                                        onClick={() => setDrawerMode("create")}
                                        className="px-4 py-2.5 rounded-xl bg-primary text-white text-sm font-extrabold"
                                    >
                                        + Create a Job Right Here
                                    </button>
                                </div>
                            ) : (
                                <div className="flex-1 min-h-0 divide-y divide-slate-200 overflow-y-auto custom-scrollbar">
                                    {filteredList.map((wo) => {
                                        const isSelected = drawerMode === "inspect" && selectedJob?.id === wo.id;
                                        return (
                                            <div
                                                key={wo.id}
                                                onClick={() => {
                                                    setSelectedJobId(wo.id);
                                                    setDrawerMode("inspect");
                                                }}
                                                className={`px-3 py-2.5 xl:px-4 xl:py-3 cursor-pointer transition-colors ${
                                                    isSelected ? "bg-blue-50/90 border-l-4 border-l-primary" : "hover:bg-slate-50"
                                                }`}
                                            >
                                                <div className="flex flex-wrap items-start justify-between gap-2 mb-1.5">
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <span className="font-mono text-xs font-extrabold text-primary bg-blue-100 px-2.5 py-0.5 rounded-md">
                                                                WO-{String(wo.id).padStart(4, "0")}
                                                            </span>
                                                            {wo.isPriority && (
                                                                <span className="text-xs font-extrabold bg-orange-100 text-orange-900 px-2 py-0.5 rounded-md">
                                                                    PRIORITY
                                                                </span>
                                                            )}
                                                            <h3 className="text-base font-extrabold text-slate-900 truncate">
                                                                {wo.customerName || "Service Client"}
                                                            </h3>
                                                        </div>
                                                        <p className="text-sm text-slate-700 font-medium mt-0.5 line-clamp-1">
                                                            {wo.description}
                                                        </p>
                                                    </div>

                                                    <span className={`text-xs font-extrabold border px-2.5 py-1 rounded-full shrink-0 ${statusBadgeClass(wo.status)}`}>
                                                        {wo.status === "WaitingForParts" ? "Waiting Parts" : wo.status}
                                                    </span>
                                                </div>

                                                {/* Inline 1-Click Tech Assign + Schedule Date (Zero Modal Hopping!) */}
                                                <div
                                                    className="flex flex-wrap items-center gap-2 pt-1"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    <select
                                                        aria-label={`Assign technician for WO-${wo.id}`}
                                                        value={wo.technicianId || ""}
                                                        onChange={(e) => {
                                                            const tid = e.target.value || null;
                                                            handleInlineUpdate(wo, {
                                                                technicianId: tid,
                                                                status: tid && (wo.status === "Created" || wo.status === "Unscheduled") ? "Assigned" : wo.status,
                                                            });
                                                        }}
                                                        className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-bold text-slate-900 h-8"
                                                    >
                                                        <option value="">Unassigned (Pick Tech)</option>
                                                        {technicians.map((t: any) => (
                                                            <option key={t.id} value={t.id}>
                                                                {t.fullName || t.email}
                                                            </option>
                                                        ))}
                                                    </select>

                                                    <input
                                                        type="date"
                                                        aria-label={`Schedule date for WO-${wo.id}`}
                                                        value={wo.scheduledDate ? wo.scheduledDate.slice(0, 10) : ""}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            handleInlineUpdate(wo, {
                                                                scheduledDate: val ? `${val}T09:00:00` : null,
                                                                clearScheduledDate: !val,
                                                            });
                                                        }}
                                                        className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-semibold text-slate-900 h-8"
                                                    />

                                                    {wo.customerPhone && (
                                                        <a
                                                            href={`tel:${wo.customerPhone}`}
                                                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 inline-flex items-center gap-1 h-8"
                                                        >
                                                            <Phone className="h-3.5 w-3.5 text-primary" />
                                                            <span>{wo.customerPhone}</span>
                                                        </a>
                                                    )}

                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenInvoice(wo.id)}
                                                        className="ml-auto px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-blue-100 text-primary text-xs font-extrabold inline-flex items-center gap-1 h-8"
                                                    >
                                                        <Receipt className="h-3.5 w-3.5" />
                                                        <span>Invoice</span>
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* RIGHT 5 COLS: Inline Split-Pane Job Creator OR Selected Job Inspector */}
                        <div className="lg:col-span-5 bg-white border-2 border-blue-200 rounded-xl p-3.5 xl:p-4 lg:h-full lg:overflow-y-auto custom-scrollbar">
                            {drawerMode === "create" ? (
                                <form onSubmit={handleCreateJobOnOneScreen} className="space-y-4">
                                    <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                                        <div>
                                            <span className="text-xs font-extrabold uppercase tracking-wider text-orange-700">
                                                1-Screen Quick Dispatch
                                            </span>
                                            <h2 className="text-lg font-extrabold text-slate-900">
                                                Create Customer &amp; Job Together
                                            </h2>
                                        </div>
                                        {selectedJob && (
                                            <button
                                                type="button"
                                                onClick={() => setDrawerMode("inspect")}
                                                className="text-xs font-bold text-slate-600 hover:text-slate-900 underline"
                                            >
                                                Cancel
                                            </button>
                                        )}
                                    </div>

                                    {/* Customer Picker or Inline Quick-Add */}
                                    <div className="space-y-2.5">
                                        <div className="flex items-center justify-between">
                                            <label className="text-sm font-extrabold text-slate-800">
                                                1. Select {labels.customers || "Customer"}
                                            </label>
                                            <button
                                                type="button"
                                                onClick={() => setInlineNewCustMode((v) => !v)}
                                                className="text-xs font-extrabold text-primary hover:underline inline-flex items-center gap-1"
                                            >
                                                <UserPlus className="h-3.5 w-3.5" />
                                                <span>{inlineNewCustMode ? "Pick Existing Customer" : "+ Add New Customer Here"}</span>
                                            </button>
                                        </div>

                                        {!inlineNewCustMode && customers.length > 0 ? (
                                            <CustomerSearchSelect
                                                customers={customers}
                                                value={selectedCustId || ""}
                                                placeholder="Search customer by name, phone, or address..."
                                                onChange={(cid) => setSelectedCustId(cid ? Number(cid) : 0)}
                                            />
                                        ) : (
                                            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-300 space-y-2.5">
                                                <input
                                                    type="text"
                                                    required
                                                    value={newCustName}
                                                    onChange={(e) => setNewCustName(e.target.value)}
                                                    placeholder="Customer or Business Name *"
                                                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-base"
                                                />
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                    <input
                                                        type="tel"
                                                        value={newCustPhone}
                                                        onChange={(e) => setNewCustPhone(e.target.value)}
                                                        placeholder="Phone (207) 555-0100"
                                                        className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm"
                                                    />
                                                    <input
                                                        type="text"
                                                        value={newCustAddr}
                                                        onChange={(e) => setNewCustAddr(e.target.value)}
                                                        placeholder="Service Address"
                                                        className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm"
                                                    />
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    <div>
                                        <label className="block text-sm font-extrabold text-slate-800 mb-1">
                                            2. Service / Repair Needed
                                        </label>
                                        <textarea
                                            required
                                            rows={2}
                                            value={newJobDesc}
                                            onChange={(e) => setNewJobDesc(e.target.value)}
                                            placeholder="Describe problem, equipment, or maintenance requested..."
                                            className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-base text-slate-900 resize-none"
                                        />
                                    </div>

                                    {/* Per-Company Custom Workflow Fields! */}
                                    {customFields.length > 0 && (
                                        <div className="space-y-2.5 p-3.5 rounded-xl bg-blue-50/60 border border-blue-200">
                                            <p className="text-xs font-extrabold uppercase tracking-wider text-primary">
                                                Custom Shop Workflow Fields
                                            </p>
                                            {customFields.map((cf) => (
                                                <div key={cf.key}>
                                                    <label className="block text-xs font-bold text-slate-700 mb-1">{cf.label}</label>
                                                    <input
                                                        type="text"
                                                        value={customFieldValues[cf.key] || ""}
                                                        onChange={(e) =>
                                                            setCustomFieldValues((prev) => ({ ...prev, [cf.key]: e.target.value }))
                                                        }
                                                        placeholder={`Enter ${cf.label}...`}
                                                        className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-sm font-extrabold text-slate-800 mb-1">
                                                3. Assign {labels.technicians || "Tech"}
                                            </label>
                                            <select
                                                value={newJobTechId}
                                                onChange={(e) => setNewJobTechId(e.target.value)}
                                                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-bold text-slate-900 min-h-[44px]"
                                            >
                                                <option value="">Leave Unassigned</option>
                                                {technicians.map((t: any) => (
                                                    <option key={t.id} value={t.id}>
                                                        {t.fullName || t.email}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-sm font-extrabold text-slate-800 mb-1">
                                                4. Schedule Date
                                            </label>
                                            <input
                                                type="date"
                                                value={newJobDate}
                                                onChange={(e) => setNewJobDate(e.target.value)}
                                                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-bold text-slate-900 min-h-[44px]"
                                            />
                                        </div>
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="w-full py-3.5 px-5 rounded-xl bg-primary hover:bg-primary/90 text-white font-extrabold text-base min-h-[52px] shadow-xs"
                                    >
                                        {submitting ? "Creating..." : "Create & Dispatch Job Now"}
                                    </button>
                                </form>
                            ) : selectedJob ? (
                                <div className="space-y-3">
                                    <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2">
                                        <div>
                                            <span className="font-mono text-xs font-extrabold text-primary">
                                                INLINE INSPECTOR &middot; WO-{String(selectedJob.id).padStart(4, "0")}
                                            </span>
                                            <h2 className="text-xl font-extrabold text-slate-900 mt-0.5">
                                                {selectedJob.customerName}
                                            </h2>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setDrawerMode("create")}
                                            className="px-3 py-1.5 rounded-lg bg-orange-50 border border-orange-200 text-orange-900 text-xs font-extrabold hover:bg-orange-100"
                                        >
                                            + New Job
                                        </button>
                                    </div>

                                    {/* Direct Contact & GPS Buttons */}
                                    <div className="flex flex-wrap gap-2">
                                        {selectedJob.customerPhone && (
                                            <a
                                                href={`tel:${selectedJob.customerPhone}`}
                                                className="flex-1 py-2.5 px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-sm font-bold text-slate-900 inline-flex items-center justify-center gap-1.5 min-h-[42px]"
                                            >
                                                <Phone className="h-4 w-4 text-primary" />
                                                <span>{selectedJob.customerPhone}</span>
                                            </a>
                                        )}
                                        {selectedJob.customerAddress && (
                                            <a
                                                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedJob.customerAddress)}`}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="flex-1 py-2.5 px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-sm font-bold text-slate-900 inline-flex items-center justify-center gap-1.5 min-h-[42px]"
                                            >
                                                <MapPin className="h-4 w-4 text-orange-600" />
                                                <span className="truncate">Map Directions</span>
                                            </a>
                                        )}
                                    </div>

                                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                                        <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-1">Service Description</p>
                                        <p className="text-base font-semibold text-slate-900">{selectedJob.description}</p>
                                        {selectedJob.customerAddress && (
                                            <p className="text-xs text-slate-600 mt-1.5">{selectedJob.customerAddress}</p>
                                        )}
                                    </div>

                                    {/* 1-Tap Status Buttons */}
                                    <div>
                                        <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                                            1-Click Update Job Stage
                                        </p>
                                        <div className="grid grid-cols-3 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => handleInlineUpdate(selectedJob, { status: "InProgress" })}
                                                className={`py-2.5 px-2 rounded-xl border text-xs font-extrabold min-h-[42px] ${
                                                    selectedJob.status === "InProgress"
                                                        ? "bg-primary text-white border-primary"
                                                        : "bg-white text-slate-800 border-slate-300 hover:bg-slate-100"
                                                }`}
                                            >
                                                In Progress
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleInlineUpdate(selectedJob, { status: "WaitingForParts" })}
                                                className={`py-2.5 px-2 rounded-xl border text-xs font-extrabold min-h-[42px] ${
                                                    selectedJob.status === "WaitingForParts"
                                                        ? "bg-amber-600 text-white border-amber-600"
                                                        : "bg-white text-slate-800 border-slate-300 hover:bg-slate-100"
                                                }`}
                                            >
                                                Waiting Parts
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleInlineUpdate(selectedJob, { status: "Completed" })}
                                                className={`py-2.5 px-2 rounded-xl border text-xs font-extrabold min-h-[42px] ${
                                                    selectedJob.status === "Completed"
                                                        ? "bg-emerald-700 text-white border-emerald-700"
                                                        : "bg-white text-slate-800 border-slate-300 hover:bg-slate-100"
                                                }`}
                                            >
                                                Completed
                                            </button>
                                        </div>
                                    </div>

                                    {/* Inline Notes Save */}
                                    <div>
                                        <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                                            Field &amp; Equipment Notes
                                        </label>
                                        <textarea
                                            rows={2}
                                            value={editNotes}
                                            onChange={(e) => setEditNotes(e.target.value)}
                                            placeholder="Add parts used, serial number, or gate notes..."
                                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 resize-none"
                                        />
                                        <div className="flex justify-end mt-1.5">
                                            <button
                                                type="button"
                                                onClick={() => handleInlineUpdate(selectedJob, { technicianNotes: editNotes })}
                                                className="text-xs font-extrabold text-primary hover:underline"
                                            >
                                                Save Notes
                                            </button>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                                        <button
                                            type="button"
                                            onClick={() => navigate(`/job/${selectedJob.id}`)}
                                            className="py-3 px-3 rounded-xl border-2 border-slate-300 hover:border-primary text-slate-900 font-extrabold text-sm flex items-center justify-center gap-1.5 min-h-[42px]"
                                        >
                                            <Wrench className="h-4 w-4 text-primary" />
                                            <span>Job Details &amp; Photos</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleOpenInvoice(selectedJob.id)}
                                            className="py-3 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm flex items-center justify-center gap-1.5 min-h-[42px]"
                                        >
                                            <Receipt className="h-4 w-4" />
                                            <span>Create Invoice</span>
                                        </button>
                                    </div>

                                    {isGuestSandbox && (
                                        <button
                                            type="button"
                                            onClick={() => setSaveModalOpen(true)}
                                            className="w-full py-2.5 px-4 rounded-xl bg-orange-50 border border-orange-300 text-orange-950 text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-orange-100"
                                        >
                                            <Save className="h-3.5 w-3.5 text-orange-600" />
                                            <span>Happy with this workflow? Save Workspace via Email &rarr;</span>
                                        </button>
                                    )}
                                </div>
                            ) : (
                                <div className="py-8 text-center space-y-3">
                                    <Clock className="h-8 w-8 text-slate-400 mx-auto" />
                                    <p className="text-sm font-bold text-slate-700">Select any job on the left or create a new stop.</p>
                                    <button
                                        type="button"
                                        onClick={() => setDrawerMode("create")}
                                        className="px-4 py-2.5 rounded-xl bg-primary text-white text-sm font-extrabold"
                                    >
                                        + New Job (1-Screen)
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </>
            ) : (
                /* Tab 2: Executive Charts & Revenue Analytics */
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <div className="bg-white border border-slate-200 rounded-2xl p-5">
                        <PremiumChart
                            title="Revenue Trend (Last 6 Months)"
                            defaultType="area"
                            valuePrefix="$"
                            data={metrics?.revenueOverTime || []}
                        />
                    </div>
                    <div className="bg-white border border-slate-200 rounded-2xl p-5">
                        <PremiumChart
                            title="Jobs by Status"
                            defaultType="bar"
                            data={metrics?.workOrdersByStatus || []}
                        />
                    </div>
                </div>
            )}
        </div>
    );
};
