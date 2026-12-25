using FluentValidation;
using FluentValidation.AspNetCore;
using Hangfire;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using MytechERP.API.Filters;
using MytechERP.API.Middleware;
using MytechERP.Application.Interfaces;
using MytechERP.Application.Validators;
using MytechERP.domain.Constants;
using MytechERP.domain.Entities;
using MytechERP.domain.Interfaces;
using MytechERP.Infrastructure.Persistance;
using MyTechERP.Infrastructure.BackgroundJobs;
using MyTechERP.Infrastructure.Repositories;
using MyTechERP.Infrastructure.Seeds;
using MyTechERP.Infrastructure.Services;
using QuestPDF.Infrastructure;
using System.Reflection;
using System.Text;
using System.Text.Json.Serialization;
var builder = WebApplication.CreateBuilder(args);

var frontendUrls = builder.Configuration.GetSection("FrontendUrls").Get<string[]>() 
                   ?? new[] { "http://localhost:5173", "http://localhost:3000" };

builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowMyFrontend", policy =>
    {
        policy.SetIsOriginAllowed(origin => true) 
              .AllowAnyHeader()
              .AllowAnyMethod()
              .AllowCredentials();
    });
});
var connectionString = builder.Configuration.GetConnectionString("DefaultConnection");
if (connectionString == "CONFIGURE_IN_AZURE_APP_SERVICE" || string.IsNullOrEmpty(connectionString))
{
    connectionString = "Server=localhost;Database=dummy;Trusted_Connection=True;";
}
builder.Services.AddDbContext<ApplicationDbContext>(options =>
    options.UseSqlServer(connectionString, sql => sql.EnableRetryOnFailure(5, TimeSpan.FromSeconds(10), null)));
builder.Services.AddIdentity<AppUser,IdentityRole>(options => {
    options.User.RequireUniqueEmail = false;
}).AddEntityFrameworkStores<ApplicationDbContext>().AddDefaultTokenProviders();

// OPTIMIZATION: Reduce password hashing iterations from 100,000 to 10,000
// This makes the Login speed up to 10x faster for newly created users or users who reset their passwords.
builder.Services.Configure<PasswordHasherOptions>(options =>
{
    options.IterationCount = 10000;
});
builder.Services.AddScoped<IChecklistRepository, ChecklistRepository>();
builder.Services.AddScoped<ICheckListService, CheckListService>();
builder.Services.AddScoped<IAuthService, AuthService>();
builder.Services.AddHttpContextAccessor();
builder.Services.AddSingleton<ITenantScope, TenantScope>();
builder.Services.AddScoped<ICurrentUserService, CurrentUserService>();
builder.Services.AddScoped(typeof(IGenericRepository<>), typeof(GenericRepository<>));
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddProblemDetails();
builder.Services.AddScoped<IFileService, FileService>();
builder.Services.AddScoped<IQuotationConversionService, QuotationConversionService>();
builder.Services.AddScoped<IContractRepository, ContractRepository>();
builder.Services.AddScoped<IAssetRepository, AssetRepository>();
builder.Services.AddScoped<IWorkOrderRepository, WorkOrderRepository>();
builder.Services.AddScoped<IWorkOrderService, WorkOrderService>();
builder.Services.AddScoped<IWorkOrderGenerator, WorkOrderGenerator>();
builder.Services.AddScoped<IBlobService, BlobService>();
builder.Services.AddScoped<IWorkflowService, WorkFlowService>();
builder.Services.AddScoped<IQuotationRepository, QuotationRepository>();
builder.Services.AddScoped<IQuotationService, QuotationService>();
builder.Services.AddScoped<IProductImportService, ProductImportService>();

