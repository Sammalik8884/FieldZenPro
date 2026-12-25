import { apiClient } from "./apiClient";

export interface QuickBooksMappingDto {
    id: number;
    entityType: string;
    localEntityId: number;
    quickBooksId: string;
    quickBooksSyncToken: string;
    lastDirection: string;
    lastSyncedAt: string;
}

export interface QuickBooksSyncLogDto {
    id: number;
    direction: string;
    triggerSource: string;
    customersPushed: number;
    customersPulled: number;
    invoicesPushed: number;
    invoicesPulled: number;
    paymentsPushed: number;
    paymentsPulled: number;
    status: string;
    summary: string;
    createdAt: string;
}

export interface QuickBooksStatusDto {
    isConnected: boolean;
    realmId: string;
    companyName: string;
    environment: string;
    twoWayEnabled: boolean;
    autoSyncOnChange: boolean;
    hasOAuthAppConfigured: boolean;
    connectedAt?: string | null;
    lastOutboundSyncAt?: string | null;
    lastInboundSyncAt?: string | null;
    lastSyncStatus: string;
    lastSyncSummary: string;
    mappedCustomersCount: number;
    mappedInvoicesCount: number;
    mappedPaymentsCount: number;
    recentMappings: QuickBooksMappingDto[];
    recentLogs: QuickBooksSyncLogDto[];
}

export const quickbooksService = {
    getStatus: async (): Promise<QuickBooksStatusDto> => {
        const res = await apiClient.get<QuickBooksStatusDto>("/quickbooks/status");
        return res.data;
    },
    getOAuthUrl: async (): Promise<{ url: string | null; mode: string; message: string }> => {
        const res = await apiClient.get("/quickbooks/oauth-url");
        return res.data;
    },
    connect: async (payload: {
        realmId?: string;
        companyName?: string;
        environment?: string;
        accessToken?: string;
        refreshToken?: string;
        twoWayEnabled?: boolean;
        autoSyncOnChange?: boolean;
        runInitialSync?: boolean;
    }): Promise<QuickBooksStatusDto> => {
        const res = await apiClient.post<QuickBooksStatusDto>("/quickbooks/connect", payload);
        return res.data;
    },
    updateSettings: async (payload: {
        twoWayEnabled?: boolean;
        autoSyncOnChange?: boolean;
    }): Promise<QuickBooksStatusDto> => {
        const res = await apiClient.put<QuickBooksStatusDto>("/quickbooks/settings", payload);
        return res.data;
    },
    disconnect: async (): Promise<QuickBooksStatusDto> => {
        const res = await apiClient.post<QuickBooksStatusDto>("/quickbooks/disconnect");
        return res.data;
    },
    runSync: async (direction: "TwoWay" | "Outbound" | "Inbound" = "TwoWay"): Promise<{ log: QuickBooksSyncLogDto; status: QuickBooksStatusDto }> => {
        const res = await apiClient.post("/quickbooks/sync", { direction });
        return res.data;
    },
    simulateRemoteEvent: async (payload: {
        eventType: "payment" | "customer" | "invoice";
        invoiceId?: number;
        customerName?: string;
        customerEmail?: string;
        customerPhone?: string;
        amount?: number;
    }): Promise<{ log: QuickBooksSyncLogDto; status: QuickBooksStatusDto }> => {
        const res = await apiClient.post("/quickbooks/simulate-remote-event", payload);
        return res.data;
    },
};
