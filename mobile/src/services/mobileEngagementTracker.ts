import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";

const TRACK_URL = "https://fieldzenpro.com/api/analytics/track";
const SID_KEY = "fzp_mobile_engage_sid";

interface PendingEvent {
  source: "instant_trial";
  featureKey: string;
  featureLabel: string;
  clicks: number;
  seconds: number;
}

export interface MobileTrackerContextInput {
  active: boolean;
  pagePath: string;
  companyHint?: string;
  companyEmail?: string;
  contactPerson?: string;
  phone?: string;
  locationHint?: string;
  tradePreset?: string;
  unsavedEdits?: number;
}

const MOBILE_SCREEN_LABELS: Record<string, string> = {
  "/mobile/truck": "Mobile 50+ Truck Simple View (/mobile/truck)",
  "/mobile/dispatch": "Mobile Dispatch Board (/mobile/dispatch)",
  "/mobile/quotes": "Mobile Quotes & 2-Way SMS (/mobile/quotes)",
  "/mobile/billing": "Mobile Billing & QuickBooks (/mobile/billing)",
  "/mobile/muse": "Mobile Muse AI Copilot (/mobile/muse)",
};

let sessionId: string | null = null;
let ctx: MobileTrackerContextInput = { active: false, pagePath: "/mobile/truck" };
let pending: Record<string, PendingEvent> = {};
let journeySteps: string[] = [];
let draftEmail = "";
let wsStatus: "active" | "otp_requested_unsaved" | "saved" = "active";
let saveModalOpen = false;
let lastObservedPath = "";

function humanMobileScreen(path: string): string {
  return MOBILE_SCREEN_LABELS[path] || `Mobile Workspace (${path})`;
}

function pushStep(step: string) {
  if (!step) return;
  if (journeySteps.length === 0 || journeySteps[journeySteps.length - 1] !== step) {
    journeySteps.push(step);
    if (journeySteps.length > 18) {
      journeySteps = [journeySteps[0], ...journeySteps.slice(journeySteps.length - 17)];
    }
  }
}

async function getSessionId(): Promise<string> {
  if (sessionId) return sessionId;
  try {
    const saved = await AsyncStorage.getItem(SID_KEY);
    if (saved) {
      sessionId = saved;
      return saved;
    }
  } catch {
    /* ignore */
  }
  const fresh = "m" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  sessionId = fresh;
  try {
    await AsyncStorage.setItem(SID_KEY, fresh);
  } catch {
    /* ignore */
  }
  return fresh;
}

export function setMobileTrackerContext(opts: MobileTrackerContextInput) {
  const wasInactive = !ctx.active && opts.active;
  ctx = {
    ...ctx,
    ...opts,
    companyHint: opts.companyHint ?? ctx.companyHint,
    companyEmail: opts.companyEmail || draftEmail || ctx.companyEmail,
  };
  if (wasInactive) {
    wsStatus = "active";
    const hasMagic = Boolean(ctx.companyHint || opts.companyEmail);
    journeySteps = [
      hasMagic
        ? `Opened Mobile App Magic Link (${ctx.companyHint || opts.companyEmail})`
        : "Opened FieldZenPro Mobile Instant Trial",
    ];
    lastObservedPath = "";
  }
  if (opts.active && opts.pagePath && opts.pagePath !== lastObservedPath) {
    lastObservedPath = opts.pagePath;
    pushStep(humanMobileScreen(opts.pagePath));
    void flushMobileEngagement(false, true);
  }
}

function bump(featureKey: string, featureLabel: string, clicks: number, seconds: number) {
  const existing = pending[featureKey];
  if (existing) {
    existing.clicks += clicks;
    existing.seconds += seconds;
    existing.featureLabel = featureLabel || existing.featureLabel;
  } else {
    pending[featureKey] = { source: "instant_trial", featureKey, featureLabel, clicks, seconds };
  }
}

/** Record one tap (and optional extra seconds) on a named feature while in the mobile instant trial. */
export function trackMobileFeature(featureKey: string, featureLabel: string, extraSeconds = 0) {
  if (!ctx.active) return;
  bump(featureKey, featureLabel, 1, extraSeconds);
  pushStep(`Tapped: ${featureLabel}`);
}

export function setMobileSaveModalOpenState(open: boolean) {
  saveModalOpen = open;
  if (open && ctx.active) {
    pushStep("Mobile Save Workspace Modal");
    void flushMobileEngagement(false, true);
  }
}

