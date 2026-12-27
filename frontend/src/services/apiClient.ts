import axios, { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { isGuestSandboxActive, handleGuestApiRequest } from "./guestSandboxStore";
import { clearTabSession, getTabToken } from "../auth/tabAuthStorage";
import { addToSyncQueue } from "./db";

const defaultAdapter = axios.defaults.adapter;
const OFFLINE_SIM_KEY = "fzp_sim_offline";
const OFFLINE_CACHE_PREFIX = "fzp_offline_cache_v1:";

export function isEffectiveOfflineMode(): boolean {
    if (typeof window === "undefined") return false;
    const sim = sessionStorage.getItem(OFFLINE_SIM_KEY) === "1";
    const browserOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    return sim || browserOffline;
}

function normalizeCacheKey(rawUrl: string): string | null {
    const clean = (rawUrl || "").replace(/^https?:\/\/[^/]+\/api/i, "").split("?")[0].toLowerCase();
    if (clean.startsWith("/workorders/my-jobs")) return "my_jobs";
    if (clean === "/workorders") return "workorders";
    const woMatch = clean.match(/^\/workorders\/(\d+)$/);
    if (woMatch) return `wo_${woMatch[1]}`;
    if (clean === "/customers") return "customers";
    if (clean === "/invoice") return "invoices";
    if (clean === "/companysettings") return "company_settings";
    if (clean === "/categories") return "categories";
    if (clean === "/product") return "products";
    if (clean === "/auth/users") return "users";
    return null;
}

function readOfflineCache(key: string): any | null {
    try {
        const raw = localStorage.getItem(OFFLINE_CACHE_PREFIX + key);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

function writeOfflineCache(key: string, value: any): void {
    try {
        localStorage.setItem(OFFLINE_CACHE_PREFIX + key, JSON.stringify(value));
    } catch {
        // Quota full or private mode — ignore
    }
}

function applyOptimisticOfflineUpdate(method: string, rawUrl: string, body: any): any {
    const clean = (rawUrl || "").replace(/^https?:\/\/[^/]+\/api/i, "").split("?")[0];
    const lower = clean.toLowerCase();

    const updateJobList = (cacheKey: string, updater: (list: any[]) => any[]) => {
        const existing = readOfflineCache(cacheKey);
        if (Array.isArray(existing)) {
            writeOfflineCache(cacheKey, updater(existing));
        }
    };

    const woComplete = lower.match(/^\/workorders\/(\d+)\/complete$/);
    if (woComplete && method === "post") {
        const id = Number(woComplete[1]);
        const patch = (w: any) => w.id === id ? { ...w, status: "Completed", technicianNotes: body?.notes || w.technicianNotes } : w;
        updateJobList("workorders", list => list.map(patch));
        updateJobList("my_jobs", list => list.map(patch));
        const single = readOfflineCache(`wo_${id}`);
        if (single) writeOfflineCache(`wo_${id}`, patch(single));
        return { message: "Saved offline in Truck Cache — queued for auto-sync", offlineQueued: true };
    }

    const woUpdate = lower.match(/^\/workorders\/(\d+)$/);
    if (woUpdate && method === "put") {
        const id = Number(woUpdate[1]);
        const patch = (w: any) => w.id === id ? { ...w, ...body, id } : w;
        updateJobList("workorders", list => list.map(patch));
        updateJobList("my_jobs", list => list.map(patch));
        const single = readOfflineCache(`wo_${id}`);
        if (single) writeOfflineCache(`wo_${id}`, patch(single));
        return { ...(single || {}), ...body, id, offlineQueued: true };
    }

    if (lower === "/workorders" && method === "post") {
        const tempId = 9000 + Math.floor(Math.random() * 900);
        const custs = readOfflineCache("customers") || [];
        const cust = Array.isArray(custs) ? custs.find((c: any) => c.id === Number(body?.customerId)) : null;
        const created = {
            id: tempId,
            description: body?.description || "Offline Service Stop",
            status: body?.technicianId ? "Assigned" : "Created",
            scheduledDate: body?.scheduledDate || new Date().toISOString(),
            customerId: body?.customerId || cust?.id || 1,
            customerName: cust?.name || "Offline Customer",
            customerPhone: cust?.phone || "",
            customerAddress: cust?.address || "",
            technicianId: body?.technicianId || null,
            technicianNotes: body?.technicianNotes || "",
            offlineQueued: true,
        };
        updateJobList("workorders", list => [created, ...list]);
        updateJobList("my_jobs", list => [created, ...list]);
        writeOfflineCache(`wo_${tempId}`, created);
        return created;
    }

    if (lower.startsWith("/timetracking")) {
        return { message: "GPS Check-In recorded offline", checkedInAt: new Date().toISOString(), offlineQueued: true };
    }

    if (lower.includes("/checklist")) {
        return { message: "Checklist saved offline", offlineQueued: true };
    }

    if (lower.startsWith("/invoice") && method === "post") {
        const tempInvId = 8000 + Math.floor(Math.random() * 900);
        const invoiceNumber = `INV-2026-OFF-${tempInvId}`;
        const custs = readOfflineCache("customers") || [];
        const cust = Array.isArray(custs) ? custs.find((c: any) => c.id === Number(body?.customerId)) : null;
        const invList = readOfflineCache("invoices");
        if (Array.isArray(invList)) {
            writeOfflineCache("invoices", [{
                id: tempInvId,
                invoiceNumber,
                customerId: body?.customerId || 1,
                customerName: cust?.name || "Offline Customer",
                issueDate: new Date().toISOString(),
                dueDate: new Date(Date.now() + 14 * 86400000).toISOString(),
                status: 1,
                subTotal: Number(body?.subTotal || body?.totalAmount || 0),
                taxAmount: Number(body?.taxAmount || 0),
                totalAmount: Number(body?.totalAmount || 0),
                amountPaid: 0,
                items: Array.isArray(body?.items) ? body.items : [],
                offlineQueued: true,
            }, ...invList]);
        }
        return { invoiceId: tempInvId, invoiceNumber, offlineQueued: true };
    }

    return { success: true, offlineQueued: true, message: "Saved locally while offline" };
}

async function handleOfflineRequest(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
    const method = (config.method || "get").toLowerCase();
    const rawUrl = config.url || "";
    const ok = (data: any): AxiosResponse => ({
        data,
        status: 200,
        statusText: "OK (Offline Cache)",
        headers: { "x-fzp-offline": "1" },
        config,
    });

    if (method === "get") {
        const key = normalizeCacheKey(rawUrl);
        if (key) {
            const cached = readOfflineCache(key);
            if (cached !== null) return ok(cached);
        }
        if (key?.startsWith("wo_")) {
            const id = Number(key.slice(3));
            const list = readOfflineCache("my_jobs") || readOfflineCache("workorders");
            if (Array.isArray(list)) {
                const match = list.find((w: any) => Number(w.id) === id);
                if (match) return ok(match);
            }
        }
        if (isGuestSandboxActive()) {
            return handleGuestApiRequest(config);
        }
        return ok(rawUrl.toLowerCase().includes("companysettings") ? { companyName: "FieldZenPro", uiMode: "simple" } : []);
    }

    const parsedBody = typeof config.data === "string"
        ? (() => { try { return JSON.parse(config.data); } catch { return {}; } })()
        : (config.data || {});

    const optimisticResult = applyOptimisticOfflineUpdate(method, rawUrl, parsedBody);

    await addToSyncQueue({
        id: (typeof crypto !== "undefined" && crypto.randomUUID)
            ? crypto.randomUUID()
            : `offline-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        entityType: "HttpMutation",
        operation: method === "delete" ? "Delete" : method === "put" || method === "patch" ? "Update" : "Create",
        serverId: null,
        mobileUpdatedAt: new Date().toISOString(),
        payload: {
            __offlineHttp: true,
            method,
            url: rawUrl,
            data: parsedBody,
            isGuest: isGuestSandboxActive(),
        },
    });

    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("fzp-sync-queue-changed"));
    }

    return ok(optimisticResult);
}

export const apiClient = axios.create({
    baseURL: import.meta.env.PROD ? "/api" : (import.meta.env.VITE_API_URL || "http://localhost:5279/api"),
    headers: {
        "Content-Type": "application/json",
    },
    adapter: async (config) => {
        const url = (config.url || "").toLowerCase();
        const isRealAuthOrLeadCall =
            url.includes("/auth/login") ||
            url.includes("/auth/register") ||
            url.includes("/auth/instant-send-otp") ||
            url.includes("/auth/instant-verify-claim") ||
            url.includes("/auth/forgot-password") ||
            url.includes("/auth/reset-password") ||
            url.includes("/leads/") ||
            url.includes("/analytics/") ||
            url.includes("/health");

        const isReplay = Boolean((config.headers as any)?.["x-fzp-sync-replay"]);
        const isGuestPublicTokenCall =
            /\/quotation\/public\/guest-est-/i.test(url) ||
            /\/payment\/public\/guest-pay-/i.test(url);

        if (!isRealAuthOrLeadCall && !isReplay && !isGuestPublicTokenCall && isEffectiveOfflineMode()) {
            return handleOfflineRequest(config);
        }

        if ((isGuestSandboxActive() && !isRealAuthOrLeadCall) || isGuestPublicTokenCall) {
            const guestRes = await handleGuestApiRequest(config);
            if ((config.method || "get").toLowerCase() === "get" && !isGuestPublicTokenCall) {
                const key = normalizeCacheKey(config.url || "");
                if (key) writeOfflineCache(key, guestRes.data);
            }
            return guestRes;
        }

        const fn = axios.getAdapter(defaultAdapter);
        const realRes = await fn(config);
        if ((config.method || "get").toLowerCase() === "get") {
            const key = normalizeCacheKey(config.url || "");
            if (key) writeOfflineCache(key, realRes.data);
        }
        return realRes;
    },
});

apiClient.interceptors.request.use(
    (config) => {
        const token = getTabToken();
        if (token && config.headers && !isGuestSandboxActive()) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
    },
    (error) => Promise.reject(error)
);

apiClient.interceptors.response.use(
    (response) => response,
    async (error) => {
        if (isGuestSandboxActive() || isEffectiveOfflineMode()) {
            return Promise.reject(error);
        }

        const originalRequest = error.config;
        const reqUrl = String(originalRequest?.url || "").toLowerCase();
        if (!originalRequest || reqUrl.includes("/auth/")) {
            return Promise.reject(error);
        }

        if (error.response?.status === 401) {
            // Ignore non-critical background probes (e.g. SuperAdmin with TenantId=0 hitting legacy subscription/notification endpoints)
            const isBackgroundProbe =
                reqUrl.includes("/subscription/trial-status") ||
                reqUrl.includes("/subscription/refresh-features") ||
                reqUrl.includes("/notifications");
            const sentAuth = String(originalRequest.headers?.Authorization || originalRequest.headers?.authorization || "");
            const activeToken = getTabToken();
            const matchesCurrentToken = Boolean(activeToken && sentAuth === `Bearer ${activeToken}`);

            if (!isBackgroundProbe && matchesCurrentToken) {
                clearTabSession(false);
                if (window.location.pathname !== "/login" && window.location.pathname !== "/try") {
                    window.location.href = "/login";
                }
            }
        }
        return Promise.reject(error);
    }
);
