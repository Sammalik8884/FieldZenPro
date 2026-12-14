import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView } from "react-native";
import { COLORS } from "../theme/colors";
import { useMobileApp } from "../context/MobileAppContext";

export const DispatchCockpitScreen: React.FC = () => {
  const { jobs, technicians, createQuickJob, updateJob } = useMobileApp();
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custAddr, setCustAddr] = useState("");
  const [desc, setDesc] = useState("");
  const [techName, setTechName] = useState(technicians[0]?.fullName || "Mike Reynolds");
  const [showCreator, setShowCreator] = useState(false);

  const handleAdd = async () => {
    if (!custName.trim() || !desc.trim()) return;
    await createQuickJob({
      customerName: custName.trim(),
      customerPhone: custPhone.trim(),
      customerAddress: custAddr.trim(),
      description: desc.trim(),
      technicianName: techName,
    });
    setCustName("");
    setCustPhone("");
    setCustAddr("");
    setDesc("");
    setShowCreator(false);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.headRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.kicker}>OWNER &amp; DISPATCHER MOBILE COCKPIT</Text>
          <Text style={styles.title}>1-Screen Dispatch ({jobs.length})</Text>
        </View>
        <TouchableOpacity style={styles.addBtn} onPress={() => setShowCreator((v) => !v)}>
          <Text style={styles.addBtnTxt}>{showCreator ? "Close" : "+ New Job"}</Text>
        </TouchableOpacity>
      </View>

      {showCreator && (
        <View style={styles.creatorCard}>
          <Text style={styles.secTitle}>Create Customer &amp; Dispatch Stop Together</Text>
          <TextInput style={styles.input} value={custName} onChangeText={setCustName} placeholder="Customer or Business Name *" placeholderTextColor={COLORS.inkMuted} />
          <TextInput style={styles.input} value={custPhone} onChangeText={setCustPhone} placeholder="Phone (207) 555-0100" keyboardType="phone-pad" placeholderTextColor={COLORS.inkMuted} />
          <TextInput style={styles.input} value={custAddr} onChangeText={setCustAddr} placeholder="Service Street Address" placeholderTextColor={COLORS.inkMuted} />
          <TextInput style={styles.input} value={desc} onChangeText={setDesc} placeholder="Service or Repair Needed *" placeholderTextColor={COLORS.inkMuted} />

          <Text style={styles.assignLbl}>Tap Technician to Assign:</Text>
          <View style={styles.techRow}>
            {technicians.map((t) => (
              <TouchableOpacity
                key={t.id}
                style={[styles.techChip, techName === t.fullName && styles.techChipActive]}
                onPress={() => setTechName(t.fullName)}
              >
                <Text style={[styles.techChipTxt, techName === t.fullName && { color: "#FFF" }]}>{t.fullName}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity style={styles.submitBtn} onPress={handleAdd}>
            <Text style={styles.submitTxt}>Create &amp; Dispatch Stop Now</Text>
          </TouchableOpacity>
        </View>
      )}

      {jobs.map((job) => (
        <View key={job.id} style={styles.rowCard}>
          <View style={styles.rowTop}>
            <Text style={styles.woId}>WO-{String(job.id).padStart(4, "0")} &middot; {job.customerName}</Text>
            <Text style={styles.status}>{job.status}</Text>
          </View>
          <Text style={styles.descTxt}>{job.description}</Text>

          <Text style={styles.assignLbl}>1-Tap Reassign Tech:</Text>
          <View style={styles.techRow}>
            {technicians.map((t) => {
              const selected = job.technicianName === t.fullName;
              return (
                <TouchableOpacity
                  key={t.id}
                  style={[styles.techChip, selected && styles.techChipActive]}
                  onPress={() => updateJob(job.id, { technicianId: t.id, technicianName: t.fullName, status: job.status === "Created" ? "Assigned" : job.status })}
                >
                  <Text style={[styles.techChipTxt, selected && { color: "#FFF" }]}>{t.fullName.split(" ")[0]}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  content: { padding: 16, paddingBottom: 34 },
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: COLORS.white, padding: 16, borderRadius: 16, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 14, gap: 10 },
  kicker: { fontSize: 11, fontWeight: "800", color: COLORS.navy },
  title: { fontSize: 22, fontWeight: "800", color: COLORS.ink },
  addBtn: { backgroundColor: COLORS.orange, paddingHorizontal: 16, minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  addBtnTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 15 },
  creatorCard: { backgroundColor: COLORS.white, borderRadius: 16, padding: 16, borderWidth: 2, borderColor: COLORS.navyBorder, marginBottom: 16 },
  secTitle: { fontSize: 16, fontWeight: "800", color: COLORS.ink, marginBottom: 10 },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: COLORS.ink, backgroundColor: COLORS.slate50, marginBottom: 9 },
  assignLbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkMuted, marginTop: 4, marginBottom: 6 },
  techRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  techChip: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 10, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50 },
  techChipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  techChipTxt: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  submitBtn: { backgroundColor: COLORS.navy, minHeight: 54, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 14 },
  submitTxt: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  rowCard: { backgroundColor: COLORS.white, borderRadius: 16, padding: 16, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 12 },
  rowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  woId: { fontSize: 16, fontWeight: "800", color: COLORS.ink, flex: 1 },
  status: { fontSize: 12, fontWeight: "800", color: COLORS.navy, backgroundColor: COLORS.navySoft, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99 },
  descTxt: { fontSize: 14, color: COLORS.inkSecondary, marginBottom: 8 },
});
