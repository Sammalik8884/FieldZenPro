import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { useAuth } from "../auth/AuthContext";
import { companySettingsService, CompanySettingsDto } from "../services/companyService";
import { apiClient } from "../services/apiClient";
import { toast } from "react-hot-toast";

export interface CustomFieldDef {
    key: string;
    label: string;
    type: string;
}

export interface EnabledModulesMap {
    quotes: boolean;
    contracts: boolean;
    inventory: boolean;
    procurement: boolean;
    assets: boolean;
    checklists: boolean;
    payroll: boolean;
    chaseList: boolean;
    museAi: boolean;
}

export interface TenantLabelsMap {
    workOrders: string;
    customers: string;
    assets: string;
    technicians: string;
}

interface TenantCustomizationContextType {
    profile: CompanySettingsDto | null;
    uiMode: "simple" | "full";
    setUiMode: (mode: "simple" | "full", persist?: boolean) => Promise<void>;
    enabledModules: EnabledModulesMap;
    labels: TenantLabelsMap;
    customFields: CustomFieldDef[];
    isSuperAdmin: boolean;
    impersonatingCompany: string | null;
    impersonateTenant: (tenantId: number) => Promise<boolean>;
    exitImpersonation: () => Promise<void>;
    refreshCustomization: () => Promise<void>;
}

const DEFAULT_MODULES: EnabledModulesMap = {
    quotes: true,
    contracts: true,
    inventory: true,
    procurement: true,
    assets: true,
    checklists: true,
    payroll: true,
    chaseList: true,
    museAi: true,
};

const DEFAULT_LABELS: TenantLabelsMap = {
    workOrders: "Jobs & Dispatch",
    customers: "Customers",
    assets: "Equipment",
    technicians: "Technicians",
};

const TenantCustomizationContext = createContext<TenantCustomizationContextType>({
    profile: null,
    uiMode: "simple",
    setUiMode: async () => {},
    enabledModules: DEFAULT_MODULES,
    labels: DEFAULT_LABELS,
    customFields: [],
    isSuperAdmin: false,
    impersonatingCompany: null,
    impersonateTenant: async () => false,
    exitImpersonation: async () => {},
    refreshCustomization: async () => {},
});

export const TenantCustomizationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user, isAuthenticated, isGuestSandbox, applyDirectAuthToken } = useAuth();
    const [profile, setProfile] = useState<CompanySettingsDto | null>(null);
    const [uiMode, setUiModeState] = useState<"simple" | "full">(() => {
        const local = localStorage.getItem("fzp_ui_mode");
        return local === "full" ? "full" : "simple";
    });
    const [enabledModules, setEnabledModules] = useState<EnabledModulesMap>(DEFAULT_MODULES);
    const [labels, setLabels] = useState<TenantLabelsMap>(DEFAULT_LABELS);
    const [customFields, setCustomFields] = useState<CustomFieldDef[]>([]);
    const [impersonatingCompany, setImpersonatingCompany] = useState<string | null>(() =>
        localStorage.getItem("fzp_impersonating_company")
    );

    const isSuperAdmin = Boolean(
        !isGuestSandbox &&
        (user?.roles?.includes("SuperAdmin") ||
            user?.email?.toLowerCase() === "admin@mytecherp.com" ||
            impersonatingCompany)
    );

    useEffect(() => {
        const root = document.documentElement;
        if (uiMode === "simple") {
            root.classList.add("fzp-simple-mode");
        } else {
            root.classList.remove("fzp-simple-mode");
        }
    }, [uiMode]);

    const refreshCustomization = useCallback(async () => {
        if (!isAuthenticated) return;
        try {
            const data = await companySettingsService.get();
            setProfile(data);
            if (data.uiMode === "simple" || data.uiMode === "full") {
                setUiModeState(data.uiMode);
                localStorage.setItem("fzp_ui_mode", data.uiMode);
            }
            if (data.customizationJson && data.customizationJson !== "{}") {
                const parsed = JSON.parse(data.customizationJson);
                setEnabledModules({ ...DEFAULT_MODULES, ...(parsed.enabledModules || {}) });
                setLabels({ ...DEFAULT_LABELS, ...(parsed.labels || {}) });
                setCustomFields(Array.isArray(parsed.customFields) ? parsed.customFields : []);
            } else {
                setEnabledModules(DEFAULT_MODULES);
                setLabels(DEFAULT_LABELS);
                setCustomFields([]);
            }
        } catch {
            // Keep defaults gracefully
        }
    }, [isAuthenticated]);

    useEffect(() => {
        if (isAuthenticated) {
            refreshCustomization();
        }
    }, [isAuthenticated, user?.email, impersonatingCompany, refreshCustomization]);

    const setUiMode = async (mode: "simple" | "full", persist = true) => {
        setUiModeState(mode);
        localStorage.setItem("fzp_ui_mode", mode);
        if (persist && isAuthenticated) {
            try {
                await companySettingsService.update({ uiMode: mode });
            } catch {
                // Local toggle still works even for Technician role without Admin PUT
            }
        }
    };

    const impersonateTenant = async (tenantId: number): Promise<boolean> => {
        try {
            const res = await apiClient.post(`/super-admin/companies/${tenantId}/impersonate`);
            if (res.data?.token) {
                localStorage.setItem("fzp_impersonating_company", res.data.companyName || `Company #${tenantId}`);
                setImpersonatingCompany(res.data.companyName || `Company #${tenantId}`);
                applyDirectAuthToken(res.data);
                toast.success(`Opened isolated workspace: ${res.data.companyName}`);
                return true;
            }
            return false;
        } catch (err: any) {
            toast.error(err.response?.data?.error || "Could not open company workspace.");
            return false;
        }
    };

    const exitImpersonation = async () => {
        try {
            const res = await apiClient.post("/super-admin/exit-impersonation");
            if (res.data?.token) {
                localStorage.removeItem("fzp_impersonating_company");
                setImpersonatingCompany(null);
                applyDirectAuthToken(res.data);
                toast.success("Returned to Super Admin Master HQ");
            }
        } catch {
            localStorage.removeItem("fzp_impersonating_company");
            setImpersonatingCompany(null);
        }
    };

    return (
        <TenantCustomizationContext.Provider
            value={{
                profile,
                uiMode,
                setUiMode,
                enabledModules,
                labels,
                customFields,
                isSuperAdmin,
                impersonatingCompany,
                impersonateTenant,
                exitImpersonation,
                refreshCustomization,
            }}
        >
            {children}
        </TenantCustomizationContext.Provider>
    );
};

export const useTenantCustomization = () => useContext(TenantCustomizationContext);
