import React, { useState } from "react";
import { SafeAreaView, View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { StatusBar } from "expo-status-bar";
import { MobileAppProvider, useMobileApp } from "./src/context/MobileAppContext";
import { WelcomeAuthScreen } from "./src/screens/WelcomeAuthScreen";
import { TodayTruckScreen } from "./src/screens/TodayTruckScreen";
import { DispatchCockpitScreen } from "./src/screens/DispatchCockpitScreen";
import { MuseCopilotModal } from "./src/screens/MuseCopilotModal";
import { JobExecutionSheetScreen } from "./src/screens/JobExecutionSheetScreen";
import { SaveMobileOtpModal } from "./src/components/SaveMobileOtpModal";
import { COLORS } from "./src/theme/colors";

const MainShell: React.FC = () => {
  const {
    isAuthenticated,
    isGuest,
    companyName,
    pendingSyncCount,
    unsavedGuestChanges,
    setSaveOtpVisible,
    syncOfflineNow,
    signOut,
  } = useMobileApp();

  const [activeNav, setActiveNav] = useState<"truck" | "dispatch" | "muse">("truck");

  if (!isAuthenticated) {
    return <WelcomeAuthScreen />;
  }

  return (
    <SafeAreaView style={styles.root}>
      {/* Top Bar */}
      <View style={styles.topHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.brandSmall}>
            <Text style={{ color: COLORS.navy }}>Field</Text>
            <Text style={{ color: COLORS.orange }}>Zen</Text>
            <Text style={{ color: COLORS.navy }}>Pro</Text>
          </Text>
          <Text style={styles.companyTitle} numberOfLines={1}>
            {companyName}
          </Text>
        </View>

        {pendingSyncCount > 0 && (
          <TouchableOpacity style={styles.syncPill} onPress={syncOfflineNow}>
            <Text style={styles.syncTxt}>Sync ({pendingSyncCount})</Text>
          </TouchableOpacity>
        )}

        {isGuest && (
          <TouchableOpacity style={styles.savePill} onPress={() => setSaveOtpVisible(true)}>
            <Text style={styles.saveTxt}>Save{unsavedGuestChanges > 0 ? ` (${unsavedGuestChanges})` : ""}</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity style={styles.outBtn} onPress={signOut}>
          <Text style={styles.outTxt}>Exit</Text>
        </TouchableOpacity>
      </View>

      {/* Active Single-Screen Tab */}
      <View style={{ flex: 1 }}>
        {activeNav === "truck" && <TodayTruckScreen />}
        {activeNav === "dispatch" && <DispatchCockpitScreen />}
        {activeNav === "muse" && <MuseCopilotModal />}
      </View>

      {/* Oversized 50+ Friendly 3-Button Bottom Navigation */}
      <View style={styles.bottomBar}>
        <TouchableOpacity
          style={[styles.navBtn, activeNav === "truck" && styles.navBtnActive]}
          onPress={() => setActiveNav("truck")}
        >
          <Text style={[styles.navTxt, activeNav === "truck" && styles.navTxtActive]}>1. Truck Stops</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.navBtn, activeNav === "dispatch" && styles.navBtnActive]}
          onPress={() => setActiveNav("dispatch")}
        >
          <Text style={[styles.navTxt, activeNav === "dispatch" && styles.navTxtActive]}>2. Dispatch</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.navBtn, activeNav === "muse" && styles.navBtnActive]}
          onPress={() => setActiveNav("muse")}
        >
          <Text style={[styles.navTxt, activeNav === "muse" && styles.navTxtActive]}>3. Muse AI</Text>
        </TouchableOpacity>
      </View>

      <JobExecutionSheetScreen />
      <SaveMobileOtpModal />
    </SafeAreaView>
  );
};

export default function App() {
  return (
    <MobileAppProvider>
      <StatusBar style="dark" />
      <MainShell />
    </MobileAppProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.white },
  topHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    gap: 8,
  },
  brandSmall: { fontSize: 13, fontWeight: "900" },
  companyTitle: { fontSize: 17, fontWeight: "800", color: COLORS.ink },
  syncPill: { backgroundColor: COLORS.navySoft, borderWidth: 1, borderColor: COLORS.navyBorder, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10 },
  syncTxt: { color: COLORS.navy, fontSize: 12, fontWeight: "800" },
  savePill: { backgroundColor: COLORS.orange, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10 },
  saveTxt: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  outBtn: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: COLORS.slate100 },
  outTxt: { color: COLORS.inkSecondary, fontSize: 13, fontWeight: "700" },
  bottomBar: {
    flexDirection: "row",
    padding: 8,
    gap: 8,
    borderTopWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  navBtn: {
    flex: 1,
    minHeight: 54,
    borderRadius: 12,
    backgroundColor: COLORS.slate50,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  navBtnActive: {
    backgroundColor: COLORS.navy,
    borderColor: COLORS.navy,
  },
  navTxt: { fontSize: 14, fontWeight: "800", color: COLORS.inkSecondary },
  navTxtActive: { color: "#FFFFFF" },
});
