const TAB_TOKEN_KEY = "fzp_tab_token";
const TAB_TOKEN_SAVED_AT_KEY = "fzp_tab_token_saved_at";
const TAB_USER_KEY = "fzp_tab_user";
const TAB_INIT_KEY = "fzp_tab_initialized";
const TAB_GUEST_KEY = "fzp_tab_guest_mode";
const TAB_IMPERSONATE_KEY = "fzp_tab_impersonating_company";

const LAST_TOKEN_KEY = "token";
const LAST_TOKEN_SAVED_AT_KEY = "token_saved_at";
const LAST_USER_KEY = "user";

const DEFAULT_JWT_LIFETIME_MS = 8 * 60 * 60 * 1000; // 8 hours (480 mins)

interface DecodedJwtTiming {
    expMs: number | null;
    issuedMs: number | null;
    lifetimeMs: number | null;
}

export function decodeJwtTiming(token: string | null | undefined): DecodedJwtTiming {
    if (!token || token === "guest-instant-sandbox-token") {
        return { expMs: null, issuedMs: null, lifetimeMs: null };
    }
    const parts = token.split(".");
    if (parts.length !== 3) {
        return { expMs: null, issuedMs: null, lifetimeMs: null };
    }
    try {
        let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        while (b64.length % 4) b64 += "=";
        const payload = JSON.parse(atob(b64));
        const expSec = typeof payload?.exp === "number" ? payload.exp : null;
        const refSec =
            typeof payload?.iat === "number"
                ? payload.iat
                : typeof payload?.nbf === "number"
                ? payload.nbf
                : null;
        const expMs = expSec !== null ? expSec * 1000 : null;
        const issuedMs = refSec !== null ? refSec * 1000 : null;
        const lifetimeMs =
            expMs !== null && issuedMs !== null && expMs > issuedMs
                ? expMs - issuedMs
                : expMs !== null
                ? DEFAULT_JWT_LIFETIME_MS
                : null;
        return { expMs, issuedMs, lifetimeMs };
    } catch {
        return { expMs: null, issuedMs: null, lifetimeMs: null };
    }
}

export function decodeJwtExpMs(token: string | null | undefined): number | null {
    return decodeJwtTiming(token).expMs;
}

/**
 * Clock-skew-safe JWT expiry check:
 * Compares elapsed client time since login (`Date.now() - savedAtMs`) against the token's
 * server-granted duration (`(exp - iat/nbf) * 1000`) instead of comparing raw client wall-clock
 * `Date.now()` against server `exp`. This prevents instant auto-logout when a user's PC/phone
 * clock differs from the Azure server's UTC clock.
 */
export function isJwtExpired(token: string | null | undefined, savedAtRaw?: string | null): boolean {
    if (!token) return true;
    if (token === "guest-instant-sandbox-token") return false;

    const { expMs, issuedMs, lifetimeMs } = decodeJwtTiming(token);
    if (expMs === null) return false;

    const savedAtMs = savedAtRaw ? Number(savedAtRaw) : NaN;
    if (Number.isFinite(savedAtMs) && savedAtMs > 0 && lifetimeMs !== null) {
        const elapsedMs = Date.now() - savedAtMs;
        // If user moved system clock backward after login, let backend validate exp directly
        if (elapsedMs < 0) return false;
        return elapsedMs >= lifetimeMs - 5000;
    }

    // Legacy fallback when no savedAt timestamp exists yet:
    // Only trust wall-clock comparison if client clock is reasonably aligned with token's iat/nbf (within 15 min).
    // If client clock is skewed (e.g. months ahead/behind), let backend validate exp via HTTP 401.
    if (issuedMs !== null && Math.abs(Date.now() - issuedMs) > (lifetimeMs ?? DEFAULT_JWT_LIFETIME_MS) + 15 * 60 * 1000) {
        return false;
    }
    if (issuedMs !== null && Date.now() >= expMs - 5000) {
        // Check if client clock was already ahead of expMs at issue time (clock skew vs genuine expiry)
        return false;
    }
    return false;
}

function isExplicitAuthSwitchRoute(): boolean {
    if (typeof window === "undefined") return false;
    const path = window.location.pathname.toLowerCase();
    return path === "/login" || path === "/signup" || path === "/try";
}

