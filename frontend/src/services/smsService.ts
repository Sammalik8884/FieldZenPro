import { apiClient } from "./apiClient";

export interface SmsThreadDto {
    threadKey: string;
    customerId?: number | null;
    customerName: string;
    phone: string;
    lastMessageBody: string;
    lastDirection: "Outbound" | "Inbound" | string;
    lastMessageAt?: string | null;
    unreadCount: number;
    totalMessages: number;
}

export interface SmsMessageDto {
    id: number;
    customerId?: number | null;
    customerName: string;
    workOrderId?: number | null;
    direction: "Outbound" | "Inbound" | string;
    fromNumber: string;
    toNumber: string;
    body: string;
    provider: string;
    providerMessageSid: string;
    status: string;
    isRead: boolean;
    category: string;
    createdAt: string;
}

export interface GoogleReviewRequestDto {
    id: number;
    workOrderId: number;
    customerId: number;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    channel: string;
    reviewUrl: string;
    messageBody: string;
    status: string;
    sentAt: string;
}

export const smsService = {
    getThreads: async (): Promise<SmsThreadDto[]> => {
        const res = await apiClient.get<SmsThreadDto[]>("/sms/threads");
        return res.data;
    },
    getMessages: async (params: { customerId?: number; phone?: string }): Promise<SmsMessageDto[]> => {
        const q = new URLSearchParams();
        if (params.customerId) q.set("customerId", String(params.customerId));
        if (params.phone) q.set("phone", params.phone);
        const res = await apiClient.get<SmsMessageDto[]>(`/sms/messages?${q.toString()}`);
        return res.data;
    },
    send: async (payload: {
        customerId?: number;
        workOrderId?: number;
        toNumber?: string;
        body: string;
        category?: string;
    }): Promise<SmsMessageDto> => {
        const res = await apiClient.post<SmsMessageDto>("/sms/send", payload);
        return res.data;
    },
    simulateInbound: async (payload: {
        customerId?: number;
        fromNumber?: string;
        body?: string;
    }): Promise<SmsMessageDto> => {
        const res = await apiClient.post<SmsMessageDto>("/sms/simulate-inbound", payload);
        return res.data;
    },
};

export const reviewService = {
    getAll: async (): Promise<GoogleReviewRequestDto[]> => {
        const res = await apiClient.get<GoogleReviewRequestDto[]>("/reviews");
        return res.data;
    },
    getByJob: async (workOrderId: number): Promise<{ sent: boolean; request: GoogleReviewRequestDto | null }> => {
        const res = await apiClient.get(`/reviews/job/${workOrderId}`);
        return res.data;
    },
    sendForJob: async (workOrderId: number): Promise<GoogleReviewRequestDto> => {
        const res = await apiClient.post<GoogleReviewRequestDto>(`/reviews/send/${workOrderId}`);
        return res.data;
    },
};
