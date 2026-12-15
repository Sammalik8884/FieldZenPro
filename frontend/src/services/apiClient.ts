import axios from "axios";
import { isGuestSandboxActive, handleGuestApiRequest } from "./guestSandboxStore";

const defaultAdapter = axios.defaults.adapter;

export const apiClient = axios.create({
    baseURL: import.meta.env.PROD ? "/api" : (import.meta.env.VITE_API_URL || "http://localhost:5269/api"),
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

        if (isGuestSandboxActive() && !isRealAuthOrLeadCall) {
            return handleGuestApiRequest(config);
        }

        const fn = axios.getAdapter(defaultAdapter);
        return fn(config);
    },
});

apiClient.interceptors.request.use(
    (config) => {
        const token = localStorage.getItem("token");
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
        if (isGuestSandboxActive()) {
            return Promise.reject(error);
        }

        const originalRequest = error.config;
        if (!originalRequest || originalRequest.url?.includes("/Auth/")) {
            return Promise.reject(error);
        }

        if (error.response?.status === 401 && !originalRequest._retry) {
            originalRequest._retry = true;

            const savedCredsStr = localStorage.getItem("erp_creds");
            if (savedCredsStr) {
                try {
                    const creds = JSON.parse(atob(savedCredsStr));
                    const apiUrl = import.meta.env.PROD ? "/api" : (import.meta.env.VITE_API_URL || "http://localhost:5269/api");
                    const res = await axios.post(`${apiUrl}/Auth/login`, creds, { timeout: 5000 });

                    if (res.data?.token) {
                        localStorage.setItem("token", res.data.token);
                        originalRequest.headers.Authorization = `Bearer ${res.data.token}`;
                        return apiClient(originalRequest);
                    }
                } catch {
                    // Fall through to logout
                }
            }

            localStorage.removeItem("token");
            localStorage.removeItem("user");
            localStorage.removeItem("erp_creds");

            if (window.location.pathname !== "/login" && window.location.pathname !== "/try") {
                window.location.href = "/login";
            }
        }
        return Promise.reject(error);
    }
);
