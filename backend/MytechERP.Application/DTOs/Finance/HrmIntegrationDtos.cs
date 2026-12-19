using System;
using System.Collections.Generic;

namespace MytechERP.Application.DTOs.Finance
{
    public class HrmInboundEventDto
    {
        public string IdempotencyKey { get; set; } = string.Empty;
        public string EventType { get; set; } = string.Empty;
        public int HrmCompanyId { get; set; }
        public int HrmSourceEntityId { get; set; }
        public string ReferenceCode { get; set; } = string.Empty;
        public int? PeriodYear { get; set; }
        public int? PeriodMonth { get; set; }
        public string Currency { get; set; } = "USD";
        public string Summary { get; set; } = string.Empty;
        public int EmployeeCount { get; set; }
        public decimal GrossAmount { get; set; }
        public decimal NetPayableAmount { get; set; }
        public decimal StatutoryLiabilitiesAmount { get; set; }
        public decimal RecoveriesAmount { get; set; }
        public string? Notes { get; set; }
        public HrmPayrollTotalsDto? Totals { get; set; }
        public List<HrmDepartmentTotalDto> Departments { get; set; } = new();
        public List<HrmPayrollEmployeeDto> Employees { get; set; } = new();
        public HrmEmployeeInfoDto? Employee { get; set; }
        public int? TotalInstallments { get; set; }
        public decimal? InstallmentAmount { get; set; }
        public decimal? Gratuity { get; set; }
        public decimal? LeaveEncashment { get; set; }
        public decimal? PendingSalary { get; set; }
        public decimal? OutstandingLoan { get; set; }
        public decimal? AdvanceRecovery { get; set; }
        public decimal? OtherDeductions { get; set; }
    }

    public class HrmPayrollTotalsDto
    {
        public decimal Basic { get; set; }
        public decimal Allowances { get; set; }
        public decimal Overtime { get; set; }
        public decimal Gross { get; set; }
        public decimal Net { get; set; }
        public decimal EobiEmployee { get; set; }
        public decimal EobiEmployer { get; set; }
        public decimal Sessi { get; set; }
        public decimal FundsEmployee { get; set; }
        public decimal FundsEmployer { get; set; }
        public decimal LoanDeduction { get; set; }
        public decimal AdvanceDeduction { get; set; }
        public decimal OtherDeductions { get; set; }
    }

    public class HrmDepartmentTotalDto
    {
        public string Name { get; set; } = string.Empty;
        public int EmployeeCount { get; set; }
        public decimal Gross { get; set; }
        public decimal Net { get; set; }
    }

    public class HrmPayrollEmployeeDto
    {
        public string? EmployeeCode { get; set; }
        public string Name { get; set; } = string.Empty;
        public string? Email { get; set; }
        public string? ExternalKey { get; set; }
        public string? Department { get; set; }
        public string? Designation { get; set; }
        public decimal Basic { get; set; }
        public decimal Allowances { get; set; }
        public decimal Overtime { get; set; }
        public decimal Penalties { get; set; }
        public decimal Gross { get; set; }
        public decimal Net { get; set; }
    }

    public class HrmEmployeeInfoDto
    {
        public string? EmployeeCode { get; set; }
        public string Name { get; set; } = string.Empty;
        public string? Email { get; set; }
        public string? ExternalKey { get; set; }
        public string? Department { get; set; }
        public string? BankDetails { get; set; }
    }

    public class HrmIngestResultDto
    {
        public string VoucherNumber { get; set; } = string.Empty;
        public string? ArfNumber { get; set; }
        public string PaymentStatus { get; set; } = string.Empty;
        public string? PaymentReference { get; set; }
        public bool AlreadyPosted { get; set; }
    }

    public class HrmVoucherLineDto
    {
        public string AccountCode { get; set; } = string.Empty;
        public string AccountName { get; set; } = string.Empty;
        public string AccountCategory { get; set; } = string.Empty;
        public string? CostCenterOrDepartment { get; set; }
        public string? EmployeeName { get; set; }
        public decimal Debit { get; set; }
        public decimal Credit { get; set; }
        public string? Narration { get; set; }
    }

