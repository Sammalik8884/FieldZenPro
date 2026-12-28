import { isGuestSandboxActive, getGuestSandboxState, type MagicLinkProfile } from "./guestSandboxStore";

/**
 * Real-time Instant Trial (/try) engagement, attribution & tab-close drop-off tracker.
 * Captures Cold Email Magic Links, Paid Ads (UTM/gclid/fbclid), Organic Search/Blog, and Direct
 * trial sessions — with or without company name/email — and records the exact screen & action
 * where a visitor left off if they close the tab without saving their workspace.
 */
const SOURCE = "instant_trial";
const SID_KEY = "fzp_anon_sid";
const ATTR_KEY = "fzp_trial_attribution_v1";
const JOURNEY_KEY = "fzp_trial_journey_v1";
const DRAFT_EMAIL_KEY = "fzp_trial_draft_email";
const STATUS_KEY = "fzp_trial_ws_status";

interface Bucket { clicks: number; seconds: number; label: string }
interface AttributionSnap {
    channel: "cold_email" | "paid_ads" | "organic" | "direct";
    detail: string;
}

const buckets: Record<string, Bucket> = {};
let started = false;
let lastInteraction = Date.now();
let lastObservedPath = "";
let saveModalVisible = false;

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

function apiBase(): string {
    return import.meta.env.PROD ? "/api" : (import.meta.env.VITE_API_URL || "http://localhost:5269/api");
}

export function humanScreenName(path: string): string {
    const clean = (path || "/dashboard").split("?")[0];
    if (clean.startsWith("/dashboard")) return "1-Screen Cockpit (/dashboard)";
    if (clean.startsWith("/work-orders")) return "Weekly Dispatch Board (/work-orders)";
    if (clean.startsWith("/my-jobs") || clean.startsWith("/job/")) return "50+ Truck Simple View (/my-jobs)";
    if (clean.startsWith("/quotations/new")) return "Create Good/Better/Best Quote (/quotations/new)";
    if (clean.startsWith("/quotations")) return "Estimates & Quotes (/quotations)";
    if (clean.startsWith("/invoices")) return "Invoices & QuickBooks Sync (/invoices)";
    if (clean.startsWith("/messages")) return "2-Way Customer SMS (/messages)";
    if (clean.startsWith("/customers")) return "Customers Directory (/customers)";
    if (clean.startsWith("/products")) return "Products & Pricebook (/products)";
    if (clean.startsWith("/categories")) return "Categories (/categories)";
    if (clean.startsWith("/import")) return "1-Click CSV Import (/import)";
    if (clean.startsWith("/chase-list")) return "Unpaid Chase List (/chase-list)";
    if (clean.startsWith("/weekly-report")) return "Weekly Accounting CSV (/weekly-report)";
    if (clean.startsWith("/company-setup")) return "Company Setup (/company-setup)";
    if (clean.startsWith("/users")) return "Users & Roles (/users)";
    if (clean.startsWith("/sync")) return "Offline Sync Queue (/sync)";
    if (clean.startsWith("/try")) return "Instant Trial Launcher (/try)";
    return `Workspace Screen (${clean})`;
}

