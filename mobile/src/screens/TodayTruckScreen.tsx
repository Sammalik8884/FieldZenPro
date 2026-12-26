import React, { useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Linking, Alert, useWindowDimensions } from "react-native";
import { COLORS } from "../theme/colors";
import { useMobileApp } from "../context/MobileAppContext";
import { mondayOf, addDays, sameDay, sanitizeCustomerName } from "../api/mobileApi";
import { trackMobileFeature } from "../services/mobileEngagementTracker";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const TodayTruckScreen: React.FC = () => {
  const {
    jobs,
    workOrdersLabel,
    updateJob,
    setSelectedJob,
    enabledModules,
    completeJobAndInvoice,
    isSimulatedOffline,
    toggleSimulatedOffline,
    pendingSyncCount,
    openSmsForCustomer,
    reviewSentJobIds,
    sendGoogleReviewForJob,
  } = useMobileApp();
  const { width } = useWindowDimensions();
  const wide = width >= 700;

  const [tab, setTab] = useState<"active" | "waiting" | "done">("active");
  const [viewMode, setViewMode] = useState<"list" | "day">("list");
  const [selectedDay, setSelectedDay] = useState<Date>(() => new Date());

  const monday = mondayOf(new Date());
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(monday, i));

  const active = jobs.filter((j) => !["Completed", "Approved", "WaitingForParts", "PendingQuote"].includes(j.status));
  const waiting = jobs.filter((j) => j.status === "WaitingForParts" || j.status === "PendingQuote");
  const done = jobs.filter((j) => j.status === "Completed" || j.status === "Approved");

  const tabJobs = tab === "active" ? active : tab === "waiting" ? waiting : done;
  const shown = (viewMode === "list" ? tabJobs : tabJobs.filter((j) => sameDay(j.scheduledDate, selectedDay))).sort(
    (a, b) => (a.sequenceOrder || 0) - (b.sequenceOrder || 0) || a.id - b.id
  );

  const dialPhone = (phone: string) => {
    if (!phone) return;
    trackMobileFeature("mobile_truck_call", "Tapped Call");
    Linking.openURL(`tel:${phone}`).catch(() => {});
  };

  const openMaps = (address: string) => {
    if (!address) return;
    trackMobileFeature("mobile_truck_directions", "Tapped Directions");
    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`).catch(() => {});
  };

  const btnStyle = (base: any) => [base, wide ? { flex: 1 } : { flexBasis: "48%", flexGrow: 1 }];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {/* Compact single-row header */}
      <View style={styles.headerCard}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.kicker} numberOfLines={1}>TRUCK SIMPLE VIEW</Text>
          <Text style={styles.title} numberOfLines={1}>Today&apos;s {workOrdersLabel}</Text>
        </View>
        <View style={styles.toggleWrap}>
          <TouchableOpacity style={[styles.toggleBtn, viewMode === "list" && styles.toggleActive]} onPress={() => setViewMode("list")}>
            <Text style={[styles.toggleTxt, viewMode === "list" && { color: "#FFFFFF" }]} numberOfLines={1}>List</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.toggleBtn, viewMode === "day" && styles.toggleActive]}
            onPress={() => {
              trackMobileFeature("mobile_truck_by_day", "Switched to By Day");
              setViewMode("day");
            }}
          >
            <Text style={[styles.toggleTxt, viewMode === "day" && { color: "#FFFFFF" }]} numberOfLines={1}>By Day</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 1-Tap Offline Basement / Dead-Zone Mode Bar */}
      <View style={[styles.offlineBar, isSimulatedOffline && styles.offlineBarActive]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.offlineTitle, isSimulatedOffline && { color: COLORS.amber }]} numberOfLines={1}>
            {isSimulatedOffline
              ? `0-SIGNAL OFFLINE MODE · ${pendingSyncCount} queued`
              : `Offline Ready (${jobs.length} stops saved on phone)`}
          </Text>
          <Text style={styles.offlineSub} numberOfLines={1}>
            {isSimulatedOffline
              ? "Start or complete stops — changes save on phone & sync automatically."
              : "Works in basements & rural dead zones with zero signal."}
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.offlineBtn, isSimulatedOffline && styles.offlineBtnReconnect]}
          onPress={async () => {
            const res = await toggleSimulatedOffline();
            if (isSimulatedOffline && res.synced > 0) {
              Alert.alert("Offline Queue Synced", `${res.synced} offline field update(s) synced cleanly.`);
            }
          }}
        >
          <Text style={[styles.offlineBtnTxt, isSimulatedOffline && { color: "#FFFFFF" }]} numberOfLines={1}>
            {isSimulatedOffline ? "Reconnect & Sync" : "Test 0-Signal"}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Filter tabs */}
      <View style={styles.filterRow}>
        <TouchableOpacity style={[styles.filterBtn, tab === "active" && styles.filterActiveNavy]} onPress={() => setTab("active")}>
          <Text style={[styles.filterTxt, tab === "active" && styles.filterTxtWhite]} numberOfLines={1}>To Do ({active.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.filterBtn, tab === "waiting" && styles.filterActiveAmber]} onPress={() => setTab("waiting")}>
          <Text style={[styles.filterTxt, tab === "waiting" && styles.filterTxtWhite]} numberOfLines={1}>Parts ({waiting.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.filterBtn, tab === "done" && styles.filterActiveGreen]} onPress={() => setTab("done")}>
          <Text style={[styles.filterTxt, tab === "done" && styles.filterTxtWhite]} numberOfLines={1}>Done ({done.length})</Text>
        </TouchableOpacity>
      </View>

      {viewMode === "day" && (
        <View style={styles.dayStrip}>
          {weekDays.map((d, i) => {
            const sel = d.toDateString() === selectedDay.toDateString();
            return (
              <TouchableOpacity key={i} style={[styles.dayPill, sel && styles.dayPillActive]} onPress={() => setSelectedDay(d)}>
                <Text style={[styles.dayName, sel && { color: "#FFFFFF" }]}>{DAY_NAMES[i]}</Text>
                <Text style={[styles.dayNum, sel && { color: "#FFFFFF" }]}>{d.getDate()}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {shown.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTxt}>No stops in this list right now.</Text>
        </View>
      ) : (
        shown.map((job) => {
          const isCompleted = job.status === "Completed" || job.status === "Approved";
          const reviewSent = reviewSentJobIds.includes(job.id);
          return (
            <View key={job.id} style={styles.jobCard}>
              <View style={styles.cardTopRow}>
                <View style={styles.woBadge}>
                  <Text style={styles.woBadgeTxt}>WO-{String(job.id).padStart(4, "0")}</Text>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  {isCompleted && reviewSent ? (
                    <View style={styles.reviewPill}>
                      <Text style={styles.reviewPillTxt}>Google Review Sent</Text>
                    </View>
                  ) : null}
                  <View style={[styles.statusBadge, isCompleted ? styles.stDone : styles.stOpen]}>
                    <Text style={[styles.statusTxt, isCompleted ? { color: COLORS.green } : { color: COLORS.navy }]}>
                      {job.status === "WaitingForParts" ? "Waiting Parts" : job.status === "NotDone" ? "Not Done" : job.status}
                    </Text>
                  </View>
                </View>
              </View>

              <Text style={styles.custName}>{job.customerName}</Text>
              <Text style={styles.desc}>{job.description}</Text>
              {job.customerAddress ? <Text style={styles.addr}>{job.customerAddress}</Text> : null}

              {/* Every action in one block: single row on tablets/landscape, tidy 2-column grid on phones */}
              <View style={styles.btnGrid}>
                <TouchableOpacity style={btnStyle(styles.outlineBigBtn)} onPress={() => dialPhone(job.customerPhone)}>
                  <Text style={styles.outlineBigTxt} numberOfLines={1}>Call</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={btnStyle(styles.smsBigBtn)}
                  onPress={() =>
                    openSmsForCustomer({
                      customerId: job.customerId,
                      customerName: sanitizeCustomerName(job.customerName),
                      phone: job.customerPhone || "(207) 555-0148",
                      workOrderId: job.id,
                    })
                  }
                >
                  <Text style={styles.smsBigTxt} numberOfLines={1}>2-Way SMS</Text>
                </TouchableOpacity>
                <TouchableOpacity style={btnStyle(styles.outlineBigBtn)} onPress={() => openMaps(job.customerAddress)}>
                  <Text style={styles.outlineBigTxt} numberOfLines={1}>Directions</Text>
                </TouchableOpacity>
                {job.status !== "InProgress" && !isCompleted ? (
                  <TouchableOpacity
                    style={btnStyle(styles.navyBigBtn)}
                    onPress={() => {
                      trackMobileFeature("mobile_truck_checkin", "Tapped Start / Check In");
                      updateJob(job.id, { status: "InProgress" });
                    }}
                  >
                    <Text style={styles.whiteBigTxt} numberOfLines={1}>1. Start</Text>
                  </TouchableOpacity>
                ) : null}
                {!isCompleted ? (
                  <TouchableOpacity
                    style={btnStyle(styles.greenBigBtn)}
                    onPress={() => completeJobAndInvoice(job.id, job.technicianNotes || "Completed from Truck Simple View")}
                  >
                    <Text style={styles.whiteBigTxt} numberOfLines={1}>Complete</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={btnStyle(styles.reviewBigBtn)}
                    onPress={async () => {
                      const msg = await sendGoogleReviewForJob(job.id);
                      Alert.alert("Google Review SMS", msg);
                    }}
                  >
                    <Text style={styles.reviewBigTxt} numberOfLines={1}>
                      {reviewSent ? "Resend Review" : "Send Review"}
                    </Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={btnStyle(styles.orangeBigBtn)}
                  onPress={() => {
                    trackMobileFeature("mobile_truck_details", "Opened job sheet");
                    setSelectedJob(job);
                  }}
                >
                  <Text style={styles.whiteBigTxt} numberOfLines={1}>
                    {enabledModules.checklists ? "Photos & Checklist" : "Photos & Details"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  content: { padding: 12, paddingBottom: 28, width: "100%", maxWidth: 760, alignSelf: "center" },
  headerCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: COLORS.white, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  kicker: { fontSize: 11, fontWeight: "800", color: COLORS.orangeText, letterSpacing: 0.6 },
  title: { fontSize: 22, fontWeight: "800", color: COLORS.ink },
  toggleWrap: { flexDirection: "row", backgroundColor: COLORS.slate100, borderRadius: 12, padding: 3, borderWidth: 1, borderColor: COLORS.border, flexShrink: 0 },
  toggleBtn: { paddingHorizontal: 14, height: 40, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  toggleActive: { backgroundColor: COLORS.navy },
  toggleTxt: { fontSize: 14, fontWeight: "800", color: COLORS.ink },
  offlineBar: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: COLORS.greenSoft, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1.5, borderColor: COLORS.greenBorder, marginBottom: 10 },
  offlineBarActive: { backgroundColor: COLORS.amberSoft, borderColor: COLORS.amber },
  offlineTitle: { fontSize: 13, fontWeight: "900", color: COLORS.green },
  offlineSub: { fontSize: 12, fontWeight: "600", color: COLORS.inkSecondary, marginTop: 1 },
  offlineBtn: { backgroundColor: COLORS.white, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 10, paddingHorizontal: 12, height: 38, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  offlineBtnReconnect: { backgroundColor: COLORS.amber, borderColor: COLORS.amber },
  offlineBtnTxt: { fontSize: 12, fontWeight: "800", color: COLORS.navy },
  filterRow: { flexDirection: "row", gap: 8, marginBottom: 10 },
  filterBtn: { flex: 1, minHeight: 50, borderRadius: 13, backgroundColor: COLORS.white, borderWidth: 1.5, borderColor: COLORS.border, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  filterActiveNavy: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  filterActiveAmber: { backgroundColor: COLORS.amber, borderColor: COLORS.amber },
  filterActiveGreen: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  filterTxt: { fontSize: 14, fontWeight: "800", color: COLORS.ink },
  filterTxtWhite: { color: "#FFFFFF" },
  dayStrip: { flexDirection: "row", gap: 6, marginBottom: 10 },
  dayPill: { flex: 1, minHeight: 52, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: "center", justifyContent: "center" },
  dayPillActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  dayName: { fontSize: 11, fontWeight: "800", color: COLORS.inkMuted },
  dayNum: { fontSize: 16, fontWeight: "900", color: COLORS.ink },
  emptyBox: { backgroundColor: COLORS.white, borderRadius: 16, padding: 32, alignItems: "center", borderWidth: 1.5, borderColor: COLORS.border },
  emptyTxt: { fontSize: 16, fontWeight: "700", color: COLORS.inkMuted },
  jobCard: { backgroundColor: COLORS.white, borderRadius: 18, padding: 14, borderWidth: 2, borderColor: COLORS.border, marginBottom: 12 },
  cardTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 6 },
  woBadge: { backgroundColor: COLORS.navy, paddingHorizontal: 11, paddingVertical: 5, borderRadius: 8 },
  woBadgeTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 13 },
  reviewPill: { backgroundColor: COLORS.greenSoft, borderWidth: 1, borderColor: COLORS.greenBorder, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99 },
  reviewPillTxt: { fontSize: 11, fontWeight: "800", color: COLORS.green },
  statusBadge: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: 99, borderWidth: 1 },
  stOpen: { backgroundColor: COLORS.navySoft, borderColor: COLORS.navyBorder },
  stDone: { backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
  statusTxt: { fontSize: 13, fontWeight: "800" },
  custName: { fontSize: 20, fontWeight: "800", color: COLORS.ink, marginBottom: 3 },
  desc: { fontSize: 16, color: COLORS.inkSecondary, lineHeight: 22, marginBottom: 4 },
  addr: { fontSize: 14, color: COLORS.inkMuted, fontWeight: "600", marginBottom: 8 },
  btnGrid: { flexDirection: "row", gap: 8, marginTop: 6, flexWrap: "wrap" },
  outlineBigBtn: { minHeight: 52, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  outlineBigTxt: { fontSize: 15, fontWeight: "800", color: COLORS.ink },
  smsBigBtn: { minHeight: 52, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.navyBorder, backgroundColor: COLORS.navySoft, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  smsBigTxt: { fontSize: 15, fontWeight: "800", color: COLORS.navy },
  reviewBigBtn: { minHeight: 52, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.greenBorder, backgroundColor: COLORS.greenSoft, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  reviewBigTxt: { fontSize: 15, fontWeight: "800", color: COLORS.green },
  navyBigBtn: { minHeight: 52, borderRadius: 12, backgroundColor: COLORS.navy, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  greenBigBtn: { minHeight: 52, borderRadius: 12, backgroundColor: COLORS.green, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  orangeBigBtn: { minHeight: 52, borderRadius: 12, backgroundColor: COLORS.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  whiteBigTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
