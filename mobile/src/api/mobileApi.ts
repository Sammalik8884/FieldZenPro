import AsyncStorage from "@react-native-async-storage/async-storage";
import { offlineQueue } from "../offline/offlineQueue";

export const API_BASE_URL = "https://fieldzenpro.com/api";

export interface MobileWorkOrder {
  id: number;
  description: string;
  status: string;
  scheduledDate?: string | null;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  technicianId?: string | null;
  technicianName?: string;
  technicianNotes?: string;
  isPriority?: boolean;
  checklistPassed?: boolean;
  photoUris?: string[];
  signedBy?: string;
}

export interface MobileCustomer {
  id: number;
  name: string;
  phone: string;
  address: string;
  email?: string;
}

export interface MobileMagicProfile {
  company?: string;
  contact?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  trade?: string;
}

export function decodeMagicLinkInput(input: string): MobileMagicProfile | null {
  try {
    let token = input.trim();
    if (token.includes("m=")) {
      const mMatch = token.match(/[?&]m=([^&#]+)/);
      if (mMatch) token = decodeURIComponent(mMatch[1]);
    }
    let b64 = token.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    // Pure JS base64 decode for React Native Hermes compatibility
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
    let str = "";
    for (let bc = 0, bs = 0, buffer, i = 0; (buffer = b64.charAt(i++)); ) {
      buffer = chars.indexOf(buffer);
      if (~buffer) {
        bs = bc % 4 ? bs * 64 + buffer : buffer;
        if (bc++ % 4) str += String.fromCharCode(255 & (bs >> ((-2 * bc) & 6)));
      }
    }
    const jsonStr = decodeURIComponent(
      str
        .split("")
        .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join("")
    );
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

export function buildSeedMobileJobs(magic?: MobileMagicProfile | null): {
  companyName: string;
  customers: MobileCustomer[];
  jobs: MobileWorkOrder[];
} {
  const companyName = magic?.company || "FieldZenPro Truck Demo";
  const isSmallEngine = /engine|equipment|mower|generator/i.test(magic?.trade || "");
  const today = new Date().toISOString().slice(0, 10) + "T09:00:00";

  const customers: MobileCustomer[] = [
    { id: 1, name: "Oakridge Medical Plaza", phone: "(207) 555-0148", address: "1402 Congress St, Portland, ME" },
    { id: 2, name: "Harbor View Cold Storage", phone: "(207) 555-0192", address: "88 Commercial Wharf, Portland, ME" },
    { id: 3, name: "Pine Street Bakery", phone: "(207) 555-0114", address: "415 Forest Ave, Portland, ME" },
  ];

  const jobs: MobileWorkOrder[] = [
    {
      id: 1041,
      customerName: customers[0].name,
      customerPhone: customers[0].phone,
      customerAddress: customers[0].address,
      description: isSmallEngine
        ? "On-site mobile workshop tune-up: commercial zero-turn mower & standby generator"
        : "Rooftop RTU #2 high-pressure trip — inspect condenser fan & run capacitor",
      status: "Assigned",
      scheduledDate: today,
      technicianName: "Mike Reynolds",
      technicianNotes: isSmallEngine ? "Kohler 25HP | Hydraulic liftgate truck" : "Carrier 7.5-Ton | Roof key at front desk",
      isPriority: true,
    },
    {
      id: 1042,
      customerName: customers[1].name,
      customerPhone: customers[1].phone,
      customerAddress: customers[1].address,
      description: "Walk-in compressor contactor replacement (parts in truck)",
      status: "InProgress",
      scheduledDate: today,
      technicianName: "Mike Reynolds",
      technicianNotes: "Checked in on site.",
    },
    {
      id: 1043,
      customerName: customers[2].name,
      customerPhone: customers[2].phone,
      customerAddress: customers[2].address,
      description: "Quarterly preventive maintenance & 3-point safety inspection",
      status: "WaitingForParts",
      scheduledDate: today,
      technicianName: "Dave Turner",
      technicianNotes: "Parts ready on shelf B.",
    },
  ];

  return { companyName, customers, jobs };
}

export const mobileApi = {
  async getToken(): Promise<string | null> {
    return AsyncStorage.getItem("fzp_mobile_token");
  },

  async request<T>(endpoint: string, method = "GET", body?: any): Promise<T> {
    const token = await this.getToken();
    const res = await fetch(`${API_BASE_URL}${endpoint}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || data?.message || `HTTP ${res.status}`);
    }
    return data as T;
  },

  async login(email: string, password: string) {
    return this.request<any>("/Auth/login", "POST", { email, password });
  },

  async sendInstantOtp(payload: { email: string; companyName?: string; fullName?: string; phone?: string }) {
    return this.request<any>("/Auth/instant-send-otp", "POST", payload);
  },

  async verifyAndClaimWorkspace(payload: any) {
    return this.request<any>("/Auth/instant-verify-claim", "POST", payload);
  },

  async updateJobResilient(isGuest: boolean, jobId: number, patch: Partial<MobileWorkOrder>) {
    if (isGuest) return { offlineQueued: false };
    try {
      await this.request(`/WorkOrders/${jobId}`, "PUT", { id: jobId, ...patch });
      return { offlineQueued: false };
    } catch {
      await offlineQueue.enqueue({
        endpoint: `/WorkOrders/${jobId}`,
        method: "PUT",
        payload: { id: jobId, ...patch },
        summary: `Update WO-${String(jobId).padStart(4, "0")} (${patch.status || "notes"})`,
      });
      return { offlineQueued: true };
    }
  },
};