builder.Services.AddScoped<INotificationService, NotificationService>();
builder.Services.AddScoped<MyTechERP.Infrastructure.Services.QuotationPdfService>();
builder.Services.AddScoped<IEmailService, EmailService>();
builder.Services.AddScoped<QuotationPdfService>();
builder.Services.AddScoped<IAuditService, AuditService>();
builder.Services.AddScoped<IDigitalSignatureService, DigitalSignatureService>();
builder.Services.AddSingleton<IBackgroundTaskQueue, BackgroundTaskQueue>();
builder.Services.AddHostedService<QueuedHostedService>();
builder.Services.AddScoped<IInventoryRepository, InventoryRepository>();
builder.Services.AddScoped<IInventoryService, InventoryService>();
builder.Services.AddScoped<IWarehouseRepository, WarehouseRepository>();
builder.Services.AddScoped<IWarehouseService, WarehouseService>();
builder.Services.AddScoped<IInvoiceService, InvoiceService>();
builder.Services.AddTransient<MyTechERP.Infrastructure.BackgroundJobs.WeeklyReportEmailJob>();
builder.Services.AddScoped<IPurchaseOrderRepository, PurchaseOrderRepository>();
builder.Services.AddScoped<IPurchaseOrderService, PurchaseOrderService>();
builder.Services.AddScoped<IPaymentGatewayService, StripePaymentService>();
builder.Services.AddScoped<ISubscriptionService, SubscriptionService>();
// Register the action filter in DI so controllers can use [ServiceFilter(typeof(RequireActiveSubscriptionAttribute))]
builder.Services.AddScoped<RequireActiveSubscriptionAttribute>();
builder.Services.AddScoped<ITimeTrackingService, TimeTrackingService>();
builder.Services.AddScoped<IPayrollService, PayrollService>();
builder.Services.AddScoped<IPaymentTransactionService, PaymentTransactionService>();
builder.Services.AddScoped<IPdfService, PdfService>();
builder.Services.AddScoped<IDashboardService, DashboardService>();
builder.Services.AddScoped<IAssetImportService, AssetImportService>();
builder.Services.AddScoped<ICategoryService, CategoryService>();
builder.Services.AddHttpClient<IMuseService, MyTechERP.Infrastructure.Services.MuseService>();
builder.Services.AddHttpClient<IQuickBooksSyncService, MyTechERP.Infrastructure.Services.QuickBooksSyncService>();
builder.Services.AddHttpClient<ISmsService, MyTechERP.Infrastructure.Services.SmsService>();
builder.Services.AddScoped<IGoogleReviewService, MyTechERP.Infrastructure.Services.GoogleReviewService>();
// Hangfire (Skip if placeholder)
var hangfireConnection = builder.Configuration.GetConnectionString("DefaultConnection");
if (!string.IsNullOrEmpty(hangfireConnection) && hangfireConnection != "CONFIGURE_IN_AZURE_APP_SERVICE")
{
    builder.Services.AddHangfire(config => config
        .SetDataCompatibilityLevel(CompatibilityLevel.Version_180)
        .UseSimpleAssemblyNameTypeSerializer()
        .UseRecommendedSerializerSettings()
        .UseSqlServerStorage(hangfireConnection));
    builder.Services.AddHangfireServer();
}
else
{
    Console.WriteLine("Warning: Hangfire skipped - DefaultConnection is a placeholder.");
}


builder.Services.AddScoped<IContractService, ContractService>();
builder.Services.AddScoped<IAssetService, AssetService>();
builder.Services.AddScoped<UniversalSyncService>();
var jwtSettings = builder.Configuration.GetSection("JwtSettings");
var key = Encoding.ASCII.GetBytes(jwtSettings["Key"]);

builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    var keyString = jwtSettings["Key"] ?? "InitialDefaultKeyForStartupOnly123!";
    var signingKey = keyString == "CONFIGURE_IN_AZURE_APP_SERVICE" 
        ? new SymmetricSecurityKey(Encoding.ASCII.GetBytes("InitialDefaultKeyForStartupOnly123!"))
        : new SymmetricSecurityKey(Encoding.ASCII.GetBytes(keyString));

    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidateAudience = true,
        ValidateLifetime = true,
        ValidateIssuerSigningKey = true,
        ValidIssuer = jwtSettings["Issuer"] ?? "MyTechERP",
        ValidAudience = jwtSettings["Audience"] ?? "MyTechERP_Users",
        IssuerSigningKey = signingKey
    };
});

builder.Services.AddMemoryCache();
builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles;
        options.JsonSerializerOptions.MaxDepth = 64;
    });

builder.Services.AddValidatorsFromAssemblyContaining<CreateProductValidator>();

builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend",
        policy =>
        {
            policy.SetIsOriginAllowed(origin => true)
                  .AllowAnyHeader()
                  .AllowAnyMethod()
                  .AllowCredentials();
        });
});

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(option =>
{
    option.SwaggerDoc("v1", new OpenApiInfo { Title = "MyTechERP API", Version = "v1" });

   
    option.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        In = ParameterLocation.Header,
        Description = "Please enter a valid token",
        Name = "Authorization",
        Type = SecuritySchemeType.Http,
        BearerFormat = "JWT",
        Scheme = "Bearer"
    });

    option.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        {
            new OpenApiSecurityScheme
            {
                Reference = new OpenApiReference
                {
                    Type = ReferenceType.SecurityScheme,
                    Id = "Bearer"
                }
            },
            new string[] { }
        }
    });
});
builder.Services.AddAuthorization(options =>
{
    var modules = typeof(Permissions).GetNestedTypes();
    foreach (var module in modules)
    {
        var fields = module.GetFields(BindingFlags.Public | BindingFlags.Static | BindingFlags.FlattenHierarchy);
        foreach (var field in fields)
        {
            var permission = field.GetValue(null)?.ToString();
            if (permission != null)
            {
                options.AddPolicy(permission, policy =>
                    policy.RequireClaim("Permission", permission));
            }
        }
    }
});
builder.Services.AddSignalR();
builder.Services.AddScoped<MytechERP.Application.Interfaces.ISyncNotifier, MytechERP.API.Services.SignalRSyncNotifier>();
OfficeOpenXml.ExcelPackage.License.SetNonCommercialPersonal("MyTechERP");
QuestPDF.Settings.License = LicenseType.Community;
var app = builder.Build();