function getJourney(): string[] {
    try {
        const raw = sessionStorage.getItem(JOURNEY_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function pushJourneyStep(step: string) {
    if (!step) return;
    try {
        const list = getJourney();
        if (list.length === 0 || list[list.length - 1] !== step) {
            list.push(step);
            const trimmed = list.length > 18 ? [list[0], ...list.slice(list.length - 17)] : list;
            sessionStorage.setItem(JOURNEY_KEY, JSON.stringify(trimmed));
        }
    } catch {
        /* ignore */
    }
}

function extractRefHost(ref: string): string {
    if (!ref) return "";
    try {
        const u = new URL(ref);
        if (typeof window !== "undefined" && u.hostname === window.location.hostname) return "";
        return u.hostname.replace(/^www\./, "");
    } catch {
        return "";
    }
}

function detectAttribution(search: string, magic?: MagicLinkProfile | null): AttributionSnap {
    const p = new URLSearchParams(search || "");
    let firstTouch: any = {};
    let lastMktPage = "";
    try {
        firstTouch = JSON.parse(localStorage.getItem("fzp_first_touch") || "{}") || {};
        lastMktPage = sessionStorage.getItem("fzp_last_mkt_page") || "";
    } catch {
        /* ignore */
    }

    const utmSource = (p.get("utm_source") || firstTouch.utmSource || "").toLowerCase().trim();
    const utmMedium = (p.get("utm_medium") || firstTouch.utmMedium || "").toLowerCase().trim();
    const utmCampaign = (p.get("utm_campaign") || firstTouch.utmCampaign || "").trim();
    const gclid = p.get("gclid") || firstTouch.gclid || "";
    const fbclid = p.get("fbclid") || firstTouch.fbclid || "";
    const msclkid = p.get("msclkid") || firstTouch.msclkid || "";
    let storedMagic: MagicLinkProfile | null = null;
    try {
        const sm = localStorage.getItem("fzp_magic_profile");
        if (sm) storedMagic = JSON.parse(sm);
    } catch { /* ignore */ }
    const effMagic = magic || storedMagic;
    const hasMagic = Boolean(p.get("m") || p.get("company") || p.get("email") || effMagic?.company || effMagic?.email);

    // 1) Cold Email / Magic Link outreach
    if (
        hasMagic ||
        /email|cold|outreach|magic/.test(utmMedium) ||
        /cold|email|instantly|smartlead|apollo|lemlist|outreach|mail/.test(utmSource)
    ) {
        const tradeTag = effMagic?.trade || p.get("trade") || "";
        const parts = [
            p.get("m") ? "Cold Email Magic Link" : "Cold Email Link",
            utmCampaign ? `camp: ${utmCampaign}` : "",
            tradeTag ? `niche: ${tradeTag}` : "",
        ].filter(Boolean);
        return { channel: "cold_email", detail: parts.join(" · ") };
    }

    // 2) Paid Ads (Google Ads, Meta/Facebook Ads, Bing Ads, LinkedIn Ads, CPC/PPC)
    if (
        gclid ||
        fbclid ||
        msclkid ||
        /^(cpc|ppc|paid|ads|paid_social|display|retargeting)$/.test(utmMedium) ||
        /google_ads|adwords|facebook_ads|meta_ads|fb_ads|bing_ads|linkedin_ads/.test(utmSource)
    ) {
        const network =
            utmSource ||
            (gclid ? "Google Ads" : fbclid ? "Meta / FB Ads" : msclkid ? "Microsoft Ads" : "Paid Ads");
        const parts = [network, utmCampaign ? `camp: ${utmCampaign}` : ""].filter(Boolean);
        return { channel: "paid_ads", detail: parts.join(" · ") };
    }

    // 3) Organic Search / AI Search / SEO Blog Articles
    const docRefHost = typeof document !== "undefined" ? extractRefHost(document.referrer) : "";
    const refHost = docRefHost || extractRefHost(firstTouch.referrer || "");
    const mktSlug = lastMktPage || firstTouch.entryPath || "";
    const fromSeoContent = Boolean(mktSlug && mktSlug !== "/" && !mktSlug.startsWith("/try") && !mktSlug.startsWith("/login"));

    if (refHost || fromSeoContent || utmMedium === "organic") {
        const parts = [
            refHost ? `Ref: ${refHost}` : "Organic SEO",
            fromSeoContent ? `via ${mktSlug}` : mktSlug === "/" ? "via Landing Page" : "",
        ].filter(Boolean);
        return { channel: "organic", detail: parts.join(" · ") };
    }

    // 4) Direct / Landing Page
    return {
        channel: mktSlug === "/" ? "organic" : "direct",
        detail: mktSlug === "/" ? "Landing Page → /try" : "Direct /try",
    };
}

function getStoredAttribution(): AttributionSnap {
    try {
        const raw = sessionStorage.getItem(ATTR_KEY);
        if (raw) return JSON.parse(raw);
    } catch {
        /* ignore */
    }
    const fallback = detectAttribution(typeof window !== "undefined" ? window.location.search : "", null);
    try {
        sessionStorage.setItem(ATTR_KEY, JSON.stringify(fallback));
    } catch {
        /* ignore */
    }
    return fallback;
}

function readVisitorIdentity() {
    let companyName = "";
    let companyEmail = "";
    let contactPerson = "";
    let phone = "";
    let locationHint = "";
    let tradePreset = "";
    let unsavedEdits = 0;

    try {
        const rawMagic = localStorage.getItem("fzp_magic_profile");
        if (rawMagic) {
            const mp = JSON.parse(rawMagic) as MagicLinkProfile;
            companyName = (mp.company || "").trim();
            companyEmail = (mp.email || "").trim();
            contactPerson = (mp.contact || "").trim();
            phone = (mp.phone || "").trim();
            locationHint = [mp.city, mp.state].filter(Boolean).join(", ");
            tradePreset = (mp.trade || "").trim();
        }
    } catch {
        /* ignore */
    }

    try {
        const st = getGuestSandboxState();
        const cs = st?.companySettings || {};
        unsavedEdits = Number(st?.unsavedChanges || 0);
        if (!companyName && cs.companyName && cs.companyName !== "Your Field Service Workspace") {
            companyName = String(cs.companyName).trim();
        }
        if (!companyEmail && cs.companyEmail && !String(cs.companyEmail).includes("northstarfield.example")) {
            companyEmail = String(cs.companyEmail).trim();
        }
        if (!phone && cs.phone && cs.phone !== "(512) 555-0140") {
            phone = String(cs.phone).trim();
        }
        if (!locationHint && (cs.city || cs.state)) {
            const loc = [cs.city, cs.state].filter(Boolean).join(", ");
            if (loc && loc !== "Austin, TX") locationHint = loc;
        }
        if (!tradePreset && cs.tradePreset) {
            tradePreset = String(cs.tradePreset).trim();
        }
    } catch {
        /* ignore */
    }

    try {
        const draftEmail = (sessionStorage.getItem(DRAFT_EMAIL_KEY) || "").trim();
        if (draftEmail) companyEmail = draftEmail;
    } catch {
        /* ignore */
    }

    return { companyName, companyEmail, contactPerson, phone, locationHint, tradePreset, unsavedEdits };
}

function currentWorkspaceStatus(): string {
    try {
        return sessionStorage.getItem(STATUS_KEY) || "active";
    } catch {
        return "active";
    }
}

function bump(key: string, label: string, clicks: number, seconds: number) {
    const b = buckets[key] || (buckets[key] = { clicks: 0, seconds: 0, label });
    b.clicks += clicks;
    b.seconds += seconds;
}

export function trackFeature(key: string, label: string) {
    if (!isGuestSandboxActive()) return;
    bump(key, label, 1, 0);
    pushJourneyStep(`Action: ${label}`);
}

/** Called immediately inside TryInstantPage BEFORE navigate(..., { replace: true }) clears URL params. */
export function recordTrialEntry(search: string, magic?: MagicLinkProfile | null) {
    try {
        const attr = detectAttribution(search, magic);
        sessionStorage.setItem(ATTR_KEY, JSON.stringify(attr));
        const currentStat = sessionStorage.getItem(STATUS_KEY);
        if (currentStat !== "saved") {
            sessionStorage.setItem(STATUS_KEY, "active");
        }
        sessionStorage.setItem(JOURNEY_KEY, JSON.stringify([`Opened /try (${attr.detail})`]));
        bump("trial_opened", "Opened Instant Trial (/try)", 1, 0);
        setTimeout(() => { void flush(false, false, true); }, 120);
    } catch {
        /* ignore */
    }
}

/** Called when visitor opens Save modal, types an email, or requests the 6-digit OTP code. */
export function recordSaveModalEmailDraft(email: string, otpRequested: boolean) {
    try {
        saveModalVisible = true;
        const clean = (email || "").trim();
        if (clean && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
            sessionStorage.setItem(DRAFT_EMAIL_KEY, clean);
        }
        if (otpRequested) {
            if (sessionStorage.getItem(STATUS_KEY) !== "saved") {
                sessionStorage.setItem(STATUS_KEY, "otp_requested_unsaved");
            }
            pushJourneyStep(`Requested 6-Digit OTP (${clean || "email"})`);
            bump("trial_otp_sent", "Requested 6-digit verification code", 1, 0);
        } else if (clean) {
            pushJourneyStep(`Typed Email in Save Modal (${clean})`);
        }
        void flush(false, false, true);
    } catch {
        /* ignore */
    }
}

export function setSaveModalTrackingState(isOpen: boolean) {
    saveModalVisible = isOpen;
    if (isOpen) {
        pushJourneyStep("Save Workspace Modal");
        void flush(false, false, true);
    }
}

/** Called when visitor completes 6-digit OTP verification and permanently saves their workspace. */
export function markTrialWorkspaceSaved(email: string) {
    try {
        saveModalVisible = false;
        const clean = (email || "").trim();
        if (clean) sessionStorage.setItem(DRAFT_EMAIL_KEY, clean);
        sessionStorage.setItem(STATUS_KEY, "saved");
        pushJourneyStep("Verified OTP & Saved Workspace");
        bump("trial_save_email_verified", "Verified email & saved workspace", 1, 0);
        void flush(false, false, true);
    } catch {
        /* ignore */
    }
}

function routeFeature(path: string): { key: string; label: string } {
    if (path.startsWith("/dashboard")) return { key: "trial_1screen_cockpit", label: "1-Screen Cockpit (time on screen)" };
    if (path.startsWith("/work-orders")) return { key: "trial_dispatch_board", label: "Weekly Dispatch Board (time on screen)" };
    if (path.startsWith("/my-jobs") || path.startsWith("/job/")) return { key: "trial_truck_simple_view", label: "Truck Simple View (time on screen)" };
    if (path.startsWith("/quotations")) return { key: "trial_quotes_estimates", label: "Estimates & Quotes (time on screen)" };
    if (path.startsWith("/messages")) return { key: "trial_2way_sms", label: "2-Way Customer SMS (time on screen)" };
    if (path.startsWith("/invoices")) return { key: "trial_invoices_weekly_zip", label: "Invoices (time on screen)" };
    if (path.startsWith("/weekly-report")) return { key: "trial_weekly_accounting_csv", label: "Weekly Accounting CSV (time on screen)" };
    if (path.startsWith("/customers")) return { key: "trial_customers", label: "Customers (time on screen)" };
    if (path.startsWith("/products")) return { key: "trial_products", label: "Products & Pricebook (time on screen)" };
    if (path.startsWith("/import")) return { key: "trial_csv_import", label: "CSV Import (time on screen)" };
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
        [/good.*better.*best|3-option|new estimate|create estimate|create quote/, "trial_gbb_quote", "Good/Better/Best Quote"],
        [/send sms|test reply|simulate customer/, "trial_2way_sms_send", "Sent / Simulated 2-Way SMS"],
        [/sample csv|import/, "trial_csv_import_click", "Sample CSV / Import"],
        [/offline/, "trial_offline_toggle", "Tested Offline Mode"],
        [/weekly|download csv|quickbooks/, "trial_weekly_accounting_csv", "QuickBooks Sync / Accounting CSV"],
        [/schedule board|dispatch board/, "trial_dispatch_board", "Dispatch Board"],
        [/truck simple/, "trial_truck_simple_view", "Truck Simple View"],
        [/invoice/, "trial_create_invoice", "Create Invoice"],
        [/new job/, "trial_new_job", "New Job"],
    ];
    for (const [re, key, label] of rules) if (re.test(t)) return { key, label };
    return null;
}

async function flush(useBeacon = false, isTabClosing = false, forceHeartbeat = false) {
    if (typeof window === "undefined") return;
    const status = currentWorkspaceStatus();
    if (!isGuestSandboxActive() && status !== "saved") return;

    const keys = Object.keys(buckets);
    const events = keys
        .map((k) => ({ source: SOURCE, featureKey: k, featureLabel: buckets[k].label, clicks: buckets[k].clicks, seconds: buckets[k].seconds }))
        .filter((e) => e.clicks > 0 || e.seconds > 0);
    keys.forEach((k) => delete buckets[k]);

    if (events.length === 0 && !isTabClosing && !forceHeartbeat) return;

    const path = window.location.pathname || "/dashboard";
    const baseScreen = humanScreenName(path);
    const exitScreen = saveModalVisible ? `${baseScreen} · Save Modal Open` : baseScreen;
    if (isTabClosing && status !== "saved") {
        pushJourneyStep(`Closed Tab on ${baseScreen}`);
    }

    const id = readVisitorIdentity();
    const attr = getStoredAttribution();
    const effectiveWsStatus =
        status === "saved"
            ? "saved"
            : status === "otp_requested_unsaved"
            ? "otp_requested_unsaved"
            : isTabClosing
            ? "tab_closed_unsaved"
            : "active";

    const payload = JSON.stringify({
        sessionId: sessionId(),
        pagePath: path,
        companyHint: id.companyName,
        companyEmail: id.companyEmail,
        contactPerson: id.contactPerson,
        phone: id.phone,
        locationHint: id.locationHint,
        tradePreset: id.tradePreset,
        trafficChannel: attr.channel,
        trafficDetail: attr.detail,
        exitScreen,
        workspaceStatus: effectiveWsStatus,
        unsavedEdits: id.unsavedEdits,
        isTabClosing: isTabClosing && status !== "saved",
        journeySteps: getJourney(),
        events,
    });

    const url = `${apiBase()}/analytics/track`;
    try {
        if (useBeacon && navigator.sendBeacon) {
            const ok = navigator.sendBeacon(url, new Blob([payload], { type: "application/json" }));
            if (ok) return;
        }
        await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true });
    } catch {
        /* never block UI */
    }
}

