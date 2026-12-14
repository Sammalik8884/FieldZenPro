import React, { useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Linking } from "react-native";
import { COLORS } from "../theme/colors";
import { useMobileApp } from "../context/MobileAppContext";

export const TodayTruckScreen: React.FC = () => {
  const { jobs, workOrdersLabel, updateJob, setSelectedJob } = useMobileApp();
  const [tab, setTab] = useState<"active" | "waiting" | "done">("active");

  const active = jobs.filter((j) => !["Completed", "Approved", "WaitingForParts", "PendingQuote"].includes(j.status));
  const waiting = jobs.filter((j) => j.status === "WaitingForParts" || j.status === "PendingQuote");
  const done = jobs.filter((j) => j.status === "Completed" || j.status === "Approved");

  const shown = tab === "active" ? active : tab === "waiting" ? waiting : done;

  const dialPhone = (phone: string) => {
    if (!phone) return;
    Linking.openURL(`tel:${phone}`).catch(() => {});
  };

  const openMaps = (address: string) => {
    if (!address) return;
    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`).catch(() => {});
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.headerCard}>
        <Text style={styles.kicker}>50+ FRIENDLY TRUCK SIMPLE VIEW</Text>
        <Text style={styles.title}>Today&apos;s {workOrdersLabel}</Text>
        <Text style={styles.sub}>Oversized buttons for the truck cab — zero hidden drawers or scrolling mazes.</Text>
      </View>

      {/* Big 54px Filter Tabs */}
      <View style={styles.filterRow}>
        <TouchableOpacity style={[styles.filterBtn, tab === "active" && styles.filterActiveNavy]} onPress={() => setTab("active")}>
          <Text style={[styles.filterTxt, tab === "active" && styles.filterTxtWhite]}>To Do ({active.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.filterBtn, tab === "waiting" && styles.filterActiveAmber]} onPress={() => setTab("waiting")}>
          <Text style={[styles.filterTxt, tab === "waiting" && styles.filterTxtWhite]}>Parts ({waiting.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.filterBtn, tab === "done" && styles.filterActiveGreen]} onPress={() => setTab("done")}>
          <Text style={[styles.filterTxt, tab === "done" && styles.filterTxtWhite]}>Done ({done.length})</Text>
        </TouchableOpacity>
      </View>

      {shown.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTxt}>No stops in this tab right now.</Text>
        </View>
      ) : (
        shown.map((job) => (
          <View key={job.id} style={styles.jobCard}>
            <View style={styles.cardTopRow}>
              <View style={styles.woBadge}>
                <Text style={styles.woBadgeTxt}>WO-{String(job.id).padStart(4, "0")}</Text>
              </View>
              <View style={[styles.statusBadge, job.status === "Completed" ? styles.stDone : styles.stOpen]}>
                <Text style={[styles.statusTxt, job.status === "Completed" ? { color: COLORS.green } : { color: COLORS.navy }]}>
                  {job.status === "WaitingForParts" ? "Waiting Parts" : job.status}
                </Text>
              </View>
            </View>

            <Text style={styles.custName}>{job.customerName}</Text>
            <Text style={styles.desc}>{job.description}</Text>
            {job.customerAddress ? <Text style={styles.addr}>{job.customerAddress}</Text> : null}

            {/* Row 1: 1-Tap Call & 1-Tap GPS Directions */}
            <View style={styles.btnGrid}>
              <TouchableOpacity style={styles.outlineBigBtn} onPress={() => dialPhone(job.customerPhone)}>
                <Text style={styles.outlineBigTxt}>Call Client</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.outlineBigBtn} onPress={() => openMaps(job.customerAddress)}>
                <Text style={styles.outlineBigTxt}>GPS Map</Text>
              </TouchableOpacity>
            </View>

            {/* Row 2: 1-Tap Check-In / Complete / Open Single-Screen Checklist Sheet */}
            <View style={styles.btnGrid}>
              {job.status !== "InProgress" && job.status !== "Completed" ? (
                <TouchableOpacity
                  style={styles.navyBigBtn}
                  onPress={() => updateJob(job.id, { status: "InProgress" })}
                >
                  <Text style={styles.whiteBigTxt}>1. Check In</Text>
                </TouchableOpacity>
              ) : null}

              {job.status !== "Completed" ? (
                <TouchableOpacity
                  style={styles.greenBigBtn}
                  onPress={() => updateJob(job.id, { status: "Completed" })}
                >
                  <Text style={styles.whiteBigTxt}>Quick Complete</Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity style={styles.orangeBigBtn} onPress={() => setSelectedJob(job)}>
                <Text style={styles.whiteBigTxt}>Checklist &amp; Photo</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  content: { padding: 16, paddingBottom: 34 },
  headerCard: { backgroundColor: COLORS.white, borderRadius: 16, padding: 16, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 14 },
  kicker: { fontSize: 11, fontWeight: "800", color: COLORS.orangeText, letterSpacing: 0.6 },
  title: { fontSize: 24, fontWeight: "800", color: COLORS.ink, marginTop: 2 },
  sub: { fontSize: 14, color: COLORS.inkSecondary, marginTop: 3 },
  filterRow: { flexDirection: "row", gap: 8, marginBottom: 14 },
  filterBtn: { flex: 1, minHeight: 52, borderRadius: 13, backgroundColor: COLORS.white, borderWidth: 1.5, borderColor: COLORS.border, alignItems: "center", justifyContent: "center" },
  filterActiveNavy: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  filterActiveAmber: { backgroundColor: COLORS.amber, borderColor: COLORS.amber },
  filterActiveGreen: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  filterTxt: { fontSize: 14, fontWeight: "800", color: COLORS.ink },
  filterTxtWhite: { color: "#FFFFFF" },
  emptyBox: { backgroundColor: COLORS.white, borderRadius: 16, padding: 32, alignItems: "center", borderWidth: 1.5, borderColor: COLORS.border },
  emptyTxt: { fontSize: 16, fontWeight: "700", color: COLORS.inkMuted },
  jobCard: { backgroundColor: COLORS.white, borderRadius: 18, padding: 18, borderWidth: 2, borderColor: COLORS.border, marginBottom: 14 },
  cardTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  woBadge: { backgroundColor: COLORS.navy, paddingHorizontal: 11, paddingVertical: 5, borderRadius: 8 },
  woBadgeTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 13 },
  statusBadge: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: 99, borderWidth: 1 },
  stOpen: { backgroundColor: COLORS.navySoft, borderColor: COLORS.navyBorder },
  stDone: { backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
  statusTxt: { fontSize: 13, fontWeight: "800" },
  custName: { fontSize: 21, fontWeight: "800", color: COLORS.ink, marginBottom: 4 },
  desc: { fontSize: 16, color: COLORS.inkSecondary, lineHeight: 22, marginBottom: 6 },
  addr: { fontSize: 14, color: COLORS.inkMuted, fontWeight: "600", marginBottom: 12 },
  btnGrid: { flexDirection: "row", gap: 8, marginTop: 8, flexWrap: "wrap" },
  outlineBigBtn: { flex: 1, minHeight: 52, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  outlineBigTxt: { fontSize: 15, fontWeight: "800", color: COLORS.ink },
  navyBigBtn: { flex: 1, minHeight: 54, borderRadius: 12, backgroundColor: COLORS.navy, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  greenBigBtn: { flex: 1, minHeight: 54, borderRadius: 12, backgroundColor: COLORS.green, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  orangeBigBtn: { flex: 1, minHeight: 54, borderRadius: 12, backgroundColor: COLORS.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  whiteBigTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
