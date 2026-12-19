import { apiClient } from "./apiClient";

export interface HrmVoucherLine {
    accountCode: string;
    accountName: string;
    accountCategory: string;
    costCenterOrDepartment?: string | null;
    employeeName?: string | null;
    debit: number;
    credit: number;
    narration?: string | null;
}

export interface HrmVoucher {
    id: number;
    voucherNumber: string;
    eventType: string;
    hrmReferenceCode: string;
    periodYear?: number | null;
    periodMonth?: number | null;
    currency: string;
    summaryDescription: string;
    grossAmount: number;
    netPayableAmount: number;
    statutoryLiabilitiesAmount: number;
    recoveriesAmount: number;
    totalDebit: number;
    totalCredit: number;
    isBalanced: boolean;
    linkedArfNumber?: string | null;
    paymentStatus: "PostedPendingDisbursement" | "DisbursedAndReconciled" | "SettledZeroNet";
    disbursedAmount: number;
    disbursedAt?: string | null;
    paymentReference?: string | null;
    createdAt: string;
    lines: HrmVoucherLine[];
}

export interface HrmFinanceSummary {
    voucherCount: number;
    totalGrossPosted: number;
    totalNetPayable: number;
    totalStatutoryLiabilities: number;
    totalRecoveries: number;
    pendingDisbursement: number;
    disbursed: number;
    pendingVouchers: number;
    disbursedVouchers: number;
    advancesAndLoansReceivable: number;
}

export interface HrmStatus {
    isConnected: boolean;
    tenantId: number;
    tenantName: string;
    hrmCompanyId?: number | null;
    hrmCompanyName?: number | string | null;
    hrmApiBaseUrl?: string | null;
    hrmFrontendUrl?: string | null;
    mytechErpPortalUrl?: string | null;
    serverDefaultsConfigured?: boolean;
    hrmReachable: boolean;
    hrmError?: string | null;
    connectedAt?: string | null;
    lastSyncedAt?: string | null;
    lastSyncSummary?: string | null;
    erpEmployeeCount: number;
    erpOfficeCount: number;
    summary: HrmFinanceSummary;
    vouchers: HrmVoucher[];
}

export interface HrmWorkflowStage {
    stage: number;
    title: string;
    status: "done" | "skipped" | "failed" | "pending";
    detail: string;
    elapsedMs: number;
}

export interface HrmWorkflowResult {
    success: boolean;
    year: number;
    month: number;
    stages: HrmWorkflowStage[];
    vouchers: HrmVoucher[];
    error?: string | null;
}

export interface HrmConnectRequest {
    hrmApiBaseUrl?: string;
    hrmFrontendUrl?: string;
    bootstrapKey?: string;
}

export interface HrmRunWorkflowRequest {
    year?: number;
    month?: number;
    seedDemoStaffIfEmpty: boolean;
    createSalaryAdvance: boolean;
    autoDisburseInAccounts: boolean;
}

export interface HrmDisburseRequest {
    modeOfPayment: "Transfer" | "Cheque";
    bankReference?: string;
    remarks?: string;
}

export const HRM_EVENT_LABELS: Record<string, string> = {
    PAYROLL_RUN_FINALIZED: "Monthly Statutory Payroll",
    ADVANCE_APPROVED: "Salary Advance",
    LOAN_ISSUED: "Employee Loan",
    SETTLEMENT_FINALIZED: "Final Settlement",
};

const base = "/hrm-integration";

export const hrmIntegrationService = {
    status: async (): Promise<HrmStatus> => (await apiClient.get<HrmStatus>(`${base}/status`)).data,
    connect: async (body?: HrmConnectRequest): Promise<HrmStatus> => (await apiClient.post<HrmStatus>(`${base}/connect`, body ?? {})).data,
    syncWorkforce: async (seedDemoStaffIfEmpty = false) =>
        (await apiClient.post(`${base}/sync-workforce`, { seedDemoStaffIfEmpty })).data as {
            officesSent: number; employeesSent: number; hrmEmployeesCreated: number; hrmEmployeesUpdated: number;
            hrmTotalEmployees: number; demoStaffSeeded: number;
        },
    pushFieldInputs: async (year?: number, month?: number) =>
        (await apiClient.post<{ applied: number; year: number; month: number }>(`${base}/push-field-inputs`, { year: year ?? 0, month: month ?? 0 })).data,
    pullFinances: async () =>
        (await apiClient.post(`${base}/pull-finances`)).data as {
            eventsReceived: number; vouchersPosted: number; alreadyPosted: number; failed: number; errors: string[];
        },
    ssoLaunch: async () => (await apiClient.post<{ url: string; expiresAt: string }>(`${base}/sso-launch`)).data,
    disburse: async (voucherId: number, body: HrmDisburseRequest): Promise<HrmVoucher> =>
        (await apiClient.post<HrmVoucher>(`${base}/vouchers/${voucherId}/disburse`, body)).data,
    runCompleteWorkflow: async (body: HrmRunWorkflowRequest): Promise<HrmWorkflowResult> =>
        (await apiClient.post<HrmWorkflowResult>(`${base}/run-complete-workflow`, body)).data,
};
