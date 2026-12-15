import React, { useState, useEffect } from "react";
import { Modal, View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Alert } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { COLORS } from "../theme/colors";
import { useMobileApp } from "../context/MobileAppContext";
import { trackMobileFeature } from "../services/mobileEngagementTracker";

const DEFAULT_CHECKLIST = [
  "Safety Disconnect & Site Hazard Check Verified",
  "Primary Repair / Preventive Service Completed",
  "Operational Test & Clean Work Area Confirmed",
];

export const JobExecutionSheetScreen: React.FC = () => {
  const { selectedJob, setSelectedJob, customFields, updateJob, enabledModules, completeJobAndInvoice, markNotDone } = useMobileApp();
  const [checks, setChecks] = useState<Record<number, boolean>>({ 0: true });
  const [notes, setNotes] = useState(selectedJob?.technicianNotes || "");
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<string[]>(selectedJob?.photoUris || []);
  const [signedBy, setSignedBy] = useState(selectedJob?.signedBy || "");

  // Start fresh every time a different job is opened
  useEffect(() => {
    setChecks({ 0: true });
    setNotes(selectedJob?.technicianNotes || "");
    setCustomValues({});
    setPhotos(selectedJob?.photoUris || []);
    setSignedBy(selectedJob?.signedBy || "");
  }, [selectedJob?.id]);

  if (!selectedJob) return null;

  const pickPhoto = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Permission Required", "Please allow photo access to attach job evidence.");
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({ quality: 0.7 });
      if (!res.canceled && res.assets?.[0]?.uri) {
        setPhotos((prev) => [...prev, res.assets[0].uri]);
      }
    } catch {
      Alert.alert("Photo Added", "Sample evidence attached in demo mode.");
      setPhotos((prev) => [...prev, `photo_${prev.length + 1}.jpg`]);
    }
  };

  const handleCompleteAndInvoice = async () => {
    const customSummary = Object.entries(customValues)
      .filter(([, v]) => v.trim())
      .map(([k, v]) => `${k}: ${v}`)
      .join(" | ");
    const combinedNotes = [notes.trim(), customSummary, signedBy ? `Signed by: ${signedBy}` : ""].filter(Boolean).join("\n");

    trackMobileFeature("mobile_sheet_complete", "Completed from job sheet");
    await completeJobAndInvoice(selectedJob.id, combinedNotes, {
      checklistPassed: enabledModules.checklists ? DEFAULT_CHECKLIST.every((_, i) => !!checks[i]) : undefined,
      photoUris: photos,
      signedBy,
    });
  };

  const handleWaitingParts = async () => {
    trackMobileFeature("mobile_sheet_waiting_parts", "Marked Waiting for Parts");
    await updateJob(selectedJob.id, { status: "WaitingForParts", technicianNotes: notes.trim() });
    setSelectedJob(null);
  };

  const handleNotDone = async () => {
    await markNotDone(selectedJob.id, notes.trim() || "End-of-day pushback - not completed today.");
  };

  let sectionNo = 0;
  const nextNo = () => ++sectionNo;

  return (
    <Modal visible={!!selectedJob} animationType="slide">
      <View style={styles.screen}>
        <View style={styles.topBar}>
          <TouchableOpacity style={styles.backBtn} onPress={() => setSelectedJob(null)}>
            <Text style={styles.backTxt}>&larr; Back to Stops</Text>
          </TouchableOpacity>
          <Text style={styles.woTag}>WO-{String(selectedJob.id).padStart(4, "0")}</Text>
        </View>

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={styles.cust}>{selectedJob.customerName}</Text>
          <Text style={styles.desc}>{selectedJob.description}</Text>

          {/* Tap-to-Pass Checklist (only when the Super Admin switched Checklists on for this company) */}
          {enabledModules.checklists && (
          <View style={styles.section}>
            <Text style={styles.secTitle}>{nextNo()}. Tap Safety &amp; Quality Checklist</Text>
            {DEFAULT_CHECKLIST.map((item, idx) => {
              const checked = !!checks[idx];
              return (
                <TouchableOpacity
                  key={item}
                  style={[styles.checkRow, checked && styles.checkRowDone]}
                  onPress={() => setChecks((p) => ({ ...p, [idx]: !checked }))}
                >
                  <Text style={[styles.checkMark, checked && { color: COLORS.green }]}>{checked ? "[✓]" : "[  ]"}</Text>
                  <Text style={styles.checkTxt}>{item}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          )}

          {/* Per-Company Custom Equipment Fields */}
          {customFields.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.secTitle}>{nextNo()}. Custom Shop Equipment Fields</Text>
              {customFields.map((cf) => (
                <View key={cf.key} style={{ marginBottom: 10 }}>
                  <Text style={styles.label}>{cf.label}</Text>
                  <TextInput
                    style={styles.input}
                    value={customValues[cf.key] || ""}
                    onChangeText={(v) => setCustomValues((p) => ({ ...p, [cf.key]: v }))}
                    placeholder={`Enter ${cf.label}...`}
                    placeholderTextColor={COLORS.inkMuted}
                  />
                </View>
              ))}
            </View>
          )}

          {/* 3. Photo Evidence & Technician Notes */}
          <View style={styles.section}>
            <Text style={styles.secTitle}>{nextNo()}. Photos &amp; Field Notes</Text>
            <TouchableOpacity style={styles.photoBtn} onPress={pickPhoto}>
              <Text style={styles.photoBtnTxt}>+ Attach Repair Photo ({photos.length} attached)</Text>
            </TouchableOpacity>
            <TextInput
              style={[styles.input, { minHeight: 84, textAlignVertical: "top", marginTop: 10 }]}
              multiline
              value={notes}
              onChangeText={setNotes}
              placeholder="Parts used, diagnostics, or follow-up notes..."
              placeholderTextColor={COLORS.inkMuted}
            />
          </View>

          {/* 4. Customer Sign-Off */}
          <View style={styles.section}>
            <Text style={styles.secTitle}>{nextNo()}. Customer Sign-Off Approval</Text>
            <TextInput
              style={styles.input}
              value={signedBy}
              onChangeText={setSignedBy}
              placeholder="Type customer full name to sign & approve..."
              placeholderTextColor={COLORS.inkMuted}
            />
          </View>

          <View style={styles.flagRow}>
            <TouchableOpacity style={[styles.flagBtn, { borderColor: COLORS.amber, backgroundColor: COLORS.amberSoft }]} onPress={handleWaitingParts}>
              <Text style={[styles.flagTxt, { color: COLORS.amber }]} numberOfLines={1}>Waiting Parts</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.flagBtn, { borderColor: COLORS.orangeBorder, backgroundColor: COLORS.orangeSoft }]} onPress={handleNotDone}>
              <Text style={[styles.flagTxt, { color: COLORS.orangeText }]} numberOfLines={1}>Not Done {"\u2192"} Priority</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.completeBtn} onPress={handleCompleteAndInvoice}>
            <Text style={styles.completeTxt}>Complete Stop &amp; Generate Invoice &rarr;</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  topBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingTop: 48, paddingBottom: 14, backgroundColor: COLORS.white, borderBottomWidth: 1.5, borderColor: COLORS.border },
  backBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: COLORS.slate100 },
  backTxt: { fontSize: 15, fontWeight: "800", color: COLORS.navy },
  woTag: { fontSize: 15, fontWeight: "800", color: COLORS.ink },
  body: { padding: 16, paddingBottom: 40 },
  cust: { fontSize: 24, fontWeight: "800", color: COLORS.ink },
  desc: { fontSize: 16, color: COLORS.inkSecondary, marginTop: 4, marginBottom: 16 },
  section: { backgroundColor: COLORS.white, borderRadius: 16, padding: 16, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 14 },
  secTitle: { fontSize: 14, fontWeight: "800", color: COLORS.navy, marginBottom: 12, textTransform: "uppercase" },
  checkRow: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50, marginBottom: 8 },
  checkRowDone: { backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
  checkMark: { fontSize: 16, fontWeight: "900", color: COLORS.inkMuted },
  checkTxt: { flex: 1, fontSize: 15, fontWeight: "700", color: COLORS.ink },
  label: { fontSize: 13, fontWeight: "700", color: COLORS.inkSecondary, marginBottom: 5 },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  photoBtn: { minHeight: 52, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.navyBorder, backgroundColor: COLORS.navySoft, alignItems: "center", justifyContent: "center" },
  photoBtnTxt: { color: COLORS.navy, fontSize: 15, fontWeight: "800" },
  flagRow: { flexDirection: "row", gap: 8, marginBottom: 8 },
  flagBtn: { flex: 1, minHeight: 50, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  flagTxt: { fontSize: 14, fontWeight: "800" },
  completeBtn: { minHeight: 60, borderRadius: 14, backgroundColor: COLORS.green, alignItems: "center", justifyContent: "center", marginTop: 6 },
  completeTxt: { color: "#FFFFFF", fontSize: 17, fontWeight: "800" },
});
