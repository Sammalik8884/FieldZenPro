import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView } from "react-native";
import { COLORS } from "../theme/colors";
import { useMobileApp } from "../context/MobileAppContext";
import { mobileApi, computeLocalBuildWeekPlan, mondayOf } from "../api/mobileApi";
import { trackMobileFeature } from "../services/mobileEngagementTracker";

export const MuseCopilotModal: React.FC = () => {
  const { isGuest, jobs, technicians, updateJob, createQuickJob, refreshCloudData, applyBuildWeekPlan } = useMobileApp();
  const [command, setCommand] = useState("");
  const [logs, setLogs] = useState<{ role: "user" | "muse"; text: string }[]>([
    {
      role: "muse",
      text: `Muse AI Copilot ready. Watching ${jobs.length} stops across ${technicians.length} technicians. Tap a quick command or type your own below.`,
    },
  ]);

  const runCommand = async (rawCmd?: string) => {
    const text = (rawCmd ?? command).trim();
    if (!text) return;
    setCommand("");
    setLogs((p) => [...p, { role: "user", text }]);

    const lower = text.toLowerCase();
    trackMobileFeature("mobile_muse_command", "Ran a Muse AI command");

    if (!isGuest) {
      try {
        const res = await mobileApi.request<any>("/muse/command", "POST", { message: text, autoExecute: true });
        setLogs((p) => [...p, { role: "muse", text: res.reply || "Executed dispatch command on live cloud board." }]);
        await refreshCloudData();
        return;
      } catch {
        // Fallback to local execution if offline
      }
    }

    if (lower.includes("build week") || lower.includes("build my week") || lower.includes("schedule the week") || lower.includes("plan my week")) {
      const plan = computeLocalBuildWeekPlan(jobs);
      if (plan.candidates.length === 0) {
        setLogs((p) => [...p, { role: "muse", text: "There are no open stops to schedule right now." }]);
        return;
      }
      await applyBuildWeekPlan(plan.candidates.map((c) => c.id), plan.outlierIds, mondayOf(new Date()));
      setLogs((p) => [...p, { role: "muse", text: `Built your week with ${plan.candidates.length} stop(s). ${plan.reasoning} Open Dispatch to review the Week Board.` }]);
      return;
    }

    if (lower.includes("assign") || lower.includes("dispatch") || lower.includes("parts")) {
      const targetTech = technicians[0]?.fullName || "Mike Reynolds";
      for (const j of jobs) {
        if (!j.technicianName || j.status === "WaitingForParts" || j.status === "Created") {
          await updateJob(j.id, { technicianName: targetTech, status: "Assigned" });
        }
      }
      setLogs((p) => [
        ...p,
        { role: "muse", text: `Dispatched open & parts-ready stops to ${targetTech} for today's route.` },
      ]);
      return;
    }

    if (lower.includes("create") || lower.includes("add") || lower.includes("new")) {
      await createQuickJob({
        customerName: "Muse AI Dispatched Stop",
        customerPhone: "(207) 555-0160",
        customerAddress: "Dispatched from Mobile Copilot",
        description: text,
        technicianName: technicians[0]?.fullName || "Mike Reynolds",
      });
      setLogs((p) => [...p, { role: "muse", text: `Created and assigned new stop: "${text}".` }]);
      return;
    }

    const openCnt = jobs.filter((j) => j.status !== "Completed").length;
    setLogs((p) => [
      ...p,
      { role: "muse", text: `You have ${openCnt} active stop(s) today and ${jobs.length - openCnt} completed.` },
    ]);
  };

  return (
    <View style={styles.screen}>
      <ScrollView style={styles.chatArea} contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
        <View style={styles.chipsBox}>
          <Text style={styles.chipsTitle}>1-Tap Muse AI Commands:</Text>
          {[
            "Assign open & parts-ready jobs to Mike",
            "What is my route summary today?",
            "Create job: emergency rooftop unit check",
            "Build my week",
          ].map((c) => (
            <TouchableOpacity key={c} style={styles.chip} onPress={() => runCommand(c)}>
              <Text style={styles.chipTxt}>{"\u2192"} {c}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {logs.map((item, i) => (
          <View key={i} style={[styles.bubble, item.role === "user" ? styles.userBubble : styles.museBubble]}>
            <Text style={[styles.bubbleTxt, item.role === "user" && { color: "#FFFFFF" }]}>{item.text}</Text>
          </View>
        ))}
      </ScrollView>

      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          value={command}
          onChangeText={setCommand}
          placeholder="Tell Muse to schedule or create a job..."
          placeholderTextColor={COLORS.inkMuted}
          onSubmitEditing={() => runCommand()}
        />
        <TouchableOpacity style={styles.sendBtn} onPress={() => runCommand()}>
          <Text style={styles.sendTxt}>Run</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  chatArea: { flex: 1 },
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
