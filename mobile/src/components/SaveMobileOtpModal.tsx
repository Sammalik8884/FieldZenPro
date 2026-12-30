import React, { useState, useEffect } from "react";
import { Modal, View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { COLORS } from "../theme/colors";
import { useMobileApp } from "../context/MobileAppContext";
import { mobileApi, deriveWorkspaceNameFromEmail } from "../api/mobileApi";
import {
  trackMobileFeature,
  setMobileSaveModalOpenState,
  recordMobileSaveModalDraft,
} from "../services/mobileEngagementTracker";

export const SaveMobileOtpModal: React.FC = () => {
  const { isGuest, saveOtpVisible, setSaveOtpVisible, magicProfile, customers, jobs, completeOtpClaim } = useMobileApp();
  const [step, setStep] = useState<1 | 2>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");

  useEffect(() => {
    setMobileSaveModalOpenState(saveOtpVisible);
    if (saveOtpVisible) {
      setEmail(magicProfile?.email || "");
      setOtp("");
      setStep(1);
      setError("");
      trackMobileFeature("mobile_save_email_open", "Save Workspace modal opened");
    }
  }, [saveOtpVisible]);

  if (!isGuest || !saveOtpVisible) return null;

  const handleSendCode = async () => {
    setError("");
    if (!email.includes("@")) {
      setError("Please enter a valid work email.");
      return;
    }
    setLoading(true);
    try {
      recordMobileSaveModalDraft(email.trim(), false);
      await mobileApi.sendInstantOtp({ email: email.trim() });
      recordMobileSaveModalDraft(email.trim(), true);
      setStep(2);
    } catch (e: any) {
      setError(e.message || "Could not send verification code.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    setError("");
    setLoading(true);
    try {
      const authResp = await mobileApi.verifyAndClaimWorkspace({
        email: email.trim(),
        otpCode: otp.trim(),
        companyName: magicProfile?.company || "",
        fullName: magicProfile?.contact || "",
        phone: magicProfile?.phone || "",
        uiMode: "simple",
        tradePreset: magicProfile?.trade || "general",
        draftCustomers: customers.map((c) => ({ name: c.name, phone: c.phone, address: c.address })),
        draftWorkOrders: jobs.map((w) => ({
          description: w.description,
          customerName: w.customerName,
          customerPhone: w.customerPhone,
          customerAddress: w.customerAddress,
          status: w.status,
          scheduledDate: w.scheduledDate,
          isPriority: !!w.isPriority,
          technicianNotes: w.technicianNotes || "",
        })),
      });
      if (authResp?.token) {
        await completeOtpClaim(authResp, magicProfile?.company || deriveWorkspaceNameFromEmail(email.trim()), email.trim());
      }
    } catch (e: any) {
      setError(e.message || "Invalid 6-digit verification code.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={saveOtpVisible} animationType="slide" transparent>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={styles.kicker}>2-STEP EMAIL VERIFICATION</Text>
            <Text style={styles.title}>{step === 1 ? "Save Your Mobile Workspace" : "Enter 6-Digit Email Code"}</Text>
            <Text style={styles.subtitle}>
              {step === 1
                ? "All jobs and customers on your board will be saved to your private company account. Just your email — we'll ask for anything else later. No credit card required."
                : `Enter the 6-digit verification code sent to ${email}:`}
            </Text>

            {error ? <Text style={styles.errorBox}>{error}</Text> : null}

            {step === 1 ? (
              <>
                <Text style={styles.label}>Work Email</Text>
                <TextInput
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  onBlur={() => recordMobileSaveModalDraft(email, false)}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  placeholder="you@company.com"
                  placeholderTextColor={COLORS.inkMuted}
                />

                <TouchableOpacity style={styles.primaryBtn} onPress={handleSendCode} disabled={loading}>
                  {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryBtnTxt}>Send 6-Digit Email Code</Text>}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TextInput
                  style={[styles.input, styles.otpInput]}
                  value={otp}
                  onChangeText={(t) => setOtp(t.replace(/\D/g, "").slice(0, 6))}
                  keyboardType="number-pad"
                  maxLength={6}
                  placeholder="000000"
                  placeholderTextColor={COLORS.inkMuted}
                />
                <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: COLORS.green }]} onPress={handleVerify} disabled={loading || otp.length !== 6}>
                  {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryBtnTxt}>Verify & Save Workspace</Text>}
                </TouchableOpacity>
                <TouchableOpacity style={styles.ghostBtn} onPress={() => setStep(1)}>
                  <Text style={styles.ghostBtnTxt}>Back to Email</Text>
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity style={styles.ghostBtn} onPress={() => setSaveOtpVisible(false)}>
              <Text style={styles.ghostBtnTxt}>Continue Testing First</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.55)", justifyContent: "flex-end" },
  sheet: { backgroundColor: COLORS.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 22, borderTopWidth: 2, borderColor: COLORS.border, maxHeight: "90%" },
  kicker: { fontSize: 11, fontWeight: "800", color: COLORS.navy, letterSpacing: 0.8, marginBottom: 4 },
  title: { fontSize: 22, fontWeight: "800", color: COLORS.ink, marginBottom: 6 },
  subtitle: { fontSize: 14, color: COLORS.inkSecondary, marginBottom: 14, lineHeight: 20 },
  errorBox: { backgroundColor: COLORS.dangerSoft, color: COLORS.danger, padding: 11, borderRadius: 10, fontWeight: "700", marginBottom: 12, fontSize: 13 },
  label: { fontSize: 13, fontWeight: "800", color: COLORS.ink, marginBottom: 5, marginTop: 8 },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  otpInput: { textAlign: "center", fontSize: 28, fontWeight: "800", letterSpacing: 10, marginVertical: 12 },
  primaryBtn: { backgroundColor: COLORS.navy, borderRadius: 12, minHeight: 54, alignItems: "center", justifyContent: "center", marginTop: 18 },
  primaryBtnTxt: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  ghostBtn: { minHeight: 46, alignItems: "center", justifyContent: "center", marginTop: 8 },
  ghostBtnTxt: { color: COLORS.inkMuted, fontSize: 14, fontWeight: "700" },
});
