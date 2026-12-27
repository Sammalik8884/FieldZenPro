import { useState, useEffect, useRef } from "react";
import { Bell, Search, Menu, Loader2, Save, ArrowLeftCircle, Sparkles, PanelLeftClose, PanelLeftOpen, CalendarRange, LayoutGrid, CloudOff, Wifi } from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import { searchService, GlobalSearchDto } from "../services/searchService";
import { notificationService, NotificationDto } from "../services/notificationService";
import { useAuth } from "../auth/AuthContext";
import { useTenantCustomization } from "../contexts/TenantCustomizationContext";
import { useSync } from "../contexts/SyncContext";
import toast from "react-hot-toast";

interface HeaderProps {
    onMenuClick: () => void;
    isCollapsed: boolean;
    onToggleCollapse: () => void;
}

export const Header = ({ onMenuClick, isCollapsed, onToggleCollapse }: HeaderProps) => {
    const navigate = useNavigate();
    const location = useLocation();
    const { hasRole, isGuestSandbox, unsavedGuestChanges, setSaveModalOpen } = useAuth();
    const { profile, impersonatingCompany, exitImpersonation } = useTenantCustomization();
    const { isOnline, isSimulatedOffline, toggleSimulatedOffline, pendingCount } = useSync();

    const [searchQuery, setSearchQuery] = useState("");
    const [searchResults, setSearchResults] = useState<GlobalSearchDto[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [showDropdown, setShowDropdown] = useState(false);

    const [notifications, setNotifications] = useState<NotificationDto[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [showNotifDropdown, setShowNotifDropdown] = useState(false);

    const searchRef = useRef<HTMLDivElement>(null);
    const notifRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
                setShowDropdown(false);
            }
            if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
                setShowNotifDropdown(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const fetchNotifications = async () => {
        try {
            const unread = await notificationService.getUnread();
            setNotifications(unread);
            setUnreadCount(unread.length);
        } catch {
            // Silent
        }
    };

    useEffect(() => {
        fetchNotifications();
        const intervalId = setInterval(fetchNotifications, 60000);
        return () => clearInterval(intervalId);
    }, []);

    const handleNotificationClick = async (notif: NotificationDto) => {
        try {
            await notificationService.markAsRead(notif.id);
            setUnreadCount(prev => Math.max(0, prev - 1));
            setNotifications(prev => prev.filter(n => n.id !== notif.id));
            setShowNotifDropdown(false);
            if (notif.type === "WorkOrder") navigate("/work-orders");
            else navigate("/dashboard");
        } catch {
            toast.error("Failed to mark notification as read");
        }
    };

    const handleMarkAllRead = async () => {
        try {
            await notificationService.markAllAsRead();
            setUnreadCount(0);
            setNotifications([]);
            toast.success("All notifications marked as read");
        } catch {
            toast.error("Failed to mark all as read");
        }
    };

    useEffect(() => {
        const fetchResults = async () => {
            if (!searchQuery.trim() || searchQuery.length < 2) {
                setSearchResults([]);
                return;
            }
            try {
                setIsSearching(true);
                const results = await searchService.search(searchQuery);
                setSearchResults(results);
            } catch {
                // Silent
            } finally {
                setIsSearching(false);
            }
        };
        const timeoutId = setTimeout(fetchResults, 350);
        return () => clearTimeout(timeoutId);
    }, [searchQuery]);

    return (
        <div className="sticky top-0 z-40">
            {/* Super Admin Company Impersonation Strip */}
            {impersonatingCompany && (
                <div className="bg-primary text-white px-4 py-2 text-xs sm:text-sm font-bold flex items-center justify-between gap-2">
                    <span className="truncate">
                        Customizing Isolated Workspace: <strong className="text-orange-300">{impersonatingCompany}</strong> (Changes apply ONLY to this company)
                    </span>
                    <button
                        type="button"
                        onClick={async () => {
                            await exitImpersonation();
                            navigate("/super-admin");
                        }}
                        className="inline-flex items-center gap-1.5 bg-white text-primary px-3 py-1 rounded-lg font-extrabold text-xs shrink-0 hover:bg-blue-50"
                    >
                        <ArrowLeftCircle className="h-3.5 w-3.5" />
                        <span>Back to Super Admin HQ</span>
                    </button>
                </div>
            )}

            <header className="h-12 border-b border-slate-200 bg-white flex items-center">
                <div className="w-full px-2.5 sm:px-3 lg:px-4 xl:px-5 flex items-center justify-between gap-1.5 sm:gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-[36px]">
                        <button
                            onClick={onMenuClick}
                            className="lg:hidden h-9 w-9 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0"
                            aria-label="Open navigation menu"
                        >
                            <Menu className="h-5 w-5" />
                        </button>
                        <button
                            onClick={onToggleCollapse}
                            className="hidden lg:flex h-9 w-9 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 items-center justify-center shrink-0"
                            title={isCollapsed ? "Expand menu" : "Collapse menu"}
                            aria-label="Toggle menu width"
                        >
                            {isCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
                        </button>

                        {profile?.companyName && (
                            <button
                                type="button"
                                onClick={() => navigate("/company-setup")}
                                title={`${profile.companyName} — Workspace Settings`}
                                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg bg-blue-50/70 hover:bg-blue-100 border border-blue-200 text-primary text-xs font-extrabold max-w-[180px] xl:max-w-[240px] shrink-0 transition-colors"
                            >
                                <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                                <span className="truncate">{profile.companyName}</span>
                            </button>
                        )}

                        {/* Quick Global Search */}
                        <div className="relative hidden md:block flex-1 min-w-[140px] max-w-[300px]" ref={searchRef}>
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                            <input
                                type="text"
                                placeholder={hasRole(["Admin", "Manager"]) ? "Search customer, phone, or WO-#..." : "Search jobs..."}
                                value={searchQuery}
                                onChange={(e) => {
                                    setSearchQuery(e.target.value);
                                    setShowDropdown(true);
                                }}
                                onFocus={() => setShowDropdown(true)}
                                className="w-full h-9 bg-slate-50 border border-slate-300 rounded-lg pl-9 pr-3 text-sm font-medium text-slate-900 focus:outline-none focus:bg-white focus:border-primary"
                            />
                            {showDropdown && searchQuery.length >= 2 && (
                                <div className="absolute top-full mt-2 w-full min-w-[300px] bg-white border border-slate-300 rounded-xl shadow-xl overflow-hidden z-50">
                                    {isSearching ? (
                                        <div className="p-4 flex justify-center items-center text-slate-600 text-sm">
                                            <Loader2 className="h-4 w-4 animate-spin mr-2" /> Searching...
                                        </div>
                                    ) : searchResults.length > 0 ? (
                                        <div className="max-h-[320px] overflow-y-auto">
                                            {searchResults.map((result) => (
                                                <button
                                                    key={`${result.type}-${result.id}`}
                                                    onClick={() => {
                                                        setSearchQuery("");
                                                        setShowDropdown(false);
                                                        navigate(result.path);
                                                    }}
                                                    className="w-full text-left px-4 py-2.5 hover:bg-blue-50 border-b border-slate-100 last:border-0 flex flex-col gap-0.5"
                                                >
                                                    <div className="flex items-center justify-between w-full gap-2">
                                                        <span className="font-bold text-sm text-slate-900 truncate">{result.title}</span>
                                                        <span className="text-[10px] uppercase font-extrabold text-primary bg-blue-50 px-2 py-0.5 rounded-full whitespace-nowrap">{result.type}</span>
                                                    </div>
                                                    <span className="text-xs text-slate-600 line-clamp-1">{result.subtitle}</span>
                                                </button>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="p-4 text-center text-sm text-slate-600">
                                            No matches for &ldquo;{searchQuery}&rdquo;
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Right controls: every button is single-line and fits 360px+ mobile screens cleanly */}
                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        {hasRole(["Admin", "Manager", "SuperAdmin"]) && (
                            location.pathname.startsWith("/work-orders") ? (
                                <button
                                    type="button"
                                    onClick={() => navigate("/dashboard")}
                                    className="hidden xl:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-extrabold whitespace-nowrap shrink-0"
                                >
                                    <LayoutGrid className="h-4 w-4 text-primary" />
                                    <span>1-Screen View</span>
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => navigate("/work-orders")}
                                    className="hidden xl:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-extrabold whitespace-nowrap shrink-0"
                                >
                                    <CalendarRange className="h-4 w-4 text-primary" />
                                    <span>Dispatch Board</span>
                                </button>
                            )
                        )}

                        <button
                            type="button"
                            onClick={() => void toggleSimulatedOffline()}
                            className={`inline-flex items-center gap-1 sm:gap-1.5 h-9 px-2 sm:px-3 rounded-lg border text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors ${
                                !isOnline
                                    ? "border-amber-400 bg-amber-500 text-white hover:bg-amber-600"
                                    : "border-slate-300 bg-white hover:bg-slate-100 text-slate-800"
                            }`}
                            title={
                                !isOnline
                                    ? "Offline Mode Active — click to reconnect & auto-sync queued field actions"
                                    : "Test Offline Truck Mode (simulates zero cell signal in basements)"
                            }
                        >
                            {!isOnline ? (
                                <>
                                    <CloudOff className="h-4 w-4" />
                                    <span>Offline{pendingCount > 0 ? ` (${pendingCount})` : ""}<span className="hidden sm:inline">{isSimulatedOffline ? " · Sync" : ""}</span></span>
                                </>
                            ) : (
                                <>
                                    <Wifi className="h-4 w-4 text-emerald-600" />
                                    <span className="hidden xl:inline">Offline Ready</span>
                                    <span className="hidden sm:inline xl:hidden">Offline</span>
                                </>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => window.dispatchEvent(new CustomEvent("fzp-toggle-muse"))}
                            className="inline-flex items-center gap-1 sm:gap-1.5 h-9 px-2 sm:px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors"
                            title="Open Muse AI Dispatch Copilot"
                        >
                            <Sparkles className="h-4 w-4 text-orange-500" />
                            <span className="hidden sm:inline">Muse AI</span>
                            <span className="sm:hidden">AI</span>
                        </button>

                        {isGuestSandbox && (
                            <button
                                type="button"
                                onClick={() => setSaveModalOpen(true)}
                                className="inline-flex items-center gap-1 sm:gap-1.5 h-9 px-2.5 sm:px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold whitespace-nowrap shrink-0"
                            >
                                <Save className="h-4 w-4" />
                                <span>
                                    <span className="hidden xl:inline">Save Workspace</span>
                                    <span className="xl:hidden">Save</span>
                                    {unsavedGuestChanges > 0 ? ` (${unsavedGuestChanges})` : ""}
                                </span>
                            </button>
                        )}

                        {/* Notifications */}
                        <div className="relative shrink-0" ref={notifRef}>
                            <button
                                onClick={() => setShowNotifDropdown(!showNotifDropdown)}
                                className="relative h-9 w-9 rounded-lg border border-slate-200 hover:bg-slate-100 transition-colors flex items-center justify-center"
                                aria-label="Notifications"
                            >
                                <Bell className="h-[18px] w-[18px] text-slate-700" />
                                {unreadCount > 0 && (
                                    <span className="absolute -top-1 -right-1 h-4.5 min-w-[18px] px-1 flex items-center justify-center rounded-full bg-orange-500 text-[10px] font-extrabold text-white">
                                        {unreadCount > 9 ? "9+" : unreadCount}
                                    </span>
                                )}
                            </button>

                            {showNotifDropdown && (
                                    <div className="absolute right-0 top-full mt-2 w-80 bg-white border border-slate-300 rounded-xl shadow-xl overflow-hidden z-50 flex flex-col max-h-[380px]">
                                        <div className="p-3.5 border-b border-slate-200 flex justify-between items-center bg-slate-50">
                                            <h3 className="font-bold text-sm text-slate-900">Notifications</h3>
                                            {unreadCount > 0 && (
                                                <button onClick={handleMarkAllRead} className="text-xs font-bold text-primary hover:underline">
                                                    Mark all read
                                                </button>
                                            )}
                                        </div>
                                        <div className="overflow-y-auto flex-1 p-2 space-y-1">
                                            {notifications.length > 0 ? (
                                                notifications.map((notif) => (
                                                    <button
                                                        key={notif.id}
                                                        onClick={() => handleNotificationClick(notif)}
                                                        className="w-full text-left p-3 hover:bg-slate-50 rounded-lg flex flex-col gap-1"
                                                    >
                                                        <div className="flex justify-between items-start gap-2">
                                                            <span className="font-bold text-sm text-slate-900">{notif.title}</span>
                                                            <span className="text-[10px] text-slate-500 whitespace-nowrap">
                                                                {new Date(notif.createdAt).toLocaleDateString()}
                                                            </span>
                                                        </div>
                                                        <p className="text-xs text-slate-600 line-clamp-2">{notif.message}</p>
                                                    </button>
                                                ))
                                            ) : (
                                                <div className="py-8 text-center text-slate-500 text-sm">
                                                    No new notifications
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                        </div>
                    </div>
                </div>
            </header>
        </div>
    );
};
