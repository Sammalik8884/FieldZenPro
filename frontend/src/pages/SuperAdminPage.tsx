import React, { useState, useEffect } from "react";
import { apiClient } from "../services/apiClient";
import { useTenantCustomization, CustomFieldDef, EnabledModulesMap, TenantLabelsMap } from "../contexts/TenantCustomizationContext";
import {
    Crown, Plus, Search, Settings2, ExternalLink, Copy, Trash2, PauseCircle,
    PlayCircle, CheckCircle2, Building2, X, Loader2
} from "lucide-react";
import { toast } from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { SuperAdminEngagement } from "./SuperAdminEngagement";
import { SuperAdminTrialTracker } from "./SuperAdminTrialTracker";
import { SuperAdminMuseLimits } from "./SuperAdminMuseLimits";

interface ManagedCompany {
    tenantId: number;
    companyName: string;
    contactPerson: string;
    companyEmail: string;
    phone: string;
    address: string;
    city: string;
    state: string;
    zip: string;
    tradePreset: string;
    uiMode: "simple" | "full";
    brandColor: string;
    customizationJson: string;
    adminNotes: string;
    subscriptionPlan: string;
    createdAt: string;
    isActive: boolean;
    userCount: number;
    workOrderCount: number;
    customerCount: number;
    magicLinkUrl: string;
    museCustomMonthlyLimit?: number | null;
    museUsedThisMonth?: number;
}

const DEFAULT_MODULES: EnabledModulesMap = {
    quotes: true,
    contracts: false,
    inventory: false,
    procurement: false,
    assets: false,
    checklists: false,
    payroll: false,
    chaseList: true,
    museAi: true,
};

const DEFAULT_LABELS: TenantLabelsMap = {
    workOrders: "Jobs & Dispatch",
    customers: "Customers",
    assets: "Equipment",
    technicians: "Technicians",
};

