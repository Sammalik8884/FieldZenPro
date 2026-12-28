import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { BottomNav } from "../components/common/BottomNav";
import { TrialBanner, TrialExpiredWall, useTrialEnforcement } from "../components/TrialBanner";
import { MuseChatPanel } from "../components/MuseChatPanel";
import { SaveWorkspaceOtpModal } from "../components/SaveWorkspaceOtpModal";
import { useAuth } from "../auth/AuthContext";

const autoCollapsed = () =>
    typeof window !== "undefined" && window.innerWidth >= 1024 && window.innerWidth < 1440;

export const DashboardLayout = () => {
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [isRailCollapsed, setIsRailCollapsed] = useState<boolean>(() => {
        const manual = typeof window !== "undefined" ? sessionStorage.getItem("fzp_rail_manual") : null;
        if (manual === "collapsed") return true;
        if (manual === "expanded") return false;
        return autoCollapsed();
    });
    const { isGuestSandbox, hasRole } = useAuth();
    const { pathname } = useLocation();
    const isFullViewportRoute = pathname === "/messages";
    const isSuperAdmin = hasRole(["SuperAdmin"]);
    const isTrialExpired = useTrialEnforcement();

    useEffect(() => {
        const onResize = () => {
            if (sessionStorage.getItem("fzp_rail_manual")) return;
            setIsRailCollapsed(autoCollapsed());
        };
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, []);

    const toggleRail = () => {
        setIsRailCollapsed((c) => {
            sessionStorage.setItem("fzp_rail_manual", c ? "expanded" : "collapsed");
            return !c;
        });
    };

    return (
        <div className="flex h-[100dvh] bg-slate-50 text-slate-900 overflow-hidden">
            {!isGuestSandbox && !isSuperAdmin && isTrialExpired && <TrialExpiredWall />}

            {/* Mobile drawer backdrop */}
            {isSidebarOpen && (
                <div
                    className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-40 lg:hidden"
                    onClick={() => setIsSidebarOpen(false)}
                />
            )}

            {/* Permanent Desktop Sidebar (auto-collapses to an icon rail on laptops) + Mobile Drawer */}
            <Sidebar
                isOpen={isSidebarOpen}
                onClose={() => setIsSidebarOpen(false)}
                isCollapsed={isRailCollapsed}
                onToggleCollapse={toggleRail}
            />

            {/* Main Single-Screen Workspace */}
            <div className="flex-1 flex flex-col relative min-w-0 h-full overflow-hidden bg-slate-50">
                <Header
                    onMenuClick={() => setIsSidebarOpen(true)}
                    isCollapsed={isRailCollapsed}
                    onToggleCollapse={toggleRail}
                />
                {!isGuestSandbox && !isSuperAdmin && <TrialBanner />}

                <main
                    className={
                        isFullViewportRoute
                            ? "flex-1 min-h-0 flex flex-col overflow-hidden relative z-10 pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:pb-2"
                            : "flex-1 overflow-y-auto relative z-10 custom-scrollbar scroll-smooth-ios pb-20 md:pb-3"
                    }
                >
                    <div
                        className={
                            isFullViewportRoute
                                ? "w-full max-w-[1680px] mx-auto px-2 py-1.5 sm:px-3.5 sm:py-2.5 xl:px-5 xl:py-3 flex-1 min-h-0 flex flex-col"
                                : "w-full max-w-[1680px] mx-auto px-2.5 py-2 sm:px-3.5 sm:py-2.5 xl:px-5 xl:py-3"
                        }
                    >
                        <Outlet />
                    </div>
                </main>
            </div>

            <BottomNav onMenuClick={() => setIsSidebarOpen(true)} />
            <MuseChatPanel />
            <SaveWorkspaceOtpModal />
        </div>
    );
};
