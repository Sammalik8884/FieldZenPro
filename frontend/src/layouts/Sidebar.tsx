import { useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
    LayoutGrid, Users, Briefcase, LogOut, FileText, FolderTree, Package, Receipt,
    ShieldAlert, X, Wrench, Camera, Upload, Lock, Building2, AlertTriangle,
    ChevronDown, Crown, ClipboardCheck, Truck, DollarSign, Save
} from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useTenantCustomization } from "../contexts/TenantCustomizationContext";
import { PlanFeature } from "../types/auth";

interface SidebarProps {
    isOpen: boolean;
    onClose: () => void;
}

export const Sidebar = ({ isOpen, onClose }: SidebarProps) => {
    const { logout, user, hasRole, hasFeature, isGuestSandbox, setSaveModalOpen } = useAuth();
    const { labels, enabledModules, uiMode, setUiMode, isSuperAdmin, profile } = useTenantCustomization();
    const location = useLocation();
    const navigate = useNavigate();
    const [moreOpen, setMoreOpen] = useState(false);

    const isTechOnly = hasRole(["Technician", "Worker"]) && !hasRole(["Admin", "Manager", "SuperAdmin"]);

    const primaryItems = [
        {
            label: isTechOnly ? "Today Overview" : "1-Screen Cockpit",
            href: "/dashboard",
            icon: LayoutGrid,
            show: true,
        },
        {
            label: labels.workOrders || "Jobs & Dispatch",
            href: "/work-orders",
            icon: Briefcase,
            show: hasRole(["Admin", "Manager", "SuperAdmin"]),
        },
        {
            label: "Truck Simple View",
            href: "/my-jobs",
            paths: ["/my-jobs", "/job"],
            icon: Wrench,
            show: true,
        },
        {
            label: labels.customers || "Customers",
            href: "/customers",
            paths: ["/customers", "/sites"],
            icon: Users,
            show: hasRole(["Admin", "Manager", "SuperAdmin"]),
        },
        {
            label: "Invoices & Billing",
            href: "/invoices",
            icon: Receipt,
            show: hasRole(["Admin", "Manager", "SuperAdmin"]),
        },
    ];

    const secondaryItems: {
        label: string;
        href: string;
        icon: any;
        show: boolean;
        requiredFeature?: PlanFeature;
    }[] = [
        { label: "Unpaid Chase List", href: "/chase-list", icon: AlertTriangle, show: hasRole(["Admin", "Manager"]) && enabledModules.chaseList },
        { label: "Quotations & Estimates", href: "/quotations", icon: FileText, show: hasRole(["Admin", "Manager", "Engineer"]) && enabledModules.quotes },
        { label: labels.assets || "Equipment & Assets", href: "/assets", icon: Truck, show: hasRole(["Admin", "Manager"]) && enabledModules.assets },
        { label: "Parts & Inventory", href: "/inventory", icon: Package, show: hasRole(["Admin", "Manager"]) && enabledModules.inventory },
        { label: "Catalog Items", href: "/products", icon: FolderTree, show: hasRole(["Admin", "Manager", "Engineer"]) },
        { label: "Service Contracts", href: "/contracts", icon: ClipboardCheck, show: hasRole(["Admin", "Manager", "Engineer"]) && enabledModules.contracts },
        { label: "Purchase Orders", href: "/procurement", icon: Truck, show: hasRole(["Admin", "Manager"]) && enabledModules.procurement },
        { label: "Safety Checklists", href: "/checklists", icon: ClipboardCheck, show: hasRole(["Admin", "Manager"]) && enabledModules.checklists, requiredFeature: PlanFeature.ChecklistFormBuilder },
        { label: "Upload Job Photos", href: "/photo-upload", icon: Camera, show: true },
        { label: "Weekly Accounting CSV", href: "/weekly-report", icon: FileText, show: hasRole(["Admin", "Manager"]) },
        { label: "Team & Users", href: "/users", icon: ShieldAlert, show: hasRole(["Admin", "Manager"]) },
        { label: "Payroll", href: "/payroll", icon: DollarSign, show: hasRole(["Admin", "Manager"]) && enabledModules.payroll, requiredFeature: PlanFeature.HrPayroll },
        { label: "Import / Export CSV", href: "/import", icon: Upload, show: hasRole(["Admin", "Manager"]) },
        { label: "Company Setup", href: "/company-setup", icon: Building2, show: hasRole(["Admin", "Manager"]) },
    ].filter(x => x.show);

    const checkActive = (href: string, paths?: string[]) => {
        if (location.pathname === href) return true;
        if (paths && paths.some(p => location.pathname.startsWith(p))) return true;
        return false;
    };

    return (
        <aside
            className={`fixed inset-y-0 left-0 z-50 lg:static lg:z-auto flex flex-col bg-white border-r border-slate-200 text-slate-900 w-68 shrink-0 transition-transform duration-200 ease-out h-full ${
                isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
            }`}
        >
            {/* Brand Header */}
            <div className="px-5 h-16 flex justify-between items-center border-b border-slate-200 shrink-0">
                <a href="/" className="flex items-center gap-2.5 text-decoration-none">
                    <div className="h-9 w-9 rounded-xl bg-primary flex items-center justify-center shadow-xs">
                        <Briefcase className="h-4 w-4 text-white" />
                    </div>
                    <div className="leading-tight">
                        <span className="text-lg font-extrabold tracking-tight block">
                            <span className="text-primary">Field</span>
                            <span className="text-orange-500">Zen</span>
                            <span className="text-primary">Pro</span>
                        </span>
                        {profile?.companyName && (
                            <span className="text-[11px] font-bold text-slate-500 block truncate max-w-[155px]">
                                {profile.companyName}
                            </span>
                        )}
                    </div>
                </a>
                <button
                    onClick={onClose}
                    className="lg:hidden p-2 text-slate-500 hover:bg-slate-100 rounded-lg"
                    aria-label="Close navigation"
                >
                    <X className="h-5 w-5" />
                </button>
            </div>

            <nav className="flex-1 py-3 px-3 space-y-1.5 overflow-y-auto custom-scrollbar">
                {/* Super Admin Multi-Company Control Plane Link */}
                {isSuperAdmin && (
                    <NavLink
                        to="/super-admin"
                        onClick={() => { if (isOpen) onClose(); }}
                        className={`flex items-center gap-3 px-3.5 py-3 rounded-xl font-extrabold text-[15px] border transition-colors mb-2 ${
                            location.pathname.startsWith("/super-admin")
                                ? "bg-primary text-white border-primary shadow-xs"
                                : "bg-orange-50 text-orange-950 border-orange-200 hover:bg-orange-100"
                        }`}
                    >
                        <Crown className={`h-5 w-5 shrink-0 ${location.pathname.startsWith("/super-admin") ? "text-orange-300" : "text-orange-600"}`} />
                        <span className="truncate">Super Admin HQ</span>
                    </NavLink>
                )}

                <div className="px-2 pt-1 pb-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Core Operations
                </div>

                {primaryItems.filter(i => i.show).map((item) => {
                    const active = checkActive(item.href, item.paths);
                    const Icon = item.icon;
                    return (
                        <NavLink
                            key={item.href}
                            to={item.href}
                            onClick={() => { if (isOpen) onClose(); }}
                            className={`flex items-center gap-3 px-3.5 py-3 rounded-xl font-bold text-[15.5px] min-h-[48px] transition-all ${
                                active
                                    ? "bg-blue-50 text-primary border border-blue-200 shadow-2xs"
                                    : "text-slate-700 hover:bg-slate-100 hover:text-slate-950"
                            }`}
                        >
                            <Icon className={`h-5 w-5 shrink-0 ${active ? "text-primary" : "text-slate-500"}`} />
                            <span className="truncate">{item.label}</span>
                        </NavLink>
                    );
                })}

                {/* Company Setup always 1 click away for Admins even in Simple Mode */}
                {hasRole(["Admin", "SuperAdmin"]) && uiMode === "simple" && (
                    <NavLink
                        to="/company-setup"
                        onClick={() => { if (isOpen) onClose(); }}
                        className={`flex items-center gap-3 px-3.5 py-3 rounded-xl font-bold text-[15px] min-h-[46px] transition-all ${
                            location.pathname === "/company-setup"
                                ? "bg-blue-50 text-primary border border-blue-200"
                                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        }`}
                    >
                        <Building2 className="h-5 w-5 shrink-0 text-slate-500" />
                        <span>Company Setup</span>
                    </NavLink>
                )}

                {/* Secondary Modules: Collapsed cleanly in Simple Mode so 50+ users never get lost */}
                {secondaryItems.length > 0 && (
                    <div className="pt-3 mt-2 border-t border-slate-200">
                        {uiMode === "simple" ? (
                            <button
                                type="button"
                                onClick={() => { setUiMode("full"); setMoreOpen(true); }}
                                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-extrabold text-slate-600 bg-slate-50 border border-slate-200 hover:bg-slate-100"
                            >
                                <span>Simple Mode Active (5 Menus)</span>
                                <span className="text-primary underline">Show All</span>
                            </button>
                        ) : (
                            <>
                                <button
                                    type="button"
                                    onClick={() => setMoreOpen(o => !o)}
                                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-extrabold uppercase tracking-wider text-slate-500 hover:text-slate-900"
                                >
                                    <span>All Shop Modules ({secondaryItems.length})</span>
                                    <ChevronDown className={`h-4 w-4 transition-transform ${moreOpen ? "rotate-180" : ""}`} />
                                </button>
                                {(moreOpen || secondaryItems.some(s => location.pathname.startsWith(s.href))) && (
                                    <div className="space-y-1 mt-1">
                                        {secondaryItems.map((item) => {
                                            const locked = item.requiredFeature ? !hasFeature(item.requiredFeature) : false;
                                            const active = location.pathname.startsWith(item.href);
                                            const Icon = item.icon;
                                            if (locked) {
                                                return (
                                                    <button
                                                        key={item.href}
                                                        onClick={() => { if (isOpen) onClose(); navigate("/subscription/plans"); }}
                                                        className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-400 hover:bg-slate-100"
                                                    >
                                                        <span className="flex items-center gap-3">
                                                            <Icon className="h-4 w-4" />
                                                            <span>{item.label}</span>
                                                        </span>
                                                        <Lock className="h-3.5 w-3.5 text-amber-600" />
                                                    </button>
                                                );
                                            }
                                            return (
                                                <NavLink
                                                    key={item.href}
                                                    to={item.href}
                                                    onClick={() => { if (isOpen) onClose(); }}
                                                    className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                                                        active
                                                            ? "bg-blue-50 text-primary border border-blue-200"
                                                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                                                    }`}
                                                >
                                                    <Icon className={`h-4 w-4 shrink-0 ${active ? "text-primary" : "text-slate-500"}`} />
                                                    <span className="truncate">{item.label}</span>
                                                </NavLink>
                                            );
                                        })}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                )}
            </nav>

            {/* Footer: Guest Save Prompt or User Profile */}
            <div className="p-3 border-t border-slate-200 shrink-0 pb-20 md:pb-3 bg-slate-50/70 space-y-2">
                {isGuestSandbox && (
                    <button
                        type="button"
                        onClick={() => setSaveModalOpen(true)}
                        className="w-full py-2.5 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-xs"
                    >
                        <Save className="h-4 w-4" />
                        <span>Save Workspace (Email)</span>
                    </button>
                )}

                <div className="flex items-center justify-between gap-2 px-2 py-1.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-8 w-8 rounded-full bg-blue-100 border border-blue-200 flex items-center justify-center shrink-0">
                            <span className="text-primary font-extrabold text-sm">{user?.fullName?.[0] || "U"}</span>
                        </div>
                        <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 truncate">{user?.fullName || "Team Member"}</p>
                            <p className="text-xs text-slate-500 truncate">{isGuestSandbox ? "Instant Live Trial" : user?.email}</p>
                        </div>
                    </div>
                    <button
                        onClick={logout}
                        title="Sign out"
                        className="p-2 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700 transition-colors"
                    >
                        <LogOut className="h-4 w-4" />
                    </button>
                </div>
            </div>
        </aside>
    );
};
