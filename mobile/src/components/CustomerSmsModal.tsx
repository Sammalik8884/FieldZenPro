import React, { useState, useMemo } from "react";
import { Modal, View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { COLORS } from "../theme/colors";
import { useMobileApp } from "../context/MobileAppContext";
import { sanitizeCustomerName } from "../api/mobileApi";

const QUICK_TEMPLATES = [
  "On my way — arriving in about 15 minutes.",
  "Technician has arrived on site.",
  "Diagnostics complete — sending Good / Better / Best options shortly.",
  "Service complete — thank you for choosing our team!",
];

export const CustomerSmsModal: React.FC = () => {
  const {
    smsModalTarget,
    closeSmsModal,
    smsMessages,
    sendCustomerSms,
    simulateCustomerSmsReply,
    companyName,
  } = useMobileApp();

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const threadMessages = useMemo(() => {
    if (!smsModalTarget) return [];
    const targetName = sanitizeCustomerName(smsModalTarget.customerName).toLowerCase();
    return smsMessages
      .filter(
        (m) =>
          (smsModalTarget.customerId && m.customerId === smsModalTarget.customerId) ||
          (smsModalTarget.phone && (m.fromNumber === smsModalTarget.phone || m.toNumber === smsModalTarget.phone)) ||
          sanitizeCustomerName(m.customerName).toLowerCase() === targetName
      )
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }, [smsMessages, smsModalTarget]);

  if (!smsModalTarget) return null;

  const handleSend = async (customText?: string) => {
    const body = (customText ?? draft).trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await sendCustomerSms({
        customerId: smsModalTarget.customerId,
        customerName: smsModalTarget.customerName,
        phone: smsModalTarget.phone,
        workOrderId: smsModalTarget.workOrderId,
        body,
      });
      if (!customText) setDraft("");
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={!!smsModalTarget} animationType="slide" onRequestClose={closeSmsModal}>
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.topBar}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.kicker}>2-WAY CUSTOMER SMS</Text>
            <Text style={styles.custName} numberOfLines={1}>
              {sanitizeCustomerName(smsModalTarget.customerName)}
            </Text>
            <Text style={styles.phoneTxt} numberOfLines={1}>
              {smsModalTarget.phone || "Mobile SMS Thread"}
              {smsModalTarget.workOrderId ? ` · WO-${String(smsModalTarget.workOrderId).padStart(4, "0")}` : ""}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.simBtn}
            onPress={() =>
              simulateCustomerSmsReply({
                customerId: smsModalTarget.customerId,
                customerName: smsModalTarget.customerName,
                phone: smsModalTarget.phone,
              })
            }
          >
            <Text style={styles.simBtnTxt}>Test Reply</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.closeBtn} onPress={closeSmsModal}>
            <Text style={styles.closeTxt}>Close</Text>
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tplStrip} contentContainerStyle={styles.tplContent}>
          {QUICK_TEMPLATES.map((tpl) => (
            <TouchableOpacity key={tpl} style={styles.tplChip} onPress={() => handleSend(tpl)}>
              <Text style={styles.tplTxt} numberOfLines={1}>{tpl}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <ScrollView style={styles.chatBody} contentContainerStyle={{ padding: 14, paddingBottom: 24 }}>
          {threadMessages.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Start 2-Way SMS Conversation</Text>
              <Text style={styles.emptySub}>
                Tap a quick dispatch message above or type a custom text below. Replies from {sanitizeCustomerName(smsModalTarget.customerName)} appear right here.
              </Text>
            </View>
          ) : (
            threadMessages.map((m) => {
              const inbound = m.direction === "Inbound";
              return (
                <View key={m.id} style={[styles.bubble, inbound ? styles.inBubble : styles.outBubble]}>
                  <View style={styles.bubbleMetaRow}>
                    <Text style={[styles.bubbleSender, !inbound && { color: "#DBEAFE" }]}>
                      {inbound ? sanitizeCustomerName(smsModalTarget.customerName) : companyName}
                    </Text>
                    {m.category && m.category !== "Chat" ? (
                      <Text style={[styles.catBadge, !inbound && styles.catBadgeOut]}>{m.category}</Text>
                    ) : null}
                  </View>
                  <Text style={[styles.bubbleTxt, !inbound && { color: "#FFFFFF" }]}>{m.body}</Text>
                  <Text style={[styles.timeTxt, !inbound && { color: "#BFDBFE" }]}>
                    {String(m.createdAt).slice(11, 16) || "Just now"} · {m.status}
                  </Text>
                </View>
              );
            })
          )}
        </ScrollView>

        <View style={styles.inputBar}>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            placeholder="Write text message to customer..."
            placeholderTextColor={COLORS.inkMuted}
            multiline
          />
          <TouchableOpacity style={[styles.sendBtn, !draft.trim() && { opacity: 0.5 }]} onPress={() => handleSend()} disabled={!draft.trim() || sending}>
            <Text style={styles.sendTxt}>Send</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 46,
    paddingBottom: 12,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1.5,
    borderColor: COLORS.border,
  },
  kicker: { fontSize: 10, fontWeight: "900", color: COLORS.orangeText, letterSpacing: 0.6 },
  custName: { fontSize: 19, fontWeight: "800", color: COLORS.ink },
  phoneTxt: { fontSize: 12, fontWeight: "700", color: COLORS.inkMuted },
  simBtn: {
    paddingHorizontal: 11,
    height: 40,
    borderRadius: 10,
    backgroundColor: COLORS.greenSoft,
    borderWidth: 1.5,
    borderColor: COLORS.greenBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  simBtnTxt: { fontSize: 12, fontWeight: "800", color: COLORS.green },
  closeBtn: {
    paddingHorizontal: 13,
    height: 40,
    borderRadius: 10,
    backgroundColor: COLORS.slate100,
    alignItems: "center",
    justifyContent: "center",
  },
  closeTxt: { fontSize: 14, fontWeight: "800", color: COLORS.navy },
  tplStrip: { maxHeight: 54, backgroundColor: COLORS.white, borderBottomWidth: 1, borderColor: COLORS.borderSubtle },
  tplContent: { paddingHorizontal: 12, paddingVertical: 8, gap: 8, alignItems: "center" },
  tplChip: {
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 99,
    backgroundColor: COLORS.navySoft,
    borderWidth: 1,
    borderColor: COLORS.navyBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  tplTxt: { fontSize: 12, fontWeight: "800", color: COLORS.navy },
  chatBody: { flex: 1 },
  emptyBox: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 22,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    marginTop: 12,
  },
  emptyTitle: { fontSize: 16, fontWeight: "800", color: COLORS.ink, marginBottom: 6 },
  emptySub: { fontSize: 14, color: COLORS.inkSecondary, lineHeight: 20 },
  bubble: { borderRadius: 16, padding: 13, marginBottom: 10, maxWidth: "88%" },
  inBubble: {
    alignSelf: "flex-start",
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  outBubble: {
    alignSelf: "flex-end",
    backgroundColor: COLORS.navy,
  },
  bubbleMetaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 4 },
  bubbleSender: { fontSize: 11, fontWeight: "800", color: COLORS.navy },
  catBadge: {
    fontSize: 10,
    fontWeight: "900",
    color: COLORS.green,
    backgroundColor: COLORS.greenSoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: "hidden",
  },
  catBadgeOut: { color: COLORS.navy, backgroundColor: "#FFFFFF" },
  bubbleTxt: { fontSize: 15, fontWeight: "600", color: COLORS.ink, lineHeight: 21 },
  timeTxt: { fontSize: 11, fontWeight: "600", color: COLORS.inkMuted, marginTop: 5 },
  inputBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    backgroundColor: COLORS.white,
    borderTopWidth: 1.5,
    borderColor: COLORS.border,
  },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 96,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: COLORS.ink,
    backgroundColor: COLORS.slate50,
  },
  sendBtn: {
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: COLORS.orange,
    alignItems: "center",
    justifyContent: "center",
  },
  sendTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
