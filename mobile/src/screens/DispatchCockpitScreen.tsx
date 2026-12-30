import React, { useState, useMemo } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Modal, ActivityIndicator, Alert, Share } from "react-native";
import { COLORS } from "../theme/colors";
import { useMobileApp } from "../context/MobileAppContext";
import {
  mobileApi,
  MobileWorkOrder,
  computeLocalBuildWeekPlan,
  mondayOf,
  addDays,
  dayIso9,
  sameDay,
  SAMPLE_MOBILE_CSV_TEXT,
  SAMPLE_MOBILE_PRODUCTS_CSV_TEXT,
  sanitizeCustomerName,
} from "../api/mobileApi";
import { trackMobileFeature } from "../services/mobileEngagementTracker";

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtShort = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;

type DayKey = "unsched" | 0 | 1 | 2 | 3 | 4 | 5;

export const DispatchCockpitScreen: React.FC = () => {
  const {
    jobs,
    customers,
    technicians,
    addCrewMember,
    isGuest,
    createQuickJob,
    updateJob,
    reorderStop,
    applyBuildWeekPlan,
    markNotDone,
    importSampleCsvStops,
    openSmsForCustomer,
  } = useMobileApp();

  const [view, setView] = useState<"week" | "all">("week");
  const [weekStart, setWeekStart] = useState<Date>(() => mondayOf(new Date()));
  const [dayKey, setDayKey] = useState<DayKey>(() => {
    const idx = (new Date().getDay() + 6) % 7;
    return idx <= 5 ? (idx as DayKey) : "unsched";
  });

  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custAddr, setCustAddr] = useState("");
  const [custSearch, setCustSearch] = useState("");
  const [desc, setDesc] = useState("");
  const [techName, setTechName] = useState(technicians[0]?.fullName || "Mike Reynolds");
  const [showCreator, setShowCreator] = useState(false);

  // Add Crew Member form (role defaults to Technician)
  const [showCrewForm, setShowCrewForm] = useState(false);
  const [crewFullName, setCrewFullName] = useState("");
  const [crewEmail, setCrewEmail] = useState("");
  const [crewPassword, setCrewPassword] = useState("");
  const [crewRole, setCrewRole] = useState<"Technician" | "Manager" | "Engineer">("Technician");
  const [crewBusy, setCrewBusy] = useState(false);

  const matchingCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    const list = customers.map((c) => ({ ...c, name: sanitizeCustomerName(c.name) }));
    if (!q) return list.slice(0, 5);
    return list
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.phone || "").toLowerCase().includes(q) ||
          (c.address || "").toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [customers, custSearch]);

  // Build Week modal
  const [buildOpen, setBuildOpen] = useState(false);
  const [buildLoading, setBuildLoading] = useState(false);
  const [buildCandidates, setBuildCandidates] = useState<MobileWorkOrder[]>([]);
  const [buildOutliers, setBuildOutliers] = useState<number[]>([]);
  const [buildReason, setBuildReason] = useState("");
  const [buildSelected, setBuildSelected] = useState<number[]>([]);
  const [buildBusy, setBuildBusy] = useState(false);

  const openJobs = jobs.filter((j) => j.status !== "Completed" && j.status !== "Approved");
  const unsched = openJobs.filter((j) => !j.scheduledDate);
  const dayDates = Array.from({ length: 6 }, (_, i) => addDays(weekStart, i));

  const jobsForDay = (i: number) =>
    jobs
      .filter((j) => sameDay(j.scheduledDate, dayDates[i]))
      .sort((a, b) => (a.sequenceOrder || 0) - (b.sequenceOrder || 0) || a.id - b.id);

  const shown: MobileWorkOrder[] = useMemo(
    () => (dayKey === "unsched" ? unsched : jobsForDay(dayKey as number)),
    [jobs, dayKey, weekStart]
  );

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

  const assignDay = async (job: MobileWorkOrder, target: number | "unsched") => {
    trackMobileFeature("mobile_dispatch_assign_day", "Assigned a stop to a day");
    if (target === "unsched") {
      await updateJob(job.id, { scheduledDate: null, sequenceOrder: 1 });
      return;
    }
    const date = dayDates[target];
    const count = jobs.filter((j) => j.id !== job.id && sameDay(j.scheduledDate, date)).length;
    await updateJob(job.id, {
      scheduledDate: dayIso9(date),
      sequenceOrder: count + 1,
      status: job.status === "Created" && job.technicianName ? "Assigned" : job.status,
    });
  };

  const assignTech = async (job: MobileWorkOrder, t: { id: string; fullName: string }) => {
    trackMobileFeature("mobile_dispatch_assign_tech", "Assigned a technician");
    await updateJob(job.id, {
      technicianId: t.id,
      technicianName: t.fullName,
      status: job.status === "Created" ? "Assigned" : job.status,
    });
  };

  // ───────── Build Week ─────────
  const openBuildWeek = async () => {
    trackMobileFeature("mobile_build_week_open", "Opened Build Week");
    setBuildOpen(true);
    setBuildLoading(true);
    let candidates: MobileWorkOrder[] = [];
    let outliers: number[] = [];
    let reason = "";
    let usedCloud = false;

    if (!isGuest) {
      try {
        const raw = await mobileApi.request<any>("/muse/routing-candidates");
        if (Array.isArray(raw) && raw.length > 0) {
          candidates = raw.map((r: any) => {
            const local = jobs.find((j) => j.id === r.id);
            return (
              local || {
                id: r.id,
                description: r.description || "",
                status: r.status || "Created",
                scheduledDate: r.scheduledDate || null,
                customerName: r.customerName || "Service Client",
                customerPhone: r.phone || "",
                customerAddress: r.address || "",
              }
            );
          });
          try {
            const out = await mobileApi.request<any>("/muse/identify-outliers", "POST", raw);
            outliers = Array.isArray(out?.outlierIds) ? out.outlierIds : [];
            reason = typeof out?.reasoning === "string" ? out.reasoning : "";
          } catch {
            /* fall back to local reasoning below */
          }
          usedCloud = true;
        }
      } catch {
        /* offline or not permitted: use the local planner */
      }
    }

    if (!usedCloud) {
      const plan = computeLocalBuildWeekPlan(jobs);
      candidates = plan.candidates;
      outliers = plan.outlierIds;
      reason = plan.reasoning;
    } else if (!reason) {
      reason = outliers.length ? "Some stops are far from your main cluster and will get their own day." : "All of your stops are clustered tightly together. No route outliers found.";
    }

    setBuildCandidates(candidates);
    setBuildOutliers(outliers);
    setBuildReason(reason);
    setBuildSelected(candidates.map((c) => c.id));
    setBuildLoading(false);
  };

  const toggleSelected = (id: number) => setBuildSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const runBuildWeek = async () => {
    if (buildSelected.length === 0) return;
    setBuildBusy(true);
    try {
      await applyBuildWeekPlan(buildSelected, buildOutliers, weekStart);
      setBuildOpen(false);
      setView("week");
      setDayKey(0);
    } finally {
      setBuildBusy(false);
    }
  };

  const renderStop = (job: MobileWorkOrder, scheduledDay: boolean) => {
    const isDone = job.status === "Completed" || job.status === "Approved";
    return (
      <View key={job.id} style={styles.rowCard}>
        <View style={styles.rowTop}>
          {scheduledDay && <Text style={styles.seqBadge}>#{job.sequenceOrder || 1}</Text>}
          <Text style={styles.woId} numberOfLines={1}>
            WO-{String(job.id).padStart(4, "0")} &middot; {job.customerName}
          </Text>
          <Text style={styles.status} numberOfLines={1}>{job.status === "NotDone" ? "Not Done" : job.status}</Text>
        </View>
        <Text style={styles.descTxt}>{job.description}</Text>
        {job.isPriority && !job.scheduledDate ? <Text style={styles.priorityTag}>PRIORITY</Text> : null}

        {!isDone && (
          <>
            <Text style={styles.assignLbl}>Move to day:</Text>
            <View style={styles.techRow}>
              <TouchableOpacity style={[styles.chip, !job.scheduledDate && styles.chipActive]} onPress={() => assignDay(job, "unsched")}>
                <Text style={[styles.chipTxt, !job.scheduledDate && { color: "#FFF" }]}>Unsched</Text>
              </TouchableOpacity>
              {dayDates.map((d, i) => {
                const sel = sameDay(job.scheduledDate, d);
                return (
                  <TouchableOpacity key={i} style={[styles.chip, sel && styles.chipActive]} onPress={() => assignDay(job, i)}>
                    <Text style={[styles.chipTxt, sel && { color: "#FFF" }]}>{DAY_LABELS[i]}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.assignLbl}>Technician:</Text>
            <View style={styles.techRow}>
              {technicians.map((t) => {
                const selected = job.technicianName === t.fullName;
                return (
                  <TouchableOpacity key={t.id} style={[styles.chip, selected && styles.chipActive]} onPress={() => assignTech(job, t)}>
                    <Text style={[styles.chipTxt, selected && { color: "#FFF" }]}>{t.fullName.split(" ")[0]}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.actionRow}>
              {scheduledDay && (
                <>
                  <TouchableOpacity style={styles.smallBtn} onPress={() => reorderStop(job.id, -1)}>
                    <Text style={styles.smallBtnTxt}>▲ Up</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.smallBtn} onPress={() => reorderStop(job.id, 1)}>
                    <Text style={styles.smallBtnTxt}>▼ Down</Text>
                  </TouchableOpacity>
                </>
              )}
              <TouchableOpacity
                style={[styles.smallBtn, { borderColor: COLORS.navyBorder, backgroundColor: COLORS.navySoft }]}
                onPress={() =>
                  openSmsForCustomer({
                    customerId: job.customerId,
                    customerName: sanitizeCustomerName(job.customerName),
                    phone: job.customerPhone || "(207) 555-0148",
                    workOrderId: job.id,
                  })
                }
              >
                <Text style={[styles.smallBtnTxt, { color: COLORS.navy }]}>2-Way SMS</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.smallBtn, { borderColor: COLORS.orangeBorder, backgroundColor: COLORS.orangeSoft }]} onPress={() => markNotDone(job.id)}>
                <Text style={[styles.smallBtnTxt, { color: COLORS.orangeText }]}>Not Done</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </View>
    );
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {/* Single-line header */}
      <View style={styles.headRow}>
        <Text style={styles.title} numberOfLines={1}>Dispatch ({jobs.length})</Text>
        <TouchableOpacity style={styles.buildBtn} onPress={openBuildWeek}>
          <Text style={styles.addBtnTxt} numberOfLines={1}>Build Week</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.addBtn} onPress={() => setShowCreator((v) => !v)}>
          <Text style={styles.addBtnTxt} numberOfLines={1}>{showCreator ? "Close" : "+ New Job"}</Text>
        </TouchableOpacity>
      </View>

      {/* 1-Tap Sample CSV Import & Crew Bar */}
      <View style={styles.csvBar}>
        <TouchableOpacity
          style={styles.csvImportBtn}
          onPress={async () => {
            const count = await importSampleCsvStops();
            if (count > 0) {
              Alert.alert("Sample CSV Imported", `Imported ${count} sample customer stop(s) onto your dispatch board!`);
            } else {
              Alert.alert("Already Imported", "All 6 sample CSV stops are already on your board.");
            }
          }}
        >
          <Text style={styles.csvImportTxt} numberOfLines={1}>1-Click Test CSV (6 Stops)</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.csvShareBtn}
          onPress={() => {
            setCrewRole("Technician");
            setShowCrewForm((v) => !v);
          }}
        >
          <Text style={[styles.csvShareTxt, { color: COLORS.navy }]} numberOfLines={1}>
            {showCrewForm ? "Close" : "+ Crew"}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.csvShareBtn}
          onPress={() => {
            trackMobileFeature("mobile_download_sample_csv", "Shared Customer Sample CSV template");
            Share.share({ title: "fieldzenpro-customers-sample.csv", message: SAMPLE_MOBILE_CSV_TEXT }).catch(() => {});
          }}
        >
          <Text style={styles.csvShareTxt} numberOfLines={1}>Cust .CSV</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.csvShareBtn}
          onPress={() => {
            trackMobileFeature("mobile_download_products_sample_csv", "Shared Products & Services Sample CSV template");
            Share.share({ title: "fieldzenpro-products-services-sample.csv", message: SAMPLE_MOBILE_PRODUCTS_CSV_TEXT }).catch(() => {});
          }}
        >
          <Text style={styles.csvShareTxt} numberOfLines={1}>Items .CSV</Text>
        </TouchableOpacity>
      </View>

      {showCrewForm && (
        <View style={styles.creatorCard}>
          <Text style={styles.secTitle}>Add Crew Member (Default Role: Technician)</Text>
          <TextInput
            style={styles.input}
            value={crewFullName}
            onChangeText={setCrewFullName}
            placeholder="Technician Full Name (e.g. Jake Miller)"
            placeholderTextColor={COLORS.inkMuted}
          />
          <TextInput
            style={styles.input}
            value={crewEmail}
            onChangeText={setCrewEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="Work Email (tech@yourshop.com)"
            placeholderTextColor={COLORS.inkMuted}
          />
          <TextInput
            style={styles.input}
            value={crewPassword}
            onChangeText={setCrewPassword}
            secureTextEntry
            placeholder="Temporary Password (optional in trial)"
            placeholderTextColor={COLORS.inkMuted}
          />
          <Text style={styles.assignLbl}>Role (Technician is default):</Text>
          <View style={styles.techRow}>
            {(["Technician", "Manager", "Engineer"] as const).map((r) => (
              <TouchableOpacity
                key={r}
                style={[styles.chip, crewRole === r && styles.chipActive]}
                onPress={() => setCrewRole(r)}
              >
                <Text style={[styles.chipTxt, crewRole === r && { color: "#FFF" }]}>{r}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity
            style={[styles.submitBtn, crewBusy && { opacity: 0.6 }]}
            disabled={crewBusy}
            onPress={async () => {
              if (!crewFullName.trim() || (!isGuest && !crewEmail.includes("@"))) {
                Alert.alert("Details Needed", "Enter the crew member's full name and work email.");
                return;
              }
              setCrewBusy(true);
              try {
                const msg = await addCrewMember({
                  fullName: crewFullName,
                  email: crewEmail || "tech@yourshop.com",
                  password: crewPassword || "TechPass#2026",
                  role: crewRole,
                });
                setTechName(crewFullName.trim());
                setCrewFullName("");
                setCrewEmail("");
                setCrewPassword("");
                setCrewRole("Technician");
                setShowCrewForm(false);
                Alert.alert("Crew Member Added", msg);
              } catch (e: any) {
                Alert.alert("Could not add user", e?.message || "Please check email & password strength.");
              } finally {
                setCrewBusy(false);
              }
            }}
          >
            {crewBusy ? <ActivityIndicator color="#FFF" /> : <Text style={styles.submitTxt}>Add {crewRole} to Shop</Text>}
          </TouchableOpacity>
        </View>
      )}

      {showCreator && (
        <View style={styles.creatorCard}>
          <Text style={styles.secTitle}>Create Customer &amp; Dispatch Stop Together</Text>
          {customers.length > 0 && (
            <View style={styles.searchPickerBox}>
              <Text style={styles.assignLbl}>Search &amp; Pick Existing Customer (or type new below):</Text>
              <TextInput
                style={styles.searchInput}
                value={custSearch}
                onChangeText={setCustSearch}
                placeholder="Search customer by name, phone, or address..."
                placeholderTextColor={COLORS.inkMuted}
              />
              <View style={styles.techRow}>
                {matchingCustomers.map((c) => {
                  const isPicked = custName.trim().toLowerCase() === c.name.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={[styles.chip, isPicked && styles.chipActive]}
                      onPress={() => {
                        setCustName(c.name);
                        setCustPhone(c.phone || "");
                        setCustAddr(c.address || "");
                      }}
                    >
                      <Text style={[styles.chipTxt, isPicked && { color: "#FFF" }]} numberOfLines={1}>
                        {isPicked ? "\u2713 " : ""}{c.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}
          <TextInput style={styles.input} value={custName} onChangeText={setCustName} placeholder="Customer or Business Name" placeholderTextColor={COLORS.inkMuted} />
          <TextInput style={styles.input} value={custPhone} onChangeText={setCustPhone} placeholder="Phone (207) 555-0100" keyboardType="phone-pad" placeholderTextColor={COLORS.inkMuted} />
          <TextInput style={styles.input} value={custAddr} onChangeText={setCustAddr} placeholder="Service Street Address" placeholderTextColor={COLORS.inkMuted} />
          <TextInput style={styles.input} value={desc} onChangeText={setDesc} placeholder="Service or Repair Needed" placeholderTextColor={COLORS.inkMuted} />

          <Text style={styles.assignLbl}>Tap Technician to Assign:</Text>
          <View style={styles.techRow}>
            {technicians.map((t) => (
              <TouchableOpacity key={t.id} style={[styles.chip, techName === t.fullName && styles.chipActive]} onPress={() => setTechName(t.fullName)}>
                <Text style={[styles.chipTxt, techName === t.fullName && { color: "#FFF" }]}>{t.fullName}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity style={styles.submitBtn} onPress={handleAdd}>
            <Text style={styles.submitTxt}>Create &amp; Dispatch Stop Now</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* View switcher */}
      <View style={styles.viewSwitch}>
        <TouchableOpacity style={[styles.viewBtn, view === "week" && styles.viewBtnActive]} onPress={() => setView("week")}>
          <Text style={[styles.viewTxt, view === "week" && { color: "#FFF" }]} numberOfLines={1}>Week Board</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.viewBtn, view === "all" && styles.viewBtnActive]} onPress={() => setView("all")}>
          <Text style={[styles.viewTxt, view === "all" && { color: "#FFF" }]} numberOfLines={1}>All Stops</Text>
        </TouchableOpacity>
      </View>

      {view === "week" ? (
        <>
          <View style={styles.weekBar}>
            <TouchableOpacity style={styles.weekArrow} onPress={() => setWeekStart(addDays(weekStart, -7))}>
              <Text style={styles.weekArrowTxt}>‹</Text>
            </TouchableOpacity>
            <Text style={styles.weekLabel} numberOfLines={1}>
              {fmtShort(weekStart)} – {fmtShort(addDays(weekStart, 5))}
            </Text>
            <TouchableOpacity style={styles.weekArrow} onPress={() => setWeekStart(addDays(weekStart, 7))}>
              <Text style={styles.weekArrowTxt}>›</Text>
            </TouchableOpacity>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayPills}>
            <TouchableOpacity style={[styles.dayPill, dayKey === "unsched" && styles.dayPillActive]} onPress={() => setDayKey("unsched")}>
              <Text style={[styles.dayPillTxt, dayKey === "unsched" && { color: "#FFF" }]} numberOfLines={1}>Unsched ({unsched.length})</Text>
            </TouchableOpacity>
            {dayDates.map((d, i) => (
              <TouchableOpacity key={i} style={[styles.dayPill, dayKey === i && styles.dayPillActive]} onPress={() => setDayKey(i as DayKey)}>
                <Text style={[styles.dayPillTxt, dayKey === i && { color: "#FFF" }]} numberOfLines={1}>
                  {DAY_LABELS[i]} {d.getDate()} ({jobsForDay(i).length})
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {shown.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTxt}>{dayKey === "unsched" ? "Nothing waiting to be scheduled." : "No stops on this day yet."}</Text>
            </View>
          ) : (
            shown.map((j) => renderStop(j, dayKey !== "unsched"))
          )}
        </>
      ) : (
        jobs.map((j) => renderStop(j, false))
      )}

      {/* Build Week modal */}
      <Modal visible={buildOpen} animationType="slide" onRequestClose={() => setBuildOpen(false)}>
        <View style={styles.modalScreen}>
          <View style={styles.modalTop}>
            <Text style={styles.modalTitle} numberOfLines={1}>Build Week</Text>
            <TouchableOpacity style={styles.modalClose} onPress={() => setBuildOpen(false)}>
              <Text style={styles.modalCloseTxt}>Close</Text>
            </TouchableOpacity>
          </View>

          {buildLoading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color={COLORS.navy} size="large" />
              <Text style={styles.emptyTxt}>Planning your route...</Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 30 }}>
              <View style={styles.reasonCard}>
                <Text style={styles.reasonTitle}>Route check</Text>
                <Text style={styles.reasonTxt}>{buildReason}</Text>
              </View>

              <View style={styles.selectRow}>
                <Text style={styles.secTitle}>{buildCandidates.length} stop(s) to schedule</Text>
                <TouchableOpacity onPress={() => setBuildSelected(buildSelected.length === buildCandidates.length ? [] : buildCandidates.map((c) => c.id))}>
                  <Text style={styles.linkTxt}>{buildSelected.length === buildCandidates.length ? "Clear all" : "Select all"}</Text>
                </TouchableOpacity>
              </View>

              {buildCandidates.length === 0 && (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyTxt}>No open stops to schedule right now.</Text>
                </View>
              )}

              {buildCandidates.map((c) => {
                const on = buildSelected.includes(c.id);
                const isOut = buildOutliers.includes(c.id);
                return (
                  <TouchableOpacity key={c.id} style={[styles.candRow, on && styles.candRowOn]} onPress={() => toggleSelected(c.id)}>
                    <Text style={[styles.checkBox, on && { color: COLORS.green }]}>{on ? "[✓]" : "[  ]"}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.candName} numberOfLines={1}>
                        WO-{String(c.id).padStart(4, "0")} &middot; {c.customerName}
                      </Text>
                      <Text style={styles.candAddr} numberOfLines={1}>{c.customerAddress}</Text>
                    </View>
                    {isOut && <Text style={styles.outlierTag}>OUTLIER</Text>}
                  </TouchableOpacity>
                );
              })}

              <TouchableOpacity
                style={[styles.submitBtn, (buildSelected.length === 0 || buildBusy) && { opacity: 0.5 }]}
                onPress={runBuildWeek}
                disabled={buildSelected.length === 0 || buildBusy}
              >
                {buildBusy ? <ActivityIndicator color="#FFF" /> : <Text style={styles.submitTxt}>Build Week Route ({buildSelected.length} Stops)</Text>}
              </TouchableOpacity>
            </ScrollView>
          )}
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  content: { padding: 12, paddingBottom: 30, width: "100%", maxWidth: 760, alignSelf: "center" },
  headRow: { flexDirection: "row", alignItems: "center", backgroundColor: COLORS.white, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10, gap: 8 },
  title: { flex: 1, fontSize: 20, fontWeight: "800", color: COLORS.ink, minWidth: 0 },
  buildBtn: { backgroundColor: COLORS.navy, paddingHorizontal: 14, height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  addBtn: { backgroundColor: COLORS.orange, paddingHorizontal: 14, height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  addBtnTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
  csvBar: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 },
  csvImportBtn: { flex: 1, minHeight: 42, borderRadius: 12, backgroundColor: COLORS.navySoft, borderWidth: 1.5, borderColor: COLORS.navyBorder, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  csvImportTxt: { fontSize: 13, fontWeight: "800", color: COLORS.navy },
  csvShareBtn: { minHeight: 42, borderRadius: 12, backgroundColor: COLORS.white, borderWidth: 1.5, borderColor: COLORS.border, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  csvShareTxt: { fontSize: 13, fontWeight: "800", color: COLORS.inkSecondary },
  searchPickerBox: { backgroundColor: COLORS.slate50, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: COLORS.border, marginBottom: 10 },
  searchInput: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, color: COLORS.ink, backgroundColor: COLORS.white, marginBottom: 8 },
  creatorCard: { backgroundColor: COLORS.white, borderRadius: 16, padding: 16, borderWidth: 2, borderColor: COLORS.navyBorder, marginBottom: 12 },
  secTitle: { fontSize: 15, fontWeight: "800", color: COLORS.ink, marginBottom: 8 },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: COLORS.ink, backgroundColor: COLORS.slate50, marginBottom: 9 },
  assignLbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkMuted, marginTop: 6, marginBottom: 6 },
  techRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 13, minHeight: 40, borderRadius: 10, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50, alignItems: "center", justifyContent: "center" },
  chipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  chipTxt: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  submitBtn: { backgroundColor: COLORS.navy, minHeight: 54, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 14 },
  submitTxt: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  viewSwitch: { flexDirection: "row", backgroundColor: COLORS.slate100, borderRadius: 12, padding: 3, borderWidth: 1, borderColor: COLORS.border, marginBottom: 10 },
  viewBtn: { flex: 1, height: 44, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  viewBtnActive: { backgroundColor: COLORS.navy },
  viewTxt: { fontSize: 14, fontWeight: "800", color: COLORS.ink },
  weekBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  weekArrow: { width: 48, height: 44, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: "center", justifyContent: "center" },
  weekArrowTxt: { fontSize: 24, fontWeight: "800", color: COLORS.navy, marginTop: -3 },
  weekLabel: { flex: 1, textAlign: "center", fontSize: 16, fontWeight: "800", color: COLORS.ink },
  dayPills: { gap: 8, paddingBottom: 10 },
  dayPill: { paddingHorizontal: 14, height: 44, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: "center", justifyContent: "center" },
  dayPillActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  dayPillTxt: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  emptyBox: { backgroundColor: COLORS.white, borderRadius: 16, padding: 28, alignItems: "center", borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 12 },
  emptyTxt: { fontSize: 15, fontWeight: "700", color: COLORS.inkMuted, textAlign: "center" },
  rowCard: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  rowTop: { flexDirection: "row", alignItems: "center", marginBottom: 6, gap: 8 },
  seqBadge: { backgroundColor: COLORS.navy, color: "#FFFFFF", fontWeight: "900", fontSize: 13, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8, overflow: "hidden" },
  woId: { fontSize: 15, fontWeight: "800", color: COLORS.ink, flex: 1, minWidth: 0 },
  status: { fontSize: 12, fontWeight: "800", color: COLORS.navy, backgroundColor: COLORS.navySoft, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99, overflow: "hidden", flexShrink: 0 },
  descTxt: { fontSize: 14, color: COLORS.inkSecondary, marginBottom: 4 },
  priorityTag: { alignSelf: "flex-start", fontSize: 11, fontWeight: "900", color: COLORS.orangeText, backgroundColor: COLORS.orangeSoft, borderWidth: 1, borderColor: COLORS.orangeBorder, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: "hidden", marginBottom: 2 },
  actionRow: { flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" },
  smallBtn: { minHeight: 44, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50, alignItems: "center", justifyContent: "center" },
  smallBtnTxt: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  modalScreen: { flex: 1, backgroundColor: COLORS.slate50 },
  modalTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 48, paddingBottom: 12, backgroundColor: COLORS.white, borderBottomWidth: 1.5, borderColor: COLORS.border },
  modalTitle: { fontSize: 22, fontWeight: "800", color: COLORS.ink, flex: 1 },
  modalClose: { paddingHorizontal: 14, height: 42, borderRadius: 10, backgroundColor: COLORS.slate100, alignItems: "center", justifyContent: "center" },
  modalCloseTxt: { fontSize: 14, fontWeight: "800", color: COLORS.navy },
  centerBox: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  reasonCard: { backgroundColor: COLORS.navySoft, borderWidth: 1.5, borderColor: COLORS.navyBorder, borderRadius: 14, padding: 14, marginBottom: 14 },
  reasonTitle: { fontSize: 12, fontWeight: "900", color: COLORS.navy, letterSpacing: 0.6, marginBottom: 4 },
  reasonTxt: { fontSize: 14, color: COLORS.ink, lineHeight: 20, fontWeight: "600" },
  selectRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  linkTxt: { color: COLORS.navy, fontSize: 14, fontWeight: "800" },
  candRow: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white, marginBottom: 8, minHeight: 56 },
  candRowOn: { backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
  checkBox: { fontSize: 16, fontWeight: "900", color: COLORS.inkMuted },
  candName: { fontSize: 15, fontWeight: "800", color: COLORS.ink },
  candAddr: { fontSize: 12, color: COLORS.inkMuted, fontWeight: "600" },
  outlierTag: { fontSize: 10, fontWeight: "900", color: COLORS.orangeText, backgroundColor: COLORS.orangeSoft, borderWidth: 1, borderColor: COLORS.orangeBorder, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, overflow: "hidden" },
});
