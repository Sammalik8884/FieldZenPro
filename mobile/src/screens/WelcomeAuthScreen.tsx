import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from "react-native";
import { COLORS } from "../theme/colors";
import { useMobileApp, TenantChoice } from "../context/MobileAppContext";
import { decodeMagicLinkInput, mobileApi } from "../api/mobileApi";

export const WelcomeAuthScreen: React.FC = () => {
  const { startInstantDemo, signIn, signInStepTwo } = useMobileApp();
  const [mode, setMode] = useState<"instant" | "login" | "magic" | "forgot">("instant");
  const [info, setInfo] = useState("");
  const [tempToken, setTempToken] = useState("");
  const [tenants, setTenants] = useState<TenantChoice[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [magicInput, setMagicInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSignIn = async () => {
    setError("");
    setLoading(true);
    try {
      const res = await signIn(email.trim(), password);
      if (res.requiresTenantSelection) {
        setTempToken(res.tempToken || "");
        setTenants(res.tenants || []);
      }
    } catch (e: any) {
      setError(e.message === "Invalid Credentials" ? "Invalid email or password." : e.message || "Invalid email or password.");
    } finally {
      setLoading(false);
    }
  };

  const handlePickTenant = async (tenantId: number) => {
    setError("");
    setLoading(true);
    try {
      await signInStepTwo(tempToken, tenantId);
    } catch (e: any) {
      setError(e.message || "Could not open that workspace.");
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async () => {
    setError("");
    setInfo("");
    if (!email.includes("@")) {
      setError("Please enter your email address.");
      return;
    }
    setLoading(true);
    try {
      const res = await mobileApi.forgotPassword(email.trim());
      setInfo(res?.message || "Reset link has been sent to your inbox.");
    } catch (e: any) {
      setError(e.message || "An error occurred. Please try again later.");
    } finally {
      setLoading(false);
    }
  };

  const handleOpenMagic = async () => {
    setError("");
    const parsed = decodeMagicLinkInput(magicInput);
    if (!parsed || !parsed.company) {
      setError("Please paste a valid FieldZenPro Magic Link.");
      return;
    }
    await startInstantDemo(parsed);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.pillBrandBar}>
        <View style={styles.brandLeft}>
          <View style={styles.brandIcon}>
            <Text style={styles.brandIconTxt}>FZ</Text>
          </View>
          <Text style={styles.wordmark}>
            <Text style={{ color: COLORS.navy }}>Field</Text>
            <Text style={{ color: COLORS.orange }}>Zen</Text>
            <Text style={{ color: COLORS.navy }}>Pro</Text>
          </Text>
        </View>
        <View style={styles.brandRightRow}>
          {mode !== "login" && (
            <TouchableOpacity
              style={styles.topSignInBtn}
              onPress={() => {
                setMode("login");
                setError("");
                setInfo("");
              }}
            >
              <Text style={styles.topSignInTxt}>Sign In</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.topStartPill} onPress={() => startInstantDemo(null)}>
            <Text style={styles.topStartPillTxt}>Start Free →</Text>
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.headline}>Built for the Service Truck — All on One Screen.</Text>
      <Text style={styles.subhead}>
        High-contrast buttons, offline dead-zone sync, and custom shop fields with zero menu-hopping.
      </Text>

      <View style={styles.tabRow}>
        <TouchableOpacity style={[styles.tabBtn, mode === "instant" && styles.tabBtnActive]} onPress={() => setMode("instant")}>
          <Text style={[styles.tabTxt, mode === "instant" && styles.tabTxtActive]}>Instant Trial</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.tabBtn, (mode === "login" || mode === "forgot") && styles.tabBtnActive]} onPress={() => { setMode("login"); setError(""); setInfo(""); }}>
          <Text style={[styles.tabTxt, (mode === "login" || mode === "forgot") && styles.tabTxtActive]}>Sign In</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.tabBtn, mode === "magic" && styles.tabBtnActive]} onPress={() => setMode("magic")}>
          <Text style={[styles.tabTxt, mode === "magic" && styles.tabTxtActive]}>Magic Link</Text>
        </TouchableOpacity>
      </View>

      {error ? <Text style={styles.errorBox}>{error}</Text> : null}
      {info ? <Text style={styles.infoBox}>{info}</Text> : null}

      {mode === "instant" && (
        <View style={styles.card}>
          <Text style={styles.badge}>ZERO SIGNUP WALL</Text>
          <Text style={styles.cardTitle}>Test FieldZenPro Immediately</Text>
          <Text style={styles.cardBody}>
            Tap below to open a preloaded service truck route, test 1-screen dispatch, simulate 0-signal Offline Mode, import the 1-click Sample CSV, and export QuickBooks (.CSV / .IIF). We only verify your email when you save your workspace.
          </Text>
          <TouchableOpacity style={styles.orangeBtn} onPress={() => startInstantDemo(null)}>
            <Text style={styles.orangeBtnTxt}>Open Live Truck Workspace →</Text>
          </TouchableOpacity>
        </View>
      )}

      {mode === "login" && tenants.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Select Company Workspace</Text>
          <Text style={styles.cardBody}>This email belongs to more than one company. Choose where to sign in:</Text>
          {tenants.map((t) => (
            <TouchableOpacity key={t.tenantId} style={styles.tenantBtn} onPress={() => handlePickTenant(t.tenantId)} disabled={loading}>
              <Text style={styles.tenantTxt} numberOfLines={1}>{t.companyName}</Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={styles.linkBtn} onPress={() => { setTenants([]); setTempToken(""); }}>
            <Text style={styles.linkTxt}>Back</Text>
          </TouchableOpacity>
        </View>
      )}

      {mode === "forgot" && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Reset your password</Text>
          <Text style={styles.cardBody}>Enter your email and we will send you a reset link.</Text>
          <Text style={styles.label}>Email Address</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="you@yourcompany.com"
            placeholderTextColor={COLORS.inkMuted}
          />
          <TouchableOpacity style={styles.navyBtn} onPress={handleForgot} disabled={loading}>
            {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.navyBtnTxt}>Send Reset Link</Text>}
          </TouchableOpacity>
          <TouchableOpacity style={styles.linkBtn} onPress={() => { setMode("login"); setError(""); setInfo(""); }}>
            <Text style={styles.linkTxt}>Back to sign in</Text>
          </TouchableOpacity>
        </View>
      )}

      {mode === "login" && tenants.length === 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Sign In to Your Shop</Text>
          <Text style={styles.label}>Work Email</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="you@yourcompany.com"
            placeholderTextColor={COLORS.inkMuted}
          />
          <Text style={styles.label}>Password</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="Enter password"
            placeholderTextColor={COLORS.inkMuted}
          />
          <TouchableOpacity style={styles.navyBtn} onPress={handleSignIn} disabled={loading}>
            {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.navyBtnTxt}>Sign In</Text>}
          </TouchableOpacity>
          <TouchableOpacity style={styles.linkBtn} onPress={() => { setMode("forgot"); setError(""); setInfo(""); }}>
            <Text style={styles.linkTxt}>Forgot password?</Text>
          </TouchableOpacity>
        </View>
      )}

      {mode === "magic" && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Open Personalized Magic Link</Text>
          <Text style={styles.cardBody}>
            Received a personalized FieldZenPro invite link for your business? Paste it below to preload your company name and trade preset:
          </Text>
          <TextInput
            style={styles.input}
            value={magicInput}
            onChangeText={setMagicInput}
            autoCapitalize="none"
            placeholder="https://fieldzenpro.com/?m=..."
            placeholderTextColor={COLORS.inkMuted}
          />
          <TouchableOpacity style={styles.navyBtn} onPress={handleOpenMagic}>
            <Text style={styles.navyBtnTxt}>Load Personalized Shop →</Text>
          </TouchableOpacity>
        </View>
      )}

      <Text style={styles.footerCopy}>© 2026 FieldZenPro · Custom 1-Screen Field Service Software</Text>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  container: { padding: 22, paddingTop: 58, width: "100%", maxWidth: 680, alignSelf: "center" },
  pillBrandBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.white,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 20,
    gap: 8,
  },
  brandLeft: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
  brandRightRow: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  brandIcon: { width: 36, height: 36, borderRadius: 999, backgroundColor: COLORS.navy, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  brandIconTxt: { color: "#FFF", fontWeight: "900", fontSize: 14 },
  wordmark: { fontSize: 21, fontWeight: "900" },
  topSignInBtn: { height: 36, paddingHorizontal: 13, borderRadius: 999, backgroundColor: COLORS.navySoft, borderWidth: 1.5, borderColor: COLORS.navyBorder, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  topSignInTxt: { color: COLORS.navy, fontSize: 13, fontWeight: "800" },
  topStartPill: { height: 36, paddingHorizontal: 13, borderRadius: 999, backgroundColor: COLORS.navy, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  topStartPillTxt: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  headline: { fontSize: 28, fontWeight: "800", color: COLORS.ink, lineHeight: 34, marginBottom: 10 },
  subhead: { fontSize: 16, color: COLORS.inkSecondary, lineHeight: 23, marginBottom: 22 },
  tabRow: { flexDirection: "row", backgroundColor: COLORS.slate100, borderRadius: 14, padding: 4, borderWidth: 1, borderColor: COLORS.border, marginBottom: 18 },
  tabBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  tabBtnActive: { backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border },
  tabTxt: { fontSize: 14, fontWeight: "700", color: COLORS.inkMuted },
  tabTxtActive: { color: COLORS.navy, fontWeight: "800" },
  infoBox: { backgroundColor: COLORS.greenSoft, color: COLORS.green, padding: 12, borderRadius: 12, fontWeight: "700", marginBottom: 14 },
  tenantBtn: { minHeight: 54, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.navyBorder, backgroundColor: COLORS.navySoft, justifyContent: "center", paddingHorizontal: 16, marginBottom: 10 },
  tenantTxt: { fontSize: 16, fontWeight: "800", color: COLORS.navy },
  linkBtn: { minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: 6 },
  linkTxt: { color: COLORS.navy, fontSize: 14, fontWeight: "800" },
  errorBox: { backgroundColor: COLORS.dangerSoft, color: COLORS.danger, padding: 12, borderRadius: 12, fontWeight: "700", marginBottom: 14 },
  card: { backgroundColor: COLORS.white, borderRadius: 18, padding: 22, borderWidth: 1.5, borderColor: COLORS.border },
  badge: { alignSelf: "flex-start", backgroundColor: COLORS.greenSoft, color: COLORS.green, fontSize: 11, fontWeight: "800", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, marginBottom: 10 },
  cardTitle: { fontSize: 22, fontWeight: "800", color: COLORS.ink, marginBottom: 8 },
  cardBody: { fontSize: 15, color: COLORS.inkSecondary, lineHeight: 22, marginBottom: 18 },
  label: { fontSize: 13, fontWeight: "800", color: COLORS.ink, marginBottom: 6, marginTop: 10 },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 14, fontSize: 16, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  orangeBtn: { backgroundColor: COLORS.orange, borderRadius: 14, minHeight: 58, alignItems: "center", justifyContent: "center" },
  orangeBtnTxt: { color: "#FFFFFF", fontSize: 17, fontWeight: "800" },
  navyBtn: { backgroundColor: COLORS.navy, borderRadius: 14, minHeight: 56, alignItems: "center", justifyContent: "center", marginTop: 18 },
  navyBtnTxt: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  footerCopy: { textAlign: "center", color: COLORS.inkMuted, fontSize: 12, fontWeight: "700", marginTop: 22, marginBottom: 12 },
});