using (var scope = app.Services.CreateScope())
{
    var services = scope.ServiceProvider;
    try
    {
        var context = services.GetRequiredService<ApplicationDbContext>();
        var dbConnection = builder.Configuration.GetConnectionString("DefaultConnection");
        
        if (!string.IsNullOrEmpty(dbConnection) && dbConnection != "CONFIGURE_IN_AZURE_APP_SERVICE")
        {
            // 1. Run pending EF migrations in an isolated try/catch so any legacy migration conflict never skips schema bootstrap or seeding
            try
            {
                if (context.Database.GetPendingMigrations().Any())
                {
                    context.Database.Migrate();
                }
            }
            catch (Exception migEx)
            {
                Console.WriteLine($"[STARTUP] EF Migrate warning (continuing with idempotent bootstrapper): {migEx.Message}");
            }

            // 2. Guarantee TenantProfiles, DailyEngagementMetrics/Sessions, CompanySettings, WorkOrderItems & post-March columns exist
            await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(context);

            // 3. Re-hide intentionally hidden ERP modules for every tenant unless SuperAdmin explicitly customized them,
            //    while ensuring Good/Better/Best Quotes & Estimates (quotes = true) are enabled out of the box (moduleDefaultsV3).
            try
            {
                var profilesToFix = await context.TenantProfiles
                    .Where(tp => !tp.CustomizationJson.Contains("customExplicit") && !tp.CustomizationJson.Contains("moduleDefaultsV3"))
                    .ToListAsync();
                foreach (var tp in profilesToFix)
                {
                    try
                    {
                        var node = string.IsNullOrWhiteSpace(tp.CustomizationJson) || tp.CustomizationJson == "{}"
                            ? System.Text.Json.Nodes.JsonNode.Parse(MytechERP.API.Controllers.SuperAdminController.BuildDefaultCustomizationJson(tp.TradePreset))
                            : System.Text.Json.Nodes.JsonNode.Parse(tp.CustomizationJson);
                        if (node is System.Text.Json.Nodes.JsonObject obj)
                        {
                            var mods = obj["enabledModules"] as System.Text.Json.Nodes.JsonObject ?? new System.Text.Json.Nodes.JsonObject();
                            foreach (var k in new[] { "contracts", "inventory", "procurement", "assets", "checklists", "payroll" })
                                mods[k] = false;
                            mods["quotes"] = true;
                            if (mods["chaseList"] == null) mods["chaseList"] = true;
                            if (mods["museAi"] == null) mods["museAi"] = true;
                            obj["enabledModules"] = mods;
                            obj["moduleDefaultsV2"] = true;
                            obj["moduleDefaultsV3"] = true;
                            tp.CustomizationJson = obj.ToJsonString();
                        }
                    }
                    catch
                    {
                        tp.CustomizationJson = MytechERP.API.Controllers.SuperAdminController.BuildDefaultCustomizationJson(tp.TradePreset);
                    }
                }
                if (profilesToFix.Any()) await context.SaveChangesAsync();
            }
            catch (Exception fixEx)
            {
                Console.WriteLine($"Module sanitization skipped: {fixEx.Message}");
            }

            // 4. Seed Roles & SuperAdmin account independently
            try
            {
                var userManager = services.GetRequiredService<UserManager<AppUser>>();
                var roleManager = services.GetRequiredService<RoleManager<IdentityRole>>();

                await DefaultRoles.SeedAsync(userManager, roleManager);
                await DefaultSuperAdmin.SeedAsync(userManager, roleManager);

                if (!await roleManager.RoleExistsAsync(MytechERP.domain.Roles.Roles.SuperAdmin))
                {
                    await roleManager.CreateAsync(new IdentityRole(MytechERP.domain.Roles.Roles.SuperAdmin));
                }
                var superAdminUser = await userManager.FindByEmailAsync("admin@mytecherp.com");
                if (superAdminUser != null && !await userManager.IsInRoleAsync(superAdminUser, MytechERP.domain.Roles.Roles.SuperAdmin))
                {
                    await userManager.AddToRoleAsync(superAdminUser, MytechERP.domain.Roles.Roles.SuperAdmin);
                }
            }
            catch (Exception roleEx)
            {
                Console.WriteLine($"[STARTUP] Role/SuperAdmin seed warning: {roleEx.Message}");
            }

            // 5. Backfill isolated TenantProfile for any existing Tenant without one
            try
            {
                MytechERP.domain.Entities.System.CompanySettings? legacySettings = null;
                try { legacySettings = await context.CompanySettings.AsNoTracking().FirstOrDefaultAsync(); } catch { /* ignore */ }
                var existingProfileTenantIds = await context.TenantProfiles.Select(tp => tp.TenantId).ToListAsync();
                var tenantsWithoutProfile = await context.Tenants
                    .Where(t => t.Id > 0 && !existingProfileTenantIds.Contains(t.Id))
                    .ToListAsync();
                bool usedLegacy = existingProfileTenantIds.Any();
                foreach (var t in tenantsWithoutProfile)
                {
                    context.TenantProfiles.Add(new MytechERP.domain.Entities.System.TenantProfile
                    {
                        TenantId = t.Id,
                        CompanyName = !usedLegacy && legacySettings != null && !string.IsNullOrWhiteSpace(legacySettings.CompanyName) && !legacySettings.CompanyName.Contains("Acumen", StringComparison.OrdinalIgnoreCase)
                            ? legacySettings.CompanyName
                            : t.CompanyName,
                        Address = !usedLegacy && legacySettings != null ? legacySettings.Address : "",
                        City = !usedLegacy && legacySettings != null ? legacySettings.City : "",
                        State = !usedLegacy && legacySettings != null ? legacySettings.State : "",
                        Zip = !usedLegacy && legacySettings != null ? legacySettings.Zip : "",
                        Phone = !usedLegacy && legacySettings != null ? legacySettings.Phone : "",
                        CompanyEmail = !usedLegacy && legacySettings != null ? legacySettings.CompanyEmail : (t.WeeklyReportEmail ?? ""),
                        ChaseListEmail = !usedLegacy && legacySettings != null ? legacySettings.ChaseListEmail : "",
                        TaxRate = !usedLegacy && legacySettings != null ? legacySettings.TaxRate : 0.055m,
                        SumUpPaymentUrl = !usedLegacy && legacySettings != null ? legacySettings.SumUpPaymentUrl : "",
                        NoShowLaborFee = !usedLegacy && legacySettings != null ? legacySettings.NoShowLaborFee : 45.00m,
                        NoShowTruckFee = !usedLegacy && legacySettings != null ? legacySettings.NoShowTruckFee : 40.00m,
                        TradePreset = "general",
                        UiMode = "simple",
                        BrandColor = "#1E3A8A",
                        CustomizationJson = MytechERP.API.Controllers.SuperAdminController.BuildDefaultCustomizationJson("general"),
                        UpdatedAt = DateTime.UtcNow
                    });
                    usedLegacy = true;
                }
                if (tenantsWithoutProfile.Any())
                {
                    await context.SaveChangesAsync();
                }
            }
            catch (Exception bfEx)
            {
                Console.WriteLine($"[STARTUP] TenantProfile backfill warning: {bfEx.Message}");
            }

            // 6. Seed Subscription Plans
            try
            {
                var configuration = services.GetRequiredService<IConfiguration>();
                string basicPriceId = configuration["Stripe:BasicPlanPriceId"] ?? "price_1TCVwUGv46lRNfrQ3dYcAmXR";
                string proPriceId = configuration["Stripe:ProPlanPriceId"] ?? "price_1TCVwwGv46lRNfrQV7KVxwoZ";
                string enterprisePriceId = configuration["Stripe:EnterprisePlanPriceId"] ?? "price_enterprise_unlimited";

                var allFeatures = MytechERP.domain.Enums.PlanFeature.HrPayroll |
                                  MytechERP.domain.Enums.PlanFeature.ChecklistFormBuilder |
                                  MytechERP.domain.Enums.PlanFeature.AuditLogs |
                                  MytechERP.domain.Enums.PlanFeature.AdvancedAnalytics |
                                  MytechERP.domain.Enums.PlanFeature.OfflineSync;

                if (!await context.SubscriptionPlans.AnyAsync(p => p.Name == "Basic"))
                {
                    context.SubscriptionPlans.Add(new SubscriptionPlan
                    {
                        Name = "Basic",
                        StripePriceId = basicPriceId,
                        MonthlyPrice = 49.99m,
                        MaxUsers = 5,
                        PlanFeatures = MytechERP.domain.Enums.PlanFeature.None,
                        IsActive = true
                    });
                }
                else
                {
                    var basic = await context.SubscriptionPlans.FirstAsync(p => p.Name == "Basic");
                    basic.MonthlyPrice = 49.99m;
                    basic.MaxUsers = 5;
                    basic.StripePriceId = basicPriceId;
                    basic.PlanFeatures = MytechERP.domain.Enums.PlanFeature.None;
                    basic.IsActive = true;
                }

                if (!await context.SubscriptionPlans.AnyAsync(p => p.Name == "Pro"))
                {
                    context.SubscriptionPlans.Add(new SubscriptionPlan
                    {
                        Name = "Pro",
                        StripePriceId = proPriceId,
                        MonthlyPrice = 149.99m,
                        MaxUsers = 25,
                        PlanFeatures = allFeatures,
                        IsActive = true
                    });
                }
                else
                {
                    var pro = await context.SubscriptionPlans.FirstAsync(p => p.Name == "Pro");
                    pro.MonthlyPrice = 149.99m;
                    pro.MaxUsers = 25;
                    pro.StripePriceId = proPriceId;
                    pro.PlanFeatures = allFeatures;
                    pro.IsActive = true;
                }

                if (!await context.SubscriptionPlans.AnyAsync(p => p.Name == "Enterprise"))
                {
                    context.SubscriptionPlans.Add(new SubscriptionPlan
                    {
                        Name = "Enterprise",
                        StripePriceId = enterprisePriceId,
                        MonthlyPrice = 249.99m,
                        MaxUsers = 999999,
                        PlanFeatures = allFeatures,
                        IsActive = true
                    });
                }
                else
                {
                    var ent = await context.SubscriptionPlans.FirstAsync(p => p.Name == "Enterprise");
                    ent.MonthlyPrice = 249.99m;
                    ent.MaxUsers = 999999;
                    ent.StripePriceId = enterprisePriceId;
                    ent.PlanFeatures = allFeatures;
                    ent.IsActive = true;
                }

                await context.SaveChangesAsync();
            }
            catch (Exception spEx)
            {
                Console.WriteLine($"[STARTUP] SubscriptionPlans seed warning: {spEx.Message}");
            }
        }
        else
        {
            Console.WriteLine("Warning: Database migration and seeding skipped - DefaultConnection is a placeholder.");
        }
    }
    catch (Exception ex)
    {
        Console.WriteLine($" Error seeding database: {ex.Message}");
    }
}
app.UseExceptionHandler(opt => { });
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

