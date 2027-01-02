import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import {
  mobileApi,
  API_BASE_URL,
  MobileWorkOrder,
  MobileCustomer,
  MobileInvoice,
  MobileQuotation,
  MobileQuoteTier,
  MobileQuoteTierItem,
  MobileCatalogItem,
  MobileSmsMessage,
  TierKey,
  MobileMagicProfile,
  EnabledModulesConfig,
  DEFAULT_MOBILE_MODULES,
  buildSeedMobileJobs,
  buildMobilePublicEstimateToken,
  normalizeServerQuotation,
  decodeMagicLinkInput,
  buildWeekAssignments,
  dayIso9,
  addDays,
  isMobileJwtExpired,
  sanitizeCustomerName,
  sanitizeBrandCompanyName,
  SAMPLE_MOBILE_CSV_ROWS,
  SAMPLE_MOBILE_PRODUCTS_CSV_ROWS,
} from "../api/mobileApi";
import { offlineQueue } from "../offline/offlineQueue";
import {
  setMobileTrackerContext,
  trackMobileFeature,
  flushMobileEngagement,
  markMobileWorkspaceSaved,
  startMobileEngagementHeartbeat,
} from "../services/mobileEngagementTracker";

interface CustomFieldDef {
  key: string;
  label: string;
}

export type MobileTab = "truck" | "dispatch" | "quotes" | "billing" | "muse";

export interface TenantChoice {
  tenantId: number;
  companyName: string;
  userId: string;
}

export interface SignInResult {
  requiresTenantSelection: boolean;
  tempToken?: string;
  tenants?: TenantChoice[];
}

export interface SmsModalTarget {
  customerId?: number;
  customerName: string;
  phone: string;
  workOrderId?: number;
}

export interface CreateTieredEstimateInput {
  customerId: number;
  customerName: string;
  customerPhone: string;
  title: string;
  goodLabel: string;
  goodPrice: number;
  betterLabel: string;
  betterPrice: number;
  bestLabel: string;
  bestPrice: number;
}

export interface CreateCustomEstimateInput {
  customerId: number;
  customerName: string;
  customerPhone: string;
  title: string;
  items: MobileQuoteTierItem[];
}

interface MobileContextValue {
  isAuthenticated: boolean;
  isGuest: boolean;
  companyName: string;
  companyEmail: string;
  taxRate: number;
  userEmail: string;
  userRoles: string[];
  isTechOnly: boolean;
  enabledModules: EnabledModulesConfig;
  saveShopSettingsAndModules: (input: {
    companyName?: string;
    companyEmail?: string;
    taxRate?: number;
    enabledModules?: Partial<EnabledModulesConfig>;
  }) => Promise<void>;
  magicProfile: MobileMagicProfile | null;
  jobs: MobileWorkOrder[];
  customers: MobileCustomer[];
  invoices: MobileInvoice[];
  quotations: MobileQuotation[];
  catalogItems: MobileCatalogItem[];
  smsMessages: MobileSmsMessage[];
  unreadSmsCount: number;
  smsModalTarget: SmsModalTarget | null;
  openSmsForCustomer: (target: SmsModalTarget) => void;
  closeSmsModal: () => void;
  sendCustomerSms: (input: { customerId?: number; customerName: string; phone: string; workOrderId?: number; body: string; category?: string }) => Promise<void>;
  simulateCustomerSmsReply: (input: { customerId?: number; customerName: string; phone: string; body?: string }) => Promise<void>;
  googleReviewUrl: string;
  autoGoogleReviewOnComplete: boolean;
  reviewSentJobIds: number[];
  saveGoogleReviewSettings: (url: string, autoOnComplete: boolean) => Promise<void>;
  sendGoogleReviewForJob: (jobId: number) => Promise<string>;
  createTieredEstimate: (input: CreateTieredEstimateInput) => Promise<MobileQuotation>;
  createCustomEstimate: (input: CreateCustomEstimateInput) => Promise<MobileQuotation>;
  importSampleProductsCsv: () => Promise<number>;
  selectEstimateTier: (quoteId: number, tierKey: TierKey) => Promise<void>;
  textEstimateLink: (quoteId: number) => Promise<string>;
  approveAndConvertEstimate: (quoteId: number) => Promise<string>;
  qbConnected: boolean;
  qbCompanyName: string;
  qbLastSummary: string;
  connectQuickBooksMobile: () => Promise<string>;
  runTwoWayQuickBooksMobile: () => Promise<string>;
  pullQuickBooksPaymentMobile: (invoiceId?: number) => Promise<string>;
  technicians: { id: string; fullName: string; role?: string }[];
  addCrewMember: (input: { fullName: string; email: string; password?: string; role?: string }) => Promise<string>;
  customFields: CustomFieldDef[];
  workOrdersLabel: string;
  pendingSyncCount: number;
  isSimulatedOffline: boolean;
  toggleSimulatedOffline: () => Promise<{ synced: number }>;
  importSampleCsvStops: () => Promise<number>;
  unsavedGuestChanges: number;
  saveOtpVisible: boolean;
  setSaveOtpVisible: (v: boolean) => void;
  selectedJob: MobileWorkOrder | null;
  setSelectedJob: (job: MobileWorkOrder | null) => void;
  activeTab: MobileTab;
  setActiveTab: (t: MobileTab) => void;
  startInstantDemo: (magic?: MobileMagicProfile | null) => Promise<void>;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  signInStepTwo: (tempToken: string, tenantId: number) => Promise<void>;
  completeOtpClaim: (authResp: any, company: string, email: string) => Promise<void>;
  signOut: () => Promise<void>;
  updateJob: (jobId: number, patch: Partial<MobileWorkOrder>) => Promise<void>;
  reorderStop: (jobId: number, direction: -1 | 1) => Promise<void>;
  applyBuildWeekPlan: (selectedIds: number[], outlierIds: number[], weekMonday: Date) => Promise<void>;
  markNotDone: (jobId: number, notes?: string) => Promise<void>;
  completeJobAndInvoice: (
    jobId: number,
    notes: string,
    extras?: { photoUris?: string[]; signedBy?: string; checklistPassed?: boolean }
  ) => Promise<void>;
  markInvoicePaid: (invoiceId: number, methodLabel?: string) => Promise<void>;
  createCustomInvoice: (input: { customerId: number; customerName: string; description: string; amount: number; isMaterial?: boolean }) => Promise<void>;
  createQuickJob: (input: {
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    description: string;
    technicianName?: string;
  }) => Promise<void>;
  syncOfflineNow: () => Promise<number>;
  refreshCloudData: () => Promise<void>;
}

const MobileAppContext = createContext<MobileContextValue | undefined>(undefined);

const GUEST_ROLES = ["Admin", "Manager", "Technician"];
const DEFAULT_TECHS = [
  { id: "tech-mike", fullName: "Mike Reynolds" },
  { id: "tech-dave", fullName: "Dave Turner" },
  { id: "tech-sarah", fullName: "Sarah Kimball" },
];
const DEFAULT_REVIEW_URL = "https://g.page/r/fieldzenpro-service/review";

