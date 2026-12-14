import React, { createContext, useContext, useState, useEffect } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import {
  mobileApi,
  API_BASE_URL,
  MobileWorkOrder,
  MobileCustomer,
  MobileMagicProfile,
  buildSeedMobileJobs,
  decodeMagicLinkInput,
} from "../api/mobileApi";
import { offlineQueue } from "../offline/offlineQueue";

interface CustomFieldDef {
  key: string;
  label: string;
}

interface MobileContextValue {
  isAuthenticated: boolean;
  isGuest: boolean;
  companyName: string;
  userEmail: string;
  magicProfile: MobileMagicProfile | null;
  jobs: MobileWorkOrder[];
  customers: MobileCustomer[];
  technicians: { id: string; fullName: string }[];
  customFields: CustomFieldDef[];
  workOrdersLabel: string;
  pendingSyncCount: number;
  unsavedGuestChanges: number;
  saveOtpVisible: boolean;
  setSaveOtpVisible: (v: boolean) => void;
  selectedJob: MobileWorkOrder | null;
  setSelectedJob: (job: MobileWorkOrder | null) => void;
  startInstantDemo: (magic?: MobileMagicProfile | null) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  completeOtpClaim: (authResp: any, company: string, email: string) => Promise<void>;
  signOut: () => Promise<void>;
  updateJob: (jobId: number, patch: Partial<MobileWorkOrder>) => Promise<void>;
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

export const MobileAppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isGuest, setIsGuest] = useState(false);
  const [companyName, setCompanyName] = useState("FieldZenPro");
  const [userEmail, setUserEmail] = useState("");
  const [magicProfile, setMagicProfile] = useState<MobileMagicProfile | null>(null);

  const [jobs, setJobs] = useState<MobileWorkOrder[]>([]);
  const [customers, setCustomers] = useState<MobileCustomer[]>([]);
  const [technicians, setTechnicians] = useState<{ id: string; fullName: string }[]>([
    { id: "tech-mike", fullName: "Mike Reynolds" },
    { id: "tech-dave", fullName: "Dave Turner" },
    { id: "tech-sarah", fullName: "Sarah Kimball" },
  ]);
  const [customFields, setCustomFields] = useState<CustomFieldDef[]>([
    { key: "equipment_serial", label: "Equipment Make / Serial #" },
  ]);
  const [workOrdersLabel, setWorkOrdersLabel] = useState("Truck Stops");

  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [unsavedGuestChanges, setUnsavedGuestChanges] = useState(0);
  const [saveOtpVisible, setSaveOtpVisible] = useState(false);
  const [selectedJob, setSelectedJob] = useState<MobileWorkOrder | null>(null);

  // Restore saved session or deep-linked Magic Link on launch
  useEffect(() => {
    (async () => {
      const q = await offlineQueue.list();
      setPendingSyncCount(q.length);

      const initialUrl = await Linking.getInitialURL();
      if (initialUrl && initialUrl.includes("m=")) {
        const decoded = decodeMagicLinkInput(initialUrl);
        if (decoded) {
          await startInstantDemo(decoded);
          return;
        }
      }

      const savedToken = await AsyncStorage.getItem("fzp_mobile_token");
      const savedUser = await AsyncStorage.getItem("fzp_mobile_user");
      if (savedToken && savedUser) {
        const parsed = JSON.parse(savedUser);
        setUserEmail(parsed.email || "");
        setCompanyName(parsed.companyName || "My Shop");
        setIsGuest(false);
        setIsAuthenticated(true);
        await loadCloudWorkspace();
      }
    })();
  }, []);

  const loadCloudWorkspace = async () => {
    try {
      const [settings, wos, custs, users] = await Promise.all([
        mobileApi.request<any>("/CompanySettings").catch(() => null),
        mobileApi.request<any[]>("/WorkOrders").catch(() => []),
        mobileApi.request<any[]>("/Customers").catch(() => []),
        mobileApi.request<any[]>("/Auth/users").catch(() => []),
      ]);

      if (settings) {
        if (settings.companyName) setCompanyName(settings.companyName);
        if (settings.customizationJson && settings.customizationJson !== "{}") {
          try {
            const c = JSON.parse(settings.customizationJson);
            if (c.labels?.workOrders) setWorkOrdersLabel(c.labels.workOrders);
            if (Array.isArray(c.customFields) && c.customFields.length > 0) setCustomFields(c.customFields);
          } catch { /* ignore */ }
        }
      }
      if (Array.isArray(wos)) {
        setJobs(wos);
        await AsyncStorage.setItem("fzp_cached_jobs", JSON.stringify(wos));
      }
      if (Array.isArray(custs)) setCustomers(custs);
      if (Array.isArray(users) && users.length > 0) {
        setTechnicians(users.map((u: any) => ({ id: u.id, fullName: u.fullName || u.email })));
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
    setUnsavedGuestChanges(0);
    setIsGuest(true);
    setIsAuthenticated(true);
  };

  const signIn = async (email: string, password: string) => {
    const data = await mobileApi.login(email, password);
    if (!data?.token) {
      throw new Error("Please select your primary workspace on web or check credentials.");
    }
    await AsyncStorage.setItem("fzp_mobile_token", data.token);
    await AsyncStorage.setItem("fzp_mobile_user", JSON.stringify({ email: data.email, companyName: data.fullName }));
    setUserEmail(data.email);
    setIsGuest(false);
    setIsAuthenticated(true);
    await loadCloudWorkspace();
  };

  const completeOtpClaim = async (authResp: any, company: string, email: string) => {
    await AsyncStorage.setItem("fzp_mobile_token", authResp.token);
    await AsyncStorage.setItem("fzp_mobile_user", JSON.stringify({ email, companyName: company }));
    setCompanyName(company);
    setUserEmail(email);
    setIsGuest(false);
    setUnsavedGuestChanges(0);
    setSaveOtpVisible(false);
    setIsAuthenticated(true);
    await loadCloudWorkspace();
  };

  const signOut = async () => {
    await AsyncStorage.removeItem("fzp_mobile_token");
    await AsyncStorage.removeItem("fzp_mobile_user");
    setSelectedJob(null);
    setIsGuest(false);
    setIsAuthenticated(false);
  };

  const recordGuestMutation = () => {
    if (!isGuest) return;
    setUnsavedGuestChanges((prev) => {
      const next = prev + 1;
      if (next === 1) setSaveOtpVisible(true);
      return next;
    });
  };

  const updateJob = async (jobId: number, patch: Partial<MobileWorkOrder>) => {
    setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, ...patch } : j)));
    setSelectedJob((prev) => (prev && prev.id === jobId ? { ...prev, ...patch } : prev));
    recordGuestMutation();

    const res = await mobileApi.updateJobResilient(isGuest, jobId, patch);
    if (res.offlineQueued) {
      const q = await offlineQueue.list();
      setPendingSyncCount(q.length);
    }
  };

  const createQuickJob = async (input: {
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    description: string;
    technicianName?: string;
  }) => {
    const nextId = jobs.reduce((m, j) => Math.max(m, j.id), 1040) + 1;
    const newJob: MobileWorkOrder = {
      id: nextId,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      customerAddress: input.customerAddress,
      description: input.description,
      status: input.technicianName ? "Assigned" : "Created",
      scheduledDate: new Date().toISOString().slice(0, 10) + "T09:00:00",
      technicianName: input.technicianName,
    };
    setJobs((prev) => [newJob, ...prev]);
    recordGuestMutation();

    if (!isGuest) {
      try {
        const createdCust = await mobileApi.request<any>("/Customers", "POST", {
          name: input.customerName,
          companyName: input.customerName,
          phone: input.customerPhone,
          address: input.customerAddress,
          email: "",
          taxNumber: "",
        });
        await mobileApi.request<any>("/WorkOrders", "POST", {
          customerId: createdCust.id,
          description: input.description,
          scheduledDate: newJob.scheduledDate,
        });
        await loadCloudWorkspace();
      } catch {
        await offlineQueue.enqueue({
          endpoint: "/WorkOrders",
          method: "POST",
          payload: { customerId: customers[0]?.id || 1, description: `${input.customerName}: ${input.description}` },
          summary: `Create stop for ${input.customerName}`,
        });
        const q = await offlineQueue.list();
        setPendingSyncCount(q.length);
      }
    }
  };

  const syncOfflineNow = async (): Promise<number> => {
    const token = await mobileApi.getToken();
    if (!token) return 0;
    const res = await offlineQueue.flush(API_BASE_URL, token);
    setPendingSyncCount(res.remaining);
    if (res.synced > 0) await loadCloudWorkspace();
    return res.synced;
  };

  return (
    <MobileAppContext.Provider
      value={{
        isAuthenticated,
        isGuest,
        companyName,
        userEmail,
        magicProfile,
        jobs,
        customers,
        technicians,
        customFields,
        workOrdersLabel,
        pendingSyncCount,
        unsavedGuestChanges,
        saveOtpVisible,
        setSaveOtpVisible,
        selectedJob,
        setSelectedJob,
        startInstantDemo,
        signIn,
        completeOtpClaim,
        signOut,
        updateJob,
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
