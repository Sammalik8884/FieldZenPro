import { isGuestSandboxActive } from "./guestSandboxStore";

/**
 * Lightweight anonymous engagement tracker for the Instant Trial (/try).
 * Counts clicks per feature and active seconds per screen, flushes to /api/analytics/track.
 * Never blocks the UI and silently ignores failures.
 */
const SOURCE = "instant_trial";
const SID_KEY = "fzp_anon_sid";

interface Bucket { clicks: number; seconds: number; label: string }

const buckets: Record<string, Bucket> = {};
let started = false;
let lastInteraction = Date.now();

function sessionId(): string {
    try {
        let sid = localStorage.getItem(SID_KEY);
        if (!sid) {
            sid = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/-/g, "");
            localStorage.setItem(SID_KEY, sid);
        }
        return sid;
    } catch {
        return "anon" + Date.now();
    }
}

function companyHint(): string {
    try {
        const m = localStorage.getItem("fzp_magic_profile");
        if (m) return JSON.parse(m).company || "";
    } catch { /* ignore */ }
    return "";
}

function apiBase(): string {
    return import.meta.env.PROD ? "/api" : (import.meta.env.VITE_API_URL || "http://localhost:5269/api");
}

function bump(key: string, label: string, clicks: number, seconds: number) {
    const b = buckets[key] || (buckets[key] = { clicks: 0, seconds: 0, label });
    b.clicks += clicks;
    b.seconds += seconds;
}

export function trackFeature(key: string, label: string) {
    if (!isGuestSandboxActive()) return;
    bump(key, label, 1, 0);
}

function routeFeature(path: string): { key: string; label: string } {
    if (path.startsWith("/dashboard")) return { key: "trial_1screen_cockpit", label: "1-Screen Cockpit (time on screen)" };
    if (path.startsWith("/work-orders")) return { key: "trial_dispatch_board", label: "Weekly Dispatch Board (time on screen)" };
    if (path.startsWith("/my-jobs") || path.startsWith("/job/")) return { key: "trial_truck_simple_view", label: "Truck Simple View (time on screen)" };
    if (path.startsWith("/invoices")) return { key: "trial_invoices_weekly_zip", label: "Invoices (time on screen)" };
    if (path.startsWith("/weekly-report")) return { key: "trial_weekly_accounting_csv", label: "Weekly Accounting CSV (time on screen)" };
    if (path.startsWith("/customers")) return { key: "trial_customers", label: "Customers (time on screen)" };
    if (path.startsWith("/chase-list")) return { key: "trial_chase_list", label: "Chase List (time on screen)" };
    return { key: "trial_other_screens", label: "Other screens (time on screen)" };
}

function clickFeature(text: string): { key: string; label: string } | null {
    const t = text.toLowerCase().replace(/\s+/g, " ").trim();
    if (!t || t.length > 80) return null;
    const rules: [RegExp, string, string][] = [
        [/build week/, "trial_build_week", "Build Week (auto-route)"],
        [/export route|route-this-week/, "trial_export_route", "Export Route CSV"],
        [/muse/, "trial_muse_ai", "Muse AI"],
        [/save workspace|save project/, "trial_save_email_open", "Save Workspace (button)"],
        [/weekly|download csv|quickbooks/, "trial_weekly_accounting_csv", "Weekly invoices / accounting CSV"],
        [/schedule board|dispatch board/, "trial_dispatch_board", "Dispatch Board"],
        [/truck simple/, "trial_truck_simple_view", "Truck Simple View"],
        [/invoice/, "trial_create_invoice", "Create Invoice"],
        [/new job/, "trial_new_job", "New Job"],
    ];
    for (const [re, key, label] of rules) if (re.test(t)) return { key, label };
    return null;
}

async function flush(useBeacon = false) {
    const keys = Object.keys(buckets);
    if (keys.length === 0) return;
    const events = keys
        .map((k) => ({ source: SOURCE, featureKey: k, featureLabel: buckets[k].label, clicks: buckets[k].clicks, seconds: buckets[k].seconds }))
        .filter((e) => e.clicks > 0 || e.seconds > 0);
    keys.forEach((k) => delete buckets[k]);
    if (events.length === 0) return;
    const payload = JSON.stringify({ sessionId: sessionId(), pagePath: window.location.pathname, companyHint: companyHint(), events });
    const url = `${apiBase()}/analytics/track`;
    try {
        if (useBeacon && navigator.sendBeacon) {
            navigator.sendBeacon(url, new Blob([payload], { type: "application/json" }));
        } else {
            await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true });
        }
    } catch { /* ignore */ }
}

export function flushEngagementNow() {
    return flush();
}

export function startEngagementTracker() {
    if (started || typeof window === "undefined") return;
    started = true;

    const touch = () => { lastInteraction = Date.now(); };
    ["mousemove", "keydown", "scroll", "touchstart"].forEach((ev) => window.addEventListener(ev, touch, { passive: true }));

    document.addEventListener("click", (e) => {
        touch();
        if (!isGuestSandboxActive()) return;
        const el = (e.target as HTMLElement | null)?.closest?.("button, a, [role='button']") as HTMLElement | null;
        if (!el) return;
        const hit = clickFeature(el.getAttribute("data-track") || el.textContent || el.getAttribute("title") || "");
        if (hit) bump(hit.key, hit.label, 1, 0);
        else bump("trial_other_clicks", "Other clicks", 1, 0);
    }, true);

    // Active time: +5s on the current screen while visible and recently interacted
    window.setInterval(() => {
        if (!isGuestSandboxActive()) return;
        if (document.visibilityState !== "visible") return;
        if (Date.now() - lastInteraction > 60000) return;
        const f = routeFeature(window.location.pathname);
        bump(f.key, f.label, 0, 5);
    }, 5000);

    window.setInterval(() => { void flush(); }, 10000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") void flush(true); });
    window.addEventListener("pagehide", () => { void flush(true); });
}