export function recordMobileSaveModalDraft(email: string, otpRequested: boolean) {
  const clean = (email || "").trim();
  if (clean && clean.includes("@")) {
    draftEmail = clean;
    ctx.companyEmail = clean;
  }
  if (otpRequested) {
    if (wsStatus !== "saved") wsStatus = "otp_requested_unsaved";
    pushStep(`Requested 6-Digit OTP (${clean || "email"})`);
    bump("trial_otp_sent", "Mobile requested 6-digit verification code", 1, 0);
  } else if (clean) {
    pushStep(`Typed Email in Mobile Save Modal (${clean})`);
  }
  void flushMobileEngagement(false, true);
}

export async function markMobileWorkspaceSaved(email: string): Promise<void> {
  const clean = (email || "").trim();
  if (clean) {
    draftEmail = clean;
    ctx.companyEmail = clean;
  }
  saveModalOpen = false;
  wsStatus = "saved";
  pushStep("Verified OTP & Saved Mobile Workspace");
  bump("mobile_save_email_verified", "Verified email & saved workspace", 1, 0);
  await flushMobileEngagement(false, true);
}

export async function flushMobileEngagement(isClosing = false, forceHeartbeat = false): Promise<void> {
  if (!ctx.active && wsStatus !== "saved") return;
  const events = Object.values(pending);
  pending = {};
  if (events.length === 0 && !isClosing && !forceHeartbeat) return;

  const baseScreen = humanMobileScreen(ctx.pagePath);
  const exitScreen = saveModalOpen ? `${baseScreen} · Save Modal Open` : baseScreen;
  if (isClosing && wsStatus !== "saved") {
    pushStep(`Backgrounded/Closed App on ${baseScreen}`);
  }

  const hasMagic = Boolean(
    (ctx.companyHint && ctx.companyHint !== "Your Field Service Workspace") ||
      (ctx.companyEmail && !draftEmail)
  );
  const trafficChannel = hasMagic ? "cold_email" : "direct";
  const trafficDetail = hasMagic
    ? `Mobile App · Magic Link${ctx.tradePreset ? ` (${ctx.tradePreset})` : ""}`
    : "FieldZenPro Mobile App · Instant Trial";

  const effectiveStatus =
    wsStatus === "saved"
      ? "saved"
      : wsStatus === "otp_requested_unsaved"
      ? "otp_requested_unsaved"
      : isClosing
      ? "tab_closed_unsaved"
      : "active";

  try {
    const sid = await getSessionId();
    await fetch(TRACK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: sid,
        pagePath: ctx.pagePath,
        companyHint:
          ctx.companyHint && ctx.companyHint !== "Your Field Service Workspace"
            ? ctx.companyHint
            : undefined,
        companyEmail: draftEmail || ctx.companyEmail || undefined,
        contactPerson: ctx.contactPerson || undefined,
        phone: ctx.phone || undefined,
        locationHint: ctx.locationHint || undefined,
        tradePreset: ctx.tradePreset || undefined,
        trafficChannel,
        trafficDetail,
        exitScreen,
        workspaceStatus: effectiveStatus,
        unsavedEdits: ctx.unsavedEdits || 0,
        isTabClosing: isClosing && wsStatus !== "saved",
        journeySteps,
        events: events.slice(0, 40),
      }),
    });
  } catch {
    // Telemetry must never interrupt field work.
  }
}

/** Starts a 1-second active-time heartbeat + background drop-off flush. */
export function startMobileEngagementHeartbeat(getTabKey: () => string): () => void {
  let ticks = 0;
  const timer = setInterval(() => {
    if (!ctx.active || AppState.currentState !== "active") return;
    const tab = getTabKey();
    bump(`mobile_screen_${tab}`, `Mobile screen: ${tab} (time on screen)`, 0, 1);
    ticks += 1;
    if (ticks % 15 === 0) void flushMobileEngagement(false, false);
  }, 1000);

  const sub = AppState.addEventListener("change", (state) => {
    if (!ctx.active) return;
    if (state !== "active") {
      void flushMobileEngagement(true, true);
    } else {
      void flushMobileEngagement(false, true);
    }
  });

  return () => {
    clearInterval(timer);
    sub.remove();
    void flushMobileEngagement(true, true);
  };
}
