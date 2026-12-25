import { apiClient } from "./apiClient";

export interface QuotationItemDto {
    id: number;
    productId: number;
    description: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
}

export interface QuoteTierItemDto {
    description: string;
    quantity: number;
    unitPrice: number;
}

export interface QuoteTierDto {
    key: "Good" | "Better" | "Best" | string;
    label: string;
    subtitle: string;
    isRecommended: boolean;
    items: QuoteTierItemDto[];
    subTotal: number;
    taxAmount: number;
    total: number;
}

export interface QuotationDto {
    id: number;
    quoteNumber: string;
    validUntil: string;
    status: string;
    createdAt: string;
    customerId: number;
    customerName: string;
    customerPhone?: string;
    customerEmail?: string;
    siteName?: string;
    currency: string;
    subTotal: number;
    gstPercentage: number;
    gstAmount: number;
    incomeTaxPercentage: number;
    incomeTaxAmount: number;
    adjustment: number;
    grandTotal: number;
    notes?: string;
    isTiered?: boolean;
    tiers?: QuoteTierDto[];
    selectedTier?: string | null;
    publicToken?: string;
    acceptedByName?: string | null;
    approvedAt?: string | null;
    items: QuotationItemDto[];
}

export interface CreateQuotationItemDto {
    productId?: number | null;
    description?: string;
    quantity: number;
    unitPrice?: number;
    manualCommissionPct?: number;
}

export interface CreateQuotationDto {
    customerId: number;
    opportunityId?: number;
    siteId?: number;
    assetId?: number;
    currency: string;
    exchangeRate: number;
    globalCommissionPct: number;
    gstPercentage: number;
    incomeTaxPercentage: number;
    adjustment: number;
    notes?: string;
    validUntil?: string;
    isTiered?: boolean;
    tiers?: QuoteTierDto[];
    selectedTier?: string;
    sendImmediately?: boolean;
    items: CreateQuotationItemDto[];
}

export interface QuoteItemMapDto {
    productId: number;
    quantity: number;
    unitPrice: number;
    description: string;
}

export interface ConvertFailureToQuoteDto {
    workOrderId: number;
    failedChecklistIds: number[];
    items: QuoteItemMapDto[];
}

export interface PublicEstimateResponse {
    company: {
        name: string;
        phone: string;
        email: string;
        brandColor: string;
    };
    estimate: QuotationDto;
}

export const quotationService = {
    getAllQuotations: async (): Promise<QuotationDto[]> => {
        const response = await apiClient.get("/Quotation");
        return response.data;
    },

    getQuotationById: async (id: number): Promise<QuotationDto> => {
        const response = await apiClient.get(`/Quotation/${id}`);
        return response.data;
    },

    createQuotation: async (data: CreateQuotationDto): Promise<QuotationDto> => {
        const response = await apiClient.post("/Quotation", data);
        return response.data;
    },

    updateQuotation: async (id: number, data: CreateQuotationDto): Promise<QuotationDto> => {
        const response = await apiClient.put(`/Quotation/${id}`, data);
        return response.data;
    },

    selectTier: async (id: number, tierKey: string): Promise<QuotationDto> => {
        const response = await apiClient.post(`/Quotation/${id}/select-tier`, { tierKey });
        return response.data;
    },

    deleteQuotation: async (id: number): Promise<void> => {
        await apiClient.delete(`/Quotation/${id}`);
    },

    downloadPdf: async (id: number): Promise<Blob> => {
        const response = await apiClient.get(`/Quotation/${id}/pdf`, {
            responseType: "blob",
        });
        return response.data;
    },

    sendEmail: async (id: number): Promise<{ message?: string; approvalUrl?: string }> => {
        const response = await apiClient.post(`/Quotation/${id}/send-email`);
        return response.data;
    },

    sendSms: async (id: number, phoneNumber?: string): Promise<{ message: string; approvalUrl: string }> => {
        const response = await apiClient.post(`/Quotation/${id}/send-sms`, {
            phoneNumber,
            frontendOrigin: window.location.origin,
        });
        return response.data;
    },

    getPublicEstimate: async (token: string): Promise<PublicEstimateResponse> => {
        const response = await apiClient.get(`/Quotation/public/${encodeURIComponent(token)}`);
        return response.data;
    },

    acceptPublicEstimate: async (
        token: string,
        payload: { tierKey?: string; customerName: string }
    ): Promise<{ message: string; estimate: QuotationDto }> => {
        const response = await apiClient.post(`/Quotation/public/${encodeURIComponent(token)}/accept`, payload);
        return response.data;
    },

    convertToWorkOrder: async (id: number): Promise<{ message: string; workOrderId: number }> => {
        const response = await apiClient.post(`/Quotation/${id}/convert-to-workorder`);
        return response.data;
    },

    submitForApproval: async (id: number): Promise<any> => {
        const response = await apiClient.post(`/Quotation/${id}/submit`);
        return response.data;
    },

    approve: async (id: number): Promise<any> => {
        const response = await apiClient.post(`/Quotation/${id}/approve`);
        return response.data;
    },

    reject: async (id: number, comment: string): Promise<any> => {
        const response = await apiClient.post(`/Quotation/${id}/reject`, JSON.stringify(comment), {
            headers: { "Content-Type": "application/json" },
        });
        return response.data;
    },

    convertToContract: async (id: number, startDate?: string): Promise<{ message: string; contractId: number }> => {
        const url = startDate
            ? `/Quotation/${id}/convert-to-contract?startDate=${encodeURIComponent(startDate)}`
            : `/Quotation/${id}/convert-to-contract`;
        const response = await apiClient.post(url);
        return response.data;
    },

    createFromFailure: async (data: ConvertFailureToQuoteDto): Promise<{ message: string; quoteId: number; nextStep: string }> => {
        const response = await apiClient.post(`/Quotation/create-from-failure`, data);
        return response.data;
    },
};
