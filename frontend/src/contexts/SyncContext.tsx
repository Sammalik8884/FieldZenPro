import React, { createContext, useState, useEffect, useContext, ReactNode, useCallback } from "react";
import { getSyncQueue, addToSyncQueue, SyncQueueItem } from "../services/db";
import { processSyncQueue } from "../services/syncManager";
import { toast } from "react-hot-toast";

const OFFLINE_SIM_KEY = "fzp_sim_offline";

interface SyncContextType {
    isOnline: boolean;
    isSimulatedOffline: boolean;
    toggleSimulatedOffline: () => Promise<void>;
    setSimulatedOffline: (offline: boolean) => Promise<void>;
    pendingCount: number;
    isSyncing: boolean;
    forceSync: () => Promise<void>;
    enqueueSyncItem: (item: SyncQueueItem) => Promise<void>;
    refreshPendingCount: () => Promise<void>;
}

const SyncContext = createContext<SyncContextType | undefined>(undefined);

export const SyncProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
        typeof navigator !== "undefined" ? navigator.onLine : true
    );
    const [isSimulatedOffline, setIsSimulatedOfflineState] = useState<boolean>(() => {
        if (typeof window === "undefined") return false;
        const params = new URLSearchParams(window.location.search);
        if (params.get("offline") === "1") {
            sessionStorage.setItem(OFFLINE_SIM_KEY, "1");
            return true;
        }
        return sessionStorage.getItem(OFFLINE_SIM_KEY) === "1";
    });
    const [pendingCount, setPendingCount] = useState<number>(0);
    const [isSyncing, setIsSyncing] = useState<boolean>(false);

    const isOnline = browserOnline && !isSimulatedOffline;

    const refreshPendingCount = useCallback(async () => {
        try {
            const items = await getSyncQueue();
            setPendingCount(items.length);
        } catch (e) {
            console.error("Error reading queue:", e);
        }
    }, []);

    const forceSync = useCallback(async () => {
        if (typeof navigator !== "undefined" && !navigator.onLine) return;
        if (sessionStorage.getItem(OFFLINE_SIM_KEY) === "1") return;
        setIsSyncing(true);
        try {
            const res = await processSyncQueue();
            if (res.syncedCount > 0) {
                toast.success(`Synced ${res.syncedCount} offline action${res.syncedCount === 1 ? "" : "s"} to workspace!`);
            }
        } finally {
            await refreshPendingCount();
            setIsSyncing(false);
        }
    }, [refreshPendingCount]);

    useEffect(() => {
        setBrowserOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
        void refreshPendingCount();
    }, [refreshPendingCount]);

    useEffect(() => {
        const handleOnline = () => {
            setBrowserOnline(true);
            if (sessionStorage.getItem(OFFLINE_SIM_KEY) !== "1") {
                void forceSync();
            }
        };
        const handleOffline = () => setBrowserOnline(false);
        const handleQueueChanged = () => { void refreshPendingCount(); };

        window.addEventListener("online", handleOnline);
        window.addEventListener("offline", handleOffline);
        window.addEventListener("fzp-sync-queue-changed", handleQueueChanged);

        return () => {
            window.removeEventListener("online", handleOnline);
            window.removeEventListener("offline", handleOffline);
            window.removeEventListener("fzp-sync-queue-changed", handleQueueChanged);
        };
    }, [forceSync, refreshPendingCount]);

    const setSimulatedOffline = async (offline: boolean) => {
        if (offline) {
            sessionStorage.setItem(OFFLINE_SIM_KEY, "1");
            setIsSimulatedOfflineState(true);
            toast("Offline Truck Mode Active — changes save right on your device with zero cell service.", {
                icon: "📡",
                duration: 3500,
            });
        } else {
            sessionStorage.removeItem(OFFLINE_SIM_KEY);
            setIsSimulatedOfflineState(false);
            toast.success("Reconnected! Auto-syncing queued field actions...");
            await forceSync();
        }
    };

    const toggleSimulatedOffline = async () => {
        await setSimulatedOffline(!isSimulatedOffline);
    };

    const enqueueSyncItem = async (item: SyncQueueItem) => {
        await addToSyncQueue(item);
        await refreshPendingCount();
        if (isOnline) {
            await forceSync();
        }
    };

    return (
        <SyncContext.Provider
            value={{
                isOnline,
                isSimulatedOffline,
                toggleSimulatedOffline,
                setSimulatedOffline,
                pendingCount,
                isSyncing,
                forceSync,
                enqueueSyncItem,
                refreshPendingCount,
            }}
        >
            {children}
        </SyncContext.Provider>
    );
};

export const useSync = () => {
    const context = useContext(SyncContext);
    if (context === undefined) {
        throw new Error("useSync must be used within a SyncProvider");
    }
    return context;
};
