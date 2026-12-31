import { apiClient } from "./apiClient";

export interface RoutingJob {
    id: number;
    woNumber: string;
    customerName: string;
    address: string;
    phone: string;
    description: string;
    daysSinceCreated: number;
    hasPartsReady: boolean;
    status: string;
    scheduledDate: string | null;
}

export interface MuseOutlierResult {
    outlierIds: number[];
    reasoning: string;
}

export interface MuseStatusResponse {
    configured: boolean;
    llmConnected?: boolean;
    engine?: string;
    allowed?: boolean;
    blockCode?: string | null;
    blockMessage?: string | null;
    planTier?: string;
    isPaid?: boolean;
    isOwner?: boolean;
    monthlyLimit?: number;
    usedThisMonth?: number;
    remainingThisMonth?: number;
}

export interface MuseProposedAction {
    actionId: string;
    actionType: string;
    moduleBadge?: string;
    summary: string;
    workOrderId?: number;
    workOrderIds?: number[];
    technicianId?: string;
    technicianName?: string;
    technicianNotes?: string;
    targetDate?: string;
    newStatus?: string;
    isPriority?: boolean;
    customerId?: number;
    customerName?: string;
    customerPhone?: string;
    customerAddress?: string;
    customerEmail?: string;
    description?: string;
    amount?: number;
    isTiered?: boolean;
    isTaxable?: boolean;
    invoiceId?: number;
    invoiceNumber?: string;
    paymentMethod?: string;
    smsBody?: string;
    itemName?: string;
    itemType?: string;
    categoryType?: string;
    quantity?: number;
    binLocation?: string;
    serialNumber?: string;
    brand?: string;
    model?: string;
    frequencyMonths?: number;
    payloadJson?: string;
}

export interface MuseChatFullResponse {
    response: string;
    proposedActions?: MuseProposedAction[];
    success: boolean;
    planTier?: string;
    isPaid?: boolean;
    monthlyLimit?: number;
    usedThisMonth?: number;
    remainingThisMonth?: number;
}

export const museService = {
    getStatus: async (): Promise<MuseStatusResponse> => {
        const res = await apiClient.get<MuseStatusResponse>("/muse/status");
        return res.data;
    },

    chat: async (message: string, context?: string): Promise<string> => {
        const res = await apiClient.post<MuseChatFullResponse>("/muse/chat", {
            message,
            context,
        });
        return res.data.response;
    },

    chatWithActions: async (message: string, context?: string): Promise<MuseChatFullResponse> => {
        const res = await apiClient.post<MuseChatFullResponse>("/muse/chat", {
            message,
            context,
        });
        return res.data;
    },

    executeAction: async (
        action: MuseProposedAction
    ): Promise<{ success: boolean; message: string; entityId?: number; navigationPath?: string; refreshSettings?: boolean }> => {
        const res = await apiClient.post<{
            success: boolean;
            message: string;
            entityId?: number;
            navigationPath?: string;
            refreshSettings?: boolean;
        }>("/muse/execute-action", action);
        return res.data;
    },

    identifyOutliers: async (jobs: RoutingJob[]): Promise<MuseOutlierResult> => {
        const res = await apiClient.post<MuseOutlierResult>("/muse/identify-outliers", jobs);
        return res.data;
    },

    getRoutingCandidates: async (): Promise<RoutingJob[]> => {
        const res = await apiClient.get<RoutingJob[]>("/muse/routing-candidates");
        return res.data;
    },

    getContext: async (): Promise<string> => {
        const res = await apiClient.get<{ context: string }>("/muse/context");
        return res.data.context;
    },
};
