using Microsoft.EntityFrameworkCore;
using MytechERP.Infrastructure.Persistance;
using System;
using System.Threading;
using System.Threading.Tasks;

namespace MytechERP.API.Services
{
    /// <summary>
    /// Idempotently guarantees all multi-tenant profile, engagement telemetry, and post-migration
    /// tables/columns exist in Azure SQL — even if EF Migrate() hits an existing-object conflict
    /// or Azure SQL Serverless was waking up during container boot.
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
            try
            {
                if (_verified) return true;

                string[] ddlBatches = new[]
                {
                    // 1. TenantProfiles (per-company isolated workflow & settings; MagicLinkToken NVARCHAR(1000))
                    @"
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
                    END
                    ELSE IF COL_LENGTH('dbo.TenantProfiles', 'MagicLinkToken') IS NOT NULL AND COL_LENGTH('dbo.TenantProfiles', 'MagicLinkToken') < 2000
                    BEGIN
                        ALTER TABLE [dbo].[TenantProfiles] ALTER COLUMN [MagicLinkToken] NVARCHAR(1000) NOT NULL;
                    END",

                    // 2. DailyEngagementMetrics
                    @"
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
                    END",

                    // 3. DailyEngagementSessions
                    @"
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
                    END",

                    // 4. CompanySettings (legacy single-row fallback table)
                    @"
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
                    END",

                    // 5. WorkOrderItems
                    @"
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
                    END
                    ELSE IF COL_LENGTH('dbo.WorkOrderItems', 'IsTaxable') IS NULL
                    BEGIN
                        ALTER TABLE [dbo].[WorkOrderItems] ADD [IsTaxable] BIT NOT NULL CONSTRAINT [DF_WOI_Tax2] DEFAULT 0;
                    END",

                    // 6. Post-migration columns on core tables (in case EF Migrate skipped designer-less migrations)
                    @"
                    IF OBJECT_ID(N'dbo.Tenants', N'U') IS NOT NULL
                    BEGIN
                        IF COL_LENGTH('dbo.Tenants', 'WeeklyReportEmail') IS NULL
                            ALTER TABLE [dbo].[Tenants] ADD [WeeklyReportEmail] NVARCHAR(MAX) NULL;
                        IF COL_LENGTH('dbo.Tenants', 'TrialStartedAt') IS NULL
                            ALTER TABLE [dbo].[Tenants] ADD [TrialStartedAt] DATETIME2 NULL;
                    END

                    IF OBJECT_ID(N'dbo.SubscriptionPlans', N'U') IS NOT NULL AND COL_LENGTH('dbo.SubscriptionPlans', 'PlanFeatures') IS NULL
                        ALTER TABLE [dbo].[SubscriptionPlans] ADD [PlanFeatures] INT NOT NULL CONSTRAINT [DF_SP_Features] DEFAULT 0;

                    IF OBJECT_ID(N'dbo.Products', N'U') IS NOT NULL
                    BEGIN
                        IF COL_LENGTH('dbo.Products', 'IsTaxable') IS NULL
                            ALTER TABLE [dbo].[Products] ADD [IsTaxable] BIT NOT NULL CONSTRAINT [DF_Prod_Tax] DEFAULT 0;
                        IF COL_LENGTH('dbo.Products', 'ItemType') IS NULL
                            ALTER TABLE [dbo].[Products] ADD [ItemType] NVARCHAR(50) NOT NULL CONSTRAINT [DF_Prod_ItemType] DEFAULT N'Product';
                    END

                    IF OBJECT_ID(N'dbo.Categories', N'U') IS NOT NULL
                    BEGIN
                        IF COL_LENGTH('dbo.Categories', 'Description') IS NULL
                            ALTER TABLE [dbo].[Categories] ADD [Description] NVARCHAR(500) NULL;
                        IF COL_LENGTH('dbo.Categories', 'CategoryType') IS NULL
                            ALTER TABLE [dbo].[Categories] ADD [CategoryType] NVARCHAR(50) NOT NULL CONSTRAINT [DF_Cat_Type] DEFAULT N'Material';
                    END

                    IF OBJECT_ID(N'dbo.Customers', N'U') IS NOT NULL AND COL_LENGTH('dbo.Customers', 'AltPhone') IS NULL
                        ALTER TABLE [dbo].[Customers] ADD [AltPhone] NVARCHAR(MAX) NULL;

                    IF OBJECT_ID(N'dbo.WorkOrders', N'U') IS NOT NULL
                    BEGIN
                        IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.WorkOrders') AND name = N'ScheduledDate' AND is_nullable = 0)
                            ALTER TABLE [dbo].[WorkOrders] ALTER COLUMN [ScheduledDate] DATETIME2 NULL;
                        IF COL_LENGTH('dbo.WorkOrders', 'SequenceOrder') IS NULL
                            ALTER TABLE [dbo].[WorkOrders] ADD [SequenceOrder] INT NOT NULL CONSTRAINT [DF_WO_SeqOrder] DEFAULT 0;
                        IF COL_LENGTH('dbo.WorkOrders', 'IsPriority') IS NULL
                            ALTER TABLE [dbo].[WorkOrders] ADD [IsPriority] BIT NOT NULL CONSTRAINT [DF_WO_IsPrio] DEFAULT 0;
                        IF COL_LENGTH('dbo.WorkOrders', 'ServiceRequested') IS NULL
                            ALTER TABLE [dbo].[WorkOrders] ADD [ServiceRequested] NVARCHAR(500) NULL;
                    END

                    IF OBJECT_ID(N'dbo.Invoices', N'U') IS NOT NULL
                    BEGIN
                        IF COL_LENGTH('dbo.Invoices', 'PaymentReference') IS NULL
                            ALTER TABLE [dbo].[Invoices] ADD [PaymentReference] NVARCHAR(MAX) NULL;
                        IF COL_LENGTH('dbo.Invoices', 'TechnicianNotes') IS NULL
                            ALTER TABLE [dbo].[Invoices] ADD [TechnicianNotes] NVARCHAR(MAX) NULL;
                    END

                    IF OBJECT_ID(N'dbo.InvoiceItem', N'U') IS NOT NULL AND COL_LENGTH('dbo.InvoiceItem', 'ItemCategory') IS NULL
                        ALTER TABLE [dbo].[InvoiceItem] ADD [ItemCategory] INT NOT NULL CONSTRAINT [DF_II_Cat] DEFAULT 0;"
                };

                foreach (var sql in ddlBatches)
                {
                    try
                    {
                        await context.Database.ExecuteSqlRawAsync(sql);
                    }
                    catch (Exception batchEx)
                    {
                        Console.WriteLine($"[SCHEMA BOOTSTRAP] DDL batch warning: {batchEx.Message}");
                    }
                }

                // Prove the new tables are actually queryable before marking verified
                _ = await context.TenantProfiles.AsNoTracking().AnyAsync();
                _ = await context.DailyEngagementMetrics.AsNoTracking().AnyAsync();
                _ = await context.DailyEngagementSessions.AsNoTracking().AnyAsync();

                _verified = true;
                LastError = null;
                return true;
            }
            catch (Exception ex)
            {
                LastError = ex.Message;
                Console.WriteLine($"[SCHEMA BOOTSTRAP] Verification pending retry: {ex.Message}");
                return false;
            }
            finally
            {
                _lock.Release();
            }
        }
    }
}
