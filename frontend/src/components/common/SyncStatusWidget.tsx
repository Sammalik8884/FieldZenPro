import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useSync } from "../../contexts/SyncContext";
import { Cloud, CloudOff, RefreshCw, CheckCircle, Wifi } from "lucide-react";

const SyncStatusWidget: React.FC = () => {
    const { isOnline, isSimulatedOffline, setSimulatedOffline, pendingCount, isSyncing, forceSync } = useSync();

    const isIdleOnline = isOnline && pendingCount === 0 && !isSyncing;
    const isPending = isOnline && pendingCount > 0 && !isSyncing;

    if (isIdleOnline) return null;

    return (
        <div className="fixed bottom-24 md:bottom-6 right-4 md:right-6 z-50 flex flex-col items-end space-y-2 pointer-events-none">
            <AnimatePresence>
                {!isOnline && (
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 20 }}
                        className="bg-amber-600 text-white px-4 py-3 rounded-2xl shadow-xl border border-amber-400/40 flex items-center gap-3 pointer-events-auto max-w-sm"
                    >
                        <CloudOff className="animate-pulse shrink-0" size={20} />
                        <div className="min-w-0">
                            <p className="font-extrabold text-sm leading-tight">
                                {isSimulatedOffline ? "Offline Basement Mode (Test)" : "Offline Truck Mode"}
                            </p>
                            <p className="text-xs opacity-95 mt-0.5">
                                {pendingCount} update{pendingCount === 1 ? "" : "s"} saved on this device — sends automatically when signal returns.
                            </p>
                        </div>
                        {isSimulatedOffline && (
                            <button
                                type="button"
                                onClick={() => void setSimulatedOffline(false)}
                                className="ml-1 px-3 py-1.5 rounded-xl bg-white text-amber-900 font-extrabold text-xs whitespace-nowrap hover:bg-amber-50 shrink-0 inline-flex items-center gap-1 shadow-xs"
                            >
                                <Wifi size={13} />
                                <span>Reconnect &amp; Sync</span>
                            </button>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>

            <motion.button
                layout
                onClick={() => {
                    if (!isOnline && isSimulatedOffline) {
                        void setSimulatedOffline(false);
                    } else {
                        void forceSync();
                    }
                }}
                disabled={(!isOnline && !isSimulatedOffline) || isSyncing}
                className={`flex items-center space-x-2 px-4 py-2 rounded-full shadow-lg font-bold text-xs sm:text-sm transition-all pointer-events-auto
                    ${isSyncing ? "bg-blue-600 text-white cursor-wait" : ""}
                    ${isPending ? "bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer" : ""}
                    ${!isOnline ? "bg-slate-900 text-white border border-slate-700 cursor-pointer hover:bg-slate-800" : ""}
                `}
            >
                {isSyncing ? (
                    <RefreshCw size={15} className="animate-spin" />
                ) : !isOnline ? (
                    <CloudOff size={15} className="text-amber-400" />
                ) : pendingCount > 0 ? (
                    <Cloud size={15} />
                ) : (
                    <CheckCircle size={15} className="text-emerald-400" />
                )}

                <span>
                    {isSyncing
                        ? "Syncing offline queue..."
                        : !isOnline
                        ? `Offline Queue: ${pendingCount}${isSimulatedOffline ? " · Click to Sync" : ""}`
                        : pendingCount > 0
                        ? `Sync ${pendingCount} offline item${pendingCount === 1 ? "" : "s"}`
                        : "Up to date"}
                </span>
            </motion.button>
        </div>
    );
};

export default SyncStatusWidget;
