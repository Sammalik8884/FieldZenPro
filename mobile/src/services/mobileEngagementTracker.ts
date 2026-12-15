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

let sessionId: string | null = null;
let ctx = { active: false, pagePath: "/mobile/truck", companyHint: "" };
let pending: Record<string, PendingEvent> = {};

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

export function setMobileTrackerContext(opts: { active: boolean; pagePath: string; companyHint?: string }) {
  ctx = { active: opts.active, pagePath: opts.pagePath, companyHint: opts.companyHint || ctx.companyHint };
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

/** Record one tap (and optional extra seconds) on a named feature. Only counts while in the instant trial. */
export function trackMobileFeature(featureKey: string, featureLabel: string, extraSeconds = 0) {
  if (!ctx.active) return;
  bump(featureKey, featureLabel, 1, extraSeconds);
}

export async function flushMobileEngagement(): Promise<void> {
  const events = Object.values(pending);
  if (events.length === 0) return;
  pending = {};
  try {
    const sid = await getSessionId();
    await fetch(TRACK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: sid,
        pagePath: ctx.pagePath,
        companyHint: ctx.companyHint || undefined,
        events: events.slice(0, 40),
      }),
    });
  } catch {
    // Telemetry must never interrupt field work.
  }
}

/** Starts a 1-second active-time heartbeat. Returns a cleanup function. */
export function startMobileEngagementHeartbeat(getTabKey: () => string): () => void {
  let ticks = 0;
  const timer = setInterval(() => {
    if (!ctx.active || AppState.currentState !== "active") return;
    const tab = getTabKey();
    bump(`mobile_screen_${tab}`, `Mobile screen: ${tab} (time on screen)`, 0, 1);
    ticks += 1;
    if (ticks % 15 === 0) void flushMobileEngagement();
  }, 1000);

  const sub = AppState.addEventListener("change", (state) => {
    if (state !== "active") void flushMobileEngagement();
  });

  return () => {
    clearInterval(timer);
    sub.remove();
    void flushMobileEngagement();
  };
}
