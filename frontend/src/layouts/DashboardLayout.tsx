import { useState } from "react";
import { Outlet } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { BottomNav } from "../components/common/BottomNav";
import { TrialBanner, TrialExpiredWall, useTrialEnforcement } from "../components/TrialBanner";
import { MuseChatPanel } from "../components/MuseChatPanel";
import { SaveWorkspaceOtpModal } from "../components/SaveWorkspaceOtpModal";
import { useAuth } from "../auth/AuthContext";

export const DashboardLayout = () => {
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const { isGuestSandbox } = useAuth();
    const isTrialExpired = useTrialEnforcement();

    return (
        <div className="flex h-screen bg-slate-50 text-slate-900 overflow-hidden">
            {!isGuestSandbox && isTrialExpired && <TrialExpiredWall />}

            {/* Mobile drawer backdrop */}
            {isSidebarOpen && (
                <div
                    className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-40 lg:hidden"
                    onClick={() => setIsSidebarOpen(false)}
                />
            )}

            {/* Permanent Desktop Sidebar + Mobile Drawer */}
            <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

            {/* Main Single-Screen Workspace */}
            <div className="flex-1 flex flex-col relative min-w-0 h-full overflow-hidden bg-slate-50">
                <Header onMenuClick={() => setIsSidebarOpen(true)} />
                {!isGuestSandbox && <TrialBanner />}

                <main className="flex-1 overflow-y-auto relative z-10 custom-scrollbar scroll-smooth-ios pb-20 md:pb-4">
                    <div className="w-full max-w-[1440px] mx-auto p-3 sm:p-5 lg:p-6">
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