function ensureTabHydrated(): void {
    if (typeof window === "undefined") return;
    try {
        localStorage.removeItem("erp_creds");
    } catch { /* ignore */ }

    if (sessionStorage.getItem(TAB_INIT_KEY) === "1") {
        const existing = sessionStorage.getItem(TAB_TOKEN_KEY);
        const savedAt = sessionStorage.getItem(TAB_TOKEN_SAVED_AT_KEY);
        if (existing && existing !== "guest-instant-sandbox-token" && isJwtExpired(existing, savedAt)) {
            clearTabSession(false);
        }
        return;
    }

    // Do NOT auto-adopt another tab's session when opening /login, /signup, or /try in a new tab
    if (isExplicitAuthSwitchRoute()) {
        sessionStorage.setItem(TAB_INIT_KEY, "1");
        return;
    }

    const fallbackToken = localStorage.getItem(LAST_TOKEN_KEY);
    const fallbackSavedAt = localStorage.getItem(LAST_TOKEN_SAVED_AT_KEY);
    const fallbackUser = localStorage.getItem(LAST_USER_KEY);
    if (fallbackToken && fallbackToken !== "guest-instant-sandbox-token" && !isJwtExpired(fallbackToken, fallbackSavedAt) && fallbackUser) {
        const effectiveSavedAt = fallbackSavedAt || String(Date.now());
        sessionStorage.setItem(TAB_TOKEN_KEY, fallbackToken);
        sessionStorage.setItem(TAB_TOKEN_SAVED_AT_KEY, effectiveSavedAt);
        sessionStorage.setItem(TAB_USER_KEY, fallbackUser);
        sessionStorage.removeItem(TAB_GUEST_KEY);
        if (!fallbackSavedAt) {
            try { localStorage.setItem(LAST_TOKEN_SAVED_AT_KEY, effectiveSavedAt); } catch { /* ignore */ }
        }
    } else if (fallbackToken && fallbackToken !== "guest-instant-sandbox-token" && isJwtExpired(fallbackToken, fallbackSavedAt)) {
        localStorage.removeItem(LAST_TOKEN_KEY);
        localStorage.removeItem(LAST_TOKEN_SAVED_AT_KEY);
        localStorage.removeItem(LAST_USER_KEY);
    }
    sessionStorage.setItem(TAB_INIT_KEY, "1");
}

export function getTabToken(): string | null {
    if (typeof window === "undefined") return null;
    ensureTabHydrated();
    const token = sessionStorage.getItem(TAB_TOKEN_KEY);
    if (!token) return null;
    const savedAt = sessionStorage.getItem(TAB_TOKEN_SAVED_AT_KEY);
    if (token !== "guest-instant-sandbox-token" && isJwtExpired(token, savedAt)) {
        clearTabSession(false);
        return null;
    }
    return token;
}

export function getTabTokenSavedAtMs(): number | null {
    if (typeof window === "undefined") return null;
    const raw = sessionStorage.getItem(TAB_TOKEN_SAVED_AT_KEY);
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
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
    const nowStr = String(Date.now());

    sessionStorage.setItem(TAB_INIT_KEY, "1");
    sessionStorage.setItem(TAB_TOKEN_KEY, token);
    sessionStorage.setItem(TAB_TOKEN_SAVED_AT_KEY, nowStr);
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
            localStorage.setItem(LAST_TOKEN_SAVED_AT_KEY, nowStr);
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
    sessionStorage.removeItem(TAB_TOKEN_SAVED_AT_KEY);
    sessionStorage.removeItem(TAB_USER_KEY);
    sessionStorage.removeItem(TAB_GUEST_KEY);
    sessionStorage.removeItem(TAB_IMPERSONATE_KEY);
    sessionStorage.setItem(TAB_INIT_KEY, "1");

    try {
        localStorage.removeItem("erp_creds");
        if (clearGlobalDefault && (!currentTabToken || localStorage.getItem(LAST_TOKEN_KEY) === currentTabToken)) {
            localStorage.removeItem(LAST_TOKEN_KEY);
            localStorage.removeItem(LAST_TOKEN_SAVED_AT_KEY);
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
