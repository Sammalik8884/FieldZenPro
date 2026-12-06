import { apiClient } from "./apiClient";

export interface ImportPreviewRow {
    rowIndex: number;
    customerName: string;
    phone: string;
    street: string;
    city: string;
    state: string;
    fullAddress: string;
    description: string;
    scheduledDate: string | null;
    matchedCustomerId: number | null;
    matchedCustomerName: string | null;
    conflictReason: string | null;
    action: "use_existing" | "create_new" | "skip";
}

export interface ImportPreviewResponse {
    rows: ImportPreviewRow[];
    totalRows: number;
}

export interface ConfirmedImportRow {
    rowIndex: number;
    action: "use_existing" | "create_new" | "skip";
    existingCustomerId?: number | null;
    customerName: string;
    phone: string;
    fullAddress: string;
    description: string;
    scheduledDate: string | null;
}

export interface ImportConfirmResponse {
    imported: number;
    skipped: number;
    errors: string[];
}

export const importService = {
    preview: async (file: File): Promise<ImportPreviewResponse> => {
        const formData = new FormData();
        formData.append("file", file);
        const res = await apiClient.post<ImportPreviewResponse>("/import/preview", formData, {
            headers: { "Content-Type": "multipart/form-data" },
        });
        return res.data;
    },

    confirm: async (rows: ConfirmedImportRow[]): Promise<ImportConfirmResponse> => {
        const res = await apiClient.post<ImportConfirmResponse>("/import/confirm", { rows });
        return res.data;
    },
};
