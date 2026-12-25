import { apiClient } from './apiClient';

export interface CompanySettingsDto {
    id: number;
    tenantId?: number;
    companyName: string;
    contactPerson?: string;
    address: string;
    city: string;
    state: string;
    zip: string;
    phone: string;
    companyEmail: string;
    chaseListEmail: string;
    taxRate: number;
    sumUpPaymentUrl: string;
    noShowLaborFee: number;
    noShowTruckFee: number;
    tradePreset?: string;
    uiMode?: "simple" | "full" | string;
    brandColor?: string;
    customizationJson?: string;
    smsEnabled?: boolean;
    twilioAccountSid?: string;
    twilioAuthToken?: string;
    twilioFromNumber?: string;
    googleReviewUrl?: string;
    autoGoogleReviewOnComplete?: boolean;
    googleReviewSmsTemplate?: string;
    achEnabled?: boolean;
    updatedAt: string;
}

export const companySettingsService = {
    get: async (): Promise<CompanySettingsDto> => {
        const res = await apiClient.get<CompanySettingsDto>('/CompanySettings');
        return res.data;
    },
    update: async (dto: Partial<CompanySettingsDto>): Promise<CompanySettingsDto> => {
        const res = await apiClient.put<CompanySettingsDto>('/CompanySettings', dto);
        return res.data;
    },
};

export interface ChaseListItemDto {
    invoiceId: number;
    invoiceNumber: string;
    customerId: number;
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    totalAmount: number;
    amountPaid: number;
    balanceDue: number;
    dueDate: string;
    daysOverdue: number;
    status: string;
    sumUpPaymentLink?: string;
}

export const chaseListService = {
    getAll: async (): Promise<ChaseListItemDto[]> => {
        const res = await apiClient.get<ChaseListItemDto[]>('/ChaseList');
        return res.data;
    },
    emailToPhone: async (): Promise<{ message: string }> => {
        const res = await apiClient.post<{ message: string }>('/ChaseList/email');
        return res.data;
    },
};

export interface NoShowReceiptDto {
    receiptType: string;
    isExisting?: boolean;
    invoiceId: number;
    invoiceNumber: string;
    date: string;
    company: { name: string; address: string; city: string; state: string; zip: string; phone: string };
    customer: { name: string; phone: string; address: string };
    lineItems: { description: string; amount: number }[];
    subTotal: number;
    taxAmount: number;
    taxRate: number;
    totalAmount: number;
    note: string;
    sumUpPaymentLink?: string;
}

export const noShowReceiptService = {
    generate: async (workOrderId: number): Promise<NoShowReceiptDto> => {
        const res = await apiClient.post<NoShowReceiptDto>(`/Invoice/no-show-receipt/${workOrderId}`);
        return res.data;
    },
};
