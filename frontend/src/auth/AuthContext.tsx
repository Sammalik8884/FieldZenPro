import { createContext, useContext, useState, useEffect, ReactNode, useCallback } from "react";
import { UserDto, LoginDto, RegisterDto, PlanFeature, AuthResponse } from "../types/auth";
import { authService } from "../services/authService";
import { apiClient } from "../services/apiClient";
import { clearTrialCache } from "../components/TrialBanner";
import {
    clearTabSession,
    setTabImpersonatingCompany,
    setTabSession,
    updateTabUser,
} from "./tabAuthStorage";
import {
    isGuestSandboxActive,
    initGuestSandboxSession,
    clearGuestSandboxSession,
    MagicLinkProfile,
} from "../services/guestSandboxStore";

interface AuthContextType {
    user: UserDto | null;
    isAuthenticated: boolean;
    isGuestSandbox: boolean;
    unsavedGuestChanges: number;
    saveModalOpen: boolean;
    setSaveModalOpen: (open: boolean) => void;
    startInstantTrial: (magic?: MagicLinkProfile | null) => void;
    completeGuestClaim: (authData: AuthResponse, email: string, password?: string) => void;
    applyDirectAuthToken: (authData: any) => void;
    login: (credentials: LoginDto) => Promise<any | void>;
    loginStepTwo: (tempToken: string, tenantId: number, credentials: LoginDto) => Promise<void>;
    register: (credentials: RegisterDto) => Promise<any>;
    logout: () => void;
    hasRole: (allowedRoles: string[]) => boolean;
    hasFeature: (feature: PlanFeature) => boolean;
    refreshPlanFeatures: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
    const [user, setUser] = useState<UserDto | null>(() => authService.getCurrentUser());
    const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => authService.isAuthenticated());
    const [isGuestSandbox, setIsGuestSandbox] = useState<boolean>(() => isGuestSandboxActive());
    const [unsavedGuestChanges, setUnsavedGuestChanges] = useState<number>(0);
    const [saveModalOpen, setSaveModalOpen] = useState<boolean>(false);

    useEffect(() => {
        const onMutated = (e: any) => {
            const count = e?.detail?.count ?? 1;
            setUnsavedGuestChanges(count);
            if (count === 1) {
                setSaveModalOpen(true);
            }
        };
        window.addEventListener("fzp-guest-mutated", onMutated as EventListener);
        return () => window.removeEventListener("fzp-guest-mutated", onMutated as EventListener);
    }, []);

    const refreshPlanFeatures = useCallback(async () => {
        if (!authService.isAuthenticated() || isGuestSandboxActive()) return;
        const current = authService.getCurrentUser();
        if (current?.roles?.includes("SuperAdmin")) return;
        try {
            const response = await apiClient.get<{ planFeatures: number; planName: string; status: string }>(
                "/subscription/refresh-features"
            );
            const { planFeatures } = response.data;
            setUser(prev => {
                if (!prev) return prev;
                const updated = { ...prev, planFeatures };
                updateTabUser(updated);
                return updated;
            });
        } catch {
            // Keep cached features
        }
    }, []);

    useEffect(() => {
        if (isAuthenticated && !isGuestSandbox) {
            refreshPlanFeatures();
        }
    }, [isAuthenticated, isGuestSandbox, refreshPlanFeatures]);

    const startInstantTrial = (magic?: MagicLinkProfile | null) => {
        const guestUser = initGuestSandboxSession(magic);
        setUser(guestUser as any);
        setIsGuestSandbox(true);
        setIsAuthenticated(true);
    };

    const applyDirectAuthToken = (data: any) => {
        clearGuestSandboxSession();
        setIsGuestSandbox(false);
        const userObj = {
            email: data.email,
            fullName: data.fullName,
            roles: data.roles || ["Admin"],
            planFeatures: data.planFeatures ?? 31,
        };
        setTabSession(data.token, userObj, { isGuest: false, persistAsLastDefault: false });
        setUser(userObj as any);
        setIsAuthenticated(true);
    };

    const completeGuestClaim = (data: AuthResponse, _email: string, _password?: string) => {
        clearGuestSandboxSession();
        setIsGuestSandbox(false);
        setUnsavedGuestChanges(0);
        setSaveModalOpen(false);
        const userObj = {
            email: data.email,
            fullName: data.fullName,
            roles: data.roles,
            planFeatures: data.planFeatures,
        };
        setTabSession(data.token, userObj, { isGuest: false, persistAsLastDefault: true });
        setUser(userObj as any);
        setIsAuthenticated(true);
    };

    const login = async (credentials: LoginDto) => {
        try {
            clearGuestSandboxSession();
            setIsGuestSandbox(false);
            setTabImpersonatingCompany(null);
            const data = await authService.login(credentials);
            if (data.requiresTenantSelection) {
                return data;
            }
            if (data.token) {
                const userObj = {
                    email: data.email,
                    fullName: data.fullName,
                    roles: data.roles,
                    planFeatures: data.planFeatures,
                };
                setTabSession(data.token, userObj, { isGuest: false, persistAsLastDefault: true });
                setUser(userObj as any);
                setIsAuthenticated(true);
                return data;
            } else {
                throw new Error("Invalid email or password.");
            }
        } catch (error: any) {
            if (error.response && error.response.status === 401) {
                throw new Error("Invalid email or password.");
            }
            throw new Error(error.response?.data?.message || error.response?.data?.error || "Login failed. Please check your credentials.");
        }
    };

    const loginStepTwo = async (tempToken: string, tenantId: number, _credentials: LoginDto) => {
        try {
            clearGuestSandboxSession();
            setIsGuestSandbox(false);
            setTabImpersonatingCompany(null);
            const data = await authService.loginStepTwo(tempToken, tenantId);
            if (data.token) {
                const userObj = {
                    email: data.email,
                    fullName: data.fullName,
                    roles: data.roles,
                    planFeatures: data.planFeatures,
                };
                setTabSession(data.token, userObj, { isGuest: false, persistAsLastDefault: true });
                setUser(userObj as any);
                setIsAuthenticated(true);
            } else {
                throw new Error("Invalid workspace selection.");
            }
        } catch (error: any) {
            throw new Error(error.response?.data?.error || "Login failed during workspace selection.");
        }
    };

    const register = async (credentials: RegisterDto) => {
        return await authService.register(credentials);
    };

    const logout = () => {
        clearGuestSandboxSession();
        clearTabSession(true);
        setTabImpersonatingCompany(null);
        clearTrialCache();
        setIsGuestSandbox(false);
        setUser(null);
        setIsAuthenticated(false);
    };

    const hasRole = (allowedRoles: string[]) => {
        if (!user || !user.roles || user.roles.length === 0) return false;
        if (user.roles.includes("SuperAdmin") && allowedRoles.includes("Admin")) return true;
        return user.roles.some((role: string) => allowedRoles.includes(role));
    };

    const hasFeature = (feature: PlanFeature) => {
        if (isGuestSandbox) return true;
        if (!user || user.planFeatures === undefined || user.planFeatures === null) return false;
        return (user.planFeatures & feature) === feature;
    };

    return (
        <AuthContext.Provider
            value={{
                user,
                isAuthenticated,
                isGuestSandbox,
                unsavedGuestChanges,
                saveModalOpen,
                setSaveModalOpen,
                startInstantTrial,
                completeGuestClaim,
                applyDirectAuthToken,
                login,
                loginStepTwo,
                register,
                logout,
                hasRole,
                hasFeature,
                refreshPlanFeatures,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error("useAuth must be used within an AuthProvider");
    }
    return context;
};
