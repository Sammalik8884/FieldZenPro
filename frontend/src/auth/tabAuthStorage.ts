const TAB_TOKEN_KEY = "fzp_tab_token";
const TAB_USER_KEY = "fzp_tab_user";
const TAB_INIT_KEY = "fzp_tab_initialized";
const TAB_GUEST_KEY = "fzp_tab_guest_mode";
const TAB_IMPERSONATE_KEY = "fzp_tab_impersonating_company";

const LAST_TOKEN_KEY = "token";
const LAST_USER_KEY = "user";

export function decodeJwtExpMs(token: string | null | undefined): number | null {
    if (!token || token === "guest-instant-sandbox-token") return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    try {
        let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        while (b64.length % 4) b64 += "=";
        const payload = JSON.parse(atob(b64));
        if (typeof payload?.exp === "number") {
            return payload.exp * 1000;
        }
        return null;
    } catch {
        return null;
    }
}

export function isJwtExpired(token: string | null | undefined): boolean {
    if (!token) return true;
    if (token === "guest-instant-sandbox-token") return false;
    const expMs = decodeJwtExpMs(token);
    if (expMs === null) return false;
    // Consider expired 5s before hard cutoff to prevent mid-flight 401 races
    return Date.now() >= expMs - 5000;
}

function isExplicitAuthSwitchRoute(): boolean {
    if (typeof window === "undefined") return false;
    const path = window.location.pathname.toLowerCase();
    return path === "/login" || path === "/signup" || path === "/try";
}

function ensureTabHydrated(): void {
    if (typeof window === "undefined") return;
    // Always purge legacy base64 password cache so multi-tab sessions can never overwrite each other
    try {
        localStorage.removeItem("erp_creds");
    } catch { /* ignore */ }

    if (sessionStorage.getItem(TAB_INIT_KEY) === "1") {
        const existing = sessionStorage.getItem(TAB_TOKEN_KEY);
        if (existing && existing !== "guest-instant-sandbox-token" && isJwtExpired(existing)) {
            clearTabSession(false);
        }
        return;
    }

    // Do NOT auto-adopt another tab's session when the user opens /login, /signup, or /try in a new tab!
    // This guarantees opening /login in Tab 2 lets you sign in as Technician while Tab 1 stays Admin.
    if (isExplicitAuthSwitchRoute()) {
        sessionStorage.setItem(TAB_INIT_KEY, "1");
        return;
    }

    const fallbackToken = localStorage.getItem(LAST_TOKEN_KEY);
    const fallbackUser = localStorage.getItem(LAST_USER_KEY);
    if (fallbackToken && fallbackToken !== "guest-instant-sandbox-token" && !isJwtExpired(fallbackToken) && fallbackUser) {
        sessionStorage.setItem(TAB_TOKEN_KEY, fallbackToken);
        sessionStorage.setItem(TAB_USER_KEY, fallbackUser);
        sessionStorage.removeItem(TAB_GUEST_KEY);
    } else if (fallbackToken && fallbackToken !== "guest-instant-sandbox-token" && isJwtExpired(fallbackToken)) {
        localStorage.removeItem(LAST_TOKEN_KEY);
        localStorage.removeItem(LAST_USER_KEY);
    }
    sessionStorage.setItem(TAB_INIT_KEY, "1");
}

export function getTabToken(): string | null {
    if (typeof window === "undefined") return null;
    ensureTabHydrated();
    const token = sessionStorage.getItem(TAB_TOKEN_KEY);
    if (!token) return null;
    if (token !== "guest-instant-sandbox-token" && isJwtExpired(token)) {
        clearTabSession(false);
        return null;
    }
    return token;
}

export function getTabUser<T = any>(): T | null {
    if (typeof window === "undefined") return null;
    const token = getTabToken();
    if (!token) return null;
    const raw = sessionStorage.getItem(TAB_USER_KEY);
    if (!raw) return null;
    try {
        return JSON.parse(raw) as T;
    } catch {
        return null;
    }
}

export function setTabSession(token: string, user: any, options?: { isGuest?: boolean; persistAsLastDefault?: boolean }): void {
    if (typeof window === "undefined") return;
    const isGuest = Boolean(options?.isGuest);
    const persistDefault = options?.persistAsLastDefault ?? !isGuest;
    const userJson = JSON.stringify(user);

    sessionStorage.setItem(TAB_INIT_KEY, "1");
    sessionStorage.setItem(TAB_TOKEN_KEY, token);
    sessionStorage.setItem(TAB_USER_KEY, userJson);
    if (isGuest) {
        sessionStorage.setItem(TAB_GUEST_KEY, "true");
    } else {
        sessionStorage.removeItem(TAB_GUEST_KEY);
    }

    try {
        localStorage.removeItem("erp_creds");
        if (persistDefault && !isGuest) {
            localStorage.setItem(LAST_TOKEN_KEY, token);
            localStorage.setItem(LAST_USER_KEY, userJson);
        }
    } catch { /* ignore */ }
}

export function updateTabUser(user: any): void {
    if (typeof window === "undefined") return;
    const userJson = JSON.stringify(user);
    sessionStorage.setItem(TAB_USER_KEY, userJson);
    const tabToken = sessionStorage.getItem(TAB_TOKEN_KEY);
    if (tabToken && tabToken !== "guest-instant-sandbox-token" && localStorage.getItem(LAST_TOKEN_KEY) === tabToken) {
        localStorage.setItem(LAST_USER_KEY, userJson);
    }
}

export function isTabGuestMode(): boolean {
    if (typeof window === "undefined") return false;
    return sessionStorage.getItem(TAB_GUEST_KEY) === "true";
}

export function setTabGuestMode(active: boolean): void {
    if (typeof window === "undefined") return;
    if (active) {
        sessionStorage.setItem(TAB_INIT_KEY, "1");
        sessionStorage.setItem(TAB_GUEST_KEY, "true");
    } else {
        sessionStorage.removeItem(TAB_GUEST_KEY);
    }
}

export function clearTabSession(clearGlobalDefault = false): void {
    if (typeof window === "undefined") return;
    const currentTabToken = sessionStorage.getItem(TAB_TOKEN_KEY);
    sessionStorage.removeItem(TAB_TOKEN_KEY);
    sessionStorage.removeItem(TAB_USER_KEY);
    sessionStorage.removeItem(TAB_GUEST_KEY);
    sessionStorage.removeItem(TAB_IMPERSONATE_KEY);
    sessionStorage.setItem(TAB_INIT_KEY, "1");

    try {
        localStorage.removeItem("erp_creds");
        if (clearGlobalDefault && (!currentTabToken || localStorage.getItem(LAST_TOKEN_KEY) === currentTabToken)) {
            localStorage.removeItem(LAST_TOKEN_KEY);
            localStorage.removeItem(LAST_USER_KEY);
        }
    } catch { /* ignore */ }
}

export function getTabImpersonatingCompany(): string | null {
    if (typeof window === "undefined") return null;
    return sessionStorage.getItem(TAB_IMPERSONATE_KEY);
}

export function setTabImpersonatingCompany(companyName: string | null): void {
    if (typeof window === "undefined") return;
    if (companyName) {
        sessionStorage.setItem(TAB_IMPERSONATE_KEY, companyName);
    } else {
        sessionStorage.removeItem(TAB_IMPERSONATE_KEY);
    }
    try {
        localStorage.removeItem("fzp_impersonating_company");
    } catch { /* ignore */ }
}
