import React, { useState, useEffect, useMemo } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Share, Alert, Linking, ActivityIndicator } from "react-native";
import { COLORS } from "../theme/colors";
import { useMobileApp } from "../context/MobileAppContext";
import {
  mobileApi,
  MobileInvoice,
  WeeklyReport,
  computeWeeklyAccountingReport,
  buildQuickBooksWeeklyCsv,
  buildQuickBooksOnlineInvoicesCsv,
  buildQuickBooksDesktopIif,
  buildWeeklyInvoicesExportText,
  sanitizeCustomerName,
  sanitizeBrandCompanyName,
  fmtMoney,
  mondayOf,
  addDays,
  isoDay,
  FZP_MOBILE_PLANS,
} from "../api/mobileApi";
import { trackMobileFeature } from "../services/mobileEngagementTracker";

type SubTab = "invoices" | "report" | "chase" | "plans";

const STATUS_LABEL: Record<number, string> = { 0: "Draft", 1: "Issued", 2: "Paid", 3: "Overdue" };
const PAY_METHODS = [
  { key: "ACH", label: "ACH Bank" },
  { key: "CreditCard", label: "Card" },
  { key: "Check", label: "Check" },
  { key: "Cash", label: "Cash" },
];

const statusColors = (s: number) => {
  if (s === 2) return { bg: COLORS.greenSoft, fg: COLORS.green, bd: COLORS.greenBorder };
  if (s === 3) return { bg: COLORS.dangerSoft, fg: COLORS.danger, bd: COLORS.dangerSoft };
  if (s === 1) return { bg: COLORS.navySoft, fg: COLORS.navy, bd: COLORS.navyBorder };
  return { bg: COLORS.slate100, fg: COLORS.inkSecondary, bd: COLORS.border };
};

const receiptText = (inv: MobileInvoice, company: string) =>
  [
    `${sanitizeBrandCompanyName(company, "FieldZenPro")} - Invoice ${inv.invoiceNumber}`,
    `Customer: ${sanitizeCustomerName(inv.customerName)}`,
    ...(inv.items || []).map((it) => `  ${it.description}  x${it.quantity}  ${fmtMoney(it.totalPrice)}`),
    `Total: ${fmtMoney(inv.totalAmount)}   Status: ${STATUS_LABEL[inv.status]}${inv.paymentMethod ? ` (${inv.paymentMethod})` : ""}`,
    inv.publicPayToken ? `Pay Online (ACH Bank or Card): https://fieldzenpro.com/pay/${inv.publicPayToken}` : "",
  ]
    .filter(Boolean)
    .join("\n");

