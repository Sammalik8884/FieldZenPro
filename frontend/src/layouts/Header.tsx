import { useState, useEffect, useRef } from "react";
import { Bell, Search, Menu, Loader2, Save, CheckCircle2, ArrowLeftCircle, Sparkles } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { searchService, GlobalSearchDto } from "../services/searchService";
import { notificationService, NotificationDto } from "../services/notificationService";
import { useAuth } from "../auth/AuthContext";
import { useTenantCustomization } from "../contexts/TenantCustomizationContext";
import toast from "react-hot-toast";

interface HeaderProps {
    onMenuClick: () => void;
}

export const Header = ({ onMenuClick }: HeaderProps) => {
    const navigate = useNavigate();
    const { hasRole, isGuestSandbox, unsavedGuestChanges, setSaveModalOpen } = useAuth();
    const { uiMode, setUiMode, impersonatingCompany, exitImpersonation } = useTenantCustomization();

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
            if (notif.type === "Quotation") navigate("/quotations");
            else if (notif.type === "WorkOrder") navigate("/work-orders");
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

            <header className="h-16 border-b border-slate-200 bg-white flex items-center">
                <div className="w-full max-w-[1440px] mx-auto px-3 sm:px-6 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                        {/* Mobile-only menu button (Desktop sidebar is always visible!) */}
                        <button
                            onClick={onMenuClick}
                            className="lg:hidden p-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 min-h-[44px] min-w-[44px] flex items-center justify-center"
                            aria-label="Open navigation menu"
                        >
                            <Menu className="h-5 w-5" />
                        </button>

                        {/* Quick Global Search */}
                        <div className="relative hidden sm:block w-56 md:w-88" ref={searchRef}>
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                            <input
                                type="text"
                                placeholder={hasRole(["Admin", "Manager"]) ? "Search customer, phone, or WO-#..." : "Search jobs..."}
                                value={searchQuery}
                                onChange={(e) => {
                                    setSearchQuery(e.target.value);
                                    setShowDropdown(true);
                                }}
                                onFocus={() => setShowDropdown(true)}
                                className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-10 pr-4 py-2 text-sm font-medium text-slate-900 focus:outline-none focus:bg-white focus:border-primary"
                            />
                            {showDropdown && searchQuery.length >= 2 && (
                                <div className="absolute top-full mt-2 w-full max-w-md bg-white border border-slate-300 rounded-xl shadow-xl overflow-hidden z-50">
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
                                                    className="w-full text-left px-4 py-3 hover:bg-blue-50 border-b border-slate-100 last:border-0 flex flex-col gap-0.5"
                                                >
                                                    <div className="flex items-center justify-between w-full">
                                                        <span className="font-bold text-sm text-slate-900">{result.title}</span>
                                                        <span className="text-[10px] uppercase font-extrabold text-primary bg-blue-50 px-2 py-0.5 rounded-full">{result.type}</span>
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

                    {/* Right Controls: 50+ Friendly Simple Mode Switcher + Guest Save + Notifications */}
                    <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                        {/* 50+ Simplicity Toggle */}
                        <div className="inline-flex items-center bg-slate-100 border border-slate-300 rounded-xl p-1" title="Switch between 50+ Crew Simple 1-Screen Mode and Full ERP Modules">
                            <button
                                type="button"
                                onClick={() => setUiMode("simple")}
                                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-extrabold transition-all flex items-center gap-1.5 ${
                                    uiMode === "simple"
                                        ? "bg-primary text-white shadow-2xs"
                                        : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Simple Mode</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setUiMode("full")}
                                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all ${
                                    uiMode === "full"
                                        ? "bg-white text-slate-900 shadow-2xs border border-slate-200"
                                        : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                Full ERP
                            </button>
                        </div>

                        {/* Zero-Friction Save Button in Guest Mode */}
                        {isGuestSandbox && (
                            <button
                                type="button"
                                onClick={() => setSaveModalOpen(true)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs sm:text-sm font-extrabold shadow-xs min-h-[40px]"
                            >
                                <Save className="h-4 w-4" />
                                <span>
                                    Save Project{unsavedGuestChanges > 0 ? ` (${unsavedGuestChanges})` : ""}
                                </span>
                            </button>
                        )}

                        {/* Muse Quick Trigger */}
                        <button
                            type="button"
                            onClick={() => window.dispatchEvent(new CustomEvent("fzp-toggle-muse"))}
                            className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 text-primary text-xs font-extrabold hover:bg-blue-100 min-h-[40px]"
                            title="Open Muse AI Dispatch Copilot"
                        >
                            <Sparkles className="h-4 w-4 text-orange-500" />
                            <span>Muse AI</span>
                        </button>

                        {/* Notifications */}
                        <div className="relative" ref={notifRef}>
                            <button
                                onClick={() => setShowNotifDropdown(!showNotifDropdown)}
                                className="relative p-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
                                aria-label="Notifications"
                            >
                                <Bell className="h-5 w-5 text-slate-700" />
                                {unreadCount > 0 && (
                                    <span className="absolute -top-1 -right-1 h-5 w-5 flex items-center justify-center rounded-full bg-orange-500 text-[10px] font-extrabold text-white">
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
