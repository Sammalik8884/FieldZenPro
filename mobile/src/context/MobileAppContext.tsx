import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import {
  mobileApi,
  API_BASE_URL,
  MobileWorkOrder,
  MobileCustomer,
  MobileInvoice,
  MobileMagicProfile,
  EnabledModulesConfig,
  DEFAULT_MOBILE_MODULES,
  buildSeedMobileJobs,
  decodeMagicLinkInput,
  buildWeekAssignments,
  dayIso9,
  addDays,
  isMobileJwtExpired,
  sanitizeCustomerName,
  sanitizeBrandCompanyName,
  SAMPLE_MOBILE_CSV_ROWS,
} from "../api/mobileApi";
import { offlineQueue } from "../offline/offlineQueue";
import {
  setMobileTrackerContext,
  trackMobileFeature,
  flushMobileEngagement,
  startMobileEngagementHeartbeat,
} from "../services/mobileEngagementTracker";

interface CustomFieldDef {
  key: string;
  label: string;
}

export type MobileTab = "truck" | "dispatch" | "billing" | "muse";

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

interface MobileContextValue {
  isAuthenticated: boolean;
  isGuest: boolean;
  companyName: string;
  userEmail: string;
  userRoles: string[];
  isTechOnly: boolean;
  enabledModules: EnabledModulesConfig;
  magicProfile: MobileMagicProfile | null;
  jobs: MobileWorkOrder[];
  customers: MobileCustomer[];
  invoices: MobileInvoice[];
  technicians: { id: string; fullName: string }[];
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

export const MobileAppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isGuest, setIsGuest] = useState(false);
  const [companyName, setCompanyName] = useState("FieldZenPro");
  const [userEmail, setUserEmail] = useState("");
  const [userRoles, setUserRoles] = useState<string[]>(GUEST_ROLES);
  const [enabledModules, setEnabledModules] = useState<EnabledModulesConfig>(DEFAULT_MOBILE_MODULES);
  const [magicProfile, setMagicProfile] = useState<MobileMagicProfile | null>(null);

  const [jobs, setJobs] = useState<MobileWorkOrder[]>([]);
  const [customers, setCustomers] = useState<MobileCustomer[]>([]);
  const [invoices, setInvoices] = useState<MobileInvoice[]>([]);
  const [technicians, setTechnicians] = useState<{ id: string; fullName: string }[]>(DEFAULT_TECHS);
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

  // Daily engagement analytics for the instant trial (shows up in the Super Admin panel)
  useEffect(() => {
    setMobileTrackerContext({
      active: isAuthenticated && isGuest,
      pagePath: "/mobile/" + activeTab,
      companyHint: magicProfile?.company,
    });
  }, [isAuthenticated, isGuest, activeTab, magicProfile]);

  useEffect(() => startMobileEngagementHeartbeat(() => tabRef.current), []);

  // Restore saved session or deep-linked Magic Link on launch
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
          // Technician accounts cannot list every job — fall back to their own assigned stops
          const mine = await mobileApi.request<any>("/WorkOrders/my-jobs");
          return Array.isArray(mine) ? mine : [];
        }
      };

      const [settings, wos, custs, users, invs] = await Promise.all([
        mobileApi.request<any>("/CompanySettings").catch(() => null),
        loadJobs(),
        mobileApi.request<any[]>("/Customers").catch(() => []),
        mobileApi.request<any[]>("/Auth/users").catch(() => []),
        mobileApi.request<any[]>("/Invoice").catch(() => []),
      ]);

      if (settings) {
        if (settings.companyName) setCompanyName(sanitizeBrandCompanyName(settings.companyName, "FieldZenPro"));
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
      if (Array.isArray(custs)) {
        setCustomers(
          custs.map((c: any) => ({
            ...c,
            name: sanitizeCustomerName(c.companyName || c.name),
          }))
        );
      }
      if (Array.isArray(users) && users.length > 0) {
        setTechnicians(users.map((u: any) => ({ id: u.id, fullName: u.fullName || u.email })));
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
    } catch {
      const cached = await AsyncStorage.getItem("fzp_cached_jobs");
      if (cached) setJobs(JSON.parse(cached));
    }
  };

  const startInstantDemo = async (magic?: MobileMagicProfile | null) => {
    const seeded = buildSeedMobileJobs(magic);
    setMagicProfile(magic || null);
    setCompanyName(seeded.companyName);
    setCustomers(seeded.customers);
    setJobs(seeded.jobs);
    setInvoices(seeded.invoices);
    setTechnicians(DEFAULT_TECHS);
    setUserRoles(GUEST_ROLES);
    setEnabledModules(DEFAULT_MOBILE_MODULES);
    setUnsavedGuestChanges(0);
    setActiveTab("truck");
    setIsGuest(true);
    setIsAuthenticated(true);
    // The effect above updates the tracker context on the next render; set it now so the first tap is counted.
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
    trackMobileFeature("mobile_save_email_verified", "Verified email & saved workspace");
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
        items: [{ id: id * 10, description: (job?.description || "Service labor").slice(0, 80), quantity: 1, unitPrice: 245, totalPrice: 245, itemCategory: 1 }],
      };
      setInvoices((prev) => [inv, ...prev]);
    } else if (!res.offlineQueued) {
      try {
        await mobileApi.request(`/Invoice/generate-from-job/${jobId}`, "POST");
      } catch {
        /* invoice may already exist or be created from the office */
      }
      await loadCloudWorkspace();
    }
  };

  const markInvoicePaid = async (invoiceId: number, methodLabel = "Cash") => {
    trackMobileFeature("mobile_mark_invoice_paid", "Marked invoice paid");
    setInvoices((prev) => prev.map((i) => (i.id === invoiceId ? { ...i, status: 2, amountPaid: i.totalAmount, paymentReference: methodLabel } : i)));
    recordGuestMutation();
    if (isSimulatedOffline) {
      await offlineQueue.enqueue({
        endpoint: `/Invoice/${invoiceId}/mark-paid`,
        method: "PUT",
        payload: { paymentMethod: methodLabel },
        summary: `Mark invoice ${invoiceId} paid`,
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
          summary: `Mark invoice ${invoiceId} paid`,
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
        userEmail,
        userRoles,
        isTechOnly,
        enabledModules,
        magicProfile,
        jobs,
        customers,
        invoices,
        technicians,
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
