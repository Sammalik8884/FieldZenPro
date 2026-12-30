import React, { useState, useMemo } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Alert, Share, ActivityIndicator } from "react-native";
import { COLORS } from "../theme/colors";
import { useMobileApp } from "../context/MobileAppContext";
import {
  fmtMoney,
  sanitizeCustomerName,
  buildMobilePublicEstimateToken,
  SAMPLE_MOBILE_PRODUCTS_CSV_TEXT,
  MobileQuoteTierItem,
} from "../api/mobileApi";
import { trackMobileFeature } from "../services/mobileEngagementTracker";

type SubView = "quotes" | "sms" | "reviews";
type QuoteBuilderMode = "tiered" | "custom";

export const QuotesSmsScreen: React.FC = () => {
  const {
    companyName,
    quotations,
    catalogItems,
    customers,
    jobs,
    smsMessages,
    unreadSmsCount,
    openSmsForCustomer,
    createTieredEstimate,
    createCustomEstimate,
    importSampleProductsCsv,
    selectEstimateTier,
    textEstimateLink,
    approveAndConvertEstimate,
    googleReviewUrl,
    autoGoogleReviewOnComplete,
    reviewSentJobIds,
    saveGoogleReviewSettings,
    sendGoogleReviewForJob,
  } = useMobileApp();

  const [sub, setSub] = useState<SubView>("quotes");
  const [showBuilder, setShowBuilder] = useState(false);
  const [builderMode, setBuilderMode] = useState<QuoteBuilderMode>("tiered");
  const [custId, setCustId] = useState<number>(customers[0]?.id || 1);
  const [title, setTitle] = useState("");

  // 3-Tier Good / Better / Best fields
  const [goodLabel, setGoodLabel] = useState("Essential Repair");
  const [goodPrice, setGoodPrice] = useState("385");
  const [betterLabel, setBetterLabel] = useState("Recommended Repair + Full Tune-Up");
  const [betterPrice, setBetterPrice] = useState("690");
  const [bestLabel, setBestLabel] = useState("Complete Overhaul & 12-Mo Coverage");
  const [bestPrice, setBestPrice] = useState("1180");

  // Custom Quote fields (+ Add Service, + Add Product, + Add Line Item)
  const [customLines, setCustomLines] = useState<Array<{ description: string; quantity: string; unitPrice: string }>>([
    { description: "Field service diagnostic & repair labor", quantity: "1", unitPrice: "285" },
  ]);
  const [catalogPickerType, setCatalogPickerType] = useState<"Service" | "Product" | null>(null);
  const [catalogQuery, setCatalogQuery] = useState("");

  const [busyId, setBusyId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);

  const [reviewUrlDraft, setReviewUrlDraft] = useState(googleReviewUrl);
  const [autoReviewDraft, setAutoReviewDraft] = useState(autoGoogleReviewOnComplete);
  const [savingReview, setSavingReview] = useState(false);

  const filteredCatalog = useMemo(() => {
    if (!catalogPickerType) return [];
    const q = catalogQuery.trim().toLowerCase();
    return catalogItems.filter((item) => {
      if (item.itemType !== catalogPickerType) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q);
    });
  }, [catalogItems, catalogPickerType, catalogQuery]);

  const customTotal = useMemo(
    () =>
      customLines.reduce(
        (sum, row) => sum + (Math.max(1, parseFloat(row.quantity) || 1) * Math.max(0, parseFloat(row.unitPrice) || 0)),
        0
      ),
    [customLines]
  );

  const smsThreads = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        customerId?: number;
        customerName: string;
        phone: string;
        lastBody: string;
        lastDirection: "Inbound" | "Outbound";
        unread: number;
        lastAt: string;
      }
    >();

    for (const m of smsMessages) {
      const custName = sanitizeCustomerName(m.customerName);
      const phone = m.direction === "Inbound" ? m.fromNumber : m.toNumber;
      const key = m.customerId ? `c-${m.customerId}` : `p-${phone || custName}`;
      const prev = map.get(key);
      const unreadAdd = m.direction === "Inbound" && !m.isRead ? 1 : 0;
      if (!prev || new Date(m.createdAt).getTime() >= new Date(prev.lastAt).getTime()) {
        map.set(key, {
          key,
          customerId: m.customerId,
          customerName: custName,
          phone,
          lastBody: m.body,
          lastDirection: m.direction,
          unread: (prev?.unread || 0) + unreadAdd,
          lastAt: m.createdAt,
        });
      } else if (unreadAdd > 0) {
        prev.unread += unreadAdd;
      }
    }
    return Array.from(map.values()).sort((a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime());
  }, [smsMessages]);

  const completedJobs = useMemo(
    () => jobs.filter((j) => j.status === "Completed" || j.status === "Approved"),
    [jobs]
  );

  const handleCreateEstimate = async () => {
    const cust = customers.find((c) => c.id === custId) || customers[0];
    if (!cust) {
      Alert.alert("Customer needed", "Add a customer first before creating an estimate.");
      return;
    }
    setCreating(true);
    try {
      if (builderMode === "tiered") {
        await createTieredEstimate({
          customerId: cust.id,
          customerName: cust.name,
          customerPhone: cust.phone || "(207) 555-0148",
          title: title.trim() || "Commercial Service Options",
          goodLabel,
          goodPrice: parseFloat(goodPrice) || 385,
          betterLabel,
          betterPrice: parseFloat(betterPrice) || 690,
          bestLabel,
          bestPrice: parseFloat(bestPrice) || 1180,
        });
      } else {
        const parsedItems: MobileQuoteTierItem[] = customLines
          .filter((r) => r.description.trim().length > 0)
          .map((r) => ({
            description: r.description.trim(),
            quantity: Math.max(1, parseFloat(r.quantity) || 1),
            unitPrice: Math.max(0, parseFloat(r.unitPrice) || 0),
          }));
        if (parsedItems.length === 0) {
          Alert.alert("Add a line item", "Add at least one service, product, or custom line item.");
          setCreating(false);
          return;
        }
        await createCustomEstimate({
          customerId: cust.id,
          customerName: cust.name,
          customerPhone: cust.phone || "(207) 555-0148",
          title: title.trim() || parsedItems[0].description,
          items: parsedItems,
        });
      }
      setTitle("");
      setShowBuilder(false);
    } catch (e: any) {
      Alert.alert("Could not save estimate", e?.message || "Please try again.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.subRow}>
        <TouchableOpacity style={[styles.subBtn, sub === "quotes" && styles.subBtnActive]} onPress={() => setSub("quotes")}>
          <Text style={[styles.subTxt, sub === "quotes" && { color: "#FFFFFF" }]} numberOfLines={1}>
            Estimates ({quotations.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.subBtn, sub === "sms" && styles.subBtnActive]} onPress={() => setSub("sms")}>
          <Text style={[styles.subTxt, sub === "sms" && { color: "#FFFFFF" }]} numberOfLines={1}>
            2-Way SMS{unreadSmsCount > 0 ? ` (${unreadSmsCount})` : ""}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.subBtn, sub === "reviews" && styles.subBtnActive]} onPress={() => setSub("reviews")}>
          <Text style={[styles.subTxt, sub === "reviews" && { color: "#FFFFFF" }]} numberOfLines={1}>
            Google Reviews
          </Text>
        </TouchableOpacity>
      </View>

      {sub === "quotes" && (
        <>
          <View style={styles.headCard}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.kicker}>3-TIER GOOD / BETTER / BEST &amp; CUSTOM QUOTES</Text>
              <Text style={styles.title} numberOfLines={1}>Estimates &amp; Field Quotes</Text>
            </View>
            <TouchableOpacity style={styles.orangeBtn} onPress={() => setShowBuilder((v) => !v)}>
              <Text style={styles.orangeBtnTxt}>{showBuilder ? "Close" : "+ New Quote"}</Text>
            </TouchableOpacity>
          </View>

          {showBuilder && (
            <View style={[styles.card, { borderColor: COLORS.navyBorder, borderWidth: 2 }]}>
              {/* Mode Switcher: 3-Option Good/Better/Best vs Custom Quote */}
              <View style={[styles.subRow, { marginBottom: 10 }]}>
                <TouchableOpacity
                  style={[styles.subBtn, builderMode === "tiered" && styles.subBtnActive]}
                  onPress={() => setBuilderMode("tiered")}
                >
                  <Text style={[styles.subTxt, builderMode === "tiered" && { color: "#FFFFFF" }]} numberOfLines={1}>
                    Good / Better / Best
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.subBtn, builderMode === "custom" && styles.subBtnActive]}
                  onPress={() => setBuilderMode("custom")}
                >
                  <Text style={[styles.subTxt, builderMode === "custom" && { color: "#FFFFFF" }]} numberOfLines={1}>
                    Custom Quote
                  </Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.formTitle}>
                {builderMode === "tiered" ? "Create Good / Better / Best Estimate" : "Create Custom Service & Parts Quote"}
              </Text>
              <Text style={styles.lbl}>Select Customer</Text>
              <View style={styles.chipRow}>
                {customers.slice(0, 6).map((c) => {
                  const active = c.id === custId;
                  return (
                    <TouchableOpacity key={c.id} style={[styles.chip, active && styles.chipActive]} onPress={() => setCustId(c.id)}>
                      <Text style={[styles.chipTxt, active && { color: "#FFFFFF" }]} numberOfLines={1}>
                        {sanitizeCustomerName(c.name)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.lbl}>Job / Equipment Scope Title</Text>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                placeholder="e.g. Rooftop HVAC Condenser Repair Options"
                placeholderTextColor={COLORS.inkMuted}
              />

              {builderMode === "tiered" ? (
                <>
                  <Text style={styles.lbl}>Good Option (Label &amp; USD Price)</Text>
                  <View style={styles.tierInputRow}>
                    <TextInput style={[styles.input, { flex: 1, marginBottom: 0 }]} value={goodLabel} onChangeText={setGoodLabel} placeholder="Essential Repair" placeholderTextColor={COLORS.inkMuted} />
                    <TextInput style={[styles.input, styles.priceInput]} value={goodPrice} onChangeText={setGoodPrice} keyboardType="decimal-pad" placeholder="385" placeholderTextColor={COLORS.inkMuted} />
                  </View>

                  <Text style={styles.lbl}>Better Option — Recommended (Label &amp; USD Price)</Text>
                  <View style={styles.tierInputRow}>
                    <TextInput style={[styles.input, { flex: 1, marginBottom: 0 }]} value={betterLabel} onChangeText={setBetterLabel} placeholder="Recommended Service" placeholderTextColor={COLORS.inkMuted} />
                    <TextInput style={[styles.input, styles.priceInput]} value={betterPrice} onChangeText={setBetterPrice} keyboardType="decimal-pad" placeholder="690" placeholderTextColor={COLORS.inkMuted} />
                  </View>

                  <Text style={styles.lbl}>Best Option (Label &amp; USD Price)</Text>
                  <View style={styles.tierInputRow}>
                    <TextInput style={[styles.input, { flex: 1, marginBottom: 0 }]} value={bestLabel} onChangeText={setBestLabel} placeholder="Complete Overhaul" placeholderTextColor={COLORS.inkMuted} />
                    <TextInput style={[styles.input, styles.priceInput]} value={bestPrice} onChangeText={setBestPrice} keyboardType="decimal-pad" placeholder="1180" placeholderTextColor={COLORS.inkMuted} />
                  </View>
                </>
              ) : (
                <>
                  <Text style={styles.lbl}>Estimate Line Items</Text>
                  {customLines.map((row, idx) => (
                    <View key={idx} style={styles.customLineBox}>
                      <TextInput
                        style={[styles.input, { marginBottom: 6 }]}
                        value={row.description}
                        onChangeText={(txt) =>
                          setCustomLines((prev) => prev.map((r, i) => (i === idx ? { ...r, description: txt } : r)))
                        }
                        placeholder="Service or part description..."
                        placeholderTextColor={COLORS.inkMuted}
                      />
                      <View style={styles.tierInputRow}>
                        <Text style={styles.qtyLbl}>Qty</Text>
                        <TextInput
                          style={[styles.input, styles.qtyInput]}
                          value={row.quantity}
                          onChangeText={(txt) =>
                            setCustomLines((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: txt } : r)))
                          }
                          keyboardType="decimal-pad"
                          placeholder="1"
                          placeholderTextColor={COLORS.inkMuted}
                        />
                        <Text style={styles.qtyLbl}>USD ($)</Text>
                        <TextInput
                          style={[styles.input, styles.priceInput, { flex: 1 }]}
                          value={row.unitPrice}
                          onChangeText={(txt) =>
                            setCustomLines((prev) => prev.map((r, i) => (i === idx ? { ...r, unitPrice: txt } : r)))
                          }
                          keyboardType="decimal-pad"
                          placeholder="0"
                          placeholderTextColor={COLORS.inkMuted}
                        />
                        {customLines.length > 1 && (
                          <TouchableOpacity
                            style={styles.removeLineBtn}
                            onPress={() => setCustomLines((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            <Text style={styles.removeLineTxt}>✕</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  ))}

                  {/* 3 Buttons matching Web Custom Quote Builder: + Add Service, + Add Product, + Add Line Item */}
                  <View style={styles.btnRow}>
                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: COLORS.navySoft, borderColor: COLORS.navyBorder }]}
                      onPress={() => {
                        setCatalogPickerType(catalogPickerType === "Service" ? null : "Service");
                        setCatalogQuery("");
                      }}
                    >
                      <Text style={[styles.actionTxt, { color: COLORS.navy }]} numberOfLines={1}>+ Add Service</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder }]}
                      onPress={() => {
                        setCatalogPickerType(catalogPickerType === "Product" ? null : "Product");
                        setCatalogQuery("");
                      }}
                    >
                      <Text style={[styles.actionTxt, { color: COLORS.green }]} numberOfLines={1}>+ Add Product</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.actionBtn}
                      onPress={() =>
                        setCustomLines((prev) => [...prev, { description: "", quantity: "1", unitPrice: "0" }])
                      }
                    >
                      <Text style={styles.actionTxt} numberOfLines={1}>+ Add Line Item</Text>
                    </TouchableOpacity>
                  </View>

                  {catalogPickerType && (
                    <View style={styles.catalogBox}>
                      <View style={styles.cardTop}>
                        <Text style={styles.quoteNo}>Search {catalogPickerType}s Catalog</Text>
                        <TouchableOpacity onPress={() => setCatalogPickerType(null)}>
                          <Text style={[styles.actionTxt, { color: COLORS.navy }]}>Done</Text>
                        </TouchableOpacity>
                      </View>
                      <TextInput
                        style={[styles.input, { backgroundColor: COLORS.white, marginTop: 6 }]}
                        value={catalogQuery}
                        onChangeText={setCatalogQuery}
                        placeholder={`Search ${catalogPickerType.toLowerCase()} by name or SKU...`}
                        placeholderTextColor={COLORS.inkMuted}
                      />
                      <View style={[styles.btnRow, { marginBottom: 8 }]}>
                        <TouchableOpacity
                          style={[styles.chip, { backgroundColor: COLORS.white }]}
                          onPress={async () => {
                            const added = await importSampleProductsCsv();
                            Alert.alert(
                              added > 0 ? "Sample Catalog Loaded" : "Already Loaded",
                              added > 0
                                ? `Added ${added} sample Products & Services into your pricebook.`
                                : "Sample Products & Services are already in your pricebook."
                            );
                          }}
                        >
                          <Text style={[styles.chipTxt, { fontSize: 12 }]}>1-Click Sample Catalog</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.chip, { backgroundColor: COLORS.white }]}
                          onPress={() => {
                            trackMobileFeature("mobile_share_products_sample_csv", "Shared Products & Services Sample CSV");
                            Share.share({
                              title: "fieldzenpro-products-services-sample.csv",
                              message: SAMPLE_MOBILE_PRODUCTS_CSV_TEXT,
                            }).catch(() => {});
                          }}
                        >
                          <Text style={[styles.chipTxt, { fontSize: 12, color: COLORS.navy }]}>Sample Products .CSV</Text>
                        </TouchableOpacity>
                      </View>

                      {filteredCatalog.length === 0 ? (
                        <Text style={styles.metaTxt}>
                          No matching {catalogPickerType.toLowerCase()}s. Tap 1-Click Sample Catalog above or type manually with + Add Line Item.
                        </Text>
                      ) : (
                        filteredCatalog.map((item) => (
                          <TouchableOpacity
                            key={item.id}
                            style={styles.catalogItemRow}
                            onPress={() => {
                              setCustomLines((prev) => [
                                ...prev.filter((r) => r.description.trim().length > 0),
                                { description: item.name, quantity: "1", unitPrice: String(item.unitPrice) },
                              ]);
                              setCatalogPickerType(null);
                            }}
                          >
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.catalogItemName} numberOfLines={1}>{item.name}</Text>
                              <Text style={styles.metaTxt}>{item.sku} · {item.itemType}</Text>
                            </View>
                            <Text style={styles.catalogItemPrice}>{fmtMoney(item.unitPrice)}</Text>
                          </TouchableOpacity>
                        ))
                      )}
                    </View>
                  )}

                  <View style={styles.totalRow}>
                    <Text style={styles.quoteNo}>Custom Quote Total</Text>
                    <Text style={[styles.tierPrice, { color: COLORS.navy }]}>{fmtMoney(customTotal)}</Text>
                  </View>
                </>
              )}

              <TouchableOpacity style={[styles.primaryBtn, creating && { opacity: 0.6 }]} onPress={handleCreateEstimate} disabled={creating}>
                {creating ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryTxt}>
                    {builderMode === "tiered" ? "Save 3-Tier Estimate" : "Save Custom Quote"}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {quotations.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTxt}>No estimates yet. Tap + New Quote above to build a 3-Tier or Custom Quote in seconds.</Text>
            </View>
          ) : (
            quotations.map((q) => {
              const isConverted = q.status === "Converted";
              const fallbackToken = buildMobilePublicEstimateToken(
                {
                  id: q.id,
                  quoteNumber: q.quoteNumber,
                  customerName: q.customerName,
                  title: q.title,
                  isTiered: q.isTiered,
                  selectedTier: q.selectedTier,
                  tiers: q.tiers,
                  items: q.items,
                  grandTotal: q.grandTotal,
                },
                companyName
              );
              const shareUrl = `https://fieldzenpro.com/estimate/${q.publicToken || fallbackToken}`;
              const customItems = q.items && q.items.length > 0 ? q.items : q.tiers[0]?.items || [];

              return (
                <View key={q.id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <Text style={styles.quoteNo}>{q.quoteNumber} · {q.customerName}</Text>
                    <Text style={[styles.badge, isConverted && styles.badgeGreen]}>
                      {q.status === "SentToCustomer" ? "Sent" : q.status}
                    </Text>
                  </View>
                  <Text style={styles.quoteTitle}>{q.title}</Text>

                  {q.isTiered ? (
                    <View style={styles.tiersGrid}>
                      {q.tiers.map((t) => {
                        const active = q.selectedTier === t.key;
                        return (
                          <TouchableOpacity
                            key={t.key}
                            style={[styles.tierPill, active && styles.tierPillActive]}
                            onPress={() => selectEstimateTier(q.id, t.key)}
                          >
                            <Text style={[styles.tierKey, active && { color: "#DBEAFE" }]}>
                              {t.key.toUpperCase()}{t.isRecommended ? " · TOP PICK" : ""}
                            </Text>
                            <Text style={[styles.tierPrice, active && { color: "#FFFFFF" }]}>{fmtMoney(t.total)}</Text>
                            <Text style={[styles.tierLbl, active && { color: "#EFF6FF" }]} numberOfLines={1}>{t.label}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : (
                    <View style={styles.customQuoteSummary}>
                      {customItems.slice(0, 4).map((it, idx) => (
                        <View key={idx} style={styles.cardTop}>
                          <Text style={styles.metaTxt} numberOfLines={1}>
                            {it.quantity}x {it.description}
                          </Text>
                          <Text style={styles.quoteNo}>{fmtMoney(it.quantity * it.unitPrice)}</Text>
                        </View>
                      ))}
                      <View style={[styles.cardTop, { marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderColor: COLORS.border }]}>
                        <Text style={styles.quoteNo}>Total Estimate</Text>
                        <Text style={[styles.tierPrice, { color: COLORS.navy }]}>{fmtMoney(q.grandTotal)}</Text>
                      </View>
                    </View>
                  )}

                  <View style={styles.btnRow}>
                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: COLORS.navySoft, borderColor: COLORS.navyBorder }]}
                      disabled={busyId === q.id}
                      onPress={async () => {
                        setBusyId(q.id);
                        try {
                          const msg = await textEstimateLink(q.id);
                          Alert.alert("Estimate Texted", msg);
                        } catch (e: any) {
                          Alert.alert("SMS Note", e?.message || "Could not send estimate SMS.");
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      <Text style={[styles.actionTxt, { color: COLORS.navy }]} numberOfLines={1}>
                        {q.isTiered ? "Text 3-Tier Link" : "Text Quote Link"}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.actionBtn}
                      onPress={() => {
                        Share.share({
                          title: `${q.quoteNumber} — ${q.isTiered ? "Good / Better / Best Options" : "Service Estimate"}`,
                          message: q.isTiered
                            ? `${q.customerName}: Compare Good / Better / Best options (${q.quoteNumber}) and approve online: ${shareUrl}`
                            : `${q.customerName}: Review and approve your estimate (${q.quoteNumber} · ${fmtMoney(q.grandTotal)}) online: ${shareUrl}`,
                        }).catch(() => {});
                      }}
                    >
                      <Text style={styles.actionTxt} numberOfLines={1}>Share</Text>
                    </TouchableOpacity>

                    {!isConverted && (
                      <TouchableOpacity
                        style={[styles.actionBtn, { backgroundColor: COLORS.green, borderColor: COLORS.green }]}
                        disabled={busyId === q.id}
                        onPress={async () => {
                          setBusyId(q.id);
                          try {
                            const msg = await approveAndConvertEstimate(q.id);
                            Alert.alert("Converted to Dispatch Stop", msg);
                          } catch (e: any) {
                            Alert.alert("Conversion Note", e?.message || "Could not convert estimate.");
                          } finally {
                            setBusyId(null);
                          }
                        }}
                      >
                        <Text style={[styles.actionTxt, { color: "#FFFFFF" }]} numberOfLines={1}>
                          Approve &amp; Dispatch
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </>
      )}

      {sub === "sms" && (
        <>
          <View style={styles.headCard}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.kicker}>TWO-WAY CUSTOMER TEXTING</Text>
              <Text style={styles.title} numberOfLines={1}>Customer SMS Inbox</Text>
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.lbl}>Tap Any Customer to Open 2-Way SMS:</Text>
            <View style={styles.chipRow}>
              {customers.slice(0, 8).map((c) => (
                <TouchableOpacity
                  key={c.id}
                  style={styles.chip}
                  onPress={() =>
                    openSmsForCustomer({
                      customerId: c.id,
                      customerName: sanitizeCustomerName(c.name),
                      phone: c.phone || "(207) 555-0100",
                    })
                  }
                >
                  <Text style={styles.chipTxt} numberOfLines={1}>Text {sanitizeCustomerName(c.name)}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {smsThreads.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTxt}>No SMS threads yet. Tap a customer above to send a dispatch text.</Text>
            </View>
          ) : (
            smsThreads.map((t) => (
              <TouchableOpacity
                key={t.key}
                style={[styles.card, t.unread > 0 && { borderColor: COLORS.orange, borderWidth: 2 }]}
                onPress={() =>
                  openSmsForCustomer({
                    customerId: t.customerId,
                    customerName: t.customerName,
                    phone: t.phone,
                  })
                }
              >
                <View style={styles.cardTop}>
                  <Text style={styles.quoteNo} numberOfLines={1}>{t.customerName}</Text>
                  <Text style={[styles.badge, t.lastDirection === "Inbound" && styles.badgeOrange]}>
                    {t.unread > 0 ? `${t.unread} New Reply` : t.lastDirection === "Inbound" ? "Customer Replied" : "Sent"}
                  </Text>
                </View>
                <Text style={styles.metaTxt}>{t.phone}</Text>
                <Text style={styles.smsPreview} numberOfLines={2}>{t.lastBody}</Text>
              </TouchableOpacity>
            ))
          )}
        </>
      )}

      {sub === "reviews" && (
        <>
          <View style={styles.card}>
            <Text style={styles.kicker}>AUTOMATED GOOGLE REVIEWS</Text>
            <Text style={styles.formTitle}>Auto-Send Review SMS After Job Completion</Text>
            <Text style={styles.metaTxt}>
              Whenever a technician completes a stop on their phone, FieldZenPro automatically texts your customer a friendly thank-you with your direct Google Review link.
            </Text>

            <TouchableOpacity
              style={[styles.toggleCard, autoReviewDraft && styles.toggleCardOn]}
              onPress={() => setAutoReviewDraft((v) => !v)}
            >
              <Text style={styles.toggleTitle}>
                {autoReviewDraft ? "[ON] Auto-Text Google Review When Stop Completes" : "[OFF] Manual Review Requests Only"}
              </Text>
            </TouchableOpacity>

            <Text style={styles.lbl}>Your Google Business Review Link</Text>
            <TextInput
              style={styles.input}
              value={reviewUrlDraft}
              onChangeText={setReviewUrlDraft}
              autoCapitalize="none"
              placeholder="https://g.page/r/your-shop/review"
              placeholderTextColor={COLORS.inkMuted}
            />

            <TouchableOpacity
              style={[styles.primaryBtn, savingReview && { opacity: 0.6 }]}
              disabled={savingReview}
              onPress={async () => {
                setSavingReview(true);
                try {
                  await saveGoogleReviewSettings(reviewUrlDraft, autoReviewDraft);
                  Alert.alert("Saved", "Google Review automation settings updated.");
                } catch (e: any) {
                  Alert.alert("Note", e?.message || "Saved on this device.");
                } finally {
                  setSavingReview(false);
                }
              }}
            >
              <Text style={styles.primaryTxt}>Save Google Review Automation</Text>
            </TouchableOpacity>
          </View>

          <Text style={[styles.lbl, { marginLeft: 4, marginBottom: 8 }]}>
            Completed Stops ({completedJobs.length})
          </Text>
          {completedJobs.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTxt}>Complete any stop in the Stops tab to trigger an automated Google Review SMS.</Text>
            </View>
          ) : (
            completedJobs.map((j) => {
              const sent = reviewSentJobIds.includes(j.id);
              return (
                <View key={j.id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <Text style={styles.quoteNo} numberOfLines={1}>
                      WO-{String(j.id).padStart(4, "0")} · {j.customerName}
                    </Text>
                    <Text style={[styles.badge, sent && styles.badgeGreen]}>
                      {sent ? "Review SMS Sent" : "Ready"}
                    </Text>
                  </View>
                  <Text style={styles.metaTxt} numberOfLines={1}>{j.description}</Text>
                  <TouchableOpacity
                    style={[styles.actionBtn, { marginTop: 10, backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder }]}
                    onPress={async () => {
                      const msg = await sendGoogleReviewForJob(j.id);
                      Alert.alert("Google Review SMS", msg);
                    }}
                  >
                    <Text style={[styles.actionTxt, { color: COLORS.green }]}>
                      {sent ? "Resend Google Review SMS" : "Send Google Review SMS Now"}
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            })
          )}
        </>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  content: { padding: 12, paddingBottom: 32, width: "100%", maxWidth: 760, alignSelf: "center" },
  subRow: { flexDirection: "row", backgroundColor: COLORS.slate100, borderRadius: 12, padding: 3, borderWidth: 1, borderColor: COLORS.border, marginBottom: 12 },
  subBtn: { flex: 1, height: 44, borderRadius: 9, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  subBtnActive: { backgroundColor: COLORS.navy },
  subTxt: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  headCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  kicker: { fontSize: 10, fontWeight: "900", color: COLORS.orangeText, letterSpacing: 0.6 },
  title: { fontSize: 20, fontWeight: "800", color: COLORS.ink },
  orangeBtn: { backgroundColor: COLORS.orange, paddingHorizontal: 14, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  orangeBtnTxt: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  card: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  quoteNo: { flex: 1, fontSize: 15, fontWeight: "800", color: COLORS.ink, minWidth: 0 },
  quoteTitle: { fontSize: 15, fontWeight: "700", color: COLORS.inkSecondary, marginTop: 4, marginBottom: 10 },
  badge: { fontSize: 11, fontWeight: "800", color: COLORS.navy, backgroundColor: COLORS.navySoft, borderWidth: 1, borderColor: COLORS.navyBorder, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99, overflow: "hidden" },
  badgeGreen: { color: COLORS.green, backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
  badgeOrange: { color: COLORS.orangeText, backgroundColor: COLORS.orangeSoft, borderColor: COLORS.orangeBorder },
  tiersGrid: { flexDirection: "row", gap: 8, marginBottom: 10 },
  tierPill: { flex: 1, borderRadius: 12, padding: 10, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50 },
  tierPillActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  tierKey: { fontSize: 10, fontWeight: "900", color: COLORS.navy },
  tierPrice: { fontSize: 17, fontWeight: "900", color: COLORS.ink, marginVertical: 2 },
  tierLbl: { fontSize: 11, fontWeight: "700", color: COLORS.inkSecondary },
  customQuoteSummary: { backgroundColor: COLORS.slate50, borderRadius: 12, padding: 11, borderWidth: 1, borderColor: COLORS.border, marginBottom: 10, gap: 4 },
  customLineBox: { backgroundColor: COLORS.slate50, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: COLORS.border, marginBottom: 8 },
  qtyLbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkMuted },
  qtyInput: { width: 58, marginBottom: 0, textAlign: "center", fontWeight: "800", backgroundColor: COLORS.white },
  removeLineBtn: { width: 38, height: 42, borderRadius: 10, backgroundColor: COLORS.dangerSoft, alignItems: "center", justifyContent: "center" },
  removeLineTxt: { fontSize: 14, fontWeight: "900", color: COLORS.danger },
  catalogBox: { marginTop: 10, backgroundColor: COLORS.slate50, borderRadius: 12, padding: 11, borderWidth: 1.5, borderColor: COLORS.navyBorder },
  catalogItemRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: COLORS.white, borderRadius: 10, padding: 10, borderWidth: 1, borderColor: COLORS.border, marginBottom: 6 },
  catalogItemName: { fontSize: 14, fontWeight: "800", color: COLORS.ink },
  catalogItemPrice: { fontSize: 15, fontWeight: "900", color: COLORS.navy },
  totalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderColor: COLORS.border },
  btnRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  actionBtn: { flexGrow: 1, minHeight: 46, paddingHorizontal: 12, borderRadius: 11, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: "center", justifyContent: "center" },
  actionTxt: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  formTitle: { fontSize: 17, fontWeight: "800", color: COLORS.ink, marginBottom: 6, marginTop: 2 },
  lbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkMuted, marginTop: 10, marginBottom: 6 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 12, minHeight: 40, borderRadius: 10, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50, alignItems: "center", justifyContent: "center" },
  chipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  chipTxt: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontSize: 15, color: COLORS.ink, backgroundColor: COLORS.slate50, marginBottom: 6 },
  tierInputRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  priceInput: { width: 96, marginBottom: 0, textAlign: "right", fontWeight: "800", backgroundColor: COLORS.white },
  primaryBtn: { backgroundColor: COLORS.navy, minHeight: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 14 },
  primaryTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
  metaTxt: { fontSize: 13, fontWeight: "600", color: COLORS.inkMuted, marginTop: 3, lineHeight: 19 },
  smsPreview: { fontSize: 14, fontWeight: "600", color: COLORS.ink, marginTop: 6, lineHeight: 20 },
  toggleCard: { marginTop: 12, padding: 14, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50 },
  toggleCardOn: { backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
  toggleTitle: { fontSize: 14, fontWeight: "800", color: COLORS.ink },
  emptyBox: { backgroundColor: COLORS.white, borderRadius: 16, padding: 26, alignItems: "center", borderWidth: 1.5, borderColor: COLORS.border },
  emptyTxt: { fontSize: 14, fontWeight: "700", color: COLORS.inkMuted, textAlign: "center", lineHeight: 20 },
});
