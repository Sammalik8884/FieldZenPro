import React, { useEffect, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from "react-native";
import { COLORS } from "../theme/colors";
import { useMobileApp } from "../context/MobileAppContext";
import { mobileApi, MobileMuseProposedAction } from "../api/mobileApi";
import { trackMobileFeature } from "../services/mobileEngagementTracker";

interface MobileMuseQuota {
  allowed?: boolean;
  blockCode?: string | null;
  blockMessage?: string | null;
  planTier?: string;
  isPaid?: boolean;
  isOwner?: boolean;
  monthlyLimit?: number;
  usedThisMonth?: number;
  remainingThisMonth?: number;
}

interface MuseLogMessage {
  id: string;
  role: "user" | "muse";
  text: string;
  actions?: Array<MobileMuseProposedAction & { status?: "pending" | "applied" | "dismissed" | "failed"; resultMessage?: string }>;
}

const OWNER_MOBILE_COMMANDS = [
  "Summarize today's open jobs, unpaid invoices & shop status",
  "Dispatch open & unassigned jobs to our first technician today",
  "Create a 3-tier Good/Better/Best estimate for $480 HVAC repair",
  "Update our company email or enable procurement & inventory modules",
  "Check warehouse stock, vendors & purchase orders",
  "Send a 2-way SMS ETA update & run 2-way QuickBooks sync",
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
      .replace(/\(\s*Connected\s*=\s*True\s*,\s*TwoWay\s*=\s*True\s*\)/gi, "(Connected · 2-way sync active)")
      .replace(/ {2,}/g, " ")
      .trim();
    out.push(line);
  }
  return out.join("\n").trim();
}

