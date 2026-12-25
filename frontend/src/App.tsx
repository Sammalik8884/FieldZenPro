import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { TenantCustomizationProvider, useTenantCustomization, type EnabledModulesMap } from "./contexts/TenantCustomizationContext";
import { ProtectedRoute } from "./auth/ProtectedRoute";
import { RoleProtectedRoute } from "./auth/RoleProtectedRoute";
import { FeatureProtectedRoute } from "./auth/FeatureProtectedRoute";
import { PlanFeature } from "./types/auth";
import { DashboardLayout } from "./layouts/DashboardLayout";
import { CustomerPortalLayout } from "./layouts/CustomerPortalLayout";
import { LoginPage } from "./pages/LoginPage";
import { SignupPage } from "./pages/SignupPage";
import { TryInstantPage } from "./pages/TryInstantPage";
import { SuperAdminPage } from "./pages/SuperAdminPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { DashboardPage } from "./pages/DashboardPage";
import { WeeklyReportPage } from "./pages/WeeklyReportPage";
import { CustomersPage } from "./pages/CustomersPage";
import { ImportPage } from "./pages/ImportPage";
import { CustomerProfilePage } from "./pages/CustomerProfilePage";
import { CategoriesPage } from "./pages/CategoriesPage";
import { ProductsPage } from "./pages/ProductsPage";
import { QuotationsPage } from "./pages/QuotationsPage";
import { QuotationFormPage } from "./pages/QuotationFormPage";
import { UsersPage } from "./pages/UsersPage";
import { AssetsPage } from "./pages/AssetsPage";
import { WorkOrdersPage } from "./pages/WorkOrdersPage";
import { MyJobsPage } from "./pages/MyJobsPage";
import { PhotoUploadPage } from "./pages/PhotoUploadPage";
import { JobExecutionPage } from "./pages/JobExecutionPage";
import { InvoicesPage } from "./pages/InvoicesPage";
import { InventoryPage } from "./pages/InventoryPage";
import { PayrollPage } from "./pages/PayrollPage";
import { ContractsPage } from "./pages/ContractsPage";
import { ProcurementPage } from "./pages/ProcurementPage";
import { ChecklistBuilderPage } from "./pages/ChecklistBuilderPage";
import { AuditLogsPage } from "./pages/AuditLogsPage";
import { SyncDashboardPage } from "./pages/SyncDashboardPage";
import { CustomerPortalDashboardPage } from "./pages/CustomerPortalDashboardPage";
import { CustomerInvoicesPage } from "./pages/CustomerInvoicesPage";
import { SubscriptionPlansPage } from "./pages/SubscriptionPlansPage";
import { SubscriptionSuccessPage } from "./pages/SubscriptionSuccessPage";
import { SubscriptionCancelPage } from "./pages/SubscriptionCancelPage";
import { SupportPage } from "./pages/SupportPage";
import { Toaster } from "react-hot-toast";
import { SyncProvider } from "./contexts/SyncContext";
import SyncStatusWidget from "./components/common/SyncStatusWidget";
import { ChaseListPage } from "./pages/ChaseListPage";
import { CompanySetupPage } from "./pages/CompanySetupPage";
import { SmsInboxPage } from "./pages/SmsInboxPage";
import { PublicEstimateApprovalPage } from "./pages/PublicEstimateApprovalPage";
import { PublicInvoicePayPage } from "./pages/PublicInvoicePayPage";
import { startEngagementTracker } from "./services/engagementTracker";
import { useEffect, type ReactElement } from "react";

/** Blocks direct-URL access to intentionally hidden ERP modules unless the Super Admin enabled them for this company. */
const ModuleGuard = ({ module, children }: { module: keyof EnabledModulesMap; children: ReactElement }) => {
    const { enabledModules, isSuperAdmin, customizationLoaded } = useTenantCustomization();
    if (!customizationLoaded) return null;
    if (!enabledModules[module] && !isSuperAdmin) return <Navigate to="/dashboard" replace />;
    return children;
};

const RootRoute = () => {
    const { isAuthenticated, hasRole } = useAuth();
    if (!isAuthenticated) {
        return <Navigate to="/login" replace />;
    }
    if (hasRole(["Customer"])) return <Navigate to="/portal" replace />;
    if (hasRole(["PhotoUpload"]) && !hasRole(["Admin", "Manager", "Technician"])) return <Navigate to="/photo-upload" replace />;
    return <Navigate to="/dashboard" replace />;
};