export function flushEngagementNow() {
    return flush(false, false, true);
}

function observeRouteChange() {
    if (typeof window === "undefined" || !isGuestSandboxActive()) return;
    const p = window.location.pathname || "/dashboard";
    if (p !== lastObservedPath && !p.startsWith("/try")) {
        lastObservedPath = p;
        pushJourneyStep(humanScreenName(p));
        void flush(false, false, true);
    }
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
        if (hit) {
            bump(hit.key, hit.label, 1, 0);
            pushJourneyStep(`Clicked: ${hit.label}`);
        } else {
            bump("trial_other_clicks", "Other clicks", 1, 0);
        }
    }, true);

    // Watch SPA route changes so every screen visited in /try is immediately logged
    window.addEventListener("popstate", () => setTimeout(observeRouteChange, 30));
    window.setInterval(observeRouteChange, 1200);

    // Active time: +5s on the current screen while visible and recently interacted
    window.setInterval(() => {
        if (!isGuestSandboxActive()) return;
        if (document.visibilityState !== "visible") return;
        if (Date.now() - lastInteraction > 60000) return;
        observeRouteChange();
        const f = routeFeature(window.location.pathname);
        bump(f.key, f.label, 0, 5);
    }, 5000);

    window.setInterval(() => { void flush(false, false, false); }, 10000);

    // Tab close / hide / abandon detection
    document.addEventListener("visibilitychange", () => {
        if (!isGuestSandboxActive()) return;
        if (document.visibilityState === "hidden") {
            void flush(true, true, true);
        } else if (document.visibilityState === "visible") {
            // Visitor came back to the tab! Mark active again unless already saved/OTP
            const st = currentWorkspaceStatus();
            if (st !== "saved" && st !== "otp_requested_unsaved") {
                try { sessionStorage.setItem(STATUS_KEY, "active"); } catch { /* ignore */ }
            }
            void flush(false, false, true);
        }
    });
    window.addEventListener("pagehide", () => {
        if (isGuestSandboxActive()) void flush(true, true, true);
    });
    window.addEventListener("beforeunload", () => {
        if (isGuestSandboxActive()) void flush(true, true, true);
    });
}
