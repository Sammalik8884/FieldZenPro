using Microsoft.EntityFrameworkCore;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace MytechERP.API.Services
{
    /// <summary>
    /// Idempotently guarantees all multi-tenant profile, engagement telemetry, and post-migration
    /// tables/columns exist in Azure SQL. Every CREATE TABLE and ALTER TABLE runs in its own
    /// standalone T-SQL batch so SQL Server never rejects a batch at compile time.
    /// </summary>
    public static class DatabaseSchemaBootstrapper
    {
        private static readonly SemaphoreSlim _lock = new(1, 1);
        private static volatile bool _verified = false;
        public static string? LastError { get; private set; }

        public static async Task<bool> EnsureSchemaAsync(ApplicationDbContext context)
        {
            if (_verified) return true;

            await _lock.WaitAsync();
            var batchErrors = new List<string>();
            try
            {
                if (_verified) return true;

                // IMPORTANT: Keep every CREATE TABLE and every ALTER TABLE in separate batches
                // so T-SQL compile-time object resolution never aborts a CREATE TABLE batch.
                (string Label, string Sql)[] ddlBatches = new[]
                {
                    ("Create TenantProfiles", @"
                    IF OBJECT_ID(N'dbo.TenantProfiles', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[TenantProfiles] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_TenantProfiles] PRIMARY KEY,
                            [TenantId] INT NOT NULL,
                            [CompanyName] NVARCHAR(200) NOT NULL CONSTRAINT [DF_TP_CompanyName] DEFAULT N'',
                            [ContactPerson] NVARCHAR(150) NOT NULL CONSTRAINT [DF_TP_ContactPerson] DEFAULT N'',
                            [Address] NVARCHAR(300) NOT NULL CONSTRAINT [DF_TP_Address] DEFAULT N'',
                            [City] NVARCHAR(100) NOT NULL CONSTRAINT [DF_TP_City] DEFAULT N'',
                            [State] NVARCHAR(50) NOT NULL CONSTRAINT [DF_TP_State] DEFAULT N'',
                            [Zip] NVARCHAR(20) NOT NULL CONSTRAINT [DF_TP_Zip] DEFAULT N'',
                            [Phone] NVARCHAR(40) NOT NULL CONSTRAINT [DF_TP_Phone] DEFAULT N'',
                            [CompanyEmail] NVARCHAR(200) NOT NULL CONSTRAINT [DF_TP_CompanyEmail] DEFAULT N'',
                            [ChaseListEmail] NVARCHAR(200) NOT NULL CONSTRAINT [DF_TP_ChaseListEmail] DEFAULT N'',
                            [TaxRate] DECIMAL(6,4) NOT NULL CONSTRAINT [DF_TP_TaxRate] DEFAULT 0.055,
                            [SumUpPaymentUrl] NVARCHAR(500) NOT NULL CONSTRAINT [DF_TP_SumUp] DEFAULT N'',
                            [NoShowLaborFee] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_TP_LaborFee] DEFAULT 45.00,
                            [NoShowTruckFee] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_TP_TruckFee] DEFAULT 40.00,
                            [TradePreset] NVARCHAR(60) NOT NULL CONSTRAINT [DF_TP_TradePreset] DEFAULT N'general',
                            [UiMode] NVARCHAR(20) NOT NULL CONSTRAINT [DF_TP_UiMode] DEFAULT N'simple',
                            [BrandColor] NVARCHAR(20) NOT NULL CONSTRAINT [DF_TP_BrandColor] DEFAULT N'#1E3A8A',
                            [MagicLinkToken] NVARCHAR(1000) NOT NULL CONSTRAINT [DF_TP_MagicLink] DEFAULT N'',
                            [CustomizationJson] NVARCHAR(MAX) NOT NULL CONSTRAINT [DF_TP_CustomJson] DEFAULT N'{}',
                            [AdminNotes] NVARCHAR(1000) NOT NULL CONSTRAINT [DF_TP_AdminNotes] DEFAULT N'',
                            [UpdatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_TP_UpdatedAt] DEFAULT GETUTCDATE()
                        );
                        CREATE UNIQUE INDEX [IX_TenantProfiles_TenantId] ON [dbo].[TenantProfiles] ([TenantId]);
                    END"),

                    ("Widen TenantProfiles.MagicLinkToken", @"
                    IF COL_LENGTH('dbo.TenantProfiles', 'MagicLinkToken') IS NOT NULL AND COL_LENGTH('dbo.TenantProfiles', 'MagicLinkToken') < 2000
                        EXEC(N'ALTER TABLE [dbo].[TenantProfiles] ALTER COLUMN [MagicLinkToken] NVARCHAR(1000) NOT NULL');"),

                    ("Create DailyEngagementMetrics", @"
                    IF OBJECT_ID(N'dbo.DailyEngagementMetrics', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[DailyEngagementMetrics] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_DailyEngagementMetrics] PRIMARY KEY,
                            [EventDate] NVARCHAR(10) NOT NULL,
                            [Source] NVARCHAR(40) NOT NULL,
                            [FeatureKey] NVARCHAR(80) NOT NULL,
                            [FeatureLabel] NVARCHAR(160) NOT NULL CONSTRAINT [DF_DEM_Label] DEFAULT N'',
                            [ClickCount] INT NOT NULL CONSTRAINT [DF_DEM_Clicks] DEFAULT 0,
                            [DurationSeconds] INT NOT NULL CONSTRAINT [DF_DEM_Secs] DEFAULT 0,
                            [UniqueSessions] INT NOT NULL CONSTRAINT [DF_DEM_Uniq] DEFAULT 0,
                            [UpdatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_DEM_Upd] DEFAULT GETUTCDATE()
                        );
                        CREATE UNIQUE INDEX [IX_DailyEngagementMetrics_DaySourceFeature] ON [dbo].[DailyEngagementMetrics] ([EventDate],[Source],[FeatureKey]);
                    END"),

                    ("Create DailyEngagementSessions", @"
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[DailyEngagementSessions] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_DailyEngagementSessions] PRIMARY KEY,
                            [EventDate] NVARCHAR(10) NOT NULL,
                            [SessionId] NVARCHAR(80) NOT NULL,
                            [Source] NVARCHAR(40) NOT NULL,
                            [PagePath] NVARCHAR(200) NOT NULL CONSTRAINT [DF_DES_Path] DEFAULT N'',
                            [CompanyHint] NVARCHAR(160) NOT NULL CONSTRAINT [DF_DES_Co] DEFAULT N'',
                            [TotalClicks] INT NOT NULL CONSTRAINT [DF_DES_Clicks] DEFAULT 0,
                            [TotalSeconds] INT NOT NULL CONSTRAINT [DF_DES_Secs] DEFAULT 0,
                            [LastFeature] NVARCHAR(160) NOT NULL CONSTRAINT [DF_DES_Last] DEFAULT N'',
                            [UpdatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_DES_Upd] DEFAULT GETUTCDATE()
                        );
                        CREATE UNIQUE INDEX [IX_DailyEngagementSessions_DaySessionSource] ON [dbo].[DailyEngagementSessions] ([EventDate],[SessionId],[Source]);
                    END"),

                    ("Create CompanySettings", @"
                    IF OBJECT_ID(N'dbo.CompanySettings', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[CompanySettings] (
                            [Id] INT NOT NULL CONSTRAINT [DF_CS_Id] DEFAULT 1 CONSTRAINT [PK_CompanySettings] PRIMARY KEY,
                            [CompanyName] NVARCHAR(200) NOT NULL CONSTRAINT [DF_CS_Name] DEFAULT N'',
                            [Address] NVARCHAR(300) NOT NULL CONSTRAINT [DF_CS_Addr] DEFAULT N'',
                            [City] NVARCHAR(100) NOT NULL CONSTRAINT [DF_CS_City] DEFAULT N'',
                            [State] NVARCHAR(50) NOT NULL CONSTRAINT [DF_CS_State] DEFAULT N'',
                            [Zip] NVARCHAR(20) NOT NULL CONSTRAINT [DF_CS_Zip] DEFAULT N'',
                            [Phone] NVARCHAR(30) NOT NULL CONSTRAINT [DF_CS_Phone] DEFAULT N'',
                            [CompanyEmail] NVARCHAR(200) NOT NULL CONSTRAINT [DF_CS_Email] DEFAULT N'',
                            [ChaseListEmail] NVARCHAR(200) NOT NULL CONSTRAINT [DF_CS_Chase] DEFAULT N'',
                            [TaxRate] DECIMAL(6,4) NOT NULL CONSTRAINT [DF_CS_Tax] DEFAULT 0.055,
                            [SumUpPaymentUrl] NVARCHAR(500) NOT NULL CONSTRAINT [DF_CS_SumUp] DEFAULT N'',
                            [NoShowLaborFee] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_CS_Labor] DEFAULT 45.00,
                            [NoShowTruckFee] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_CS_Truck] DEFAULT 40.00,
                            [UpdatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_CS_Upd] DEFAULT GETUTCDATE()
                        );
                    END"),

                    ("Create WorkOrderItems", @"
                    IF OBJECT_ID(N'dbo.WorkOrderItems', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[WorkOrderItems] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_WorkOrderItems] PRIMARY KEY,
                            [WorkOrderId] INT NOT NULL,
                            [Description] NVARCHAR(MAX) NOT NULL,
                            [Quantity] DECIMAL(18,2) NOT NULL,
                            [UnitPrice] DECIMAL(18,2) NOT NULL,
                            [TenantId] INT NOT NULL,
                            [CreatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_WOI_Created] DEFAULT GETUTCDATE(),
                            [IsTaxable] BIT NOT NULL CONSTRAINT [DF_WOI_Tax] DEFAULT 0
                        );
                    END"),

                    ("WorkOrderItems.IsTaxable", @"
                    IF OBJECT_ID(N'dbo.WorkOrderItems', N'U') IS NOT NULL AND COL_LENGTH('dbo.WorkOrderItems', 'IsTaxable') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[WorkOrderItems] ADD [IsTaxable] BIT NOT NULL CONSTRAINT [DF_WOI_Tax2] DEFAULT 0');"),

                    ("Tenants columns", @"
                    IF OBJECT_ID(N'dbo.Tenants', N'U') IS NOT NULL AND COL_LENGTH('dbo.Tenants', 'WeeklyReportEmail') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Tenants] ADD [WeeklyReportEmail] NVARCHAR(MAX) NULL');
                    IF OBJECT_ID(N'dbo.Tenants', N'U') IS NOT NULL AND COL_LENGTH('dbo.Tenants', 'TrialStartedAt') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Tenants] ADD [TrialStartedAt] DATETIME2 NULL');"),

                    ("SubscriptionPlans.PlanFeatures", @"
                    IF OBJECT_ID(N'dbo.SubscriptionPlans', N'U') IS NOT NULL AND COL_LENGTH('dbo.SubscriptionPlans', 'PlanFeatures') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[SubscriptionPlans] ADD [PlanFeatures] INT NOT NULL CONSTRAINT [DF_SP_Features] DEFAULT 0');"),

                    ("Products columns", @"
                    IF OBJECT_ID(N'dbo.Products', N'U') IS NOT NULL AND COL_LENGTH('dbo.Products', 'IsTaxable') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Products] ADD [IsTaxable] BIT NOT NULL CONSTRAINT [DF_Prod_Tax] DEFAULT 0');
                    IF OBJECT_ID(N'dbo.Products', N'U') IS NOT NULL AND COL_LENGTH('dbo.Products', 'ItemType') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Products] ADD [ItemType] NVARCHAR(50) NOT NULL CONSTRAINT [DF_Prod_ItemType] DEFAULT N''Product''');"),

                    ("Categories columns", @"
                    IF OBJECT_ID(N'dbo.Categories', N'U') IS NOT NULL AND COL_LENGTH('dbo.Categories', 'Description') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Categories] ADD [Description] NVARCHAR(500) NULL');
                    IF OBJECT_ID(N'dbo.Categories', N'U') IS NOT NULL AND COL_LENGTH('dbo.Categories', 'CategoryType') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Categories] ADD [CategoryType] NVARCHAR(50) NOT NULL CONSTRAINT [DF_Cat_Type] DEFAULT N''Material''');"),

                    ("Customers columns", @"
                    IF OBJECT_ID(N'dbo.Customers', N'U') IS NOT NULL AND COL_LENGTH('dbo.Customers', 'AltPhone') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Customers] ADD [AltPhone] NVARCHAR(MAX) NULL');
                    IF OBJECT_ID(N'dbo.Customers', N'U') IS NOT NULL AND COL_LENGTH('dbo.Customers', 'IsActive') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Customers] ADD [IsActive] BIT NOT NULL CONSTRAINT [DF_Cust_Active] DEFAULT 1');
                    IF OBJECT_ID(N'dbo.Customers', N'U') IS NOT NULL AND COL_LENGTH('dbo.Customers', 'CompanyName') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Customers] ADD [CompanyName] NVARCHAR(200) NULL');
                    IF OBJECT_ID(N'dbo.Customers', N'U') IS NOT NULL AND COL_LENGTH('dbo.Customers', 'SiteName') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Customers] ADD [SiteName] NVARCHAR(100) NOT NULL CONSTRAINT [DF_Cust_Site] DEFAULT N''''');"),

                    ("WorkOrders columns", @"
                    IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.WorkOrders') AND name = N'ScheduledDate' AND is_nullable = 0)
                        EXEC(N'ALTER TABLE [dbo].[WorkOrders] ALTER COLUMN [ScheduledDate] DATETIME2 NULL');
                    IF OBJECT_ID(N'dbo.WorkOrders', N'U') IS NOT NULL AND COL_LENGTH('dbo.WorkOrders', 'SequenceOrder') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[WorkOrders] ADD [SequenceOrder] INT NOT NULL CONSTRAINT [DF_WO_SeqOrder] DEFAULT 0');
                    IF OBJECT_ID(N'dbo.WorkOrders', N'U') IS NOT NULL AND COL_LENGTH('dbo.WorkOrders', 'IsPriority') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[WorkOrders] ADD [IsPriority] BIT NOT NULL CONSTRAINT [DF_WO_IsPrio] DEFAULT 0');
                    IF OBJECT_ID(N'dbo.WorkOrders', N'U') IS NOT NULL AND COL_LENGTH('dbo.WorkOrders', 'ServiceRequested') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[WorkOrders] ADD [ServiceRequested] NVARCHAR(500) NULL');"),

                    ("Invoices columns", @"
                    IF OBJECT_ID(N'dbo.Invoices', N'U') IS NOT NULL AND COL_LENGTH('dbo.Invoices', 'PaymentReference') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Invoices] ADD [PaymentReference] NVARCHAR(MAX) NULL');
                    IF OBJECT_ID(N'dbo.Invoices', N'U') IS NOT NULL AND COL_LENGTH('dbo.Invoices', 'PaymentMethod') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Invoices] ADD [PaymentMethod] NVARCHAR(100) NULL');
                    IF OBJECT_ID(N'dbo.Invoices', N'U') IS NOT NULL AND COL_LENGTH('dbo.Invoices', 'TechnicianNotes') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Invoices] ADD [TechnicianNotes] NVARCHAR(MAX) NULL');"),

                    ("InvoiceItem columns", @"
                    IF OBJECT_ID(N'dbo.InvoiceItem', N'U') IS NOT NULL AND COL_LENGTH('dbo.InvoiceItem', 'ItemCategory') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[InvoiceItem] ADD [ItemCategory] INT NOT NULL CONSTRAINT [DF_II_Cat] DEFAULT 0');
                    IF OBJECT_ID(N'dbo.InvoiceItem', N'U') IS NOT NULL AND COL_LENGTH('dbo.InvoiceItem', 'TotalPrice') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[InvoiceItem] ADD [TotalPrice] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_II_Tot] DEFAULT 0');
                    IF OBJECT_ID(N'dbo.InvoiceItems', N'U') IS NOT NULL AND COL_LENGTH('dbo.InvoiceItems', 'ItemCategory') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[InvoiceItems] ADD [ItemCategory] INT NOT NULL CONSTRAINT [DF_IIs_Cat] DEFAULT 0');
                    IF OBJECT_ID(N'dbo.InvoiceItems', N'U') IS NOT NULL AND COL_LENGTH('dbo.InvoiceItems', 'TotalPrice') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[InvoiceItems] ADD [TotalPrice] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_IIs_Tot] DEFAULT 0');"),

                    ("Sanitize legacy Acumen seed in CompanySettings", @"
                    IF OBJECT_ID(N'dbo.CompanySettings', N'U') IS NOT NULL
                        EXEC(N'UPDATE [dbo].[CompanySettings] SET [CompanyName] = N''FieldZenPro'' WHERE [CompanyName] LIKE N''%Acumen%''');"),

                    ("Create HrmTenantConnections", @"
                    IF OBJECT_ID(N'dbo.HrmTenantConnections', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[HrmTenantConnections] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_HrmTenantConnections] PRIMARY KEY,
                            [TenantId] INT NOT NULL,
                            [IsDeleted] BIT NOT NULL CONSTRAINT [DF_HTC_Del] DEFAULT 0,
                            [CreatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_HTC_Created] DEFAULT GETUTCDATE(),
                            [UpdatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_HTC_Updated] DEFAULT GETUTCDATE(),
                            [ProductKey] NVARCHAR(50) NOT NULL CONSTRAINT [DF_HTC_Prod] DEFAULT N'fieldzenpro',
                            [HrmApiBaseUrl] NVARCHAR(300) NOT NULL CONSTRAINT [DF_HTC_Api] DEFAULT N'',
                            [HrmFrontendUrl] NVARCHAR(300) NOT NULL CONSTRAINT [DF_HTC_Front] DEFAULT N'',
                            [HrmCompanyId] INT NOT NULL CONSTRAINT [DF_HTC_Cid] DEFAULT 0,
                            [HrmCompanyName] NVARCHAR(200) NOT NULL CONSTRAINT [DF_HTC_Cname] DEFAULT N'',
                            [SharedSecret] NVARCHAR(200) NOT NULL CONSTRAINT [DF_HTC_Sec] DEFAULT N'',
                            [IsConnected] BIT NOT NULL CONSTRAINT [DF_HTC_Conn] DEFAULT 0,
                            [AutoSyncPayslips] BIT NOT NULL CONSTRAINT [DF_HTC_AutoSlip] DEFAULT 1,
                            [ConnectedAt] DATETIME2 NULL,
                            [LastSyncedAt] DATETIME2 NULL,
                            [LastSyncSummary] NVARCHAR(500) NULL
                        );
                        CREATE UNIQUE INDEX [IX_HrmTenantConnections_TenantId] ON [dbo].[HrmTenantConnections] ([TenantId]) WHERE [IsDeleted] = 0;
                    END"),

                    ("Create HrmFinancialVouchers", @"
                    IF OBJECT_ID(N'dbo.HrmFinancialVouchers', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[HrmFinancialVouchers] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_HrmFinancialVouchers] PRIMARY KEY,
                            [TenantId] INT NOT NULL,
                            [IsDeleted] BIT NOT NULL CONSTRAINT [DF_HFV_Del] DEFAULT 0,
                            [CreatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_HFV_Created] DEFAULT GETUTCDATE(),
                            [UpdatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_HFV_Updated] DEFAULT GETUTCDATE(),
                            [VoucherNumber] NVARCHAR(60) NOT NULL,
                            [IdempotencyKey] NVARCHAR(150) NOT NULL,
                            [EventType] NVARCHAR(60) NOT NULL,
                            [HrmCompanyId] INT NOT NULL,
                            [HrmSourceEntityId] INT NOT NULL,
                            [HrmReferenceCode] NVARCHAR(60) NOT NULL,
                            [PeriodYear] INT NULL,
                            [PeriodMonth] INT NULL,
                            [Currency] NVARCHAR(10) NOT NULL CONSTRAINT [DF_HFV_Cur] DEFAULT N'USD',
                            [SummaryDescription] NVARCHAR(500) NOT NULL CONSTRAINT [DF_HFV_Sum] DEFAULT N'',
                            [GrossAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_HFV_Gross] DEFAULT 0,
                            [NetPayableAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_HFV_Net] DEFAULT 0,
                            [StatutoryLiabilitiesAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_HFV_Stat] DEFAULT 0,
                            [RecoveriesAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_HFV_Rec] DEFAULT 0,
                            [TotalDebit] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_HFV_Dr] DEFAULT 0,
                            [TotalCredit] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_HFV_Cr] DEFAULT 0,
                            [DisbursementRefNumber] NVARCHAR(60) NULL,
                            [PaymentStatus] NVARCHAR(50) NOT NULL CONSTRAINT [DF_HFV_PaySt] DEFAULT N'PostedPendingDisbursement',
                            [DisbursedAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_HFV_DisbAmt] DEFAULT 0,
                            [DisbursedAt] DATETIME2 NULL,
                            [PaymentReference] NVARCHAR(300) NULL,
                            [RawPayloadJson] NVARCHAR(MAX) NOT NULL CONSTRAINT [DF_HFV_Json] DEFAULT N'{}'
                        );
                        CREATE UNIQUE INDEX [IX_HrmFinancialVouchers_Tenant_Key] ON [dbo].[HrmFinancialVouchers] ([TenantId],[IdempotencyKey]) WHERE [IsDeleted] = 0;
                        CREATE UNIQUE INDEX [IX_HrmFinancialVouchers_Tenant_Voucher] ON [dbo].[HrmFinancialVouchers] ([TenantId],[VoucherNumber]) WHERE [IsDeleted] = 0;
                    END"),

                    ("Create HrmFinancialVoucherLines", @"
                    IF OBJECT_ID(N'dbo.HrmFinancialVoucherLines', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[HrmFinancialVoucherLines] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_HrmFinancialVoucherLines] PRIMARY KEY,
                            [TenantId] INT NOT NULL,
                            [VoucherId] INT NOT NULL CONSTRAINT [FK_HFVL_Voucher] REFERENCES [dbo].[HrmFinancialVouchers]([Id]) ON DELETE CASCADE,
                            [AccountCode] NVARCHAR(30) NOT NULL,
                            [AccountName] NVARCHAR(200) NOT NULL,
                            [AccountCategory] NVARCHAR(40) NOT NULL,
                            [CostCenterOrDepartment] NVARCHAR(150) NULL,
                            [EmployeeName] NVARCHAR(150) NULL,
                            [Debit] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_HFVL_Dr] DEFAULT 0,
                            [Credit] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_HFVL_Cr] DEFAULT 0,
                            [Narration] NVARCHAR(300) NULL
                        );
                        CREATE INDEX [IX_HrmFinancialVoucherLines_VoucherId] ON [dbo].[HrmFinancialVoucherLines] ([VoucherId]);
                    END")
                };

                foreach (var (label, sql) in ddlBatches)
                {
                    try
                    {
                        // Escape any literal '{' / '}' (e.g. DEFAULT N'{}') so EF ExecuteSqlRawAsync never treats them as String.Format placeholders
                        var safeSql = sql.Replace("{", "{{").Replace("}", "}}");
                        await context.Database.ExecuteSqlRawAsync(safeSql);
                    }
                    catch (Exception batchEx)
                    {
                        var msg = $"{label}: {batchEx.Message}";
                        batchErrors.Add(msg);
                        Console.WriteLine($"[SCHEMA BOOTSTRAP] {msg}");
                    }
                }

                // Prove all required tables & columns are queryable through EF Core before marking verified
                _ = await context.TenantProfiles.AsNoTracking().AnyAsync();
                _ = await context.DailyEngagementMetrics.AsNoTracking().AnyAsync();
                _ = await context.DailyEngagementSessions.AsNoTracking().AnyAsync();
                _ = await context.HrmTenantConnections.IgnoreQueryFilters().AsNoTracking().AnyAsync();
                _ = await context.HrmFinancialVouchers.IgnoreQueryFilters().AsNoTracking().AnyAsync();
                _ = await context.WorkOrders.IgnoreQueryFilters().AsNoTracking().Select(w => new { w.Id, w.IsPriority, w.SequenceOrder, w.ServiceRequested }).Take(1).ToListAsync();
                _ = await context.Customers.IgnoreQueryFilters().AsNoTracking().Select(c => new { c.Id, c.AltPhone, c.IsActive, c.CompanyName, c.SiteName }).Take(1).ToListAsync();
                _ = await context.Invoices.IgnoreQueryFilters().AsNoTracking().Select(i => new { i.Id, i.PaymentReference, i.PaymentMethod, i.TechnicianNotes }).Take(1).ToListAsync();

                _verified = true;
                LastError = null;
                return true;
            }
            catch (Exception ex)
            {
                LastError = batchErrors.Count > 0
                    ? $"{ex.Message} | DDL: {string.Join(" ; ", batchErrors)}"
                    : ex.Message;
                Console.WriteLine($"[SCHEMA BOOTSTRAP] Verification pending retry: {LastError}");
                return false;
            }
            finally
            {
                _lock.Release();
            }
        }
    }
}