export const InvoicesReportScreen: React.FC = () => {
  const {
    invoices,
    customers,
    companyName,
    companyEmail,
    taxRate,
    isGuest,
    isTechOnly,
    enabledModules,
    saveShopSettingsAndModules,
    markInvoicePaid,
    createCustomInvoice,
    sendCustomerSms,
    qbConnected,
    qbCompanyName,
    qbLastSummary,
    connectQuickBooksMobile,
    runTwoWayQuickBooksMobile,
    pullQuickBooksPaymentMobile,
  } = useMobileApp();
  const [sub, setSub] = useState<SubTab>("invoices");
  const [shopNameDraft, setShopNameDraft] = useState(companyName);
  const [shopEmailDraft, setShopEmailDraft] = useState(companyEmail);
  const [shopTaxDraft, setShopTaxDraft] = useState(String(taxRate || 0));
  const [savingShopSetup, setSavingShopSetup] = useState(false);

  useEffect(() => {
    setShopNameDraft(companyName);
    setShopEmailDraft(companyEmail);
    setShopTaxDraft(String(taxRate || 0));
  }, [companyName, companyEmail, taxRate]);

  // New invoice form
  const [showForm, setShowForm] = useState(false);
  const [custId, setCustId] = useState<number>(customers[0]?.id || 1);
  const [custQuery, setCustQuery] = useState("");
  const [custDropdownOpen, setCustDropdownOpen] = useState(false);
  const [desc, setDesc] = useState("");
  const [amount, setAmount] = useState("");
  const [isMaterial, setIsMaterial] = useState(false);
  const [formBusy, setFormBusy] = useState(false);

  // Payment method picker per invoice
  const [payingInvoiceId, setPayingInvoiceId] = useState<number | null>(null);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === custId) || customers[0] || null,
    [customers, custId]
  );

  const filteredCustomers = useMemo(() => {
    const q = custQuery.trim().toLowerCase();
    const list = customers.map((c) => ({ ...c, name: sanitizeCustomerName(c.name) }));
    if (!q) return list;
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone || "").toLowerCase().includes(q) ||
        (c.address || "").toLowerCase().includes(q)
    );
  }, [customers, custQuery]);

  // Weekly report
  const monday = mondayOf(new Date());
  const startIso = isoDay(monday);
  const endIso = isoDay(addDays(monday, 6));
  const [report, setReport] = useState<WeeklyReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

  const [emailing, setEmailing] = useState(false);
  const [qbSyncing, setQbSyncing] = useState(false);

  const outstanding = invoices.filter((i) => i.status === 1 || i.status === 3).reduce((s, i) => s + (i.totalAmount - i.amountPaid), 0);
  const paidTotal = invoices.filter((i) => i.status === 2).reduce((s, i) => s + i.totalAmount, 0);
  const unpaid = invoices.filter((i) => (i.status === 1 || i.status === 3) && i.totalAmount - i.amountPaid > 0);

  useEffect(() => {
    if (sub !== "report") return;
    let cancelled = false;
    (async () => {
      setReportLoading(true);
      let result: WeeklyReport | null = null;
      if (!isGuest) {
        try {
          const raw = await mobileApi.request<any>(`/Invoice/weekly-report?start=${startIso}&end=${endIso}`);
          if (raw && Array.isArray(raw.materialsBreakdown) && Array.isArray(raw.laborServicesBreakdown)) {
            result = {
              dateFrom: raw.dateFrom || startIso,
              dateTo: raw.dateTo || endIso,
              materialsSalesTotal: Number(raw.materialsSalesTotal) || 0,
              laborServicesSalesTotal: Number(raw.laborServicesSalesTotal) || 0,
              grandTotal: Number(raw.grandTotal) || 0,
              paidInvoiceCount: Number(raw.paidInvoiceCount) || 0,
              materialsBreakdown: raw.materialsBreakdown,
              laborServicesBreakdown: raw.laborServicesBreakdown,
            };
          }
        } catch {
          /* fall back to local */
        }
      }
      if (!result) result = computeWeeklyAccountingReport(invoices, startIso, endIso);
      if (!cancelled) {
        setReport(result);
        setReportLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sub, invoices.length]);

  const exportWeeklyInvoices = async () => {
    trackMobileFeature("mobile_export_weekly_invoices", "Exported weekly invoices");
    try {
      await Share.share({ title: "Weekly Completed Invoices", message: buildWeeklyInvoicesExportText(invoices, companyName) });
    } catch {
      Alert.alert("Could not share", "Please try again.");
    }
  };

  const exportCsv = async () => {
    if (!report) return;
    trackMobileFeature("mobile_export_quickbooks_csv", "Exported QuickBooks CSV");
    try {
      await Share.share({ title: `WeeklyReport_${startIso}_to_${endIso}.csv`, message: buildQuickBooksWeeklyCsv(report) });
    } catch {
      Alert.alert("Could not share", "Please try again.");
    }
  };

  const handleTwoWayQbSync = async () => {
    setQbSyncing(true);
    try {
      const msg = await runTwoWayQuickBooksMobile();
      Alert.alert("2-Way QuickBooks Sync", msg);
    } catch (e: any) {
      Alert.alert("QuickBooks Sync", e?.message || "Could not reach QuickBooks sync endpoint.");
    } finally {
      setQbSyncing(false);
    }
  };

  const handlePullQbPayment = async () => {
    setQbSyncing(true);
    try {
      const msg = await pullQuickBooksPaymentMobile();
      Alert.alert("QuickBooks Payment Pulled", msg);
    } catch (e: any) {
      Alert.alert("QuickBooks Pull", e?.message || "Could not pull QuickBooks payment.");
    } finally {
      setQbSyncing(false);
    }
  };

  const textPayLink = async (inv: MobileInvoice) => {
    trackMobileFeature("mobile_text_ach_pay_link", "Texted Card & ACH Pay Link");
    const cust = customers.find((c) => c.id === inv.customerId);
    const phone = cust?.phone || "(207) 555-0148";
    const payUrl = `https://fieldzenpro.com/pay/${inv.publicPayToken || `demo-pay-inv-${inv.id}`}`;
    if (isGuest) {
      await sendCustomerSms({
        customerId: inv.customerId,
        customerName: inv.customerName,
        phone,
        workOrderId: inv.workOrderId || undefined,
        body: `Hi ${inv.customerName}, invoice ${inv.invoiceNumber} (${fmtMoney(inv.totalAmount)}) from ${companyName} is ready. Pay securely via ACH Bank Transfer or Card: ${payUrl}`,
        category: "Invoice",
      });
      Alert.alert("ACH & Card Pay Link Texted", `Texted checkout link for ${inv.invoiceNumber} to ${inv.customerName} (${phone}).`);
      return;
    }
    try {
      const res = await mobileApi.sendInvoicePayLinkSms(inv.id, phone);
      Alert.alert("SMS Sent", res?.Message || res?.message || "Card & ACH checkout link texted to customer.");
    } catch (e: any) {
      Alert.alert("SMS Note", e?.message || "Ensure customer has a mobile number saved.");
    }
  };

  const exportQboInvoicesCsv = async () => {
    trackMobileFeature("mobile_export_qbo_invoices_csv", "Exported QuickBooks Online Invoices CSV");
    try {
      await Share.share({
        title: `FieldZenPro_QBO_Invoices_${isoDay(new Date())}.csv`,
        message: buildQuickBooksOnlineInvoicesCsv(invoices),
      });
    } catch {
      Alert.alert("Could not share", "Please try again.");
    }
  };

  const exportQbdIif = async () => {
    trackMobileFeature("mobile_export_qbd_iif", "Exported QuickBooks Desktop IIF");
    try {
      await Share.share({
        title: `FieldZenPro_QuickBooks_Desktop_${isoDay(new Date())}.iif`,
        message: buildQuickBooksDesktopIif(invoices, companyName),
      });
    } catch {
      Alert.alert("Could not share", "Please try again.");
    }
  };

  const handleCreate = async () => {
    const amt = parseFloat(amount);
    const cust = customers.find((c) => c.id === custId) || customers[0];
    if (!cust || !desc.trim() || !(amt > 0)) {
      Alert.alert("Missing details", "Choose a customer, add a description, and enter an amount.");
      return;
    }
    setFormBusy(true);
    try {
      await createCustomInvoice({ customerId: cust.id, customerName: cust.name, description: desc.trim(), amount: amt, isMaterial });
      setDesc("");
      setAmount("");
      setShowForm(false);
    } catch (e: any) {
      Alert.alert("Could not create invoice", e.message || "Please try again.");
    } finally {
      setFormBusy(false);
    }
  };

  const emailChase = async () => {
    trackMobileFeature("mobile_chase_email", "Tapped Email Chase List");
    if (isGuest) {
      Alert.alert("Almost there", "Tap Save at the top and verify your email so we can send the chase list to your phone.");
      return;
    }
    setEmailing(true);
    try {
      const res = await mobileApi.request<any>("/ChaseList/email", "POST");
      Alert.alert("Chase list sent", res?.message || "Check your inbox.");
    } catch (e: any) {
      Alert.alert("Could not send", e.message || "Check the Chase List email in Company Setup on the web app.");
    } finally {
      setEmailing(false);
    }
  };

  const callCustomer = (name: string) => {
    const phone = customers.find((c) => c.name === name)?.phone;
    if (phone) Linking.openURL(`tel:${phone}`).catch(() => {});
  };

  const renderInvoice = (inv: MobileInvoice, showShare: boolean) => {
    const c = statusColors(inv.status);
    const choosingMethod = payingInvoiceId === inv.id && inv.status !== 2;
    return (
      <View key={inv.id} style={styles.card}>
        <View style={styles.cardTop}>
          <Text style={styles.invNo} numberOfLines={1}>{inv.invoiceNumber}</Text>
          <Text style={[styles.badge, { backgroundColor: c.bg, color: c.fg, borderColor: c.bd }]}>
            {STATUS_LABEL[inv.status]}{inv.status === 2 && inv.paymentMethod ? ` · ${inv.paymentMethod}` : ""}
          </Text>
        </View>
        <Text style={styles.cust} numberOfLines={1}>{inv.customerName}</Text>
        <Text style={styles.meta}>Due {String(inv.dueDate).slice(0, 10)}</Text>
        <Text style={styles.amt}>{fmtMoney(inv.totalAmount)}</Text>
        {inv.status !== 2 && inv.amountPaid > 0 ? <Text style={styles.meta}>{fmtMoney(inv.amountPaid)} already paid</Text> : null}

        {choosingMethod && (
          <View style={styles.methodBox}>
            <Text style={styles.methodLbl}>Record Payment Method (ACH / Card / Check / Cash):</Text>
            <View style={styles.chipRow}>
              {PAY_METHODS.map((pm) => (
                <TouchableOpacity
                  key={pm.key}
                  style={styles.methodChip}
                  onPress={async () => {
                    setPayingInvoiceId(null);
                    await markInvoicePaid(inv.id, pm.key);
                  }}
                >
                  <Text style={styles.methodChipTxt}>{pm.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        <View style={styles.btnRow}>
          {inv.status !== 2 && (
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: COLORS.green, borderColor: COLORS.green }]}
              onPress={() => setPayingInvoiceId(choosingMethod ? null : inv.id)}
            >
              <Text style={[styles.btnTxt, { color: "#FFF" }]} numberOfLines={1}>
                {choosingMethod ? "Cancel" : "Record ACH / Paid"}
              </Text>
            </TouchableOpacity>
          )}
          {inv.status !== 2 && (
            <TouchableOpacity style={[styles.btn, { borderColor: COLORS.navyBorder, backgroundColor: COLORS.navySoft }]} onPress={() => textPayLink(inv)}>
              <Text style={[styles.btnTxt, { color: COLORS.navy }]} numberOfLines={1}>Text ACH/Card Link</Text>
            </TouchableOpacity>
          )}
          {showShare && (
            <TouchableOpacity
              style={styles.btn}
              onPress={() => {
                trackMobileFeature("mobile_share_receipt", "Shared an invoice");
                Share.share({ message: receiptText(inv, companyName) }).catch(() => {});
              }}
            >
              <Text style={styles.btnTxt} numberOfLines={1}>Share</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  const tabs: { key: SubTab; label: string }[] = [
    { key: "invoices", label: "Invoices" },
    { key: "report", label: "Weekly CSV" },
  ];
  if (enabledModules.chaseList) tabs.push({ key: "chase", label: "Chase List" });
  tabs.push({ key: "plans", label: "Plans" });

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.subRow}>
        {tabs.map((t) => (
          <TouchableOpacity key={t.key} style={[styles.subBtn, sub === t.key && styles.subBtnActive]} onPress={() => setSub(t.key)}>
            <Text style={[styles.subTxt, sub === t.key && { color: "#FFF" }]} numberOfLines={1}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {sub === "invoices" && (
        <>
          <View style={styles.kpiRow}>
            <View style={styles.kpi}>
              <Text style={styles.kpiLbl}>OUTSTANDING</Text>
              <Text style={[styles.kpiVal, { color: COLORS.danger }]} numberOfLines={1}>{fmtMoney(outstanding)}</Text>
            </View>
            <View style={styles.kpi}>
              <Text style={styles.kpiLbl}>PAID (ACH &amp; CARD)</Text>
              <Text style={[styles.kpiVal, { color: COLORS.green }]} numberOfLines={1}>{fmtMoney(paidTotal)}</Text>
            </View>
          </View>

          <View style={styles.btnRow}>
            <TouchableOpacity style={[styles.btn, { flex: 1 }]} onPress={exportWeeklyInvoices}>
              <Text style={styles.btnTxt} numberOfLines={1}>Weekly Summary</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btn, { backgroundColor: COLORS.orange, borderColor: COLORS.orange }]} onPress={() => setShowForm((v) => !v)}>
              <Text style={[styles.btnTxt, { color: "#FFF" }]} numberOfLines={1}>{showForm ? "Close" : "+ New Invoice"}</Text>
            </TouchableOpacity>
          </View>

          {/* Two-Way QuickBooks Online Sync Panel */}
          <View style={styles.qbCard}>
            <View style={styles.cardTop}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.qbKicker}>TWO-WAY QUICKBOOKS ONLINE SYNC</Text>
                <Text style={styles.qbTitle} numberOfLines={1}>{qbCompanyName}</Text>
              </View>
              <TouchableOpacity
                style={[styles.qbConnBadge, !qbConnected && { backgroundColor: COLORS.orangeSoft, borderColor: COLORS.orangeBorder }]}
                onPress={async () => {
                  if (!qbConnected) {
                    const msg = await connectQuickBooksMobile();
                    Alert.alert("QuickBooks Connected", msg);
                  }
                }}
              >
                <Text style={[styles.qbConnTxt, !qbConnected && { color: COLORS.orangeText }]}>
                  {qbConnected ? "2-Way Active" : "Connect QBO"}
                </Text>
              </TouchableOpacity>
            </View>
            {qbLastSummary ? <Text style={styles.qbSummaryTxt}>{qbLastSummary}</Text> : null}

            <View style={styles.qbBar}>
              <TouchableOpacity
                style={[styles.qbSyncBtn, qbSyncing && { opacity: 0.6 }]}
                onPress={handleTwoWayQbSync}
                disabled={qbSyncing}
              >
                {qbSyncing ? <ActivityIndicator color="#FFF" /> : <Text style={styles.qbSyncTxt} numberOfLines={1}>Sync Both Ways</Text>}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.qbPullBtn, qbSyncing && { opacity: 0.6 }]}
                onPress={handlePullQbPayment}
                disabled={qbSyncing}
              >
                <Text style={styles.qbPullTxt} numberOfLines={1}>Pull QBO Payment</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.qbBar}>
              <TouchableOpacity style={styles.qbBtn} onPress={exportQboInvoicesCsv}>
                <Text style={styles.qbBtnTxt} numberOfLines={1}>QBO Export (.CSV)</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.qbBtnOutline} onPress={exportQbdIif}>
                <Text style={styles.qbBtnOutlineTxt} numberOfLines={1}>QB Desktop (.IIF)</Text>
              </TouchableOpacity>
            </View>
          </View>

          {showForm && (
            <View style={[styles.card, { borderColor: COLORS.navyBorder, borderWidth: 2 }]}>
              <Text style={styles.formTitle}>New invoice</Text>
              <Text style={styles.lbl}>Search &amp; Select Customer</Text>
              {selectedCustomer && !custDropdownOpen ? (
                <TouchableOpacity
                  style={styles.selectedCustBox}
                  onPress={() => {
                    setCustQuery("");
                    setCustDropdownOpen(true);
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.selectedCustTag}>{"\u2713"} Customer selected</Text>
                    <Text style={styles.selectedCustName} numberOfLines={1}>
                      {sanitizeCustomerName(selectedCustomer.name)}
                    </Text>
                    {selectedCustomer.phone ? (
                      <Text style={styles.meta} numberOfLines={1}>{selectedCustomer.phone}</Text>
                    ) : null}
                  </View>
                  <Text style={styles.changeCustTxt}>Change</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.dropdownBox}>
                  <TextInput
                    style={[styles.input, { marginBottom: 6, backgroundColor: COLORS.white }]}
                    value={custQuery}
                    onChangeText={setCustQuery}
                    placeholder="Type customer name, phone, or address..."
                    placeholderTextColor={COLORS.inkMuted}
                  />
                  {filteredCustomers.length === 0 ? (
                    <Text style={styles.meta}>No matching customer found.</Text>
                  ) : (
                    filteredCustomers.slice(0, 8).map((c) => {
                      const active = custId === c.id;
                      return (
                        <TouchableOpacity
                          key={c.id}
                          style={[styles.custOptionRow, active && styles.custOptionRowActive]}
                          onPress={() => {
                            setCustId(c.id);
                            setCustDropdownOpen(false);
                            setCustQuery("");
                          }}
                        >
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={[styles.custOptionName, active && { color: COLORS.navy }]} numberOfLines={1}>
                              {active ? "\u2713 " : ""}{c.name}
                            </Text>
                            {(c.phone || c.address) ? (
                              <Text style={styles.custOptionSub} numberOfLines={1}>
                                {[c.phone, c.address].filter(Boolean).join(" · ")}
                              </Text>
                            ) : null}
                          </View>
                        </TouchableOpacity>
                      );
                    })
                  )}
                </View>
              )}
              <TextInput style={styles.input} value={desc} onChangeText={setDesc} placeholder="What was done" placeholderTextColor={COLORS.inkMuted} />
              <TextInput style={styles.input} value={amount} onChangeText={setAmount} placeholder="Amount in USD (e.g. 185.00)" keyboardType="decimal-pad" placeholderTextColor={COLORS.inkMuted} />
              <View style={styles.chipRow}>
                <TouchableOpacity style={[styles.chip, !isMaterial && styles.chipActive]} onPress={() => setIsMaterial(false)}>
                  <Text style={[styles.chipTxt, !isMaterial && { color: "#FFF" }]}>Labor / Service</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.chip, isMaterial && styles.chipActive]} onPress={() => setIsMaterial(true)}>
                  <Text style={[styles.chipTxt, isMaterial && { color: "#FFF" }]}>Materials</Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity style={[styles.primary, formBusy && { opacity: 0.6 }]} onPress={handleCreate} disabled={formBusy}>
                {formBusy ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryTxt}>Create Invoice</Text>}
              </TouchableOpacity>
            </View>
          )}

          {invoices.length === 0 ? (
            <View style={styles.empty}><Text style={styles.emptyTxt}>No invoices yet. Complete a stop to create one.</Text></View>
          ) : (
            invoices.map((inv) => renderInvoice(inv, true))
          )}
        </>
      )}

      {sub === "report" && (
        <>
          <View style={styles.card}>
            <Text style={styles.formTitle}>Weekly Accounting CSV</Text>
            <Text style={styles.meta}>{startIso} to {endIso}</Text>
            {reportLoading || !report ? (
              <ActivityIndicator color={COLORS.navy} style={{ marginVertical: 20 }} />
            ) : (
              <>
                <View style={styles.totRow}><Text style={styles.totLbl}>Materials total</Text><Text style={styles.totVal}>{fmtMoney(report.materialsSalesTotal)}</Text></View>
                <View style={styles.totRow}><Text style={styles.totLbl}>Labor &amp; services total</Text><Text style={styles.totVal}>{fmtMoney(report.laborServicesSalesTotal)}</Text></View>
                <View style={[styles.totRow, styles.grandRow]}><Text style={[styles.totLbl, { fontWeight: "900" }]}>Grand total</Text><Text style={[styles.totVal, { color: COLORS.navy }]}>{fmtMoney(report.grandTotal)}</Text></View>
                <Text style={styles.meta}>{report.paidInvoiceCount} invoice(s) in this week</Text>

                {[...report.materialsBreakdown.map((r) => ({ r, k: "Material" })), ...report.laborServicesBreakdown.map((r) => ({ r, k: "Labor" }))].slice(0, 30).map((x, i) => (
                  <View key={i} style={styles.lineRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.lineDesc} numberOfLines={1}>{x.r.description}</Text>
                      <Text style={styles.meta} numberOfLines={1}>{x.k} &middot; {x.r.invoiceNumber} &middot; {x.r.customerName}</Text>
                    </View>
                    <Text style={styles.lineAmt}>{fmtMoney(x.r.lineTotal)}</Text>
                  </View>
                ))}

                <TouchableOpacity style={styles.primary} onPress={exportCsv}>
                  <Text style={styles.primaryTxt}>Export Weekly Accounting CSV</Text>
                </TouchableOpacity>
                <View style={styles.qbBar}>
                  <TouchableOpacity style={styles.qbBtn} onPress={exportQboInvoicesCsv}>
                    <Text style={styles.qbBtnTxt} numberOfLines={1}>QBO Invoices (.CSV)</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.qbBtnOutline} onPress={exportQbdIif}>
                    <Text style={styles.qbBtnOutlineTxt} numberOfLines={1}>QB Desktop (.IIF)</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </>
      )}

      {sub === "chase" && (
        <>
          <View style={styles.kpiRow}>
            <View style={styles.kpi}>
              <Text style={styles.kpiLbl}>TOTAL OWED</Text>
              <Text style={[styles.kpiVal, { color: COLORS.danger }]} numberOfLines={1}>{fmtMoney(outstanding)}</Text>
            </View>
            <View style={styles.kpi}>
              <Text style={styles.kpiLbl}>UNPAID INVOICES</Text>
              <Text style={styles.kpiVal}>{unpaid.length}</Text>
            </View>
          </View>
          <TouchableOpacity style={[styles.primary, { marginTop: 0, marginBottom: 12 }, emailing && { opacity: 0.6 }]} onPress={emailChase} disabled={emailing}>
            {emailing ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryTxt}>Email Chase List to My Phone</Text>}
          </TouchableOpacity>
          {unpaid.length === 0 ? (
            <View style={styles.empty}><Text style={styles.emptyTxt}>No overdue invoices. All caught up!</Text></View>
          ) : (
            unpaid.map((inv) => (
              <View key={inv.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.invNo} numberOfLines={1}>{inv.customerName}</Text>
                  <Text style={styles.amt}>{fmtMoney(inv.totalAmount - inv.amountPaid)}</Text>
                </View>
                <Text style={styles.meta}>{inv.invoiceNumber} &middot; Due {String(inv.dueDate).slice(0, 10)}</Text>
                <View style={styles.btnRow}>
                  <TouchableOpacity style={styles.btn} onPress={() => callCustomer(inv.customerName)}>
                    <Text style={styles.btnTxt}>Call</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.btn, { borderColor: COLORS.navyBorder, backgroundColor: COLORS.navySoft }]} onPress={() => textPayLink(inv)}>
                    <Text style={[styles.btnTxt, { color: COLORS.navy }]}>Text ACH Link</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.btn, { backgroundColor: COLORS.green, borderColor: COLORS.green }]} onPress={() => markInvoicePaid(inv.id, "ACH")}>
                    <Text style={[styles.btnTxt, { color: "#FFF" }]}>Paid (ACH)</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </>
      )}

      {sub === "plans" && (
        <>
          {!isTechOnly && (
            <View style={styles.card}>
              <Text style={styles.qbKicker}>OWNER SHOP SETTINGS &amp; WORKSPACE MODULES</Text>
              <Text style={styles.formTitle}>Company Setup &amp; All Modules</Text>
              <Text style={styles.meta}>
                Update your shop email, default tax rate, or enable optional workspace modules anytime — or ask Muse AI to change them for you.
              </Text>

              <Text style={styles.lbl}>Company Name</Text>
              <TextInput
                style={styles.input}
                value={shopNameDraft}
                onChangeText={setShopNameDraft}
                placeholder="Your shop name"
                placeholderTextColor={COLORS.inkMuted}
              />

              <Text style={styles.lbl}>Company Billing &amp; Reply-To Email</Text>
              <TextInput
                style={styles.input}
                value={shopEmailDraft}
                onChangeText={setShopEmailDraft}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="dispatch@yourshop.com"
                placeholderTextColor={COLORS.inkMuted}
              />

              <Text style={styles.lbl}>Default Tax Rate (%)</Text>
              <TextInput
                style={styles.input}
                value={shopTaxDraft}
                onChangeText={setShopTaxDraft}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={COLORS.inkMuted}
              />

              <Text style={styles.lbl}>Enabled Workspace Modules (Tap to Toggle)</Text>
              <View style={styles.chipRow}>
                {(
                  [
                    { key: "quotes", label: "3-Tier Quotes" },
                    { key: "chaseList", label: "Chase List" },
                    { key: "museAi", label: "Muse AI" },
                    { key: "inventory", label: "Inventory" },
                    { key: "procurement", label: "Procurement POs" },
                    { key: "contracts", label: "Contracts" },
                    { key: "assets", label: "Equipment Assets" },
                    { key: "checklists", label: "Checklists" },
                    { key: "payroll", label: "Crew Payroll" },
                  ] as const
                ).map((mod) => {
                  const on = !!enabledModules[mod.key];
                  return (
                    <TouchableOpacity
                      key={mod.key}
                      style={[styles.chip, on && styles.chipActive]}
                      onPress={() =>
                        saveShopSettingsAndModules({
                          enabledModules: { [mod.key]: !on },
                        }).catch(() => {})
                      }
                    >
                      <Text style={[styles.chipTxt, on && { color: "#FFFFFF" }]}>
                        {on ? "\u2713 " : "+ "}
                        {mod.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={[styles.primary, savingShopSetup && { opacity: 0.6 }]}
                disabled={savingShopSetup}
                onPress={async () => {
                  setSavingShopSetup(true);
                  try {
                    await saveShopSettingsAndModules({
                      companyName: shopNameDraft,
                      companyEmail: shopEmailDraft,
                      taxRate: parseFloat(shopTaxDraft) || 0,
                    });
                    Alert.alert("Shop Settings Saved", "Company profile, email, tax rate, and modules synced.");
                  } catch (e: any) {
                    Alert.alert("Saved Locally", e?.message || "Settings updated on this device.");
                  } finally {
                    setSavingShopSetup(false);
                  }
                }}
              >
                <Text style={styles.primaryTxt}>{savingShopSetup ? "Saving..." : "Save Shop Settings"}</Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.card}>
            <Text style={styles.qbKicker}>TRANSPARENT MONTH-TO-MONTH PLANS</Text>
            <Text style={styles.formTitle}>FieldZenPro Team Plans</Text>
            <Text style={styles.meta}>No setup fees, no annual lock-in, and zero per-technician surprises.</Text>
          </View>
          {FZP_MOBILE_PLANS.map((p) => (
            <View key={p.id} style={[styles.card, p.popular && { borderColor: COLORS.navy, borderWidth: 2 }]}>
              <View style={styles.cardTop}>
                <Text style={styles.invNo}>{p.name}</Text>
                {p.popular ? (
                  <Text style={[styles.badge, { backgroundColor: COLORS.greenSoft, color: COLORS.green, borderColor: COLORS.greenBorder }]}>
                    Most Popular
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.amt, { color: COLORS.navy }]}>
                ${p.monthlyPrice.toFixed(2)}
                <Text style={styles.meta}> /mo</Text>
              </Text>
              <Text style={styles.meta}>{p.usersLabel}</Text>
              <View style={{ marginTop: 8 }}>
                {p.highlights.map((h) => (
                  <Text key={h} style={[styles.cust, { fontSize: 13.5, marginTop: 4 }]}>{"\u2713"} {h}</Text>
                ))}
              </View>
              <TouchableOpacity
                style={[styles.primary, p.popular && { backgroundColor: COLORS.orange }]}
                onPress={() =>
                  Linking.openURL(`mailto:support@fieldzenpro.com?subject=${encodeURIComponent(`FieldZenPro ${p.name} Plan`)}`).catch(() => {
                    Alert.alert("Activate Plan", `Contact support@fieldzenpro.com to activate ${p.name} ($${p.monthlyPrice.toFixed(2)}/mo).`);
                  })
                }
              >
                <Text style={styles.primaryTxt}>Choose {p.name} →</Text>
              </TouchableOpacity>
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  content: { padding: 12, paddingBottom: 30, width: "100%", maxWidth: 760, alignSelf: "center" },
  subRow: { flexDirection: "row", backgroundColor: COLORS.slate100, borderRadius: 12, padding: 3, borderWidth: 1, borderColor: COLORS.border, marginBottom: 12 },
  subBtn: { flex: 1, height: 44, borderRadius: 9, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  subBtnActive: { backgroundColor: COLORS.navy },
  subTxt: { fontSize: 14, fontWeight: "800", color: COLORS.ink },
  kpiRow: { flexDirection: "row", gap: 10, marginBottom: 10 },
  kpi: { flex: 1, backgroundColor: COLORS.white, borderRadius: 14, borderWidth: 1.5, borderColor: COLORS.border, padding: 12 },
  kpiLbl: { fontSize: 11, fontWeight: "800", color: COLORS.inkMuted, letterSpacing: 0.5 },
  kpiVal: { fontSize: 22, fontWeight: "900", color: COLORS.ink, marginTop: 2 },
  btnRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8, marginBottom: 4 },
  btn: { minHeight: 48, paddingHorizontal: 13, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: "center", justifyContent: "center", flexShrink: 1 },
  btnTxt: { fontSize: 13.5, fontWeight: "800", color: COLORS.ink },
  qbCard: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.greenBorder, marginTop: 8, marginBottom: 6 },
  qbKicker: { fontSize: 10, fontWeight: "900", color: COLORS.green, letterSpacing: 0.6 },
  qbTitle: { fontSize: 16, fontWeight: "800", color: COLORS.ink, marginTop: 1 },
  qbConnBadge: { backgroundColor: COLORS.greenSoft, borderWidth: 1, borderColor: COLORS.greenBorder, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99 },
  qbConnTxt: { fontSize: 12, fontWeight: "800", color: COLORS.green },
  qbSummaryTxt: { fontSize: 12.5, fontWeight: "700", color: COLORS.green, marginTop: 6 },
  qbBar: { flexDirection: "row", gap: 8, marginTop: 8 },
  qbSyncBtn: { flex: 1, minHeight: 46, borderRadius: 12, backgroundColor: COLORS.green, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  qbSyncTxt: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "800" },
  qbPullBtn: { flex: 1, minHeight: 46, borderRadius: 12, backgroundColor: COLORS.navy, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  qbPullTxt: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "800" },
  qbBtn: { flex: 1, minHeight: 42, paddingHorizontal: 10, borderRadius: 11, backgroundColor: COLORS.greenSoft, borderWidth: 1.5, borderColor: COLORS.greenBorder, alignItems: "center", justifyContent: "center" },
  qbBtnTxt: { fontSize: 12.5, fontWeight: "800", color: COLORS.green },
  qbBtnOutline: { flex: 1, minHeight: 42, paddingHorizontal: 10, borderRadius: 11, backgroundColor: COLORS.navySoft, borderWidth: 1.5, borderColor: COLORS.navyBorder, alignItems: "center", justifyContent: "center" },
  qbBtnOutlineTxt: { fontSize: 12.5, fontWeight: "800", color: COLORS.navy },
  methodBox: { marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: COLORS.slate50, borderWidth: 1, borderColor: COLORS.border },
  methodLbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkSecondary, marginBottom: 6 },
  methodChip: { paddingHorizontal: 13, minHeight: 38, borderRadius: 10, backgroundColor: COLORS.navy, alignItems: "center", justifyContent: "center" },
  methodChipTxt: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  selectedCustBox: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, backgroundColor: COLORS.greenSoft, borderWidth: 1.5, borderColor: COLORS.greenBorder, marginBottom: 10 },
  selectedCustTag: { fontSize: 11, fontWeight: "900", color: COLORS.green, textTransform: "uppercase" },
  selectedCustName: { fontSize: 16, fontWeight: "800", color: COLORS.ink, marginTop: 1 },
  changeCustTxt: { fontSize: 13, fontWeight: "800", color: COLORS.navy, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: COLORS.white, borderRadius: 8, overflow: "hidden" },
  dropdownBox: { backgroundColor: COLORS.slate50, borderRadius: 12, padding: 10, borderWidth: 1.5, borderColor: COLORS.navyBorder, marginBottom: 10 },
  custOptionRow: { paddingVertical: 10, paddingHorizontal: 10, borderRadius: 10, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, marginBottom: 6 },
  custOptionRowActive: { backgroundColor: COLORS.navySoft, borderColor: COLORS.navyBorder },
  custOptionName: { fontSize: 15, fontWeight: "800", color: COLORS.ink },
  custOptionSub: { fontSize: 12, fontWeight: "600", color: COLORS.inkMuted, marginTop: 2 },
  card: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10, marginTop: 6 },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  invNo: { flex: 1, fontSize: 16, fontWeight: "800", color: COLORS.ink, minWidth: 0 },
  badge: { fontSize: 12, fontWeight: "800", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, borderWidth: 1, overflow: "hidden" },
  cust: { fontSize: 15, fontWeight: "700", color: COLORS.inkSecondary, marginTop: 2 },
  meta: { fontSize: 13, color: COLORS.inkMuted, fontWeight: "600", marginTop: 2 },
  amt: { fontSize: 22, fontWeight: "900", color: COLORS.ink, marginTop: 4 },
  formTitle: { fontSize: 18, fontWeight: "800", color: COLORS.ink, marginBottom: 4 },
  lbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkMuted, marginTop: 6, marginBottom: 6 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 4 },
  chip: { paddingHorizontal: 12, minHeight: 40, borderRadius: 10, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50, alignItems: "center", justifyContent: "center", maxWidth: "100%" },
  chipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  chipTxt: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: COLORS.ink, backgroundColor: COLORS.slate50, marginBottom: 9 },
  primary: { backgroundColor: COLORS.navy, minHeight: 54, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 12 },
  primaryTxt: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  empty: { backgroundColor: COLORS.white, borderRadius: 16, padding: 28, alignItems: "center", borderWidth: 1.5, borderColor: COLORS.border, marginTop: 8 },
  emptyTxt: { fontSize: 15, fontWeight: "700", color: COLORS.inkMuted, textAlign: "center" },
  totRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 8, borderBottomWidth: 1, borderColor: COLORS.borderSubtle },
  grandRow: { borderBottomWidth: 0, marginBottom: 4 },
  totLbl: { fontSize: 15, fontWeight: "700", color: COLORS.inkSecondary },
  totVal: { fontSize: 18, fontWeight: "900", color: COLORS.ink },
  lineRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, borderTopWidth: 1, borderColor: COLORS.borderSubtle },
  lineDesc: { fontSize: 14, fontWeight: "700", color: COLORS.ink },
  lineAmt: { fontSize: 14, fontWeight: "800", color: COLORS.ink },
});
