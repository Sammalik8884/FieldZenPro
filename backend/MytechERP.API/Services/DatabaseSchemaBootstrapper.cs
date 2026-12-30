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
                            [CompanyEmail] NVARCHAR(200) NOT NULL CONSTRAINT [DF_DES_Email] DEFAULT N'',
                            [ContactPerson] NVARCHAR(160) NOT NULL CONSTRAINT [DF_DES_Contact] DEFAULT N'',
                            [Phone] NVARCHAR(60) NOT NULL CONSTRAINT [DF_DES_Phone] DEFAULT N'',
                            [LocationHint] NVARCHAR(120) NOT NULL CONSTRAINT [DF_DES_Loc] DEFAULT N'',
                            [TradePreset] NVARCHAR(60) NOT NULL CONSTRAINT [DF_DES_Trade] DEFAULT N'',
                            [TrafficChannel] NVARCHAR(40) NOT NULL CONSTRAINT [DF_DES_Chan] DEFAULT N'',
                            [TrafficDetail] NVARCHAR(240) NOT NULL CONSTRAINT [DF_DES_TDet] DEFAULT N'',
                            [ExitScreen] NVARCHAR(200) NOT NULL CONSTRAINT [DF_DES_Exit] DEFAULT N'',
                            [WorkspaceStatus] NVARCHAR(40) NOT NULL CONSTRAINT [DF_DES_Stat] DEFAULT N'active',
                            [UnsavedEdits] INT NOT NULL CONSTRAINT [DF_DES_Edits] DEFAULT 0,
                            [JourneyJson] NVARCHAR(2000) NOT NULL CONSTRAINT [DF_DES_Jrn] DEFAULT N'[]',
                            [TotalClicks] INT NOT NULL CONSTRAINT [DF_DES_Clicks] DEFAULT 0,
                            [TotalSeconds] INT NOT NULL CONSTRAINT [DF_DES_Secs] DEFAULT 0,
                            [LastFeature] NVARCHAR(160) NOT NULL CONSTRAINT [DF_DES_Last] DEFAULT N'',
                            [StartedAt] DATETIME2 NOT NULL CONSTRAINT [DF_DES_Start] DEFAULT GETUTCDATE(),
                            [ClosedAt] DATETIME2 NULL,
                            [UpdatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_DES_Upd] DEFAULT GETUTCDATE()
                        );
                        CREATE UNIQUE INDEX [IX_DailyEngagementSessions_DaySessionSource] ON [dbo].[DailyEngagementSessions] ([EventDate],[SessionId],[Source]);
                    END"),

                    ("DailyEngagementSessions trial dropoff columns", @"
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'CompanyEmail') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [CompanyEmail] NVARCHAR(200) NOT NULL CONSTRAINT [DF_DES_Email2] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'ContactPerson') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [ContactPerson] NVARCHAR(160) NOT NULL CONSTRAINT [DF_DES_Contact2] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'Phone') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [Phone] NVARCHAR(60) NOT NULL CONSTRAINT [DF_DES_Phone2] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'LocationHint') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [LocationHint] NVARCHAR(120) NOT NULL CONSTRAINT [DF_DES_Loc2] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'TradePreset') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [TradePreset] NVARCHAR(60) NOT NULL CONSTRAINT [DF_DES_Trade2] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'TrafficChannel') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [TrafficChannel] NVARCHAR(40) NOT NULL CONSTRAINT [DF_DES_Chan2] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'TrafficDetail') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [TrafficDetail] NVARCHAR(240) NOT NULL CONSTRAINT [DF_DES_TDet2] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'ExitScreen') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [ExitScreen] NVARCHAR(200) NOT NULL CONSTRAINT [DF_DES_Exit2] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'WorkspaceStatus') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [WorkspaceStatus] NVARCHAR(40) NOT NULL CONSTRAINT [DF_DES_Stat2] DEFAULT N''active''');
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'UnsavedEdits') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [UnsavedEdits] INT NOT NULL CONSTRAINT [DF_DES_Edits2] DEFAULT 0');
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'JourneyJson') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [JourneyJson] NVARCHAR(2000) NOT NULL CONSTRAINT [DF_DES_Jrn2] DEFAULT N''[]''');
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'StartedAt') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [StartedAt] DATETIME2 NOT NULL CONSTRAINT [DF_DES_Start2] DEFAULT GETUTCDATE()');
                    IF OBJECT_ID(N'dbo.DailyEngagementSessions', N'U') IS NOT NULL AND COL_LENGTH('dbo.DailyEngagementSessions', 'ClosedAt') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[DailyEngagementSessions] ADD [ClosedAt] DATETIME2 NULL');"),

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

                    ("TenantProfiles integration columns", @"
                    IF OBJECT_ID(N'dbo.TenantProfiles', N'U') IS NOT NULL AND COL_LENGTH('dbo.TenantProfiles', 'SmsEnabled') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[TenantProfiles] ADD [SmsEnabled] BIT NOT NULL CONSTRAINT [DF_TP_SmsEn] DEFAULT 1');
                    IF OBJECT_ID(N'dbo.TenantProfiles', N'U') IS NOT NULL AND COL_LENGTH('dbo.TenantProfiles', 'TwilioAccountSid') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[TenantProfiles] ADD [TwilioAccountSid] NVARCHAR(120) NOT NULL CONSTRAINT [DF_TP_TwSid] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.TenantProfiles', N'U') IS NOT NULL AND COL_LENGTH('dbo.TenantProfiles', 'TwilioAuthToken') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[TenantProfiles] ADD [TwilioAuthToken] NVARCHAR(200) NOT NULL CONSTRAINT [DF_TP_TwTok] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.TenantProfiles', N'U') IS NOT NULL AND COL_LENGTH('dbo.TenantProfiles', 'TwilioFromNumber') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[TenantProfiles] ADD [TwilioFromNumber] NVARCHAR(40) NOT NULL CONSTRAINT [DF_TP_TwFrom] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.TenantProfiles', N'U') IS NOT NULL AND COL_LENGTH('dbo.TenantProfiles', 'GoogleReviewUrl') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[TenantProfiles] ADD [GoogleReviewUrl] NVARCHAR(500) NOT NULL CONSTRAINT [DF_TP_GRevUrl] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.TenantProfiles', N'U') IS NOT NULL AND COL_LENGTH('dbo.TenantProfiles', 'AutoGoogleReviewOnComplete') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[TenantProfiles] ADD [AutoGoogleReviewOnComplete] BIT NOT NULL CONSTRAINT [DF_TP_AutoGRev] DEFAULT 1');
                    IF OBJECT_ID(N'dbo.TenantProfiles', N'U') IS NOT NULL AND COL_LENGTH('dbo.TenantProfiles', 'GoogleReviewSmsTemplate') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[TenantProfiles] ADD [GoogleReviewSmsTemplate] NVARCHAR(1000) NOT NULL CONSTRAINT [DF_TP_GRevTpl] DEFAULT N''Hi [CustomerName], thank you for choosing [CompanyName]! Our technician just completed your service ([JobRef]). Could you take 30 seconds to share a quick Google review? [ReviewUrl]''');
                    IF OBJECT_ID(N'dbo.TenantProfiles', N'U') IS NOT NULL AND COL_LENGTH('dbo.TenantProfiles', 'AchEnabled') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[TenantProfiles] ADD [AchEnabled] BIT NOT NULL CONSTRAINT [DF_TP_AchEn] DEFAULT 1');"),

                    ("Quotations tiered and public columns", @"
                    IF OBJECT_ID(N'dbo.Quotations', N'U') IS NOT NULL AND COL_LENGTH('dbo.Quotations', 'IsTiered') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Quotations] ADD [IsTiered] BIT NOT NULL CONSTRAINT [DF_Quot_Tiered] DEFAULT 0');
                    IF OBJECT_ID(N'dbo.Quotations', N'U') IS NOT NULL AND COL_LENGTH('dbo.Quotations', 'TiersJson') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Quotations] ADD [TiersJson] NVARCHAR(MAX) NOT NULL CONSTRAINT [DF_Quot_TiersJson] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.Quotations', N'U') IS NOT NULL AND COL_LENGTH('dbo.Quotations', 'SelectedTier') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Quotations] ADD [SelectedTier] NVARCHAR(40) NULL');
                    IF OBJECT_ID(N'dbo.Quotations', N'U') IS NOT NULL AND COL_LENGTH('dbo.Quotations', 'PublicToken') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Quotations] ADD [PublicToken] NVARCHAR(80) NOT NULL CONSTRAINT [DF_Quot_PubTok] DEFAULT N''''');
                    IF OBJECT_ID(N'dbo.Quotations', N'U') IS NOT NULL AND COL_LENGTH('dbo.Quotations', 'AcceptedByName') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Quotations] ADD [AcceptedByName] NVARCHAR(200) NULL');"),

                    ("Invoices.PublicPayToken", @"
                    IF OBJECT_ID(N'dbo.Invoices', N'U') IS NOT NULL AND COL_LENGTH('dbo.Invoices', 'PublicPayToken') IS NULL
                        EXEC(N'ALTER TABLE [dbo].[Invoices] ADD [PublicPayToken] NVARCHAR(80) NOT NULL CONSTRAINT [DF_Inv_PubPayTok] DEFAULT N''''');"),

                    ("Create QuickBooksConnections", @"
                    IF OBJECT_ID(N'dbo.QuickBooksConnections', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[QuickBooksConnections] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_QuickBooksConnections] PRIMARY KEY,
                            [TenantId] INT NOT NULL,
                            [RealmId] NVARCHAR(80) NOT NULL CONSTRAINT [DF_QBC_Realm] DEFAULT N'',
                            [CompanyName] NVARCHAR(200) NOT NULL CONSTRAINT [DF_QBC_Co] DEFAULT N'',
                            [Environment] NVARCHAR(30) NOT NULL CONSTRAINT [DF_QBC_Env] DEFAULT N'mirror',
                            [AccessToken] NVARCHAR(MAX) NOT NULL CONSTRAINT [DF_QBC_Acc] DEFAULT N'',
                            [RefreshToken] NVARCHAR(MAX) NOT NULL CONSTRAINT [DF_QBC_Ref] DEFAULT N'',
                            [AccessTokenExpiresAt] DATETIME2 NULL,
                            [IsConnected] BIT NOT NULL CONSTRAINT [DF_QBC_Conn] DEFAULT 0,
                            [TwoWayEnabled] BIT NOT NULL CONSTRAINT [DF_QBC_TwoWay] DEFAULT 1,
                            [AutoSyncOnChange] BIT NOT NULL CONSTRAINT [DF_QBC_Auto] DEFAULT 1,
                            [ConnectedAt] DATETIME2 NULL,
                            [LastOutboundSyncAt] DATETIME2 NULL,
                            [LastInboundSyncAt] DATETIME2 NULL,
                            [LastSyncStatus] NVARCHAR(60) NOT NULL CONSTRAINT [DF_QBC_St] DEFAULT N'',
                            [LastSyncSummary] NVARCHAR(1000) NOT NULL CONSTRAINT [DF_QBC_Sum] DEFAULT N'',
                            [UpdatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_QBC_Upd] DEFAULT GETUTCDATE()
                        );
                        CREATE UNIQUE INDEX [IX_QuickBooksConnections_TenantId] ON [dbo].[QuickBooksConnections] ([TenantId]);
                    END"),

                    ("Create QuickBooksEntityMappings", @"
                    IF OBJECT_ID(N'dbo.QuickBooksEntityMappings', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[QuickBooksEntityMappings] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_QuickBooksEntityMappings] PRIMARY KEY,
                            [TenantId] INT NOT NULL,
                            [EntityType] NVARCHAR(40) NOT NULL,
                            [LocalEntityId] INT NOT NULL,
                            [QuickBooksId] NVARCHAR(80) NOT NULL,
                            [QuickBooksSyncToken] NVARCHAR(40) NOT NULL CONSTRAINT [DF_QBEM_Tok] DEFAULT N'0',
                            [LocalHash] NVARCHAR(128) NOT NULL CONSTRAINT [DF_QBEM_Hash] DEFAULT N'',
                            [RemoteUpdatedAt] DATETIME2 NULL,
                            [LastDirection] NVARCHAR(30) NOT NULL CONSTRAINT [DF_QBEM_Dir] DEFAULT N'Outbound',
                            [LastSyncedAt] DATETIME2 NOT NULL CONSTRAINT [DF_QBEM_SyncAt] DEFAULT GETUTCDATE()
                        );
                        CREATE INDEX [IX_QBEntityMappings_TenantLocal] ON [dbo].[QuickBooksEntityMappings] ([TenantId],[EntityType],[LocalEntityId]);
                        CREATE INDEX [IX_QBEntityMappings_TenantRemote] ON [dbo].[QuickBooksEntityMappings] ([TenantId],[EntityType],[QuickBooksId]);
                    END"),

                    ("Create QuickBooksSyncLogs", @"
                    IF OBJECT_ID(N'dbo.QuickBooksSyncLogs', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[QuickBooksSyncLogs] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_QuickBooksSyncLogs] PRIMARY KEY,
                            [TenantId] INT NOT NULL,
                            [Direction] NVARCHAR(30) NOT NULL CONSTRAINT [DF_QBSL_Dir] DEFAULT N'TwoWay',
                            [TriggerSource] NVARCHAR(40) NOT NULL CONSTRAINT [DF_QBSL_Src] DEFAULT N'Manual',
                            [CustomersPushed] INT NOT NULL CONSTRAINT [DF_QBSL_CPush] DEFAULT 0,
                            [CustomersPulled] INT NOT NULL CONSTRAINT [DF_QBSL_CPull] DEFAULT 0,
                            [InvoicesPushed] INT NOT NULL CONSTRAINT [DF_QBSL_IPush] DEFAULT 0,
                            [InvoicesPulled] INT NOT NULL CONSTRAINT [DF_QBSL_IPull] DEFAULT 0,
                            [PaymentsPushed] INT NOT NULL CONSTRAINT [DF_QBSL_PPush] DEFAULT 0,
                            [PaymentsPulled] INT NOT NULL CONSTRAINT [DF_QBSL_PPull] DEFAULT 0,
                            [Status] NVARCHAR(40) NOT NULL CONSTRAINT [DF_QBSL_St] DEFAULT N'Success',
                            [Summary] NVARCHAR(1000) NOT NULL CONSTRAINT [DF_QBSL_Sum] DEFAULT N'',
                            [DetailsJson] NVARCHAR(MAX) NOT NULL CONSTRAINT [DF_QBSL_Json] DEFAULT N'{}',
                            [CreatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_QBSL_Cr] DEFAULT GETUTCDATE()
                        );
                        CREATE INDEX [IX_QuickBooksSyncLogs_TenantCreated] ON [dbo].[QuickBooksSyncLogs] ([TenantId],[CreatedAt]);
                    END"),

                    ("Create SmsMessages", @"
                    IF OBJECT_ID(N'dbo.SmsMessages', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[SmsMessages] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_SmsMessages] PRIMARY KEY,
                            [TenantId] INT NOT NULL,
                            [CustomerId] INT NULL,
                            [CustomerName] NVARCHAR(200) NOT NULL CONSTRAINT [DF_SMS_CName] DEFAULT N'',
                            [WorkOrderId] INT NULL,
                            [Direction] NVARCHAR(20) NOT NULL CONSTRAINT [DF_SMS_Dir] DEFAULT N'Outbound',
                            [FromNumber] NVARCHAR(40) NOT NULL CONSTRAINT [DF_SMS_From] DEFAULT N'',
                            [ToNumber] NVARCHAR(40) NOT NULL CONSTRAINT [DF_SMS_To] DEFAULT N'',
                            [Body] NVARCHAR(2000) NOT NULL CONSTRAINT [DF_SMS_Body] DEFAULT N'',
                            [Provider] NVARCHAR(40) NOT NULL CONSTRAINT [DF_SMS_Prov] DEFAULT N'Simulated',
                            [ProviderMessageSid] NVARCHAR(100) NOT NULL CONSTRAINT [DF_SMS_Sid] DEFAULT N'',
                            [Status] NVARCHAR(40) NOT NULL CONSTRAINT [DF_SMS_St] DEFAULT N'Delivered',
                            [IsRead] BIT NOT NULL CONSTRAINT [DF_SMS_Read] DEFAULT 1,
                            [Category] NVARCHAR(40) NOT NULL CONSTRAINT [DF_SMS_Cat] DEFAULT N'Chat',
                            [CreatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_SMS_Cr] DEFAULT GETUTCDATE()
                        );
                        CREATE INDEX [IX_SmsMessages_TenantCustomer] ON [dbo].[SmsMessages] ([TenantId],[CustomerId],[CreatedAt]);
                        CREATE INDEX [IX_SmsMessages_TenantPhone] ON [dbo].[SmsMessages] ([TenantId],[ToNumber]);
                    END"),

                    ("Create GoogleReviewRequests", @"
                    IF OBJECT_ID(N'dbo.GoogleReviewRequests', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[GoogleReviewRequests] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_GoogleReviewRequests] PRIMARY KEY,
                            [TenantId] INT NOT NULL,
                            [WorkOrderId] INT NOT NULL,
                            [CustomerId] INT NOT NULL,
                            [CustomerName] NVARCHAR(200) NOT NULL CONSTRAINT [DF_GRR_CName] DEFAULT N'',
                            [CustomerPhone] NVARCHAR(40) NOT NULL CONSTRAINT [DF_GRR_Phone] DEFAULT N'',
                            [CustomerEmail] NVARCHAR(200) NOT NULL CONSTRAINT [DF_GRR_Email] DEFAULT N'',
                            [Channel] NVARCHAR(40) NOT NULL CONSTRAINT [DF_GRR_Chan] DEFAULT N'SMS',
                            [ReviewUrl] NVARCHAR(500) NOT NULL CONSTRAINT [DF_GRR_Url] DEFAULT N'',
                            [MessageBody] NVARCHAR(1500) NOT NULL CONSTRAINT [DF_GRR_Msg] DEFAULT N'',
                            [Status] NVARCHAR(40) NOT NULL CONSTRAINT [DF_GRR_St] DEFAULT N'Sent',
                            [SentAt] DATETIME2 NOT NULL CONSTRAINT [DF_GRR_Sent] DEFAULT GETUTCDATE()
                        );
                        CREATE INDEX [IX_GoogleReviewRequests_TenantWo] ON [dbo].[GoogleReviewRequests] ([TenantId],[WorkOrderId]);
                    END"),

                    ("Create MuseGlobalConfigs", @"
                    IF OBJECT_ID(N'dbo.MuseGlobalConfigs', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[MuseGlobalConfigs] (
                            [Id] INT NOT NULL CONSTRAINT [PK_MuseGlobalConfigs] PRIMARY KEY,
                            [MuseGlobalEnabled] BIT NOT NULL CONSTRAINT [DF_MGC_En] DEFAULT 1,
                            [AllowGuestTrySandbox] BIT NOT NULL CONSTRAINT [DF_MGC_Try] DEFAULT 0,
                            [TrialMonthlyLimit] INT NOT NULL CONSTRAINT [DF_MGC_Trial] DEFAULT 12,
                            [BasicMonthlyLimit] INT NOT NULL CONSTRAINT [DF_MGC_Basic] DEFAULT 150,
                            [ProMonthlyLimit] INT NOT NULL CONSTRAINT [DF_MGC_Pro] DEFAULT 500,
                            [EnterpriseMonthlyLimit] INT NOT NULL CONSTRAINT [DF_MGC_Ent] DEFAULT 2000,
                            [TechnicianMonthlyLimit] INT NOT NULL CONSTRAINT [DF_MGC_Tech] DEFAULT 40,
                            [UpdatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_MGC_Upd] DEFAULT GETUTCDATE()
                        );
                    END"),

                    ("Seed MuseGlobalConfigs Default Row", @"
                    IF OBJECT_ID(N'dbo.MuseGlobalConfigs', N'U') IS NOT NULL
                    BEGIN
                        IF NOT EXISTS (SELECT 1 FROM [dbo].[MuseGlobalConfigs] WHERE [Id] = 1)
                        BEGIN
                            INSERT INTO [dbo].[MuseGlobalConfigs]
                                ([Id],[MuseGlobalEnabled],[AllowGuestTrySandbox],[TrialMonthlyLimit],[BasicMonthlyLimit],[ProMonthlyLimit],[EnterpriseMonthlyLimit],[TechnicianMonthlyLimit],[UpdatedAt])
                            VALUES (1, 1, 0, 12, 150, 500, 2000, 40, GETUTCDATE());
                        END
                    END"),

                    ("Create MuseTenantUsages", @"
                    IF OBJECT_ID(N'dbo.MuseTenantUsages', N'U') IS NULL
                    BEGIN
                        CREATE TABLE [dbo].[MuseTenantUsages] (
                            [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_MuseTenantUsages] PRIMARY KEY,
                            [TenantId] INT NOT NULL,
                            [YearMonth] NVARCHAR(7) NOT NULL,
                            [RequestCount] INT NOT NULL CONSTRAINT [DF_MTU_Req] DEFAULT 0,
                            [ActionsExecuted] INT NOT NULL CONSTRAINT [DF_MTU_Act] DEFAULT 0,
                            [UpdatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_MTU_Upd] DEFAULT GETUTCDATE()
                        );
                        CREATE UNIQUE INDEX [IX_MuseTenantUsages_TenantMonth] ON [dbo].[MuseTenantUsages] ([TenantId],[YearMonth]);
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
                _ = await context.TenantProfiles.AsNoTracking().Select(tp => new { tp.Id, tp.SmsEnabled, tp.GoogleReviewUrl, tp.AutoGoogleReviewOnComplete, tp.AchEnabled }).Take(1).ToListAsync();
                _ = await context.DailyEngagementMetrics.AsNoTracking().AnyAsync();
                _ = await context.DailyEngagementSessions.AsNoTracking().AnyAsync();
                _ = await context.QuickBooksConnections.IgnoreQueryFilters().AsNoTracking().AnyAsync();
                _ = await context.QuickBooksEntityMappings.IgnoreQueryFilters().AsNoTracking().AnyAsync();
                _ = await context.QuickBooksSyncLogs.IgnoreQueryFilters().AsNoTracking().AnyAsync();
                _ = await context.SmsMessages.IgnoreQueryFilters().AsNoTracking().AnyAsync();
                _ = await context.GoogleReviewRequests.IgnoreQueryFilters().AsNoTracking().AnyAsync();
                _ = await context.WorkOrders.IgnoreQueryFilters().AsNoTracking().Select(w => new { w.Id, w.IsPriority, w.SequenceOrder, w.ServiceRequested }).Take(1).ToListAsync();
                _ = await context.Customers.IgnoreQueryFilters().AsNoTracking().Select(c => new { c.Id, c.AltPhone, c.IsActive, c.CompanyName, c.SiteName }).Take(1).ToListAsync();
                _ = await context.Invoices.IgnoreQueryFilters().AsNoTracking().Select(i => new { i.Id, i.PaymentReference, i.PaymentMethod, i.TechnicianNotes, i.PublicPayToken }).Take(1).ToListAsync();
                _ = await context.Quotations.IgnoreQueryFilters().AsNoTracking().Select(q => new { q.Id, q.IsTiered, q.TiersJson, q.SelectedTier, q.PublicToken, q.AcceptedByName }).Take(1).ToListAsync();
                _ = await context.MuseGlobalConfigs.AsNoTracking().AnyAsync();
                _ = await context.MuseTenantUsages.AsNoTracking().AnyAsync();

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