function App() {
    useEffect(() => { startEngagementTracker(); }, []);
    return (
        <AuthProvider>
            <TenantCustomizationProvider>
                <SyncProvider>
                    <Router>
                        <Routes>
                            {/* Public & Zero-Friction Instant Trial Routes */}
                            <Route path="/app" element={<RootRoute />} />
                            <Route path="/" element={<Navigate to="/try" replace />} />
                            <Route path="/try" element={<TryInstantPage />} />
                            <Route path="/login" element={<LoginPage />} />
                            <Route path="/signup" element={<SignupPage />} />
                            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                            <Route path="/reset-password" element={<ResetPasswordPage />} />
                            <Route path="/estimate/:token" element={<PublicEstimateApprovalPage />} />
                            <Route path="/pay/:token" element={<PublicInvoicePayPage />} />

                            {/* Main App (Protected + Instant Sandbox Enabled) */}
                            <Route element={<ProtectedRoute />}>
                                <Route element={<DashboardLayout />}>
                                    <Route path="/dashboard" element={<DashboardPage />} />
                                    <Route path="/super-admin" element={<SuperAdminPage />} />

                                    {/* CRM - Admin/Manager/SuperAdmin */}
                                    <Route element={<RoleProtectedRoute allowedRoles={["Admin", "Manager", "SuperAdmin"]} />}>
                                        <Route path="/customers" element={<CustomersPage />} />
                                        <Route path="/customers/:id" element={<CustomerProfilePage />} />
                                        <Route path="/sites" element={<Navigate to="/customers" replace />} />
                                        <Route path="/import" element={<ImportPage />} />
                                        <Route path="/chase-list" element={<ChaseListPage />} />
                                        <Route path="/company-setup" element={<CompanySetupPage />} />
                                        <Route path="/messages" element={<SmsInboxPage />} />
                                    </Route>

                                    {/* Catalog & Sales */}
                                    <Route element={<RoleProtectedRoute allowedRoles={["Admin", "Manager", "Engineer", "Technician", "SuperAdmin"]} />}>
                                        <Route path="/categories" element={<CategoriesPage />} />
                                        <Route path="/products" element={<ProductsPage />} />
                                        <Route path="/quotations" element={<ModuleGuard module="quotes"><QuotationsPage /></ModuleGuard>} />
                                        <Route path="/quotations/new" element={<ModuleGuard module="quotes"><QuotationFormPage /></ModuleGuard>} />
                                        <Route path="/quotations/edit/:id" element={<ModuleGuard module="quotes"><QuotationFormPage /></ModuleGuard>} />
                                        <Route path="/contracts" element={<ModuleGuard module="contracts"><ContractsPage /></ModuleGuard>} />
                                    </Route>

                                    {/* System / Admin */}
                                    <Route element={<RoleProtectedRoute allowedRoles={["Admin", "Manager", "SuperAdmin"]} />}>
                                        <Route path="/users" element={<UsersPage />} />
                                        <Route element={<FeatureProtectedRoute requiredFeature={PlanFeature.HrPayroll} />}>
                                            <Route path="/payroll" element={<ModuleGuard module="payroll"><PayrollPage /></ModuleGuard>} />
                                        </Route>
                                        <Route element={<FeatureProtectedRoute requiredFeature={PlanFeature.ChecklistFormBuilder} />}>
                                            <Route path="/checklists" element={<ModuleGuard module="checklists"><ChecklistBuilderPage /></ModuleGuard>} />
                                        </Route>
                                        <Route element={<FeatureProtectedRoute requiredFeature={PlanFeature.AuditLogs} />}>
                                            <Route path="/audit-logs" element={<AuditLogsPage />} />
                                        </Route>
                                        <Route element={<FeatureProtectedRoute requiredFeature={PlanFeature.OfflineSync} />}>
                                            <Route path="/sync-dashboard" element={<SyncDashboardPage />} />
                                        </Route>
                                        <Route path="/subscription/plans" element={<SubscriptionPlansPage />} />
                                        <Route path="/support" element={<SupportPage />} />
                                    </Route>

                                    {/* Operations / Dispatch */}
                                    <Route element={<RoleProtectedRoute allowedRoles={["Admin", "Manager", "SuperAdmin"]} />}>
                                        <Route path="/assets" element={<ModuleGuard module="assets"><AssetsPage /></ModuleGuard>} />
                                        <Route path="/work-orders" element={<WorkOrdersPage />} />
                                        <Route path="/inventory" element={<ModuleGuard module="inventory"><InventoryPage /></ModuleGuard>} />
                                        <Route path="/procurement" element={<ModuleGuard module="procurement"><ProcurementPage /></ModuleGuard>} />
                                    </Route>

                                    {/* Finance */}
                                    <Route element={<RoleProtectedRoute allowedRoles={["Admin", "Manager", "SuperAdmin"]} />}>
                                        <Route path="/invoices" element={<InvoicesPage />} />
                                        <Route path="/weekly-report" element={<WeeklyReportPage />} />
                                    </Route>

                                    {/* Field Services */}
                                    <Route element={<RoleProtectedRoute allowedRoles={["Admin", "Manager", "Engineer", "Worker", "Technician", "SuperAdmin"]} />}>
                                        <Route path="/my-jobs" element={<MyJobsPage />} />
                                        <Route path="/photo-upload" element={<PhotoUploadPage />} />
                                        <Route path="/job/:id" element={<JobExecutionPage />} />
                                    </Route>
                                </Route>

                                <Route element={<RoleProtectedRoute allowedRoles={["Admin", "Manager", "SuperAdmin"]} />}>
                                    <Route path="/subscription/success" element={<SubscriptionSuccessPage />} />
                                    <Route path="/subscription/cancel" element={<SubscriptionCancelPage />} />
                                </Route>
                            </Route>

                            {/* Customer Portal */}
                            <Route element={<ProtectedRoute />}>
                                <Route element={<RoleProtectedRoute allowedRoles={["Customer"]} />}>
                                    <Route element={<CustomerPortalLayout />}>
                                        <Route path="/portal" element={<CustomerPortalDashboardPage />} />
                                        <Route path="/portal/invoices" element={<CustomerInvoicesPage />} />
                                    </Route>
                                </Route>
                            </Route>
                        </Routes>
                    </Router>

                    <SyncStatusWidget />

                    <Toaster
                        position="bottom-center"
                        gutter={8}
                        containerStyle={{ bottom: "5rem" }}
                        toastOptions={{
                            className: "bg-white text-slate-900 border-2 border-slate-300 shadow-xl rounded-xl text-sm font-bold",
                            duration: 3500,
                            style: { maxWidth: "400px" },
                            success: { iconTheme: { primary: "#15803D", secondary: "#fff" } },
                            error: { iconTheme: { primary: "#DC2626", secondary: "#fff" } },
                        }}
                    />
                </SyncProvider>
            </TenantCustomizationProvider>
        </AuthProvider>
    );
}

export default App;
