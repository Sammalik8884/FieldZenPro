import React from "react";
import { SafeAreaView, View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { StatusBar } from "expo-status-bar";
import { MobileAppProvider, useMobileApp, MobileTab } from "./src/context/MobileAppContext";
import { WelcomeAuthScreen } from "./src/screens/WelcomeAuthScreen";
import { TodayTruckScreen } from "./src/screens/TodayTruckScreen";
import { DispatchCockpitScreen } from "./src/screens/DispatchCockpitScreen";
import { QuotesSmsScreen } from "./src/screens/QuotesSmsScreen";
import { InvoicesReportScreen } from "./src/screens/InvoicesReportScreen";
import { MuseCopilotModal } from "./src/screens/MuseCopilotModal";
import { JobExecutionSheetScreen } from "./src/screens/JobExecutionSheetScreen";
import { SaveMobileOtpModal } from "./src/components/SaveMobileOtpModal";
import { CustomerSmsModal } from "./src/components/CustomerSmsModal";
import { COLORS } from "./src/theme/colors";

const MainShell: React.FC = () => {
  const {
    isAuthenticated,
    isGuest,
    isTechOnly,
    enabledModules,
    companyName,
    pendingSyncCount,
    isSimulatedOffline,
    toggleSimulatedOffline,
    unsavedGuestChanges,
    setSaveOtpVisible,
    syncOfflineNow,
    signOut,
    activeTab,
    setActiveTab,
    unreadSmsCount,
  } = useMobileApp();

  if (!isAuthenticated) {
    return <WelcomeAuthScreen />;
  }

  const tabs: { key: MobileTab; label: string }[] = [{ key: "truck", label: "Stops" }];
  if (!isTechOnly) {
    tabs.push({ key: "dispatch", label: "Dispatch" });
    tabs.push({ key: "quotes", label: unreadSmsCount > 0 ? `Quotes (${unreadSmsCount})` : "Quotes & SMS" });
    tabs.push({ key: "billing", label: "Billing" });
    if (enabledModules.museAi) tabs.push({ key: "muse", label: "Muse AI" });
  } else if (enabledModules.quotes) {
    tabs.push({ key: "quotes", label: unreadSmsCount > 0 ? `Quotes (${unreadSmsCount})` : "Quotes & SMS" });
  }
  const tab: MobileTab = tabs.some((t) => t.key === activeTab) ? activeTab : "truck";

  return (
    <SafeAreaView style={styles.root}>
      {/* Detached Floating Rounded Pill Navbar (matches FieldZenPro Web) */}
      <View style={styles.pillShell}>
        <View style={styles.pillNav}>
          <View style={styles.fzBadge}>
            <Text style={styles.fzBadgeTxt}>FZ</Text>
          </View>
          <Text style={styles.titleLine} numberOfLines={1}>
            <Text style={{ color: COLORS.navy }}>Field</Text>
            <Text style={{ color: COLORS.orange }}>Zen</Text>
            <Text style={{ color: COLORS.navy }}>Pro</Text>
            <Text style={styles.titleDot}> · </Text>
            <Text style={styles.companyTxt}>{companyName}</Text>
          </Text>

          {(isSimulatedOffline || pendingSyncCount > 0) && (
            <TouchableOpacity
              style={[styles.syncPill, isSimulatedOffline && styles.offlinePill]}
              onPress={() => (isSimulatedOffline ? toggleSimulatedOffline() : syncOfflineNow())}
            >
              <Text style={[styles.syncTxt, isSimulatedOffline && styles.offlineTxt]} numberOfLines={1}>
                {isSimulatedOffline ? `Offline (${pendingSyncCount})` : `Sync (${pendingSyncCount})`}
              </Text>
            </TouchableOpacity>
          )}

          {isGuest && (
            <TouchableOpacity style={styles.savePill} onPress={() => setSaveOtpVisible(true)}>
              <Text style={styles.saveTxt} numberOfLines={1}>
                Save{unsavedGuestChanges > 0 ? ` (${unsavedGuestChanges})` : ""}
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity style={[styles.outBtn, isGuest && styles.signInPill]} onPress={signOut}>
            <Text style={[styles.outTxt, isGuest && styles.signInPillTxt]} numberOfLines={1}>
              {isGuest ? "Sign In" : "Exit"}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Active centered screen */}
      <View style={styles.screenWrap}>
        {tab === "truck" && <TodayTruckScreen />}
        {tab === "dispatch" && <DispatchCockpitScreen />}
        {tab === "quotes" && <QuotesSmsScreen />}
        {tab === "billing" && <InvoicesReportScreen />}
        {tab === "muse" && <MuseCopilotModal />}
      </View>

      {/* Oversized, single-line centered bottom navigation */}
      <View style={styles.bottomOuter}>
        <View style={styles.bottomBar}>
          {tabs.map((t) => (
            <TouchableOpacity key={t.key} style={[styles.navBtn, tab === t.key && styles.navBtnActive]} onPress={() => setActiveTab(t.key)}>
              <Text style={[styles.navTxt, tab === t.key && styles.navTxtActive]} numberOfLines={1}>
                {t.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <JobExecutionSheetScreen />
      <CustomerSmsModal />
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
  root: { flex: 1, backgroundColor: COLORS.slate50 },
  pillShell: {
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 6,
    backgroundColor: COLORS.slate50,
    alignItems: "center",
  },
  pillNav: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    maxWidth: 960,
    height: 52,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    gap: 7,
  },
  fzBadge: { width: 32, height: 32, borderRadius: 999, backgroundColor: COLORS.navy, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  fzBadgeTxt: { color: "#FFFFFF", fontWeight: "900", fontSize: 12 },
  titleLine: { flex: 1, fontSize: 15.5, fontWeight: "900", minWidth: 0 },
  titleDot: { color: COLORS.inkMuted, fontWeight: "700" },
  companyTxt: { color: COLORS.ink, fontWeight: "800", fontSize: 14.5 },
  syncPill: { backgroundColor: COLORS.navySoft, borderWidth: 1, borderColor: COLORS.navyBorder, paddingHorizontal: 10, height: 34, borderRadius: 999, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  syncTxt: { color: COLORS.navy, fontSize: 11.5, fontWeight: "800" },
  offlinePill: { backgroundColor: COLORS.amberSoft, borderColor: COLORS.amber },
  offlineTxt: { color: COLORS.amber },
  savePill: { backgroundColor: COLORS.orange, paddingHorizontal: 12, height: 34, borderRadius: 999, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  saveTxt: { color: "#FFFFFF", fontSize: 12.5, fontWeight: "800" },
  outBtn: { paddingHorizontal: 12, height: 34, borderRadius: 999, backgroundColor: COLORS.slate100, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  outTxt: { color: COLORS.inkSecondary, fontSize: 12.5, fontWeight: "800" },
  signInPill: { backgroundColor: COLORS.navySoft, borderWidth: 1.5, borderColor: COLORS.navyBorder },
  signInPillTxt: { color: COLORS.navy, fontWeight: "800" },
  screenWrap: { flex: 1, width: "100%", maxWidth: 960, alignSelf: "center" },
  bottomOuter: { borderTopWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: "center" },
  bottomBar: {
    flexDirection: "row",
    width: "100%",
    maxWidth: 960,
    padding: 8,
    gap: 6,
    backgroundColor: COLORS.white,
  },
  navBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: COLORS.slate50,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  navBtnActive: {
    backgroundColor: COLORS.navy,
    borderColor: COLORS.navy,
  },
  navTxt: { fontSize: 12.5, fontWeight: "800", color: COLORS.inkSecondary },
  navTxtActive: { color: "#FFFFFF" },
});
