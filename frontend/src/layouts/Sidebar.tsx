import { NavLink, useLocation } from "react-router-dom";
import {
    LayoutGrid, Users, Briefcase, LogOut, FileText, FolderTree, Package, Receipt,
    ShieldAlert, X, Wrench, Camera, Upload, Building2, AlertTriangle, Crown,
    ClipboardCheck, Truck, DollarSign, Save, CalendarRange, PanelLeftClose, PanelLeftOpen,
    MessageSquare, FileCheck2,
} from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useTenantCustomization } from "../contexts/TenantCustomizationContext";

interface SidebarProps {
    isOpen: boolean;
    onClose: () => void;
    isCollapsed: boolean;
    onToggleCollapse: () => void;
}

interface NavItem {
    label: string;
    href: string;
    icon: any;
    paths?: string[];
    show: boolean;
}

export const Sidebar = ({ isOpen, onClose, isCollapsed, onToggleCollapse }: SidebarProps) => {
    const { logout, user, hasRole, isGuestSandbox, setSaveModalOpen } = useAuth();
    const { labels, enabledModules, isSuperAdmin, profile } = useTenantCustomization();
    const location = useLocation();

    const isTechOnly = hasRole(["Technician", "Worker"]) && !hasRole(["Admin", "Manager", "SuperAdmin"]);
    const isOffice = hasRole(["Admin", "Manager", "SuperAdmin"]);
    const isAdminMgr = hasRole(["Admin", "Manager", "SuperAdmin"]);

    const coreItems: NavItem[] = [
        { label: isTechOnly ? "Today Overview" : "1-Screen Job View", href: "/dashboard", icon: LayoutGrid, show: true },
        { label: "Dispatch Board", href: "/work-orders", icon: CalendarRange, show: isOffice },
        { label: "Truck Simple View", href: "/my-jobs", paths: ["/my-jobs", "/job"], icon: Wrench, show: true },
        { label: "2-Way SMS", href: "/messages", icon: MessageSquare, show: isOffice },
        { label: "Estimates & Quotes", href: "/quotations", paths: ["/quotations"], icon: FileCheck2, show: isOffice && enabledModules.quotes },
        { label: labels.customers || "Customers", href: "/customers", icon: Users, show: isOffice },
        { label: "Invoices", href: "/invoices", icon: Receipt, show: isOffice },
        { label: "Chase List", href: "/chase-list", icon: AlertTriangle, show: isAdminMgr && enabledModules.chaseList },
        { label: "Weekly Report", href: "/weekly-report", icon: FileText, show: isAdminMgr },
    ];

    // Only appear when the Super Admin explicitly switched a module on for this company
    const optionalItems: NavItem[] = [
        { label: "Contracts", href: "/contracts", icon: ClipboardCheck, show: isAdminMgr && enabledModules.contracts },
        { label: labels.assets || "Assets", href: "/assets", icon: Truck, show: isAdminMgr && enabledModules.assets },
        { label: "Inventory", href: "/inventory", icon: Package, show: isAdminMgr && enabledModules.inventory },
        { label: "Purchase Orders", href: "/procurement", icon: Truck, show: isAdminMgr && enabledModules.procurement },
        { label: "Checklists", href: "/checklists", icon: ClipboardCheck, show: isAdminMgr && enabledModules.checklists },
        { label: "Payroll", href: "/payroll", icon: DollarSign, show: isAdminMgr && enabledModules.payroll },
    ];

    const toolItems: NavItem[] = [
        { label: "Upload Photos", href: "/photo-upload", icon: Camera, show: true },
        { label: "Catalog Items", href: "/products", icon: Package, show: isAdminMgr },
        { label: "Categories", href: "/categories", icon: FolderTree, show: isAdminMgr },
        { label: "Import / Export", href: "/import", icon: Upload, show: isAdminMgr },
        { label: "Users & Roles", href: "/users", icon: ShieldAlert, show: isAdminMgr },
        { label: "Company Setup", href: "/company-setup", icon: Building2, show: isAdminMgr },
    ];

    const checkActive = (href: string, paths?: string[]) => {
        if (location.pathname === href) return true;
        if (paths && paths.some((p) => location.pathname.startsWith(p))) return true;
        return false;
    };

    const collapsed = isCollapsed; // applies on lg+ only; the mobile drawer always renders the full labels
    const label = (text: string) => (
        <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>{text}</span>
    );

    const renderItem = (item: NavItem) => {
        const active = checkActive(item.href, item.paths);
        const Icon = item.icon;
        return (
            <NavLink
                key={item.href}
                to={item.href}
                title={item.label}
                onClick={() => { if (isOpen) onClose(); }}
                className={`flex items-center gap-3 px-3 h-10 [@media(max-height:800px)]:h-9 rounded-lg font-bold text-[14px] whitespace-nowrap transition-colors ${
                    collapsed ? "lg:justify-center lg:px-0" : ""
                } ${
                    active
                        ? "bg-blue-50 text-primary border border-blue-200"
                        : "text-slate-700 hover:bg-slate-100 hover:text-slate-950 border border-transparent"
                }`}
            >
                <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-primary" : "text-slate-500"}`} />
                {label(item.label)}
            </NavLink>
        );
    };

    const heading = (text: string) => (
        <div className={`px-2 pt-3 pb-1 text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 ${collapsed ? "lg:hidden" : ""}`}>
            {text}
        </div>
    );

    const divider = collapsed ? <div className="hidden lg:block my-2 mx-2 border-t border-slate-200" /> : null;

    return (
        <aside
            className={`fixed inset-y-0 left-0 z-50 lg:static lg:z-auto flex flex-col bg-white border-r border-slate-200 text-slate-900 shrink-0 transition-all duration-200 ease-out h-full w-64 ${
                collapsed ? "lg:w-16" : "lg:w-56"
            } ${isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
        >
            {/* Brand Header (same 48px height as the top bar) */}
            <div className={`px-3 h-12 flex justify-between items-center border-b border-slate-200 shrink-0 ${collapsed ? "lg:justify-center lg:px-0" : ""}`}>
                <a href="/" className="flex items-center gap-2 min-w-0" title="FieldZenPro">
                    <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
                        <Briefcase className="h-4 w-4 text-white" />
                    </div>
                    <div className={`leading-tight min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
                        <span className="text-[15px] font-extrabold tracking-tight block whitespace-nowrap">
                            <span className="text-primary">Field</span><span className="text-orange-500">Zen</span><span className="text-primary">Pro</span>
                        </span>
                        {profile?.companyName && (
                            <span className="text-[10.5px] font-bold text-slate-500 block truncate max-w-[130px]">{profile.companyName}</span>
                        )}
                    </div>
                </a>
                <button onClick={onClose} className="lg:hidden p-2 text-slate-500 hover:bg-slate-100 rounded-lg" aria-label="Close navigation">
                    <X className="h-5 w-5" />
                </button>
            </div>

            <nav className="flex-1 py-2 px-2 space-y-0.5 overflow-y-auto custom-scrollbar">
                {isSuperAdmin && (
                    <NavLink
                        to="/super-admin"
                        title="Super Admin HQ"
                        onClick={() => { if (isOpen) onClose(); }}
                        className={`flex items-center gap-3 px-3 h-10 rounded-lg font-extrabold text-[14px] whitespace-nowrap border mb-1 ${collapsed ? "lg:justify-center lg:px-0" : ""} ${
                            location.pathname.startsWith("/super-admin")
                                ? "bg-primary text-white border-primary"
                                : "bg-orange-50 text-orange-950 border-orange-200 hover:bg-orange-100"
                        }`}
                    >
                        <Crown className={`h-[18px] w-[18px] shrink-0 ${location.pathname.startsWith("/super-admin") ? "text-orange-300" : "text-orange-600"}`} />
                        {label("Super Admin HQ")}
                    </NavLink>
                )}

                {heading("Daily work")}
                {coreItems.filter((i) => i.show).map(renderItem)}

                {optionalItems.some((i) => i.show) && (
                    <>
                        {divider}
                        {heading("Modules")}
                        {optionalItems.filter((i) => i.show).map(renderItem)}
                    </>
                )}

                {toolItems.some((i) => i.show) && (
                    <>
                        {divider}
                        {heading("Setup & tools")}
                        {toolItems.filter((i) => i.show).map(renderItem)}
                    </>
                )}
            </nav>

            {/* Footer */}
            <div className="p-2 border-t border-slate-200 shrink-0 pb-20 md:pb-2 bg-slate-50/70 space-y-1.5">
                {isGuestSandbox && (
                    <button
                        type="button"
                        onClick={() => setSaveModalOpen(true)}
                        title="Save Workspace (Email)"
                        className={`w-full h-10 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[13px] font-extrabold flex items-center justify-center gap-2 whitespace-nowrap ${collapsed ? "lg:px-0" : ""}`}
                    >
                        <Save className="h-4 w-4 shrink-0" />
                        <span className={collapsed ? "lg:hidden" : ""}>Save Workspace</span>
                    </button>
                )}

                <div className={`flex items-center justify-between gap-2 px-1 ${collapsed ? "lg:flex-col lg:gap-1.5" : ""}`}>
                    <div className="flex items-center gap-2 min-w-0" title={user?.email || ""}>
                        <div className="h-8 w-8 rounded-full bg-blue-100 border border-blue-200 flex items-center justify-center shrink-0">
                            <span className="text-primary font-extrabold text-sm">{user?.fullName?.[0] || "U"}</span>
                        </div>
                        <div className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
                            <p className="text-[13px] font-bold text-slate-900 truncate max-w-[110px]">{user?.fullName || "Team Member"}</p>
                            <p className="text-[11px] text-slate-500 truncate max-w-[110px]">{isGuestSandbox ? "Instant live trial" : user?.email}</p>
                        </div>
                    </div>
                    <button onClick={logout} title="Sign out" className="p-2 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700 transition-colors shrink-0">
                        <LogOut className="h-4 w-4" />
                    </button>
                </div>

                <button
                    type="button"
                    onClick={onToggleCollapse}
                    title={collapsed ? "Expand menu" : "Collapse menu"}
                    className="hidden lg:flex w-full h-8 items-center justify-center gap-2 rounded-lg text-xs font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                    {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <><PanelLeftClose className="h-4 w-4" /><span>Collapse menu</span></>}
                </button>
            </div>
        </aside>
    );
};