    public class HrmVoucherDto
    {
        public int Id { get; set; }
        public string VoucherNumber { get; set; } = string.Empty;
        public string EventType { get; set; } = string.Empty;
        public string HrmReferenceCode { get; set; } = string.Empty;
        public int? PeriodYear { get; set; }
        public int? PeriodMonth { get; set; }
        public string Currency { get; set; } = "USD";
        public string SummaryDescription { get; set; } = string.Empty;
        public decimal GrossAmount { get; set; }
        public decimal NetPayableAmount { get; set; }
        public decimal StatutoryLiabilitiesAmount { get; set; }
        public decimal RecoveriesAmount { get; set; }
        public decimal TotalDebit { get; set; }
        public decimal TotalCredit { get; set; }
        public bool IsBalanced { get; set; }
        public string? LinkedArfNumber { get; set; }
        public string PaymentStatus { get; set; } = string.Empty;
        public decimal DisbursedAmount { get; set; }
        public DateTime? DisbursedAt { get; set; }
        public string? PaymentReference { get; set; }
        public DateTime CreatedAt { get; set; }
        public List<HrmVoucherLineDto> Lines { get; set; } = new();
    }

    public class HrmFinanceSummaryDto
    {
        public int VoucherCount { get; set; }
        public decimal TotalGrossPosted { get; set; }
        public decimal TotalNetPayable { get; set; }
        public decimal TotalStatutoryLiabilities { get; set; }
        public decimal TotalRecoveries { get; set; }
        public decimal PendingDisbursement { get; set; }
        public decimal Disbursed { get; set; }
        public int PendingVouchers { get; set; }
        public int DisbursedVouchers { get; set; }
        public decimal AdvancesAndLoansReceivable { get; set; }
    }

    public class HrmStatusDto
    {
        public bool IsConnected { get; set; }
        public int TenantId { get; set; }
        public string TenantName { get; set; } = string.Empty;
        public int? HrmCompanyId { get; set; }
        public string? HrmCompanyName { get; set; }
        public string? HrmApiBaseUrl { get; set; }
        public string? HrmFrontendUrl { get; set; }
        public string? MytechErpPortalUrl { get; set; }
        public bool ServerDefaultsConfigured { get; set; }
        public bool HrmReachable { get; set; }
        public string? HrmError { get; set; }
        public DateTime? ConnectedAt { get; set; }
        public DateTime? LastSyncedAt { get; set; }
        public string? LastSyncSummary { get; set; }
        public int ErpEmployeeCount { get; set; }
        public int ErpOfficeCount { get; set; }
        public HrmFinanceSummaryDto Summary { get; set; } = new();
        public List<HrmVoucherDto> Vouchers { get; set; } = new();
    }

    public class HrmConnectRequestDto
    {
        public string? HrmApiBaseUrl { get; set; }
        public string? HrmFrontendUrl { get; set; }
        public string? BootstrapKey { get; set; }
        public string? ErpPublicApiUrl { get; set; }
        public string? ErpFrontendUrl { get; set; }
    }

    public class HrmSyncWorkforceRequestDto
    {
        public bool SeedDemoStaffIfEmpty { get; set; }
    }

    public class HrmSyncWorkforceResultDto
    {
        public int OfficesSent { get; set; }
        public int EmployeesSent { get; set; }
        public int HrmDepartmentsCreated { get; set; }
        public int HrmEmployeesCreated { get; set; }
        public int HrmEmployeesUpdated { get; set; }
        public int HrmTotalEmployees { get; set; }
        public int DemoStaffSeeded { get; set; }
    }

    public class HrmPullResultDto
    {
        public int EventsReceived { get; set; }
        public int VouchersPosted { get; set; }
        public int AlreadyPosted { get; set; }
        public int Failed { get; set; }
        public List<string> Errors { get; set; } = new();
    }

    public class HrmDisburseVoucherDto
    {
        public string ModeOfPayment { get; set; } = "Transfer";
        public string? BankReference { get; set; }
        public string? Remarks { get; set; }
    }

    public class HrmRunWorkflowRequestDto
    {
        public int? Year { get; set; }
        public int? Month { get; set; }
        public bool SeedDemoStaffIfEmpty { get; set; } = true;
        public bool CreateSalaryAdvance { get; set; } = true;
        public bool AutoDisburseInAccounts { get; set; }
    }

    public class HrmWorkflowStageDto
    {
        public int Stage { get; set; }
        public string Title { get; set; } = string.Empty;
        public string Status { get; set; } = "pending";
        public string Detail { get; set; } = string.Empty;
        public long ElapsedMs { get; set; }
    }

    public class HrmWorkflowResultDto
    {
        public bool Success { get; set; }
        public int Year { get; set; }
        public int Month { get; set; }
        public List<HrmWorkflowStageDto> Stages { get; set; } = new();
        public List<HrmVoucherDto> Vouchers { get; set; } = new();
        public string? Error { get; set; }
    }

    public class HrmSsoLaunchResultDto
    {
        public string Url { get; set; } = string.Empty;
        public DateTime ExpiresAt { get; set; }
    }
}