export const MuseCopilotModal: React.FC = () => {
  const { isGuest, isTechOnly, jobs, technicians, customers, refreshCloudData, setSaveOtpVisible } = useMobileApp();
  const [command, setCommand] = useState("");
  const [busy, setBusy] = useState(false);
  const [executingActionId, setExecutingActionId] = useState<string | null>(null);
  const [autoApply, setAutoApply] = useState(false);
  const [quota, setQuota] = useState<MobileMuseQuota | null>(null);
  const [logs, setLogs] = useState<MuseLogMessage[]>([
    {
      id: "welcome",
      role: "muse",
      text: isTechOnly
        ? "Muse Field Copilot ready. Ask about your assigned route stops, update job statuses, or check pricebook parts."
        : `Muse All-Module Shop Owner Copilot ready. Live database connected across ${jobs.length} stops, ${customers.length} customers & ${technicians.length} team members — manage Company Settings, Team Users, Dispatch, 3-Tier Quotes, Invoices, 2-Way SMS, Reviews, Pricebook, Warehouses, Procurement POs, Contracts, Payroll & QuickBooks.`,
    },
  ]);

  const loadQuota = async () => {
    if (isGuest) return;
    try {
      const st = await mobileApi.getMuseStatus();
      setQuota(st);
    } catch {
      // ignore offline check
    }
  };

  useEffect(() => {
    loadQuota();
  }, [isGuest]);

  const handleExecuteAction = async (msgId: string, action: MobileMuseProposedAction) => {
    if (executingActionId) return;
    setExecutingActionId(action.actionId);
    trackMobileFeature("mobile_muse_confirm_action", `Confirmed Muse action: ${action.actionType}`);
    try {
      const res = await mobileApi.executeMuseAction(action);
      setLogs((prev) =>
        prev.map((m) =>
          m.id !== msgId
            ? m
            : {
                ...m,
                actions: (m.actions || []).map((a) =>
                  a.actionId === action.actionId
                    ? {
                        ...a,
                        status: res.success ? "applied" : "failed",
                        resultMessage: cleanMobileMuseReply(res.message),
                      }
                    : a
                ),
              }
        )
      );
      await refreshCloudData();
    } catch (err: any) {
      setLogs((prev) =>
        prev.map((m) =>
          m.id !== msgId
            ? m
            : {
                ...m,
                actions: (m.actions || []).map((a) =>
                  a.actionId === action.actionId
                    ? {
                        ...a,
                        status: "failed",
                        resultMessage: err?.message || "Could not apply action.",
                      }
                    : a
                ),
              }
        )
      );
    } finally {
      setExecutingActionId(null);
    }
  };

  const handleDismissAction = (msgId: string, actionId: string) => {
    setLogs((prev) =>
      prev.map((m) =>
        m.id !== msgId
          ? m
          : {
              ...m,
              actions: (m.actions || []).map((a) => (a.actionId === actionId ? { ...a, status: "dismissed" } : a)),
            }
      )
    );
  };

  const runCommand = async (rawCmd?: string) => {
    if (isGuest || busy) return;
    const text = (rawCmd ?? command).trim();
    if (!text) return;
    setCommand("");
    const userMsgId = `u-${Date.now()}`;
    setLogs((p) => [...p, { id: userMsgId, role: "user", text }]);
    trackMobileFeature("mobile_muse_command", "Ran a Muse AI command");
    setBusy(true);

    try {
      if (autoApply) {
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
            id: `m-${Date.now()}`,
            role: "muse",
            text: cleanMobileMuseReply(res.reply || res.response || "Executed shop command on live cloud workspace."),
          },
        ]);
        await refreshCloudData();
      } else {
        const res = await mobileApi.museChat(text, "/mobile/muse");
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
        const actions = Array.isArray(res.proposedActions)
          ? res.proposedActions.map((a) => ({ ...a, status: "pending" as const }))
          : [];
        setLogs((p) => [
          ...p,
          {
            id: `m-${Date.now()}`,
            role: "muse",
            text: cleanMobileMuseReply(res.response || "Checked your live FieldZenPro database."),
            actions,
          },
        ]);
      }
    } catch (err: any) {
      const msg =
        err?.message ||
        "Could not reach Muse AI or your trial/monthly Muse AI limit has been reached. Upgrade to a Paid Plan at fieldzenpro.com for higher monthly limits.";
      setLogs((p) => [...p, { id: `e-${Date.now()}`, role: "muse", text: msg }]);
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
            <Text style={styles.lockTitle}>Run Every Shop Module with Muse AI</Text>
            <Text style={styles.lockDesc}>
              Live Muse AI is disabled on the anonymous preview so guest sessions cannot consume AI quota. Save your free trial workspace to test Muse AI across all modules, or upgrade to a Paid Plan ($49.99 – $249.99/mo).
            </Text>
            {[
              "Update Company Email, Tax Rate & Workspace Modules",
              "Dispatch technicians, add crew members & batch-route stops",
              "Create 3-Tier Good / Better / Best estimates & invoices",
              "Send 2-Way Customer SMS & 5-Star Google Review texts",
              "Manage Pricebook, Warehouses, Vendor POs, Contracts & Payroll",
              "Run live 2-Way QuickBooks Online sync",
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
      <View style={[styles.quotaBar, quotaExhausted ? styles.quotaBarWarn : null]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.quotaBarTxt} numberOfLines={1}>
            {quota && typeof quota.monthlyLimit === "number"
              ? `${quota.isPaid ? `${quota.planTier} Plan` : isTechOnly ? "Technician Cap" : "Trial Cap"}: ${quota.remainingThisMonth ?? 0}/${quota.monthlyLimit} left`
              : isTechOnly
              ? "Muse Field Scope · Assigned Jobs & Pricebook"
              : "Owner Full Access · All Shop Modules Connected"}
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.modeToggle, autoApply && styles.modeToggleActive]}
          onPress={() => setAutoApply((v) => !v)}
        >
          <Text style={[styles.modeToggleTxt, autoApply && { color: "#FFFFFF" }]}>
            {autoApply ? "Auto-Apply: ON" : "1-Tap Confirm"}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.chatArea} contentContainerStyle={{ padding: 14 }} keyboardShouldPersistTaps="handled">
        <View style={styles.chipsBox}>
          <Text style={styles.chipsTitle}>
            {isTechOnly ? "Technician Field Commands:" : "All-Module Shop Owner Commands:"}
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

        {logs.map((item) => (
          <View key={item.id} style={[styles.bubble, item.role === "user" ? styles.userBubble : styles.museBubble]}>
            <Text style={[styles.bubbleTxt, item.role === "user" && { color: "#FFFFFF" }]}>{item.text}</Text>

            {item.actions && item.actions.length > 0 && (
              <View style={styles.actionsWrap}>
                {item.actions.map((act) => {
                  const isRunning = executingActionId === act.actionId;
                  return (
                    <View key={act.actionId} style={styles.actionCard}>
                      <View style={styles.actionTopRow}>
                        <Text style={styles.actionBadge}>
                          {(act.moduleBadge || act.actionType || "SHOP ACTION").replace(/_/g, " ").toUpperCase()}
                        </Text>
                        {act.status === "applied" && <Text style={styles.appliedPill}>Applied {"\u2713"}</Text>}
                        {act.status === "dismissed" && <Text style={styles.dismissedPill}>Dismissed</Text>}
                        {act.status === "failed" && <Text style={styles.failedPill}>Check Details</Text>}
                      </View>
                      <Text style={styles.actionSummary}>{cleanMobileMuseReply(act.summary)}</Text>
                      {act.resultMessage ? <Text style={styles.actionResult}>{act.resultMessage}</Text> : null}

                      {act.status === "pending" && (
                        <View style={styles.actionBtnRow}>
                          <TouchableOpacity
                            style={[styles.confirmBtn, isRunning && { opacity: 0.6 }]}
                            disabled={!!executingActionId}
                            onPress={() => handleExecuteAction(item.id, act)}
                          >
                            {isRunning ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                              <Text style={styles.confirmBtnTxt}>Confirm &amp; Apply</Text>
                            )}
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.dismissBtn}
                            disabled={!!executingActionId}
                            onPress={() => handleDismissAction(item.id, act.actionId)}
                          >
                            <Text style={styles.dismissBtnTxt}>Dismiss</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        ))}

        {busy && (
          <View style={[styles.bubble, styles.museBubble, { flexDirection: "row", alignItems: "center", gap: 8 }]}>
            <ActivityIndicator size="small" color={COLORS.navy} />
            <Text style={styles.bubbleTxt}>Muse is querying your live shop database...</Text>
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
              : "Ask or command any module (settings, dispatch, POs, quotes, QBO)..."
          }
          placeholderTextColor={COLORS.inkMuted}
          onSubmitEditing={() => runCommand()}
        />
        <TouchableOpacity
          style={[styles.sendBtn, (busy || quotaExhausted) && { opacity: 0.5 }]}
          disabled={busy || !!quotaExhausted}
          onPress={() => runCommand()}
        >
          <Text style={styles.sendTxt}>Ask</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  chatArea: { flex: 1 },
  quotaBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    backgroundColor: "#EFF6FF",
    borderBottomWidth: 1,
    borderBottomColor: "#BFDBFE",
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  quotaBarWarn: {
    backgroundColor: "#FEF3C7",
    borderBottomColor: "#FCD34D",
  },
  quotaBarTxt: { fontSize: 12, fontWeight: "800", color: COLORS.navy },
  modeToggle: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.navyBorder,
  },
  modeToggleActive: {
    backgroundColor: COLORS.navy,
    borderColor: COLORS.navy,
  },
  modeToggleTxt: { fontSize: 11, fontWeight: "800", color: COLORS.navy },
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
  chip: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: COLORS.slate50, borderWidth: 1, borderColor: COLORS.border, marginBottom: 6 },
  chipTxt: { fontSize: 13.5, fontWeight: "700", color: COLORS.ink },
  bubble: { padding: 14, borderRadius: 14, marginBottom: 10, maxWidth: "92%" },
  userBubble: { alignSelf: "flex-end", backgroundColor: COLORS.navy },
  museBubble: { alignSelf: "flex-start", backgroundColor: COLORS.white, borderWidth: 1.5, borderColor: COLORS.border },
  bubbleTxt: { fontSize: 14.5, color: COLORS.ink, lineHeight: 21, fontWeight: "600" },
  actionsWrap: { marginTop: 10, gap: 8 },
  actionCard: {
    backgroundColor: COLORS.slate50,
    borderRadius: 12,
    padding: 11,
    borderWidth: 1.5,
    borderColor: COLORS.navyBorder,
  },
  actionTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 4 },
  actionBadge: {
    fontSize: 10,
    fontWeight: "900",
    color: COLORS.navy,
    backgroundColor: COLORS.navySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: "hidden",
  },
  appliedPill: { fontSize: 11, fontWeight: "800", color: COLORS.green },
  dismissedPill: { fontSize: 11, fontWeight: "800", color: COLORS.inkMuted },
  failedPill: { fontSize: 11, fontWeight: "800", color: COLORS.danger },
  actionSummary: { fontSize: 13.5, fontWeight: "700", color: COLORS.ink, lineHeight: 19 },
  actionResult: { fontSize: 12.5, fontWeight: "700", color: COLORS.green, marginTop: 5 },
  actionBtnRow: { flexDirection: "row", gap: 8, marginTop: 9 },
  confirmBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: COLORS.green,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  confirmBtnTxt: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  dismissBtn: {
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  dismissBtnTxt: { color: COLORS.inkSecondary, fontSize: 13, fontWeight: "800" },
  inputRow: { flexDirection: "row", padding: 12, backgroundColor: COLORS.white, borderTopWidth: 1.5, borderColor: COLORS.border, gap: 8 },
  input: { flex: 1, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 14.5, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  sendBtn: { backgroundColor: COLORS.orange, borderRadius: 12, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  sendTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
