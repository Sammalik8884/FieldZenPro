import { apiClient } from "./apiClient";
import { PaymentRequestDto } from "../types/finance";

export interface PublicInvoicePayload {
    company: {
        name: string;
        phone: string;
        email: string;
        brandColor: string;
        achEnabled: boolean;
        stripeHostedAvailable: boolean;
    };
    invoice: {
        id: number;
        invoiceNumber: string;
        customerName: string;
        customerEmail: string;
        issueDate: string;
        dueDate: string;
        subTotal: number;
        taxAmount: number;
        totalAmount: number;
        amountPaid: number;
        balanceDue: number;
        status: number;
        statusString: string;
        paymentMethod?: string | null;
        paymentReference?: string | null;
        items: {
            id: number;
            description: string;
            quantity: number;
            unitPrice: number;
            totalPrice: number;
        }[];
    };
}

export const paymentService = {
    initiateStripeCheckout: async (request: PaymentRequestDto): Promise<{ isSuccess: boolean; checkoutUrl?: string; errorMessage?: string }> => {
        const response = await apiClient.post<any>("/Payment/initiate", request);
        const url = response.data?.checkoutUrl ?? response.data?.CheckoutUrl;
        return {
            isSuccess: Boolean(url),
            checkoutUrl: url,
            errorMessage: response.data?.error || response.data?.Error,
        };
    },

    sendPayLinkSms: async (invoiceId: number, phoneNumber?: string): Promise<{ message: string; payUrl: string }> => {
        const response = await apiClient.post("/Payment/send-link-sms", {
            invoiceId,
            phoneNumber,
            frontendOrigin: window.location.origin,
        });
        return response.data;
    },

    getPublicInvoice: async (token: string): Promise<PublicInvoicePayload> => {
        const response = await apiClient.get<PublicInvoicePayload>(`/Payment/public/${encodeURIComponent(token)}`);
        return response.data;
    },

    processPublicCheckout: async (
        token: string,
        payload: {
            method: "ach" | "card";
            payerName: string;
            payerEmail: string;
            bankName?: string;
            routingNumber?: string;
            accountLast4?: string;
            cardLast4?: string;
            useStripeHosted?: boolean;
        }
    ): Promise<{
        paid?: boolean;
        alreadyPaid?: boolean;
        redirectUrl?: string;
        invoiceNumber?: string;
        amountPaid?: number;
        paymentMethod?: string;
        paymentReference?: string;
        message?: string;
    }> => {
        const response = await apiClient.post(`/Payment/public/${encodeURIComponent(token)}/checkout`, payload);
        return response.data;
    },
};
