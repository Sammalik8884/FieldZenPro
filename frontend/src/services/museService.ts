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
}

export const museService = {
    getStatus: async (): Promise<MuseStatusResponse> => {
        const res = await apiClient.get<MuseStatusResponse>("/muse/status");
        return res.data;
    },

    chat: async (message: string, context?: string): Promise<string> => {
        const res = await apiClient.post<{ response: string; success: boolean }>("/muse/chat", {
            message,
            context,
        });
        return res.data.response;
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