if (!app.Environment.IsDevelopment())
{
    app.UseHttpsRedirection();
}
app.UseExceptionHandler();
app.UseCors("AllowFrontend");
app.UseAuthentication();
app.UseAuthorization();

try 
{
    app.UseHangfireDashboard("/hangfire");
    RecurringJob.AddOrUpdate<IWorkOrderGenerator>(
        "daily-maintenance-check",
        service => service.GenerateMonthlyJobs(),
        Cron.Daily);
} 
catch (Exception ex) 
{
    Console.WriteLine("Hangfire startup skipped: " + ex.Message);
}

app.UseStaticFiles();
app.MapControllers();

// Register recurring job for Monday 6 AM UTC
RecurringJob.AddOrUpdate<MyTechERP.Infrastructure.BackgroundJobs.WeeklyReportEmailJob>(
    "weekly-accounting-report",
    job => job.RunAsync(),
    "0 6 * * 1");
app.MapHub<MytechERP.API.Hubs.SyncHub>("/hubs/sync");

// Lightweight health endpoint — used by Azure "Always On", frontend pre-warming, and live schema self-heal
app.MapGet("/api/health", async (ApplicationDbContext db) =>
{
    var schemaReady = await MytechERP.API.Services.DatabaseSchemaBootstrapper.EnsureSchemaAsync(db);
    return Results.Ok(new
    {
        status = "alive",
        schemaReady,
        schemaNote = schemaReady ? null : MytechERP.API.Services.DatabaseSchemaBootstrapper.LastError,
        time = DateTime.UtcNow
    });
});

app.Run();
