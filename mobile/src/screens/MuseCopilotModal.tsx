import React, { useEffect, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from "react-native";
import { COLORS } from "../theme/colors";
import { useMobileApp } from "../context/MobileAppContext";
import { mobileApi } from "../api/mobileApi";
import { trackMobileFeature } from "../services/mobileEngagementTracker";

interface MobileMuseQuota {
  allowed?: boolean;
  blockCode?: string | null;
  blockMessage?: string | null;
  planTier?: string;
  isPaid?: boolean;
  monthlyLimit?: number;
  usedThisMonth?: number;
  remainingThisMonth?: number;
}

const OWNER_MOBILE_COMMANDS = [
  "Summarize today's open jobs, unpaid invoices & shop status",
  "Dispatch open & unassigned jobs to our first technician today",
  "Create a 3-tier Good/Better/Best estimate for $480 HVAC repair",
  "Issue a $295 service invoice for our latest customer",
  "Send a 2-way SMS ETA update to our next scheduled customer",
  "Run 2-way QuickBooks Online sync now",
];

const TECH_MOBILE_COMMANDS = [
  "Show my assigned stops for today",
  "Update my active job status to InProgress",
  "Look up capacitor and diagnostic rates in our pricebook",
];

function cleanMobileMuseReply(raw?: string): string {
  if (!raw) return "";
  let s = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  s = s.replace(
    /\*{2,3}([^*\n]+(?:\n(?!\s*(?:[*#•\-]|\d+[.)]|$))[^*\n]+)?)\*{2,3}/g,
    (_, inner: string) => inner.replace(/\s*\n\s*/g, " ").trim()
  );
  const out: string[] = [];
  for (const rawLine of s.split("\n")) {
    const t = rawLine.trim();
    if (!t) {
      if (out.length > 0 && out[out.length - 1] !== "") out.push("");
      continue;
    }
    if (/^([-*_]\s*){3,}$/.test(t)) continue;
    const line = t
      .replace(/^#{1,6}\s*/, "")
      .replace(/^[\*\-]\s+/, "\u2022 ")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\*{1,3}/g, "")
      .replace(/(^|\s)#{1,6}(?=\s|$)/g, " ")
      .replace(/\(\s*Connected\s*=\s*False\s*,\s*TwoWay\s*=\s*True\s*\)/gi, "(2-way sync enabled)")
      .replace(/ {2,}/g, " ")
      .trim();
    out.push(line);
  }
  return out.join("\n").trim();
}

export const MuseCopilotModal: React.FC = () => {
  const { isGuest, isTechOnly, jobs, technicians, refreshCloudData, setSaveOtpVisible } = useMobileApp();
  const [command, setCommand] = useState("");
  const [busy, setBusy] = useState(false);
  const [quota, setQuota] = useState<MobileMuseQuota | null>(null);
  const [logs, setLogs] = useState<{ role: "user" | "muse"; text: string }[]>([
    {
      role: "muse",
      text: isTechOnly
        ? "Muse Field Copilot ready. Ask about your assigned route stops, update job statuses, or check pricebook parts."
        : `Muse Full-Shop Copilot ready. Watching ${jobs.length} stops across ${technicians.length} technicians — command Dispatch, 3-Tier Quotes, Invoices, 2-Way SMS, Google Reviews, Pricebook & QuickBooks Sync.`,
    },
  ]);

  const loadQuota = async () => {
    if (isGuest) return;
    try {
      const st = await mobileApi.request<MobileMuseQuota>("/muse/status", "GET");
      setQuota(st);
    } catch {
      // ignore offline check
    }
  };

  useEffect(() => {
    loadQuota();
  }, [isGuest]);

  const runCommand = async (rawCmd?: string) => {
    if (isGuest || busy) return;
    const text = (rawCmd ?? command).trim();
    if (!text) return;
    setCommand("");
    setLogs((p) => [...p, { role: "user", text }]);
    trackMobileFeature("mobile_muse_command", "Ran a Muse AI command");
    setBusy(true);

    try {
      const res = await mobileApi.request<any>("/muse/command", "POST", { message: text, autoExecute: true });
      if (typeof res?.monthlyLimit === "number") {
        setQuota((prev) => ({
          ...(prev || {}),
          allowed: (res.remainingThisMonth ?? 1) > 0,
          planTier: res.planTier ?? prev?.planTier,
          isPaid: res.isPaid ?? prev?.isPaid,
          monthlyLimit: res.monthlyLimit,
          usedThisMonth: res.usedThisMonth,
          remainingThisMonth: res.remainingThisMonth,
        }));
      } else {
        loadQuota();
      }
      setLogs((p) => [
        ...p,
        {
          role: "muse",
          text: cleanMobileMuseReply(res.reply || res.response || "Executed shop command on live cloud board."),
        },
      ]);
      await refreshCloudData();
    } catch (err: any) {
      const msg =
        err?.message ||
        "Could not reach Muse AI or your trial/monthly Muse AI limit has been reached. Upgrade to a Paid Plan at fieldzenpro.com for higher monthly limits.";
      setLogs((p) => [...p, { role: "muse", text: msg }]);
      loadQuota();
    } finally {
      setBusy(false);
    }
  };

  if (isGuest) {
    return (
      <View style={styles.screen}>
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          <View style={styles.lockCard}>
            <View style={styles.lockPill}>
              <Text style={styles.lockPillTxt}>LOCKED IN INSTANT PREVIEW</Text>
            </View>
            <Text style={styles.lockTitle}>Run Your Whole Shop with Muse AI</Text>
            <Text style={styles.lockDesc}>
              Live Muse AI is disabled on the anonymous preview so guest sessions cannot consume AI quota. Save your free trial workspace to test Muse AI with a moderate trial cap, or upgrade to a Paid Plan ($49.99 – $249.99/mo).
            </Text>
            {[
              "Dispatch technicians & batch-route stops",
              "Create 3-Tier Good / Better / Best estimates",
              "Issue Card & ACH invoices and record payments",
              "Send 2-Way Customer SMS & 5-Star Google Review texts",
              "Manage Pricebook parts & run 2-Way QuickBooks Sync",
            ].map((feat) => (
              <Text key={feat} style={styles.lockFeat}>
                {"\u2713"} {feat}
              </Text>
            ))}
            <TouchableOpacity style={styles.claimBtn} onPress={() => setSaveOtpVisible(true)}>
              <Text style={styles.claimBtnTxt}>Save Free Trial Workspace to Test Muse AI {"\u2192"}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    );
  }

  const quotaExhausted =
    quota && (quota.allowed === false || (typeof quota.remainingThisMonth === "number" && quota.remainingThisMonth <= 0));

  return (
    <View style={styles.screen}>
      {quota && typeof quota.monthlyLimit === "number" && (
        <View style={[styles.quotaBar, quotaExhausted ? styles.quotaBarWarn : null]}>
          <Text style={styles.quotaBarTxt}>
            {quota.isPaid ? `${quota.planTier} Plan` : isTechOnly ? "Technician Cap" : "Trial Test Cap"}: {quota.remainingThisMonth ?? 0} / {quota.monthlyLimit} commands left this month
          </Text>
        </View>
      )}

      <ScrollView style={styles.chatArea} contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
        <View style={styles.chipsBox}>
          <Text style={styles.chipsTitle}>
            {isTechOnly ? "Technician Field Commands:" : "1-Tap Full-Shop Muse AI Commands:"}
          </Text>
          {(isTechOnly ? TECH_MOBILE_COMMANDS : OWNER_MOBILE_COMMANDS).map((c) => (
            <TouchableOpacity
              key={c}
              style={[styles.chip, (busy || quotaExhausted) && { opacity: 0.5 }]}
              disabled={busy || !!quotaExhausted}
              onPress={() => runCommand(c)}
            >
              <Text style={styles.chipTxt}>{"\u2192"} {c}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {logs.map((item, i) => (
          <View key={i} style={[styles.bubble, item.role === "user" ? styles.userBubble : styles.museBubble]}>
            <Text style={[styles.bubbleTxt, item.role === "user" && { color: "#FFFFFF" }]}>{item.text}</Text>
          </View>
        ))}

        {busy && (
          <View style={[styles.bubble, styles.museBubble, { flexDirection: "row", alignItems: "center", gap: 8 }]}>
            <ActivityIndicator size="small" color={COLORS.navy} />
            <Text style={styles.bubbleTxt}>Muse is executing on your live shop...</Text>
          </View>
        )}
      </ScrollView>

      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          value={command}
          editable={!busy && !quotaExhausted}
          onChangeText={setCommand}
          placeholder={
            quotaExhausted
              ? "Monthly Muse AI cap reached — upgrade plan at fieldzenpro.com"
              : isTechOnly
              ? "Ask about your route stops or pricebook..."
              : "Dispatch, quote, invoice, SMS, or sync QuickBooks..."
          }
          placeholderTextColor={COLORS.inkMuted}
          onSubmitEditing={() => runCommand()}
        />
        <TouchableOpacity
          style={[styles.sendBtn, (busy || quotaExhausted) && { opacity: 0.5 }]}
          disabled={busy || !!quotaExhausted}
          onPress={() => runCommand()}
        >
          <Text style={styles.sendTxt}>Run</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  chatArea: { flex: 1 },
  quotaBar: {
    backgroundColor: "#EFF6FF",
    borderBottomWidth: 1,
    borderBottomColor: "#BFDBFE",
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  quotaBarWarn: {
    backgroundColor: "#FEF3C7",
    borderBottomColor: "#FCD34D",
  },
  quotaBarTxt: { fontSize: 12, fontWeight: "800", color: COLORS.navy },
  lockCard: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 18,
    borderWidth: 1.5,
    borderColor: "#FCD34D",
  },
  lockPill: {
    alignSelf: "flex-start",
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 10,
  },
  lockPillTxt: { fontSize: 11, fontWeight: "800", color: "#92400E" },
  lockTitle: { fontSize: 18, fontWeight: "800", color: COLORS.navy, marginBottom: 6 },
  lockDesc: { fontSize: 13.5, color: COLORS.ink, lineHeight: 20, marginBottom: 12 },
  lockFeat: { fontSize: 13.5, fontWeight: "700", color: COLORS.ink, marginBottom: 7 },
  claimBtn: {
    marginTop: 12,
    backgroundColor: COLORS.orange,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  claimBtnTxt: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  chipsBox: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 14 },
  chipsTitle: { fontSize: 13, fontWeight: "800", color: COLORS.navy, marginBottom: 8 },
  chip: { paddingVertical: 11, paddingHorizontal: 12, borderRadius: 10, backgroundColor: COLORS.slate50, borderWidth: 1, borderColor: COLORS.border, marginBottom: 7 },
  chipTxt: { fontSize: 14, fontWeight: "700", color: COLORS.ink },
  bubble: { padding: 14, borderRadius: 14, marginBottom: 10, maxWidth: "88%" },
  userBubble: { alignSelf: "flex-end", backgroundColor: COLORS.navy },
  museBubble: { alignSelf: "flex-start", backgroundColor: COLORS.white, borderWidth: 1.5, borderColor: COLORS.border },
  bubbleTxt: { fontSize: 15, color: COLORS.ink, lineHeight: 21, fontWeight: "600" },
  inputRow: { flexDirection: "row", padding: 12, backgroundColor: COLORS.white, borderTopWidth: 1.5, borderColor: COLORS.border, gap: 8 },
  input: { flex: 1, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  sendBtn: { backgroundColor: COLORS.orange, borderRadius: 12, paddingHorizontal: 20, alignItems: "center", justifyContent: "center" },
  sendTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
