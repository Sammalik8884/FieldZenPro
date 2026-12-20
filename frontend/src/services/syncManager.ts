import { getSyncQueue, clearSyncQueue, removeFromSyncQueue } from "./db";
import { apiClient, isEffectiveOfflineMode } from "./apiClient";

export interface SyncProcessSummary {
    success: boolean;
    syncedCount: number;
}

export const processSyncQueue = async (): Promise<SyncProcessSummary> => {
    try {
        if (isEffectiveOfflineMode()) {
            return { success: false, syncedCount: 0 };
        }

        const queueItems = await getSyncQueue();
        if (queueItems.length === 0) {
            return { success: true, syncedCount: 0 };
        }

        let syncedCount = 0;
        const legacyItems = [];

        for (const item of queueItems) {
            if (item.payload?.__offlineHttp) {
                try {
                    await apiClient.request({
                        method: item.payload.method || "post",
                        url: item.payload.url,
                        data: item.payload.data,
                        headers: { "x-fzp-sync-replay": "1" },
                    });
                    await removeFromSyncQueue(item.id);
                    syncedCount++;
                } catch (err) {
                    console.warn("Offline replay warning:", err);
                    // Remove non-retryable 4xx items so queue never wedges permanently
                    const status = (err as any)?.response?.status;
                    if (status && status >= 400 && status < 500 && status !== 401) {
                        await removeFromSyncQueue(item.id);
                    }
                }
            } else {
                legacyItems.push(item);
            }
        }

        if (legacyItems.length > 0) {
            const requestPayload = {
                changes: legacyItems.map((item) => ({
                    entityType: item.entityType,
                    localMobileId: item.id,
                    serverId: item.serverId || null,
                    operation: item.operation,
                    mobileUpdatedAt: item.mobileUpdatedAt,
                    payload: item.payload,
                })),
            };
            const response = await apiClient.post("/Sync/push", requestPayload, {
                headers: { "x-fzp-sync-replay": "1" },
            });
            if (response.data) {
                await clearSyncQueue();
                syncedCount += legacyItems.length;
            }
        }

        if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("fzp-sync-queue-changed"));
            if (syncedCount > 0) {
                window.dispatchEvent(new CustomEvent("fzp-offline-synced", { detail: { syncedCount } }));
            }
        }

        return { success: true, syncedCount };
    } catch (error) {
        console.error("Sync Manager Failed:", error);
        return { success: false, syncedCount: 0 };
    }
};