export const MobileAppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isGuest, setIsGuest] = useState(false);
  const [companyName, setCompanyName] = useState("FieldZenPro");
  const [companyEmail, setCompanyEmail] = useState("");
  const [taxRate, setTaxRate] = useState(0);
  const [userEmail, setUserEmail] = useState("");
  const [userRoles, setUserRoles] = useState<string[]>(GUEST_ROLES);
  const [enabledModules, setEnabledModules] = useState<EnabledModulesConfig>(DEFAULT_MOBILE_MODULES);
  const [magicProfile, setMagicProfile] = useState<MobileMagicProfile | null>(null);

  const [jobs, setJobs] = useState<MobileWorkOrder[]>([]);
  const [customers, setCustomers] = useState<MobileCustomer[]>([]);
  const [invoices, setInvoices] = useState<MobileInvoice[]>([]);
  const [quotations, setQuotations] = useState<MobileQuotation[]>([]);
  const [catalogItems, setCatalogItems] = useState<MobileCatalogItem[]>([]);
  const [smsMessages, setSmsMessages] = useState<MobileSmsMessage[]>([]);
  const [smsModalTarget, setSmsModalTarget] = useState<SmsModalTarget | null>(null);

  const [googleReviewUrl, setGoogleReviewUrl] = useState(DEFAULT_REVIEW_URL);
  const [autoGoogleReviewOnComplete, setAutoGoogleReviewOnComplete] = useState(true);
  const [reviewSentJobIds, setReviewSentJobIds] = useState<number[]>([]);
  const [companySettingsCache, setCompanySettingsCache] = useState<any>(null);

  const [qbConnected, setQbConnected] = useState(true);
  const [qbCompanyName, setQbCompanyName] = useState("FieldZenPro Books (2-Way Mirror)");
  const [qbLastSummary, setQbLastSummary] = useState("");

  const [technicians, setTechnicians] = useState<{ id: string; fullName: string; role?: string }[]>(DEFAULT_TECHS);
  const [customFields, setCustomFields] = useState<CustomFieldDef[]>([{ key: "equipment_serial", label: "Equipment Make / Serial #" }]);
  const [workOrdersLabel, setWorkOrdersLabel] = useState("Truck Stops");

  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSimulatedOffline, setIsSimulatedOffline] = useState(false);
  const [unsavedGuestChanges, setUnsavedGuestChanges] = useState(0);
  const [saveOtpVisible, setSaveOtpVisible] = useState(false);
  const [selectedJob, setSelectedJob] = useState<MobileWorkOrder | null>(null);
  const [activeTab, setActiveTab] = useState<MobileTab>("truck");

  const tabRef = useRef<MobileTab>("truck");
  tabRef.current = activeTab;

  const isTechOnly = userRoles.includes("Technician") && !userRoles.some((r) => r === "Admin" || r === "Manager" || r === "SuperAdmin");
  const unreadSmsCount = smsMessages.filter((m) => m.direction === "Inbound" && !m.isRead).length;

  useEffect(() => {
    setMobileTrackerContext({
      active: isAuthenticated && isGuest,
      pagePath: "/mobile/" + activeTab,
      companyHint: magicProfile?.company,
      companyEmail: magicProfile?.email,
      contactPerson: magicProfile?.contact,
      phone: magicProfile?.phone,
      locationHint: [magicProfile?.city, magicProfile?.state].filter(Boolean).join(", "),
      tradePreset: magicProfile?.trade,
      unsavedEdits: unsavedGuestChanges,
    });
  }, [isAuthenticated, isGuest, activeTab, magicProfile, unsavedGuestChanges]);

  useEffect(() => startMobileEngagementHeartbeat(() => tabRef.current), []);

  useEffect(() => {
    (async () => {
      const q = await offlineQueue.list();
      setPendingSyncCount(q.length);

      const initialUrl = await Linking.getInitialURL();
      if (initialUrl && (initialUrl.includes("m=") || initialUrl.includes("company="))) {
        const decoded = decodeMagicLinkInput(initialUrl);
        if (decoded) {
          await startInstantDemo(decoded);
          return;
        }
      }

      const savedToken = await AsyncStorage.getItem("fzp_mobile_token");
      const savedTokenAt = await AsyncStorage.getItem("fzp_mobile_token_saved_at");
      const savedUser = await AsyncStorage.getItem("fzp_mobile_user");
      if (savedToken && savedUser) {
        if (isMobileJwtExpired(savedToken, savedTokenAt)) {
          await AsyncStorage.removeItem("fzp_mobile_token");
          await AsyncStorage.removeItem("fzp_mobile_token_saved_at");
          await AsyncStorage.removeItem("fzp_mobile_user");
          return;
        }
        if (!savedTokenAt) {
          await AsyncStorage.setItem("fzp_mobile_token_saved_at", String(Date.now()));
        }
        const parsed = JSON.parse(savedUser);
        setUserEmail(parsed.email || "");
        setCompanyName(sanitizeBrandCompanyName(parsed.companyName, "FieldZenPro"));
        setUserRoles(Array.isArray(parsed.roles) && parsed.roles.length ? parsed.roles : ["Admin"]);
        setIsGuest(false);
        setIsAuthenticated(true);
        await loadCloudWorkspace();
      }
    })();
  }, []);

  const loadCloudWorkspace = async () => {
    try {
      const loadJobs = async (): Promise<any[]> => {
        try {
          const all = await mobileApi.request<any>("/WorkOrders?pageNumber=1&pageSize=1000");
          return Array.isArray(all) ? all : [];
        } catch {
          const mine = await mobileApi.request<any>("/WorkOrders/my-jobs");
          return Array.isArray(mine) ? mine : [];
        }
      };

      const [settings, wos, custs, users, invs, quotesRaw, smsRaw, reviewsRaw, qbStat, productsRaw] = await Promise.all([
        mobileApi.request<any>("/CompanySettings").catch(() => null),
        loadJobs(),
        mobileApi.request<any[]>("/Customers").catch(() => []),
        mobileApi.request<any[]>("/Auth/users").catch(() => []),
        mobileApi.request<any[]>("/Invoice").catch(() => []),
        mobileApi.getQuotations().catch(() => []),
        mobileApi.getSmsMessages().catch(() => []),
        mobileApi.getReviews().catch(() => []),
        mobileApi.getQuickBooksStatus().catch(() => null),
        mobileApi.getProducts().catch(() => []),
      ]);

      if (settings) {
        setCompanySettingsCache(settings);
        if (settings.companyName) setCompanyName(sanitizeBrandCompanyName(settings.companyName, "FieldZenPro"));
        if (typeof settings.companyEmail === "string") setCompanyEmail(settings.companyEmail);
        else if (typeof settings.email === "string") setCompanyEmail(settings.email);
        if (typeof settings.taxRate === "number") setTaxRate(settings.taxRate);
        if (typeof settings.googleReviewUrl === "string" && settings.googleReviewUrl.trim()) {
          setGoogleReviewUrl(settings.googleReviewUrl.trim());
        }
        if (typeof settings.autoGoogleReviewOnComplete === "boolean") {
          setAutoGoogleReviewOnComplete(settings.autoGoogleReviewOnComplete);
        }
        if (settings.customizationJson && settings.customizationJson !== "{}") {
          try {
            const c = JSON.parse(settings.customizationJson);
            if (c.labels?.workOrders) setWorkOrdersLabel(c.labels.workOrders);
            if (Array.isArray(c.customFields) && c.customFields.length > 0) setCustomFields(c.customFields);
            setEnabledModules({ ...DEFAULT_MOBILE_MODULES, ...(c.enabledModules || {}) });
          } catch {
            /* ignore */
          }
        }
      }

      const cleanWos = wos.map((w: any) => ({
        ...w,
        customerName: sanitizeCustomerName(w.customerName || w.customer?.companyName || w.customer?.name),
      }));
      setJobs(cleanWos);
      await AsyncStorage.setItem("fzp_cached_jobs", JSON.stringify(cleanWos));

      let normalizedCustomers: MobileCustomer[] = [];
      if (Array.isArray(custs)) {
        normalizedCustomers = custs.map((c: any) => ({
          ...c,
          name: sanitizeCustomerName(c.companyName || c.name),
        }));
        setCustomers(normalizedCustomers);
      }
      if (Array.isArray(users) && users.length > 0) {
        setTechnicians(
          users.map((u: any) => ({
            id: u.id,
            fullName: u.fullName || u.email,
            role: Array.isArray(u.roles) && u.roles.length > 0 ? u.roles[0] : "Technician",
          }))
        );
      }
      if (Array.isArray(invs)) {
        setInvoices(
          invs.map((i: any) => ({
            ...i,
            customerName: sanitizeCustomerName(i.customerName),
            status: Number(i.status) as 0 | 1 | 2 | 3,
            totalAmount: Number(i.totalAmount) || 0,
            amountPaid: Number(i.amountPaid) || 0,
            items: Array.isArray(i.items) ? i.items : [],
          }))
        );
      }
      if (Array.isArray(quotesRaw)) {
        setQuotations(
          quotesRaw.map((q: any) => {
            const norm = normalizeServerQuotation(q);
            const matchCust = normalizedCustomers.find((c) => c.id === norm.customerId);
            return { ...norm, customerPhone: norm.customerPhone || matchCust?.phone || "" };
          })
        );
      }
      if (Array.isArray(smsRaw)) {
        setSmsMessages(
          smsRaw.map((m: any) => ({
            id: Number(m.id),
            customerId: m.customerId ? Number(m.customerId) : undefined,
            customerName: sanitizeCustomerName(m.customerName, m.fromNumber || "Customer"),
            workOrderId: m.workOrderId ? Number(m.workOrderId) : undefined,
            direction: m.direction === "Inbound" ? "Inbound" : "Outbound",
            fromNumber: m.fromNumber || "",
            toNumber: m.toNumber || "",
            body: m.body || "",
            status: m.status || "Delivered",
            isRead: !!m.isRead,
            category: m.category || "Chat",
            createdAt: m.createdAt || new Date().toISOString(),
          }))
        );
      }
      if (Array.isArray(reviewsRaw)) {
        const sentIds = reviewsRaw
          .filter((r: any) => r.status === "Sent" && r.workOrderId)
          .map((r: any) => Number(r.workOrderId));
        setReviewSentJobIds(sentIds);
      }
      if (Array.isArray(productsRaw) && productsRaw.length > 0) {
        setCatalogItems(
          productsRaw.map((p: any, idx: number) => {
            const rawType = String(p.itemType || p.categoryName || p.name || "").toLowerCase();
            const isService = p.itemType === "Service" || /service|labor|diagnostic|tune-up|inspection/.test(rawType);
            return {
              id: Number(p.id) || idx + 1,
              name: String(p.name || p.productName || "Catalog Item"),
              sku: String(p.sku || p.code || `ITM-${idx + 1}`),
              itemType: isService ? "Service" : "Product",
              unitPrice: Number(p.sellingPrice ?? p.unitPrice ?? p.price ?? 0),
            };
          })
        );
      }
      if (qbStat) {
        setQbConnected(!!qbStat.isConnected);
        setQbCompanyName(qbStat.companyName || "QuickBooks Online");
        setQbLastSummary(qbStat.lastSyncSummary || "");
      }
      await AsyncStorage.setItem(
        "fzp_cached_workspace_v2",
        JSON.stringify({
          customers: normalizedCustomers,
          invoices: Array.isArray(invs) ? invs : [],
        })
      ).catch(() => {});
    } catch {
      const cached = await AsyncStorage.getItem("fzp_cached_jobs");
      if (cached) setJobs(JSON.parse(cached));
      const cachedWs = await AsyncStorage.getItem("fzp_cached_workspace_v2");
      if (cachedWs) {
        try {
          const parsedWs = JSON.parse(cachedWs);
          if (Array.isArray(parsedWs.customers)) setCustomers(parsedWs.customers);
          if (Array.isArray(parsedWs.invoices)) setInvoices(parsedWs.invoices);
        } catch {}
      }
    }
  };

  const startInstantDemo = async (magic?: MobileMagicProfile | null) => {
    const seeded = buildSeedMobileJobs(magic);
    setMagicProfile(magic || null);
    setCompanyName(seeded.companyName);
    setCustomers(seeded.customers);
    setJobs(seeded.jobs);
    setInvoices(seeded.invoices);
    setQuotations(seeded.quotations);
    setCatalogItems(seeded.catalogItems);
    setSmsMessages(seeded.smsMessages);
    setGoogleReviewUrl(DEFAULT_REVIEW_URL);
    setAutoGoogleReviewOnComplete(true);
    setReviewSentJobIds([]);
    setQbConnected(true);
    setQbCompanyName(`${seeded.companyName} · QuickBooks Online`);
    setQbLastSummary("2-Way Sync Active — Customers, Invoices & Payments mirrored.");
    setTechnicians(DEFAULT_TECHS);
    setUserRoles(GUEST_ROLES);
    setEnabledModules(DEFAULT_MOBILE_MODULES);
    setUnsavedGuestChanges(0);
    setActiveTab("truck");
    setIsGuest(true);
    setIsAuthenticated(true);
    setMobileTrackerContext({ active: true, pagePath: "/mobile/truck", companyHint: magic?.company });
    trackMobileFeature(magic ? "mobile_magic_link_open" : "mobile_trial_open", magic ? "Opened Magic Link workspace" : "Opened instant trial");
  };

  const persistSession = async (data: any, company: string) => {
    const safeCompany = sanitizeBrandCompanyName(company, "FieldZenPro");
    const roles = Array.isArray(data.roles) && data.roles.length ? data.roles : ["Admin"];
    await AsyncStorage.setItem("fzp_mobile_token", data.token);
    await AsyncStorage.setItem("fzp_mobile_token_saved_at", String(Date.now()));
    await AsyncStorage.setItem("fzp_mobile_user", JSON.stringify({ email: data.email, companyName: safeCompany, roles }));
    setCompanyName(safeCompany);
    setUserEmail(data.email || "");
    setUserRoles(roles);
    setEnabledModules(DEFAULT_MOBILE_MODULES);
    setInvoices([]);
    setQuotations([]);
    setSmsMessages([]);
    setIsGuest(false);
    setIsAuthenticated(true);
    setActiveTab("truck");
    await loadCloudWorkspace();
  };

  const signIn = async (email: string, password: string): Promise<SignInResult> => {
    const data = await mobileApi.login(email, password);
    if (data?.requiresTenantSelection) {
      return { requiresTenantSelection: true, tempToken: data.tempToken, tenants: data.tenants || [] };
    }
    if (!data?.token) throw new Error("Invalid email or password.");
    await persistSession(data, data.fullName || "My Shop");
    return { requiresTenantSelection: false };
  };

  const signInStepTwo = async (tempToken: string, tenantId: number) => {
    const data = await mobileApi.loginStepTwo(tempToken, tenantId);
    if (!data?.token) throw new Error("Could not open that workspace. Please try again.");
    await persistSession(data, data.fullName || "My Shop");
  };

  const completeOtpClaim = async (authResp: any, company: string, email: string) => {
    await markMobileWorkspaceSaved(email);
    await flushMobileEngagement();
    setSaveOtpVisible(false);
    setUnsavedGuestChanges(0);
    await persistSession({ ...authResp, email: authResp.email || email }, company);
  };

  const signOut = async () => {
    await AsyncStorage.removeItem("fzp_mobile_token");
    await AsyncStorage.removeItem("fzp_mobile_token_saved_at");
    await AsyncStorage.removeItem("fzp_mobile_user");
    setSelectedJob(null);
    setSmsModalTarget(null);
    setIsGuest(false);
    setIsAuthenticated(false);
    setSaveOtpVisible(false);
  };

  const recordGuestMutation = () => {
    if (!isGuest) return;
    setUnsavedGuestChanges((prev) => {
      const next = prev + 1;
      if (next === 1) setSaveOtpVisible(true);
      return next;
    });
  };

  const refreshPending = async () => {
    const q = await offlineQueue.list();
    setPendingSyncCount(q.length);
  };

  // ───────── 2-Way Customer SMS ─────────
  const openSmsForCustomer = (target: SmsModalTarget) => {
    trackMobileFeature("mobile_sms_open", "Opened 2-Way Customer SMS");
    setSmsModalTarget(target);
    setSmsMessages((prev) =>
      prev.map((m) =>
        (target.customerId && m.customerId === target.customerId) ||
        (target.phone && (m.fromNumber === target.phone || m.toNumber === target.phone)) ||
        m.customerName.toLowerCase() === target.customerName.toLowerCase()
          ? { ...m, isRead: true }
          : m
      )
    );
    if (!isGuest && target.customerId) {
      mobileApi.getSmsMessages(target.customerId, target.phone).catch(() => {});
    }
  };

  const closeSmsModal = () => setSmsModalTarget(null);

  const sendCustomerSms = async (input: {
    customerId?: number;
    customerName: string;
    phone: string;
    workOrderId?: number;
    body: string;
    category?: string;
  }) => {
    const text = input.body.trim();
    if (!text) return;
    trackMobileFeature("mobile_sms_send", "Sent 2-Way Customer SMS");
    const tempId = Date.now();
    const localMsg: MobileSmsMessage = {
      id: tempId,
      customerId: input.customerId,
      customerName: sanitizeCustomerName(input.customerName),
      workOrderId: input.workOrderId,
      direction: "Outbound",
      fromNumber: "+1 (800) 555-0199",
      toNumber: input.phone || "(207) 555-0100",
      body: text,
      status: isSimulatedOffline ? "Queued Offline" : "Delivered",
      isRead: true,
      category: input.category || "Chat",
      createdAt: new Date().toISOString(),
    };
    setSmsMessages((prev) => [...prev, localMsg]);
    recordGuestMutation();

    if (isSimulatedOffline) {
      await offlineQueue.enqueue({
        endpoint: "/sms/send",
        method: "POST",
        payload: {
          customerId: input.customerId,
          workOrderId: input.workOrderId,
          toNumber: input.phone,
          body: text,
          category: input.category || "Chat",
        },
        summary: `Send SMS to ${localMsg.customerName}`,
        demoOnly: isGuest,
      });
      await refreshPending();
      return;
    }

    if (!isGuest) {
      try {
        const saved = await mobileApi.sendSms({
          customerId: input.customerId,
          workOrderId: input.workOrderId,
          toNumber: input.phone,
          body: text,
          category: input.category || "Chat",
        });
        setSmsMessages((prev) => prev.map((m) => (m.id === tempId ? { ...localMsg, id: saved.id || tempId, status: saved.status || "Delivered" } : m)));
      } catch {
        /* keep local optimistic message */
      }
    }
  };

  const simulateCustomerSmsReply = async (input: { customerId?: number; customerName: string; phone: string; body?: string }) => {
    trackMobileFeature("mobile_sms_simulate_inbound", "Simulated Inbound Customer SMS");
    const replyBody = input.body?.trim() || "Got it — side gate is unlocked and our manager is onsite. Thank you!";
    if (isGuest || isSimulatedOffline) {
      const inbound: MobileSmsMessage = {
        id: Date.now(),
        customerId: input.customerId,
        customerName: sanitizeCustomerName(input.customerName),
        direction: "Inbound",
        fromNumber: input.phone || "(207) 555-0100",
        toNumber: "+1 (800) 555-0199",
        body: replyBody,
        status: "Received",
        isRead: smsModalTarget?.customerName === input.customerName,
        category: "Chat",
        createdAt: new Date().toISOString(),
      };
      setSmsMessages((prev) => [...prev, inbound]);
      return;
    }
    const saved = await mobileApi.simulateInboundSms({
      customerId: input.customerId,
      fromNumber: input.phone,
      body: replyBody,
    });
    setSmsMessages((prev) => [
      ...prev,
      {
        id: saved.id || Date.now(),
        customerId: saved.customerId || input.customerId,
        customerName: sanitizeCustomerName(saved.customerName || input.customerName),
        direction: "Inbound",
        fromNumber: saved.fromNumber || input.phone,
        toNumber: saved.toNumber || "+1 (800) 555-0199",
        body: saved.body || replyBody,
        status: "Received",
        isRead: true,
        category: "Chat",
        createdAt: saved.createdAt || new Date().toISOString(),
      },
    ]);
  };

  // ───────── Automated Google Reviews ─────────
  const saveGoogleReviewSettings = async (url: string, autoOnComplete: boolean) => {
    trackMobileFeature("mobile_save_google_review_settings", "Saved Google Review Automation settings");
    const cleanUrl = url.trim() || DEFAULT_REVIEW_URL;
    setGoogleReviewUrl(cleanUrl);
    setAutoGoogleReviewOnComplete(autoOnComplete);
    recordGuestMutation();
    if (!isGuest) {
      await mobileApi.request("/CompanySettings", "PUT", {
        ...(companySettingsCache || {}),
        companyName,
        googleReviewUrl: cleanUrl,
        autoGoogleReviewOnComplete: autoOnComplete,
      });
    }
  };

  const saveShopSettingsAndModules = async (input: {
    companyName?: string;
    companyEmail?: string;
    taxRate?: number;
    enabledModules?: Partial<EnabledModulesConfig>;
  }) => {
    trackMobileFeature("mobile_save_shop_settings", "Updated Shop Settings & Workspace Modules");
    const nextName = input.companyName?.trim()
      ? sanitizeBrandCompanyName(input.companyName.trim(), companyName)
      : companyName;
    const nextEmail = input.companyEmail !== undefined ? input.companyEmail.trim() : companyEmail;
    const nextTax = input.taxRate !== undefined && Number.isFinite(input.taxRate) ? Math.max(0, input.taxRate) : taxRate;
    const nextModules: EnabledModulesConfig = {
      ...enabledModules,
      ...(input.enabledModules || {}),
    };

    setCompanyName(nextName);
    setCompanyEmail(nextEmail);
    setTaxRate(nextTax);
    setEnabledModules(nextModules);
    recordGuestMutation();

    if (!isGuest) {
      let existingCustom: any = {};
      if (companySettingsCache?.customizationJson && companySettingsCache.customizationJson !== "{}") {
        try {
          existingCustom = JSON.parse(companySettingsCache.customizationJson);
        } catch {
          existingCustom = {};
        }
      }
      const nextCustomizationJson = JSON.stringify({
        ...existingCustom,
        enabledModules: nextModules,
      });
      const payload = {
        ...(companySettingsCache || {}),
        companyName: nextName,
        companyEmail: nextEmail,
        email: nextEmail,
        taxRate: nextTax,
        googleReviewUrl,
        autoGoogleReviewOnComplete,
        customizationJson: nextCustomizationJson,
      };
      await mobileApi.request("/CompanySettings", "PUT", payload);
      setCompanySettingsCache(payload);
    }
  };

  const sendGoogleReviewForJob = async (jobId: number): Promise<string> => {
    trackMobileFeature("mobile_send_google_review", "Sent Google Review Request SMS");
    const job = jobs.find((j) => j.id === jobId);
    const custName = sanitizeCustomerName(job?.customerName);
    const phone = job?.customerPhone || customers.find((c) => c.id === job?.customerId)?.phone || "(207) 555-0148";
    const reviewLink = googleReviewUrl || DEFAULT_REVIEW_URL;
    const smsBody = `Hi ${custName}, thank you for choosing ${companyName}! Your service (WO-${String(jobId).padStart(4, "0")}) is complete. Could you share a quick 30-second Google review? ${reviewLink}`;

    setReviewSentJobIds((prev) => (prev.includes(jobId) ? prev : [...prev, jobId]));

    if (isGuest || isSimulatedOffline) {
      setSmsMessages((prev) => [
        ...prev,
        {
          id: Date.now(),
          customerId: job?.customerId,
          customerName: custName,
          workOrderId: jobId,
          direction: "Outbound",
          fromNumber: "+1 (800) 555-0199",
          toNumber: phone,
          body: smsBody,
          status: "Delivered",
          isRead: true,
          category: "GoogleReview",
          createdAt: new Date().toISOString(),
        },
      ]);
      recordGuestMutation();
      return `Google Review request texted to ${custName} (${phone}).`;
    }

    await mobileApi.sendGoogleReviewForJob(jobId);
    await loadCloudWorkspace();
    return `Google Review request texted to ${custName}.`;
  };

  // ───────── Good / Better / Best Estimates ─────────
  const createTieredEstimate = async (input: CreateTieredEstimateInput): Promise<MobileQuotation> => {
    trackMobileFeature("mobile_create_gbb_quote", "Created Good/Better/Best Estimate");
    const g = Math.max(1, Number(input.goodPrice) || 350);
    const b = Math.max(1, Number(input.betterPrice) || 680);
    const best = Math.max(1, Number(input.bestPrice) || 1150);
    const tiers: MobileQuoteTier[] = [
      {
        key: "Good",
        label: input.goodLabel.trim() || "Essential Repair",
        subtitle: "Immediate repair to restore operation",
        isRecommended: false,
        items: [{ description: input.goodLabel.trim() || "Essential Repair", quantity: 1, unitPrice: g }],
        subTotal: g,
        taxAmount: 0,
        total: g,
      },
      {
        key: "Better",
        label: input.betterLabel.trim() || "Recommended Service + Tune-Up",
        subtitle: "Most popular — preventive parts & full calibration",
        isRecommended: true,
        items: [{ description: input.betterLabel.trim() || "Recommended Service + Tune-Up", quantity: 1, unitPrice: b }],
        subTotal: b,
        taxAmount: 0,
        total: b,
      },
      {
        key: "Best",
        label: input.bestLabel.trim() || "Complete Overhaul & Protection",
        subtitle: "Full component replacement & priority coverage",
        isRecommended: false,
        items: [{ description: input.bestLabel.trim() || "Complete Overhaul & Protection", quantity: 1, unitPrice: best }],
        subTotal: best,
        taxAmount: 0,
        total: best,
      },
    ];

    recordGuestMutation();
    if (isGuest || isSimulatedOffline) {
      const nextId = quotations.reduce((m, q) => Math.max(m, q.id), 802) + 1;
      const quoteNumber = `EST-2026-0${nextId}`;
      const cleanCust = sanitizeCustomerName(input.customerName);
      const cleanTitle = input.title.trim() || "Field Service Options";
      const publicToken = buildMobilePublicEstimateToken(
        {
          id: nextId,
          quoteNumber,
          customerName: cleanCust,
          title: cleanTitle,
          isTiered: true,
          selectedTier: "Better",
          tiers,
          grandTotal: b,
        },
        companyName
      );
      const created: MobileQuotation = {
        id: nextId,
        quoteNumber,
        customerId: input.customerId,
        customerName: cleanCust,
        customerPhone: input.customerPhone,
        title: cleanTitle,
        status: "Draft",
        isTiered: true,
        selectedTier: "Better",
        tiers,
        grandTotal: b,
        publicToken,
        createdAt: new Date().toISOString(),
      };
      setQuotations((prev) => [created, ...prev]);
      return created;
    }

    const dto = {
      customerId: input.customerId,
      currency: "USD",
      exchangeRate: 1,
      notes: input.title.trim() || "Field Service Options",
      isTiered: true,
      selectedTier: "Better",
      tiers,
      items: [{ description: tiers[1].label, quantity: 1, unitPrice: b }],
    };
    const saved = await mobileApi.createQuotation(dto);
    const norm = normalizeServerQuotation(saved);
    const enriched = { ...norm, customerPhone: input.customerPhone };
    setQuotations((prev) => [enriched, ...prev]);
    return enriched;
  };

  const createCustomEstimate = async (input: CreateCustomEstimateInput): Promise<MobileQuotation> => {
    trackMobileFeature("mobile_create_custom_quote", "Created Custom Quote");
    const cleanItems: MobileQuoteTierItem[] = (input.items || [])
      .filter((it) => it.description.trim().length > 0)
      .map((it) => ({
        description: it.description.trim(),
        quantity: Math.max(1, Number(it.quantity) || 1),
        unitPrice: Math.max(0, Number(it.unitPrice) || 0),
      }));
    const finalItems =
      cleanItems.length > 0 ? cleanItems : [{ description: input.title.trim() || "Field Service Repair & Labor", quantity: 1, unitPrice: 285 }];
    const grandTotal = Math.round(finalItems.reduce((sum, it) => sum + it.quantity * it.unitPrice, 0) * 100) / 100;
    const singleTier: MobileQuoteTier = {
      key: "Better",
      label: "Custom Scope",
      subtitle: input.title.trim() || "Itemized service & parts estimate",
      isRecommended: true,
      items: finalItems,
      subTotal: grandTotal,
      taxAmount: 0,
      total: grandTotal,
    };

    recordGuestMutation();
    if (isGuest || isSimulatedOffline) {
      const nextId = quotations.reduce((m, q) => Math.max(m, q.id), 802) + 1;
      const quoteNumber = `EST-2026-0${nextId}`;
      const cleanCust = sanitizeCustomerName(input.customerName);
      const cleanTitle = input.title.trim() || finalItems[0].description;
      const publicToken = buildMobilePublicEstimateToken(
        {
          id: nextId,
          quoteNumber,
          customerName: cleanCust,
          title: cleanTitle,
          isTiered: false,
          selectedTier: "Better",
          tiers: [],
          items: finalItems,
          grandTotal,
        },
        companyName
      );
      const created: MobileQuotation = {
        id: nextId,
        quoteNumber,
        customerId: input.customerId,
        customerName: cleanCust,
        customerPhone: input.customerPhone,
        title: cleanTitle,
        status: "Draft",
        isTiered: false,
        selectedTier: "Better",
        tiers: [singleTier],
        items: finalItems,
        grandTotal,
        publicToken,
        createdAt: new Date().toISOString(),
      };
      setQuotations((prev) => [created, ...prev]);
      return created;
    }

    const dto = {
      customerId: input.customerId,
      currency: "USD",
      exchangeRate: 1,
      notes: input.title.trim() || finalItems[0].description,
      isTiered: false,
      items: finalItems,
    };
    const saved = await mobileApi.createQuotation(dto);
    const norm = normalizeServerQuotation(saved);
    const enriched: MobileQuotation = { ...norm, isTiered: false, items: finalItems, customerPhone: input.customerPhone };
    setQuotations((prev) => [enriched, ...prev]);
    return enriched;
  };

  const importSampleProductsCsv = async (): Promise<number> => {
    trackMobileFeature("mobile_import_sample_products_csv", "Imported sample Products & Services CSV");
    let nextId = catalogItems.reduce((m, p) => Math.max(m, p.id), 310) + 1;
    const added: MobileCatalogItem[] = [];
    for (const row of SAMPLE_MOBILE_PRODUCTS_CSV_ROWS) {
      const exists = catalogItems.some(
        (c) => c.sku.toLowerCase() === row.sku.toLowerCase() || c.name.toLowerCase() === row.name.toLowerCase()
      );
      if (!exists) {
        added.push({ id: nextId++, ...row });
      }
    }
    if (added.length > 0) {
      setCatalogItems((prev) => [...added, ...prev]);
      recordGuestMutation();
    }
    return added.length;
  };

  const selectEstimateTier = async (quoteId: number, tierKey: TierKey) => {
    trackMobileFeature("mobile_select_quote_tier", `Selected ${tierKey} tier`);
    setQuotations((prev) =>
      prev.map((q) => {
        if (q.id !== quoteId) return q;
        const found = q.tiers.find((t) => t.key === tierKey);
        const nextTotal = found ? found.total : q.grandTotal;
        const nextToken =
          isGuest || String(q.publicToken || "").startsWith("guest-est-")
            ? buildMobilePublicEstimateToken(
                {
                  id: q.id,
                  quoteNumber: q.quoteNumber,
                  customerName: q.customerName,
                  title: q.title,
                  isTiered: q.isTiered,
                  selectedTier: tierKey,
                  tiers: q.tiers,
                  items: q.items,
                  grandTotal: nextTotal,
                },
                companyName
              )
            : q.publicToken;
        return { ...q, selectedTier: tierKey, grandTotal: nextTotal, publicToken: nextToken };
      })
    );
    if (!isGuest && !isSimulatedOffline) {
      try {
        await mobileApi.selectQuotationTier(quoteId, tierKey);
      } catch {
        /* local state updated */
      }
    }
  };

  const textEstimateLink = async (quoteId: number): Promise<string> => {
    trackMobileFeature("mobile_text_quote_link", "Texted Estimate Approval Link");
    const q = quotations.find((x) => x.id === quoteId);
    if (!q) throw new Error("Estimate not found.");
    const phone = q.customerPhone || customers.find((c) => c.id === q.customerId)?.phone || "(207) 555-0148";
    const token =
      q.publicToken ||
      buildMobilePublicEstimateToken(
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
    const url = `https://fieldzenpro.com/estimate/${token}`;

    if (isGuest || isSimulatedOffline) {
      await sendCustomerSms({
        customerId: q.customerId,
        customerName: q.customerName,
        phone,
        body: q.isTiered
          ? `Hi ${q.customerName}, ${companyName} prepared your Good / Better / Best estimate (${q.quoteNumber}). Compare all 3 options & approve in 1 tap: ${url}`
          : `Hi ${q.customerName}, ${companyName} prepared your service estimate (${q.quoteNumber} · $${q.grandTotal.toFixed(2)}). Review & approve in 1 tap: ${url}`,
        category: "Quote",
      });
      setQuotations((prev) => prev.map((x) => (x.id === quoteId && x.status === "Draft" ? { ...x, status: "SentToCustomer" } : x)));
      return `Texted estimate approval link to ${q.customerName} (${phone}).`;
    }

    const res = await mobileApi.sendQuotationSms(quoteId, phone);
    await loadCloudWorkspace();
    return res?.Message || res?.message || `Estimate link texted to ${phone}.`;
  };

  const approveAndConvertEstimate = async (quoteId: number): Promise<string> => {
    trackMobileFeature("mobile_convert_quote_to_job", "Approved & converted estimate to job");
    const q = quotations.find((x) => x.id === quoteId);
    if (!q) throw new Error("Estimate not found.");
    const activeTier = q.tiers.find((t) => t.key === q.selectedTier) || q.tiers[0];
    recordGuestMutation();

    if (isGuest || isSimulatedOffline) {
      setQuotations((prev) => prev.map((x) => (x.id === quoteId ? { ...x, status: "Converted" } : x)));
      const cust = customers.find((c) => c.id === q.customerId);
      const nextJobId = jobs.reduce((m, j) => Math.max(m, j.id), 1050) + 1;
      const newJob: MobileWorkOrder = {
        id: nextJobId,
        customerId: q.customerId,
        customerName: q.customerName,
        customerPhone: q.customerPhone || cust?.phone || "(207) 555-0148",
        customerAddress: cust?.address || "Customer Site",
        description: q.isTiered
          ? `${q.title} — ${q.selectedTier} Option (${activeTier?.label || "Approved Scope"})`
          : `${q.title} — Approved Custom Quote (${q.quoteNumber})`,
        status: "Assigned",
        scheduledDate: dayIso9(new Date()),
        sequenceOrder: jobs.length + 1,
        technicianId: technicians[0]?.id,
        technicianName: technicians[0]?.fullName,
        technicianNotes: q.isTiered
          ? `Converted from ${q.quoteNumber} (${q.selectedTier} tier · $${q.grandTotal.toFixed(2)})`
          : `Converted from custom quote ${q.quoteNumber} ($${q.grandTotal.toFixed(2)})`,
      };
      setJobs((prev) => [newJob, ...prev]);
      return q.isTiered
        ? `Approved ${q.selectedTier} tier ($${q.grandTotal.toFixed(2)}) and dispatched WO-${String(nextJobId).padStart(4, "0")}!`
        : `Approved custom quote ($${q.grandTotal.toFixed(2)}) and dispatched WO-${String(nextJobId).padStart(4, "0")}!`;
    }

    if (q.status !== "Approved" && q.status !== "Converted") {
      await mobileApi.approveQuotation(quoteId);
    }
    const res = await mobileApi.convertQuotationToJob(quoteId);
    await loadCloudWorkspace();
    return res?.Message || `Converted ${q.quoteNumber} into an active dispatch stop.`;
  };

  // ───────── Two-Way QuickBooks Online Sync ─────────
  const connectQuickBooksMobile = async (): Promise<string> => {
    trackMobileFeature("mobile_qb_connect", "Connected 2-Way QuickBooks Online");
    if (isGuest) {
      setQbConnected(true);
      setQbCompanyName(`${companyName} · QuickBooks Online`);
      const msg = "Connected to QuickBooks Online 2-Way Mirror.";
      setQbLastSummary(msg);
      return msg;
    }
    const stat = await mobileApi.connectQuickBooks(`${companyName} QuickBooks`);
    setQbConnected(!!stat.isConnected);
    setQbCompanyName(stat.companyName || "QuickBooks Online");
    setQbLastSummary(stat.lastSyncSummary || "Connected & initial 2-way sync completed.");
    return stat.lastSyncSummary || "Connected to QuickBooks Online.";
  };

  const runTwoWayQuickBooksMobile = async (): Promise<string> => {
    trackMobileFeature("mobile_qb_two_way_sync", "Ran 2-Way QuickBooks Sync");
    if (isGuest) {
      setQbConnected(true);
      const paidCnt = invoices.filter((i) => i.status === 2).length;
      const msg = `2-Way Sync Complete — Synced ${customers.length} customer(s), ${invoices.length} invoice(s), and ${paidCnt} payment(s) <-> QuickBooks Online.`;
      setQbLastSummary(msg);
      return msg;
    }
    if (!qbConnected) {
      await mobileApi.connectQuickBooks(`${companyName} QuickBooks`);
      setQbConnected(true);
    }
    const res = await mobileApi.runTwoWayQuickBooksSync();
    const msg = res?.log?.summary || "Customers, invoices, and payments synced both ways with QuickBooks Online.";
    setQbLastSummary(msg);
    await loadCloudWorkspace();
    return msg;
  };

  const pullQuickBooksPaymentMobile = async (invoiceId?: number): Promise<string> => {
    trackMobileFeature("mobile_qb_pull_payment", "Pulled inbound QuickBooks payment");
    const targetInv =
      (invoiceId ? invoices.find((i) => i.id === invoiceId) : undefined) ||
      invoices.find((i) => i.status !== 2);

    if (isGuest) {
      if (!targetInv) {
        const msg = "All invoices are already reconciled as Paid with QuickBooks Online.";
        setQbLastSummary(msg);
        return msg;
      }
      setInvoices((prev) =>
        prev.map((i) =>
          i.id === targetInv.id
            ? { ...i, status: 2, amountPaid: i.totalAmount, paymentMethod: "QuickBooks Sync", paymentReference: `QBO-PMT-${targetInv.id}` }
            : i
        )
      );
      const msg = `Inbound QBO Payment Pulled — Reconciled ${targetInv.invoiceNumber} ($${targetInv.totalAmount.toFixed(2)}) as Paid in FieldZenPro.`;
      setQbLastSummary(msg);
      return msg;
    }

    if (!qbConnected) {
      await mobileApi.connectQuickBooks(`${companyName} QuickBooks`);
      setQbConnected(true);
    }
    const res = await mobileApi.simulateQuickBooksPayment(targetInv?.id, targetInv?.totalAmount);
    const msg = res?.log?.summary || "Inbound QuickBooks payment pulled and reconciled.";
    setQbLastSummary(msg);
    await loadCloudWorkspace();
    return msg;
  };

  // ───────── Core Truck & Billing Actions ─────────
  const updateJob = async (jobId: number, patch: Partial<MobileWorkOrder>) => {
    setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, ...patch } : j)));
    setSelectedJob((prev) => (prev && prev.id === jobId ? { ...prev, ...patch } : prev));
    recordGuestMutation();

    const res = await mobileApi.updateJobResilient(isGuest, jobId, patch, isSimulatedOffline);
    if (res.offlineQueued) await refreshPending();
  };

  const reorderStop = async (jobId: number, direction: -1 | 1) => {
    const job = jobs.find((j) => j.id === jobId);
    if (!job || !job.scheduledDate) return;
    const day = String(job.scheduledDate).slice(0, 10);
    const peers = jobs
      .filter((j) => j.scheduledDate && String(j.scheduledDate).slice(0, 10) === day)
      .sort((a, b) => (a.sequenceOrder || 0) - (b.sequenceOrder || 0) || a.id - b.id);
    const idx = peers.findIndex((p) => p.id === jobId);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= peers.length) return;
    const reordered = [...peers];
    [reordered[idx], reordered[target]] = [reordered[target], reordered[idx]];
    trackMobileFeature("mobile_reorder_stop", "Reordered a stop");
    for (let i = 0; i < reordered.length; i++) {
      if ((reordered[i].sequenceOrder || 0) !== i + 1) {
        await updateJob(reordered[i].id, { sequenceOrder: i + 1 });
      }
    }
  };

  const applyBuildWeekPlan = async (selectedIds: number[], outlierIds: number[], weekMonday: Date) => {
    trackMobileFeature("mobile_build_week", "Build Week (auto-route)");
    const assignments = buildWeekAssignments(selectedIds, outlierIds);
    for (const a of assignments) {
      const job = jobs.find((j) => j.id === a.id);
      const tech =
        technicians.find((t) => t.fullName === job?.technicianName) ||
        technicians.find((t) => t.id === job?.technicianId) ||
        technicians[0];
      await updateJob(a.id, {
        scheduledDate: dayIso9(addDays(weekMonday, a.dayIndex)),
        sequenceOrder: a.sequence,
        status: "Assigned",
        technicianId: tech?.id,
        technicianName: tech?.fullName,
        isPriority: false,
      });
    }
  };

  const markNotDone = async (jobId: number, notes = "End-of-day pushback - not completed today.") => {
    trackMobileFeature("mobile_not_done", "Not Done pushback");
    setJobs((prev) =>
      prev.map((j) =>
        j.id === jobId
          ? { ...j, status: "NotDone", isPriority: true, scheduledDate: null, technicianId: null, technicianName: undefined, technicianNotes: notes }
          : j
      )
    );
    setSelectedJob(null);
    recordGuestMutation();
    const res = await mobileApi.markNotDoneResilient(isGuest, jobId, notes, isSimulatedOffline);
    if (res.offlineQueued) await refreshPending();
    else if (!isGuest) await loadCloudWorkspace();
  };

  const nextInvoiceId = () => invoices.reduce((m, i) => Math.max(m, i.id), 500) + 1;

  const completeJobAndInvoice = async (
    jobId: number,
    notes: string,
    extras?: { photoUris?: string[]; signedBy?: string; checklistPassed?: boolean }
  ) => {
    const job = jobs.find((j) => j.id === jobId);
    trackMobileFeature("mobile_truck_complete", "Completed a stop");
    setJobs((prev) =>
      prev.map((j) =>
        j.id === jobId ? { ...j, status: "Completed", technicianNotes: notes, completedDate: new Date().toISOString(), ...(extras || {}) } : j
      )
    );
    setSelectedJob(null);
    recordGuestMutation();

    if (autoGoogleReviewOnComplete) {
      setReviewSentJobIds((prev) => (prev.includes(jobId) ? prev : [...prev, jobId]));
      if (isGuest) {
        const custName = sanitizeCustomerName(job?.customerName);
        const phone = job?.customerPhone || "(207) 555-0148";
        setSmsMessages((prev) => [
          ...prev,
          {
            id: Date.now(),
            customerId: job?.customerId,
            customerName: custName,
            workOrderId: jobId,
            direction: "Outbound",
            fromNumber: "+1 (800) 555-0199",
            toNumber: phone,
            body: `Hi ${custName}, thank you for choosing ${companyName}! Your service (WO-${String(jobId).padStart(4, "0")}) is complete. We would appreciate a quick Google review: ${googleReviewUrl}`,
            status: "Delivered",
            isRead: true,
            category: "GoogleReview",
            createdAt: new Date().toISOString(),
          },
        ]);
      }
    }

    const res = await mobileApi.completeJobResilient(isGuest, jobId, notes, isSimulatedOffline);
    if (res.offlineQueued) {
      if (!isGuest) {
        await offlineQueue.enqueue({
          endpoint: `/Invoice/generate-from-job/${jobId}`,
          method: "POST",
          payload: {},
          summary: `Generate invoice for WO-${String(jobId).padStart(4, "0")}`,
        });
      }
      await refreshPending();
    }

    if (isGuest) {
      if (invoices.some((i) => i.workOrderId === jobId)) return;
      const id = nextInvoiceId();
      const now = new Date();
      const inv: MobileInvoice = {
        id,
        invoiceNumber: `INV-2026-${1040 + id - 500}`,
        customerId: job?.customerId || 1,
        customerName: sanitizeCustomerName(job?.customerName),
        workOrderId: jobId,
        issueDate: now.toISOString(),
        dueDate: addDays(now, 14).toISOString(),
        status: 1,
        subTotal: 245,
        taxAmount: 13.48,
        totalAmount: 258.48,
        amountPaid: 0,
        publicPayToken: `demo-pay-inv-${id}`,
        items: [{ id: id * 10, description: (job?.description || "Service labor").slice(0, 80), quantity: 1, unitPrice: 245, totalPrice: 245, itemCategory: 1 }],
      };
      setInvoices((prev) => [inv, ...prev]);
    } else if (!res.offlineQueued) {
      try {
        await mobileApi.request(`/Invoice/generate-from-job/${jobId}`, "POST");
      } catch {
        /* invoice may already exist */
      }
      await loadCloudWorkspace();
    }
  };

  const markInvoicePaid = async (invoiceId: number, methodLabel = "ACH") => {
    trackMobileFeature("mobile_mark_invoice_paid", `Marked invoice paid (${methodLabel})`);
    setInvoices((prev) =>
      prev.map((i) =>
        i.id === invoiceId
          ? { ...i, status: 2, amountPaid: i.totalAmount, paymentMethod: methodLabel, paymentReference: `${methodLabel.toUpperCase()}-${invoiceId}` }
          : i
      )
    );
    recordGuestMutation();
    if (isSimulatedOffline) {
      await offlineQueue.enqueue({
        endpoint: `/Invoice/${invoiceId}/mark-paid`,
        method: "PUT",
        payload: { paymentMethod: methodLabel },
        summary: `Mark invoice ${invoiceId} paid via ${methodLabel}`,
        demoOnly: isGuest,
      });
      await refreshPending();
      return;
    }
    if (!isGuest) {
      try {
        await mobileApi.request(`/Invoice/${invoiceId}/mark-paid`, "PUT", { paymentMethod: methodLabel });
        await loadCloudWorkspace();
      } catch {
        await offlineQueue.enqueue({
          endpoint: `/Invoice/${invoiceId}/mark-paid`,
          method: "PUT",
          payload: { paymentMethod: methodLabel },
          summary: `Mark invoice ${invoiceId} paid via ${methodLabel}`,
        });
        await refreshPending();
      }
    }
  };

  const createCustomInvoice = async (input: { customerId: number; customerName: string; description: string; amount: number; isMaterial?: boolean }) => {
    trackMobileFeature("mobile_new_invoice", "Created an invoice");
    const amount = Number(input.amount) || 0;
    const cleanCustomerName = sanitizeCustomerName(input.customerName);
    recordGuestMutation();
    if (isGuest || isSimulatedOffline) {
      const id = nextInvoiceId();
      const now = new Date();
      setInvoices((prev) => [
        {
          id,
          invoiceNumber: `INV-2026-${1040 + id - 500}`,
          customerId: input.customerId,
          customerName: cleanCustomerName,
          workOrderId: null,
          issueDate: now.toISOString(),
          dueDate: addDays(now, 14).toISOString(),
          status: 1,
          subTotal: amount,
          taxAmount: 0,
          totalAmount: amount,
          amountPaid: 0,
          publicPayToken: `demo-pay-inv-${id}`,
          items: [{ id: id * 10, description: input.description || "Service", quantity: 1, unitPrice: amount, totalPrice: amount, itemCategory: input.isMaterial ? 0 : 1 }],
        },
        ...prev,
      ]);
      if (isSimulatedOffline) {
        const today = now.toISOString();
        await offlineQueue.enqueue({
          endpoint: "/Invoice/custom",
          method: "POST",
          payload: {
            customerId: input.customerId,
            issueDate: today,
            dueDate: addDays(now, 14).toISOString(),
            subTotal: amount,
            taxAmount: 0,
            totalAmount: amount,
            status: 1,
            technicianNotes: "",
            items: [{ description: input.description || "Service", quantity: 1, unitPrice: amount, isTaxable: false, itemCategory: input.isMaterial ? 0 : 1 }],
          },
          summary: `Create invoice for ${cleanCustomerName}`,
          demoOnly: isGuest,
        });
        await refreshPending();
      }
      return;
    }
    const today = new Date().toISOString();
    await mobileApi.request("/Invoice/custom", "POST", {
      customerId: input.customerId,
      issueDate: today,
      dueDate: addDays(new Date(), 14).toISOString(),
      subTotal: amount,
      taxAmount: 0,
      totalAmount: amount,
      status: 1,
      technicianNotes: "",
      items: [{ description: input.description || "Service", quantity: 1, unitPrice: amount, isTaxable: false, itemCategory: input.isMaterial ? 0 : 1 }],
    });
    await loadCloudWorkspace();
  };

  const createQuickJob = async (input: {
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    description: string;
    technicianName?: string;
  }) => {
    trackMobileFeature("mobile_new_job", "Created a new job");
    const cleanName = sanitizeCustomerName(input.customerName);
    const nextId = jobs.reduce((m, j) => Math.max(m, j.id), 1040) + 1;
    const tech = technicians.find((t) => t.fullName === input.technicianName);
    const existingCust = customers.find((c) => c.name.toLowerCase() === cleanName.toLowerCase());
    const custId = existingCust ? existingCust.id : customers.reduce((m, c) => Math.max(m, c.id), 10) + 1;
    if (!existingCust) {
      setCustomers((prev) => [...prev, { id: custId, name: cleanName, phone: input.customerPhone, address: input.customerAddress }]);
    }
    const newJob: MobileWorkOrder = {
      id: nextId,
      customerId: custId,
      customerName: cleanName,
      customerPhone: input.customerPhone,
      customerAddress: input.customerAddress,
      description: input.description,
      status: input.technicianName ? "Assigned" : "Created",
      scheduledDate: dayIso9(new Date()),
      sequenceOrder: jobs.length + 1,
      technicianId: tech?.id,
      technicianName: input.technicianName,
    };
    setJobs((prev) => [newJob, ...prev]);
    recordGuestMutation();

    if (isSimulatedOffline) {
      await offlineQueue.enqueue({
        endpoint: "/WorkOrders",
        method: "POST",
        payload: { customerId: existingCust?.id || customers[0]?.id || 1, description: `${cleanName}: ${input.description}` },
        summary: `Create stop for ${cleanName}`,
        demoOnly: isGuest,
      });
      await refreshPending();
      return;
    }

    if (!isGuest) {
      try {
        const createdCust = existingCust
          ? existingCust
          : await mobileApi.request<any>("/Customers", "POST", {
              name: cleanName,
              companyName: cleanName,
              phone: input.customerPhone,
              address: input.customerAddress,
              email: "",
              taxNumber: "",
            });
        await mobileApi.request<any>("/WorkOrders", "POST", {
          customerId: createdCust.id,
          description: input.description,
          scheduledDate: newJob.scheduledDate,
          technicianId: tech?.id || null,
        });
        await loadCloudWorkspace();
      } catch {
        await offlineQueue.enqueue({
          endpoint: "/WorkOrders",
          method: "POST",
          payload: { customerId: customers[0]?.id || 1, description: `${cleanName}: ${input.description}` },
          summary: `Create stop for ${cleanName}`,
        });
        await refreshPending();
      }
    }
  };

  const syncOfflineNow = async (): Promise<number> => {
    const token = await mobileApi.getToken();
    const res = await offlineQueue.flush(API_BASE_URL, token);
    setPendingSyncCount(res.remaining);
    if (res.synced > 0 && !isGuest && token) await loadCloudWorkspace();
    return res.synced;
  };

  const toggleSimulatedOffline = async (): Promise<{ synced: number }> => {
    if (isSimulatedOffline) {
      setIsSimulatedOffline(false);
      trackMobileFeature("mobile_offline_reconnect", "Reconnected & synced offline queue");
      const synced = await syncOfflineNow();
      return { synced };
    }
    setIsSimulatedOffline(true);
    trackMobileFeature("mobile_offline_simulate", "Enabled simulated 0-signal offline mode");
    return { synced: 0 };
  };

  const addCrewMember = async (input: { fullName: string; email: string; password?: string; role?: string }): Promise<string> => {
    const role = input.role || "Technician";
    const cleanName = sanitizeCustomerName(input.fullName, "Field Technician");
    trackMobileFeature("mobile_add_crew_user", `Added crew member (${role})`);
    const localTech = { id: `tech-${Date.now()}`, fullName: cleanName, role };
    setTechnicians((prev) => [...prev, localTech]);
    recordGuestMutation();

    if (isSimulatedOffline) {
      await offlineQueue.enqueue({
        endpoint: "/Auth/create-user",
        method: "POST",
        payload: {
          fullName: cleanName,
          email: input.email.trim(),
          password: input.password || "TechPass#2026",
          role,
        },
        summary: `Add ${role}: ${cleanName}`,
        demoOnly: isGuest,
      });
      await refreshPending();
      return `${cleanName} (${role}) saved on phone and queued to sync when signal returns.`;
    }

    if (!isGuest) {
      await mobileApi.createCrewUser({
        fullName: cleanName,
        email: input.email.trim(),
        password: input.password || "TechPass#2026",
        role,
      });
      await loadCloudWorkspace();
    }
    return `${cleanName} added as ${role} and ready for dispatch.`;
  };

  const importSampleCsvStops = async (): Promise<number> => {
    trackMobileFeature("mobile_import_sample_csv", "Imported 1-click sample CSV stops");
    let nextCustId = customers.reduce((m, c) => Math.max(m, c.id), 10) + 1;
    let nextJobId = jobs.reduce((m, j) => Math.max(m, j.id), 1050) + 1;
    const addedCusts: MobileCustomer[] = [];
    const addedJobs: MobileWorkOrder[] = [];
    const todaySchedule = dayIso9(new Date());

    for (const row of SAMPLE_MOBILE_CSV_ROWS) {
      const cleanName = sanitizeCustomerName(row.customerName);
      const cleanDesc = row.description.trim();
      const dupJob = jobs.some(
        (j) => j.customerName.toLowerCase() === cleanName.toLowerCase() && j.description.toLowerCase() === cleanDesc.toLowerCase()
      );
      if (dupJob) continue;

      let matchCust =
        customers.find((c) => c.name.toLowerCase() === cleanName.toLowerCase() || (row.phone && c.phone === row.phone)) ||
        addedCusts.find((c) => c.name.toLowerCase() === cleanName.toLowerCase());
      if (!matchCust) {
        matchCust = {
          id: nextCustId++,
          name: cleanName,
          phone: row.phone,
          address: row.address,
          email: row.email,
        };
        addedCusts.push(matchCust);
      }

      const assignedTech = technicians[addedJobs.length % Math.max(1, technicians.length)];
      addedJobs.push({
        id: nextJobId++,
        customerId: matchCust.id,
        customerName: cleanName,
        customerPhone: row.phone,
        customerAddress: row.address,
        description: cleanDesc,
        status: row.priority ? "Created" : "Assigned",
        scheduledDate: row.priority ? null : todaySchedule,
        sequenceOrder: jobs.length + addedJobs.length + 1,
        technicianId: row.priority ? undefined : assignedTech?.id,
        technicianName: row.priority ? undefined : assignedTech?.fullName,
        technicianNotes: row.notes,
        isPriority: row.priority,
      });
    }

    if (addedCusts.length > 0) setCustomers((prev) => [...prev, ...addedCusts]);
    if (addedJobs.length > 0) {
      setJobs((prev) => [...addedJobs, ...prev]);
      recordGuestMutation();
      if (isSimulatedOffline) {
        await offlineQueue.enqueue({
          endpoint: "/import/confirm",
          method: "POST",
          payload: { count: addedJobs.length },
          summary: `Import ${addedJobs.length} sample CSV stops`,
          demoOnly: isGuest,
        });
        await refreshPending();
      }
    }
    return addedJobs.length;
  };

  return (
    <MobileAppContext.Provider
      value={{
        isAuthenticated,
        isGuest,
        companyName,
        companyEmail,
        taxRate,
        userEmail,
        userRoles,
        isTechOnly,
        enabledModules,
        saveShopSettingsAndModules,
        magicProfile,
        jobs,
        customers,
        invoices,
        quotations,
        catalogItems,
        smsMessages,
        unreadSmsCount,
        smsModalTarget,
        openSmsForCustomer,
        closeSmsModal,
        sendCustomerSms,
        simulateCustomerSmsReply,
        googleReviewUrl,
        autoGoogleReviewOnComplete,
        reviewSentJobIds,
        saveGoogleReviewSettings,
        sendGoogleReviewForJob,
        createTieredEstimate,
        createCustomEstimate,
        importSampleProductsCsv,
        selectEstimateTier,
        textEstimateLink,
        approveAndConvertEstimate,
        qbConnected,
        qbCompanyName,
        qbLastSummary,
        connectQuickBooksMobile,
        runTwoWayQuickBooksMobile,
        pullQuickBooksPaymentMobile,
        technicians,
        addCrewMember,
        customFields,
        workOrdersLabel,
        pendingSyncCount,
        isSimulatedOffline,
        toggleSimulatedOffline,
        importSampleCsvStops,
        unsavedGuestChanges,
        saveOtpVisible,
        setSaveOtpVisible,
        selectedJob,
        setSelectedJob,
        activeTab,
        setActiveTab,
        startInstantDemo,
        signIn,
        signInStepTwo,
        completeOtpClaim,
        signOut,
        updateJob,
        reorderStop,
        applyBuildWeekPlan,
        markNotDone,
        completeJobAndInvoice,
        markInvoicePaid,
        createCustomInvoice,
        createQuickJob,
        syncOfflineNow,
        refreshCloudData: loadCloudWorkspace,
      }}
    >
      {children}
    </MobileAppContext.Provider>
  );
};

export const useMobileApp = () => {
  const ctx = useContext(MobileAppContext);
  if (!ctx) throw new Error("useMobileApp must be used inside MobileAppProvider");
  return ctx;
};