export const SuperAdminPage: React.FC = () => {
    const { impersonateTenant } = useTenantCustomization();
    const navigate = useNavigate();

    const [companies, setCompanies] = useState<ManagedCompany[]>([]);
    const [loading, setLoading] = useState(true);
    const [view, setView] = useState<"companies" | "engagement" | "tracker" | "muse">("companies");
    const [search, setSearch] = useState("");
    const [tradeFilter, setTradeFilter] = useState("all");

    // Add New Company Modal
    const [showCreate, setShowCreate] = useState(false);
    const [creating, setCreating] = useState(false);
    const [newForm, setNewForm] = useState({
        companyName: "",
        contactPerson: "",
        adminEmail: "",
        adminPassword: "Welcome@123",
        phone: "",
        address: "",
        city: "",
        state: "",
        tradePreset: "general",
        uiMode: "simple",
        subscriptionPlan: "Pro",
        adminNotes: "",
    });

    // Visual Isolated Per-Company Customizer Drawer
    const [editingCompany, setEditingCompany] = useState<ManagedCompany | null>(null);
    const [editModules, setEditModules] = useState<EnabledModulesMap>(DEFAULT_MODULES);
    const [editLabels, setEditLabels] = useState<TenantLabelsMap>(DEFAULT_LABELS);
    const [editFields, setEditFields] = useState<CustomFieldDef[]>([]);
    const [editMuseCustomLimit, setEditMuseCustomLimit] = useState<string>("");
    const [newFieldLabel, setNewFieldLabel] = useState("");
    const [savingCustom, setSavingCustom] = useState(false);

    const fetchCompanies = async () => {
        try {
            setLoading(true);
            const res = await apiClient.get<ManagedCompany[]>("/super-admin/companies");
            setCompanies(Array.isArray(res.data) ? res.data : []);
        } catch (err: any) {
            toast.error(err.response?.data?.error || "Super Admin access required.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchCompanies();
    }, []);

    const openCustomizer = (comp: ManagedCompany) => {
        setEditingCompany({ ...comp });
        setEditMuseCustomLimit(
            comp.museCustomMonthlyLimit != null && comp.museCustomMonthlyLimit >= 0
                ? String(comp.museCustomMonthlyLimit)
                : ""
        );
        try {
            const parsed = JSON.parse(comp.customizationJson || "{}");
            setEditModules({ ...DEFAULT_MODULES, ...(parsed.enabledModules || {}) });
            setEditLabels({ ...DEFAULT_LABELS, ...(parsed.labels || {}) });
            setEditFields(Array.isArray(parsed.customFields) ? parsed.customFields : []);
            if (typeof parsed.museCustomMonthlyLimit === "number" && parsed.museCustomMonthlyLimit >= 0) {
                setEditMuseCustomLimit(String(parsed.museCustomMonthlyLimit));
            }
        } catch {
            setEditModules(DEFAULT_MODULES);
            setEditLabels(DEFAULT_LABELS);
            setEditFields([]);
        }
    };

    const handleCreateCompany = async (e: React.FormEvent) => {
        e.preventDefault();
        setCreating(true);
        try {
            const res = await apiClient.post("/super-admin/companies", {
                ...newForm,
                seedStarterData: true,
            });
            toast.success(res.data?.message || "Created isolated company workspace!");
            setShowCreate(false);
            setNewForm({
                companyName: "",
                contactPerson: "",
                adminEmail: "",
                adminPassword: "Welcome@123",
                phone: "",
                address: "",
                city: "",
                state: "",
                tradePreset: "general",
                uiMode: "simple",
                subscriptionPlan: "Pro",
                adminNotes: "",
            });
            fetchCompanies();
        } catch (err: any) {
            toast.error(err.response?.data?.error || "Failed to create company.");
        } finally {
            setCreating(false);
        }
    };

    const handleSaveCustomization = async () => {
        if (!editingCompany) return;
        setSavingCustom(true);
        try {
            const customizationJson = JSON.stringify({
                enabledModules: editModules,
                labels: editLabels,
                customFields: editFields,
                workflowStages: ["Created", "Assigned", "InProgress", "WaitingForParts", "Completed"],
            });

            const trimmedLimit = editMuseCustomLimit.trim();
            const parsedCustomLimit =
                trimmedLimit === "" ? -1 : Math.max(0, parseInt(trimmedLimit, 10) || 0);

            await apiClient.put(`/super-admin/companies/${editingCompany.tenantId}`, {
                companyName: editingCompany.companyName,
                contactPerson: editingCompany.contactPerson,
                companyEmail: editingCompany.companyEmail,
                phone: editingCompany.phone,
                address: editingCompany.address,
                city: editingCompany.city,
                state: editingCompany.state,
                tradePreset: editingCompany.tradePreset,
                uiMode: editingCompany.uiMode,
                subscriptionPlan: editingCompany.subscriptionPlan,
                adminNotes: editingCompany.adminNotes,
                customizationJson,
                museCustomMonthlyLimit: parsedCustomLimit,
            });

            toast.success(`Saved isolated workflow for ${editingCompany.companyName}!`);
            setEditingCompany(null);
            fetchCompanies();
        } catch (err: any) {
            toast.error(err.response?.data?.error || "Failed to save company configuration.");
        } finally {
            setSavingCustom(false);
        }
    };

    const handleToggleSuspend = async (comp: ManagedCompany) => {
        try {
            const res = await apiClient.delete(`/super-admin/companies/${comp.tenantId}?hardDelete=false`);
            toast.success(res.data?.message || "Updated status.");
            fetchCompanies();
        } catch {
            toast.error("Failed to update status.");
        }
    };

    const handlePermanentDelete = async (comp: ManagedCompany) => {
        if (!window.confirm(`Permanently delete ${comp.companyName} and all of its isolated records? Other companies will NOT be affected.`)) {
            return;
        }
        try {
            await apiClient.delete(`/super-admin/companies/${comp.tenantId}?hardDelete=true`);
            toast.success(`Deleted ${comp.companyName}.`);
            if (editingCompany?.tenantId === comp.tenantId) setEditingCompany(null);
            fetchCompanies();
        } catch {
            toast.error("Failed to delete company.");
        }
    };

    const handleOpenLiveWorkspace = async (tenantId: number) => {
        const ok = await impersonateTenant(tenantId);
        if (ok) navigate("/dashboard");
    };

    const filtered = companies.filter((c) => {
        const matchesSearch =
            !search.trim() ||
            c.companyName.toLowerCase().includes(search.toLowerCase()) ||
            (c.companyEmail || "").toLowerCase().includes(search.toLowerCase()) ||
            (c.contactPerson || "").toLowerCase().includes(search.toLowerCase()) ||
            (c.city || "").toLowerCase().includes(search.toLowerCase());
        const matchesTrade = tradeFilter === "all" || c.tradePreset === tradeFilter;
        return matchesSearch && matchesTrade;
    });

    return (
        <div className="space-y-5">
            {/* Master Header */}
            <div className="bg-white border-2 border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <div className="h-12 w-12 rounded-2xl bg-primary text-white flex items-center justify-center shadow-xs">
                        <Crown className="h-6 w-6 text-orange-300" />
                    </div>
                    <div>
                        <span className="text-xs font-extrabold uppercase tracking-wider text-orange-700">
                            Multi-Tenant Control Plane &middot; 1 Shared Backend &middot; 100% Isolated Per Company
                        </span>
                        <h1 className="text-2xl font-extrabold text-slate-900">
                            Super Admin Multi-Company Studio
                        </h1>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={() => setShowCreate(true)}
                    className="px-5 py-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-sm flex items-center gap-2 shadow-xs min-h-[48px]"
                >
                    <Plus className="h-5 w-5" />
                    <span>+ Add New Client Company</span>
                </button>
            </div>

            <div className="inline-flex flex-wrap max-w-full bg-slate-100 border border-slate-300 rounded-xl p-1 gap-1">
                <button type="button" onClick={() => setView("companies")} className={`h-9 px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-extrabold whitespace-nowrap ${view === "companies" ? "bg-white text-primary shadow-2xs" : "text-slate-600"}`}>Managed client companies</button>
                <button type="button" onClick={() => setView("engagement")} className={`h-9 px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-extrabold whitespace-nowrap ${view === "engagement" ? "bg-white text-primary shadow-2xs" : "text-slate-600"}`}>Daily engagement &amp; clicks</button>
                <button type="button" onClick={() => setView("tracker")} className={`h-9 px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-extrabold whitespace-nowrap ${view === "tracker" ? "bg-white text-primary shadow-2xs" : "text-slate-600"}`}>Trial drop-offs &amp; live tracker</button>
                <button type="button" onClick={() => setView("muse")} className={`h-9 px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-extrabold whitespace-nowrap ${view === "muse" ? "bg-white text-primary shadow-2xs" : "text-slate-600"}`}>Muse AI plan limits</button>
            </div>

            {view === "engagement" && <SuperAdminEngagement />}
            {view === "tracker" && <SuperAdminTrialTracker />}
            {view === "muse" && <SuperAdminMuseLimits />}

            {view === "companies" && (<>
            {/* KPI Summary Row */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <p className="text-xs font-extrabold uppercase text-slate-500">Managed Companies</p>
                    <p className="text-3xl font-extrabold text-slate-900 mt-1">{companies.length}</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <p className="text-xs font-extrabold uppercase text-slate-500">Active Workspaces</p>
                    <p className="text-3xl font-extrabold text-emerald-700 mt-1">
                        {companies.filter((c) => c.isActive).length}
                    </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <p className="text-xs font-extrabold uppercase text-slate-500">50+ Simple Mode Shops</p>
                    <p className="text-3xl font-extrabold text-primary mt-1">
                        {companies.filter((c) => c.uiMode === "simple").length}
                    </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <p className="text-xs font-extrabold uppercase text-slate-500">Total Jobs Across All Shops</p>
                    <p className="text-3xl font-extrabold text-slate-900 mt-1">
                        {companies.reduce((sum, c) => sum + c.workOrderCount, 0)}
                    </p>
                </div>
            </div>

            {/* Search & Filter */}
            <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[240px]">
                    <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search 100+ companies by name, contact, email, or city..."
                        className="w-full bg-white border border-slate-300 rounded-xl pl-10 pr-4 py-2.5 text-sm font-medium text-slate-900"
                    />
                </div>
                <select
                    value={tradeFilter}
                    onChange={(e) => setTradeFilter(e.target.value)}
                    className="bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-800"
                >
                    <option value="all">All Trade Presets</option>
                    <option value="hvac">HVAC &amp; Mechanical</option>
                    <option value="refrigeration">Commercial Refrigeration</option>
                    <option value="plumbing">Plumbing &amp; Septic</option>
                    <option value="electrical">Electrical &amp; Generator</option>
                    <option value="small_engine">Mobile Equipment &amp; Small Engine</option>
                    <option value="garage_door">Garage Door &amp; Overhead Door</option>
                    <option value="appliance">Appliance Repair</option>
                    <option value="pest_control">Pest &amp; Termite Control</option>
                    <option value="locksmith">Locksmith &amp; Access Control</option>
                    <option value="fire_protection">Fire Protection &amp; Life Safety</option>
                    <option value="roofing">Roofing &amp; Exterior</option>
                    <option value="irrigation">Irrigation &amp; Sprinklers</option>
                    <option value="chimney">Chimney, Fireplace &amp; Vent</option>
                    <option value="handyman">Handyman &amp; Facility Maintenance</option>
                    <option value="general">General Field Service</option>
                </select>
            </div>

            {/* Companies Master Table */}
            <div className="bg-white border-2 border-slate-200 rounded-2xl overflow-hidden">
                {loading ? (
                    <div className="p-16 flex justify-center">
                        <Loader2 className="h-8 w-8 animate-spin text-primary" />
                    </div>
                ) : filtered.length === 0 ? (
                    <div className="p-12 text-center text-slate-600 font-semibold">
                        No companies match your filter. Click <strong>+ Add New Client Company</strong> to onboard one in 10 seconds.
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-sm">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase font-extrabold text-slate-600">
                                    <th className="py-3.5 px-4">Company &amp; Contact</th>
                                    <th className="py-3.5 px-4">Isolated Workflow</th>
                                    <th className="py-3.5 px-4">Plan &amp; Usage</th>
                                    <th className="py-3.5 px-4">Status</th>
                                    <th className="py-3.5 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                                {filtered.map((comp) => (
                                    <tr key={comp.tenantId} className="hover:bg-slate-50/80">
                                        <td className="py-3.5 px-4">
                                            <div className="font-extrabold text-base text-slate-900 flex items-center gap-2">
                                                <Building2 className="h-4 w-4 text-primary shrink-0" />
                                                <span>{comp.companyName}</span>
                                                <span className="font-mono text-xs text-slate-400">#{comp.tenantId}</span>
                                            </div>
                                            <div className="text-xs text-slate-600 mt-0.5">
                                                {[comp.contactPerson, comp.companyEmail, comp.phone, comp.city && `${comp.city} ${comp.state}`]
                                                    .filter(Boolean)
                                                    .join(" · ") || "No contact info set yet"}
                                            </div>
                                        </td>
                                        <td className="py-3.5 px-4">
                                            <span className="inline-block text-xs font-extrabold bg-blue-50 text-primary border border-blue-200 px-2.5 py-0.5 rounded-full mr-1.5">
                                                {comp.tradePreset}
                                            </span>
                                            <span className="inline-block text-xs font-bold bg-slate-100 text-slate-800 border border-slate-300 px-2.5 py-0.5 rounded-full">
                                                {comp.uiMode === "simple" ? "50+ Simple 1-Screen" : "Full ERP"}
                                            </span>
                                        </td>
                                        <td className="py-3.5 px-4">
                                            <div className="font-bold text-slate-900">{comp.subscriptionPlan}</div>
                                            <div className="text-xs text-slate-600">
                                                {comp.userCount} users &middot; {comp.customerCount} clients &middot; {comp.workOrderCount} jobs
                                            </div>
                                            <div className="text-[11px] font-extrabold text-primary mt-0.5">
                                                Muse AI: {comp.museUsedThisMonth ?? 0}
                                                {comp.museCustomMonthlyLimit != null
                                                    ? ` / ${comp.museCustomMonthlyLimit} custom cap`
                                                    : " cmds this mo"}
                                            </div>
                                        </td>
                                        <td className="py-3.5 px-4">
                                            <span
                                                className={`inline-flex items-center gap-1 text-xs font-extrabold px-2.5 py-1 rounded-full ${
                                                    comp.isActive
                                                        ? "bg-emerald-50 text-emerald-800 border border-emerald-300"
                                                        : "bg-red-50 text-red-700 border border-red-200"
                                                }`}
                                            >
                                                {comp.isActive ? "Active" : "Suspended"}
                                            </span>
                                        </td>
                                        <td className="py-3.5 px-4">
                                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                                <button
                                                    type="button"
                                                    onClick={() => openCustomizer(comp)}
                                                    className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-extrabold inline-flex items-center gap-1 hover:bg-primary/90"
                                                    title="Customize modules, labels & custom fields for this company only"
                                                >
                                                    <Settings2 className="h-3.5 w-3.5" />
                                                    <span>Customize</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenLiveWorkspace(comp.tenantId)}
                                                    className="px-3 py-1.5 rounded-lg bg-orange-50 border border-orange-300 text-orange-950 text-xs font-extrabold inline-flex items-center gap-1 hover:bg-orange-100"
                                                    title="Open this company's live product view"
                                                >
                                                    <ExternalLink className="h-3.5 w-3.5" />
                                                    <span>Open Product</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        navigator.clipboard.writeText(comp.magicLinkUrl);
                                                        toast.success(`Copied personalized Magic Link for ${comp.companyName}!`);
                                                    }}
                                                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 inline-flex items-center gap-1"
                                                    title="Copy personalized outreach Magic Link"
                                                >
                                                    <Copy className="h-3.5 w-3.5" />
                                                    <span>Magic Link</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleToggleSuspend(comp)}
                                                    className="p-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100"
                                                    title={comp.isActive ? "Suspend company" : "Re-activate company"}
                                                >
                                                    {comp.isActive ? <PauseCircle className="h-4 w-4" /> : <PlayCircle className="h-4 w-4 text-emerald-700" />}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handlePermanentDelete(comp)}
                                                    className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                                                    title="Permanently delete company"
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            </>)}

            {/* ADD NEW COMPANY MODAL */}
            {showCreate && (
                <div className="fixed inset-0 z-[150] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white border-2 border-slate-300 rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden">
                        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                            <div>
                                <h2 className="text-lg font-extrabold text-slate-900">Onboard New Client Company</h2>
                                <p className="text-xs text-slate-600">Starts from the base FieldZenPro product in a 100% isolated workspace.</p>
                            </div>
                            <button onClick={() => setShowCreate(false)} className="p-2 rounded-lg text-slate-500 hover:bg-slate-200">
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        <form onSubmit={handleCreateCompany} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <div>
                                    <label className="block text-xs font-extrabold text-slate-700 mb-1">Company Name *</label>
                                    <input required value={newForm.companyName} onChange={(e) => setNewForm({ ...newForm, companyName: e.target.value })} placeholder="Northstar Field Service" className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm" />
                                </div>
                                <div>
                                    <label className="block text-xs font-extrabold text-slate-700 mb-1">Owner / Contact Name</label>
                                    <input value={newForm.contactPerson} onChange={(e) => setNewForm({ ...newForm, contactPerson: e.target.value })} placeholder="Mark Reynolds" className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm" />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <div>
                                    <label className="block text-xs font-extrabold text-slate-700 mb-1">Admin Login Email</label>
                                    <input type="email" value={newForm.adminEmail} onChange={(e) => setNewForm({ ...newForm, adminEmail: e.target.value })} placeholder="owner@company.com" className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm" />
                                </div>
                                <div>
                                    <label className="block text-xs font-extrabold text-slate-700 mb-1">Initial Password</label>
                                    <input type="text" value={newForm.adminPassword} onChange={(e) => setNewForm({ ...newForm, adminPassword: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-mono" />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-xs font-extrabold text-slate-700 mb-1">Phone</label>
                                    <input value={newForm.phone} onChange={(e) => setNewForm({ ...newForm, phone: e.target.value })} placeholder="(207) 555-0140" className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm" />
                                </div>
                                <div>
                                    <label className="block text-xs font-extrabold text-slate-700 mb-1">City</label>
                                    <input value={newForm.city} onChange={(e) => setNewForm({ ...newForm, city: e.target.value })} placeholder="Portland" className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm" />
                                </div>
                                <div>
                                    <label className="block text-xs font-extrabold text-slate-700 mb-1">State</label>
                                    <input value={newForm.state} onChange={(e) => setNewForm({ ...newForm, state: e.target.value })} placeholder="ME" className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm" />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-xs font-extrabold text-slate-700 mb-1">Trade Workflow Preset</label>
                                    <select value={newForm.tradePreset} onChange={(e) => setNewForm({ ...newForm, tradePreset: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-bold">
                                        <option value="hvac">HVAC &amp; Mechanical</option>
                                        <option value="refrigeration">Commercial Refrigeration</option>
                                        <option value="plumbing">Plumbing &amp; Water Heater</option>
                                        <option value="electrical">Electrical &amp; Generator</option>
                                        <option value="small_engine">Mobile Equipment &amp; Small Engine</option>
                                        <option value="garage_door">Garage Door Service</option>
                                        <option value="appliance">Appliance Repair</option>
                                        <option value="pest_control">Pest Control</option>
                                        <option value="locksmith">Locksmith &amp; Access Control</option>
                                        <option value="fire_protection">Fire Protection &amp; Life Safety</option>
                                        <option value="roofing">Roofing &amp; Gutter</option>
                                        <option value="irrigation">Irrigation &amp; Sprinkler</option>
                                        <option value="chimney">Chimney &amp; Dryer Vent</option>
                                        <option value="handyman">Handyman &amp; Facility Maintenance</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-extrabold text-slate-700 mb-1">Default UI Mode</label>
                                    <select value={newForm.uiMode} onChange={(e) => setNewForm({ ...newForm, uiMode: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-bold">
                                        <option value="simple">50+ Simple 1-Screen</option>
                                        <option value="full">Full ERP</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-extrabold text-slate-700 mb-1">Plan Tier</label>
                                    <select value={newForm.subscriptionPlan} onChange={(e) => setNewForm({ ...newForm, subscriptionPlan: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-bold">
                                        <option value="Trial">14-Day Trial</option>
                                        <option value="Basic">Starter ($49.99)</option>
                                        <option value="Pro">Pro ($149.99)</option>
                                        <option value="Enterprise">Enterprise ($249.99)</option>
                                    </select>
                                </div>
                            </div>

                            <div className="flex justify-end gap-3 pt-2">
                                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-bold">
                                    Cancel
                                </button>
                                <button type="submit" disabled={creating} className="px-6 py-2.5 rounded-xl bg-primary text-white text-sm font-extrabold">
                                    {creating ? "Creating..." : "Create Isolated Company"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* PER-COMPANY VISUAL WORKFLOW CUSTOMIZER DRAWER */}
            {editingCompany && (
                <div className="fixed inset-0 z-[150] bg-slate-900/60 backdrop-blur-xs flex justify-end">
                    <div className="bg-white w-full max-w-2xl h-full shadow-2xl border-l-2 border-slate-300 flex flex-col overflow-hidden">
                        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                            <div>
                                <span className="text-xs font-extrabold uppercase text-primary">
                                    Isolated Tenant #{editingCompany.tenantId} &mdash; Changes Never Affect Other Companies
                                </span>
                                <h2 className="text-xl font-extrabold text-slate-900">
                                    Customize {editingCompany.companyName}
                                </h2>
                            </div>
                            <button onClick={() => setEditingCompany(null)} className="p-2 rounded-lg text-slate-500 hover:bg-slate-200">
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-6 space-y-6">
                            {/* 1. Identity & Mode */}
                            <div className="space-y-3">
                                <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-600">
                                    1. Company Profile &amp; UI Simplicity Mode
                                </h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 mb-1">Company Name</label>
                                        <input value={editingCompany.companyName} onChange={(e) => setEditingCompany({ ...editingCompany, companyName: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm font-semibold" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 mb-1">Contact Person</label>
                                        <input value={editingCompany.contactPerson || ""} onChange={(e) => setEditingCompany({ ...editingCompany, contactPerson: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 mb-1">Default UI Mode</label>
                                        <select value={editingCompany.uiMode} onChange={(e) => setEditingCompany({ ...editingCompany, uiMode: e.target.value as "simple" | "full" })} className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold">
                                            <option value="simple">50+ Simple 1-Screen Mode</option>
                                            <option value="full">Full Expanded ERP Mode</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 mb-1">Subscription Plan</label>
                                        <select value={editingCompany.subscriptionPlan} onChange={(e) => setEditingCompany({ ...editingCompany, subscriptionPlan: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold">
                                            <option value="Trial">Trial</option>
                                            <option value="Basic">Basic ($49.99)</option>
                                            <option value="Pro">Pro ($149.99)</option>
                                            <option value="Enterprise">Enterprise ($249.99)</option>
                                        </select>
                                    </div>
                                    <div className="sm:col-span-2">
                                        <label className="block text-xs font-bold text-slate-700 mb-1">
                                            Custom Muse AI Monthly Command Limit (Optional Override &mdash; leave blank to use global plan limit)
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            value={editMuseCustomLimit}
                                            onChange={(e) => setEditMuseCustomLimit(e.target.value)}
                                            placeholder="Leave blank for plan default (Trial 12 · Basic 150 · Pro 500 · Enterprise 2000)"
                                            className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm font-semibold"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* 2. Custom Terminology / Sidebar Labels */}
                            <div className="space-y-3 pt-4 border-t border-slate-200">
                                <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-600">
                                    2. Custom Menu &amp; Trade Terminology (Only for {editingCompany.companyName})
                                </h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 mb-1">Work Orders Label</label>
                                        <input value={editLabels.workOrders} onChange={(e) => setEditLabels({ ...editLabels, workOrders: e.target.value })} placeholder="e.g. Service Calls / Mobile Repair Stops" className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 mb-1">Customers Label</label>
                                        <input value={editLabels.customers} onChange={(e) => setEditLabels({ ...editLabels, customers: e.target.value })} placeholder="e.g. Clients / Property Owners" className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 mb-1">Assets Label</label>
                                        <input value={editLabels.assets} onChange={(e) => setEditLabels({ ...editLabels, assets: e.target.value })} placeholder="e.g. HVAC Units / Engines" className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 mb-1">Technicians Label</label>
                                        <input value={editLabels.technicians} onChange={(e) => setEditLabels({ ...editLabels, technicians: e.target.value })} placeholder="e.g. Mechanics / Plumbers" className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm" />
                                    </div>
                                </div>
                            </div>

                            {/* 3. Enabled Modules Toggles */}
                            <div className="space-y-3 pt-4 border-t border-slate-200">
                                <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-600">
                                    3. Enabled Modules (Turn Off Unused Clutter)
                                </h3>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                    {(Object.keys(DEFAULT_MODULES) as (keyof EnabledModulesMap)[]).map((modKey) => (
                                        <label key={modKey} className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer text-sm font-bold text-slate-800">
                                            <input
                                                type="checkbox"
                                                checked={editModules[modKey]}
                                                onChange={(e) => setEditModules({ ...editModules, [modKey]: e.target.checked })}
                                                className="h-4 w-4 accent-primary"
                                            />
                                            <span className="capitalize">{modKey}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            {/* 4. Custom Fields on Work Orders */}
                            <div className="space-y-3 pt-4 border-t border-slate-200">
                                <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-600">
                                    4. Custom Fields Shown on Job Creation Screen
                                </h3>
                                <div className="space-y-2">
                                    {editFields.map((cf, idx) => (
                                        <div key={cf.key} className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-blue-50 border border-blue-200 text-sm font-bold text-slate-900">
                                            <span>{cf.label}</span>
                                            <button
                                                type="button"
                                                onClick={() => setEditFields(editFields.filter((_, i) => i !== idx))}
                                                className="text-xs text-red-600 hover:underline"
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    ))}
                                </div>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={newFieldLabel}
                                        onChange={(e) => setNewFieldLabel(e.target.value)}
                                        placeholder="Add custom field (e.g. Engine Serial #, Refrigerant Oz, Gate Code)"
                                        className="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-sm"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (!newFieldLabel.trim()) return;
                                            const key = newFieldLabel.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_") + "_" + Date.now();
                                            setEditFields([...editFields, { key, label: newFieldLabel.trim(), type: "text" }]);
                                            setNewFieldLabel("");
                                        }}
                                        className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold"
                                    >
                                        + Add Field
                                    </button>
                                </div>
                            </div>

                            {/* 5. Internal Founder Notes */}
                            <div className="space-y-2 pt-4 border-t border-slate-200">
                                <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600">
                                    5. Founder Notes
                                </label>
                                <textarea
                                    rows={2}
                                    value={editingCompany.adminNotes || ""}
                                    onChange={(e) => setEditingCompany({ ...editingCompany, adminNotes: e.target.value })}
                                    placeholder="Private notes about this client's workflow requirements..."
                                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm resize-none"
                                />
                            </div>
                        </div>

                        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
                            <button
                                type="button"
                                onClick={() => handleOpenLiveWorkspace(editingCompany.tenantId)}
                                className="px-4 py-2.5 rounded-xl border-2 border-orange-300 bg-orange-50 text-orange-950 text-sm font-extrabold inline-flex items-center gap-1.5"
                            >
                                <ExternalLink className="h-4 w-4" />
                                <span>Preview Live Product</span>
                            </button>
                            <div className="flex items-center gap-2">
                                <button type="button" onClick={() => setEditingCompany(null)} className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-bold">
                                    Close
                                </button>
                                <button
                                    type="button"
                                    disabled={savingCustom}
                                    onClick={handleSaveCustomization}
                                    className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-extrabold inline-flex items-center gap-1.5"
                                >
                                    <CheckCircle2 className="h-4 w-4" />
                                    <span>{savingCustom ? "Saving..." : "Save Isolated Config"}</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
