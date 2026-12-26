import AsyncStorage from "@react-native-async-storage/async-storage";
import { offlineQueue } from "../offline/offlineQueue";

export const API_BASE_URL = "https://fieldzenpro.com/api";

export interface MobileWorkOrder {
  id: number;
  description: string;
  status: string;
  scheduledDate?: string | null;
  sequenceOrder?: number;
  customerId?: number;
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
  completedDate?: string | null;
}

export interface MobileCustomer {
  id: number;
  name: string;
  phone: string;
  address: string;
  email?: string;
}

export interface MobileInvoiceItem {
  id: number;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  /** 0 = Material, 1 = Labor / Service */
  itemCategory: 0 | 1;
}

export interface MobileInvoice {
  id: number;
  invoiceNumber: string;
  customerId: number;
  customerName: string;
  workOrderId?: number | null;
  issueDate: string;
  dueDate: string;
  /** 0 = Draft, 1 = Issued, 2 = Paid, 3 = Overdue */
  status: 0 | 1 | 2 | 3;
  subTotal: number;
  taxAmount: number;
  totalAmount: number;
  amountPaid: number;
  paymentReference?: string;
  paymentMethod?: string;
  publicPayToken?: string;
  items: MobileInvoiceItem[];
}

export type TierKey = "Good" | "Better" | "Best";

export interface MobileQuoteTierItem {
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface MobileQuoteTier {
  key: TierKey;
  label: string;
  subtitle: string;
  isRecommended: boolean;
  items: MobileQuoteTierItem[];
  subTotal: number;
  taxAmount: number;
  total: number;
}

export interface MobileQuotation {
  id: number;
  quoteNumber: string;
  customerId: number;
  customerName: string;
  customerPhone?: string;
  title: string;
  status: string;
  isTiered: boolean;
  selectedTier: TierKey;
  tiers: MobileQuoteTier[];
  grandTotal: number;
  publicToken: string;
  createdAt: string;
  acceptedByName?: string;
}

export interface MobileSmsMessage {
  id: number;
  customerId?: number;
  customerName: string;
  workOrderId?: number;
  direction: "Outbound" | "Inbound";
  fromNumber: string;
  toNumber: string;
  body: string;
  status: string;
  isRead: boolean;
  category: "Chat" | "Quote" | "Invoice" | "GoogleReview" | string;
  createdAt: string;
}

export interface MobileQuickBooksStatus {
  isConnected: boolean;
  realmId: string;
  companyName: string;
  environment: string;
  twoWayEnabled: boolean;
  autoSyncOnChange: boolean;
  lastSyncSummary: string;
  mappedCustomersCount: number;
  mappedInvoicesCount: number;
  mappedPaymentsCount: number;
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

export interface EnabledModulesConfig {
  quotes: boolean;
  contracts: boolean;
  inventory: boolean;
  procurement: boolean;
  assets: boolean;
  checklists: boolean;
  payroll: boolean;
  chaseList: boolean;
  museAi: boolean;
}

export interface MobileSubscriptionPlan {
  id: number;
  name: string;
  monthlyPrice: number;
  usersLabel: string;
  popular?: boolean;
  highlights: string[];
}

export const FZP_MOBILE_PLANS: MobileSubscriptionPlan[] = [
  {
    id: 1,
    name: "Starter Crew",
    monthlyPrice: 29.99,
    usersLabel: "Up to 3 technicians · Month-to-month",
    highlights: [
      "1-Screen Dispatch & 50+ friendly Truck Simple View",
      "0-signal offline working mode & 1-click CSV import",
      "Invoices, Card & ACH payment links + weekly CSV export",
    ],
  },
  {
    id: 2,
    name: "Growth Dispatch",
    monthlyPrice: 79.99,
    usersLabel: "Up to 10 technicians · Most Popular",
    popular: true,
    highlights: [
      "Everything in Starter Crew",
      "Good / Better / Best 3-option quotes & 2-way customer SMS",
      "Automated Google Review SMS & 2-way QuickBooks Online sync",
      "Muse AI dispatch commands & Build Week auto-routing",
    ],
  },
  {
    id: 3,
    name: "Scale Unlimited",
    monthlyPrice: 199.99,
    usersLabel: "Unlimited technicians · Custom shop workflow",
    highlights: [
      "Everything in Growth Dispatch",
      "Custom shop equipment fields, labels & module toggles",
      "Dedicated onboarding, CSV migration & priority support",
    ],
  },
];

/** Same defaults as the web app: Good/Better/Best Quotes, Chase List, and Muse AI are enabled out of the box. */
export const DEFAULT_MOBILE_MODULES: EnabledModulesConfig = {
  quotes: true,
  contracts: false,
  inventory: false,
  procurement: false,
  assets: false,
  checklists: false,
  payroll: false,
  chaseList: true,
  museAi: true,
};

// ───────────────────────── Formatting helpers ─────────────────────────

export const fmtMoney = (n: number): string =>
  "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const isoDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const mondayOf = (d: Date): Date => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};

export const addDays = (d: Date, n: number): Date => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

export const dayIso9 = (d: Date): string => `${isoDay(d)}T09:00:00`;

export const sameDay = (iso: string | null | undefined, d: Date): boolean => !!iso && String(iso).slice(0, 10) === isoDay(d);

/** Strips UTF-8 replacement chars or mojibake '? ' prefixes from customer or company names. */
export function sanitizeCustomerName(raw?: string | null, fallback = "Service Client"): string {
  const cleaned = String(raw ?? "")
    .replace(/\uFFFD+/g, "")
    .replace(/^\?+\s*/, "")
    .replace(/\s+\?+(?=\s|$)/g, "")
    .trim();
  return cleaned || fallback;
}

export function sanitizeBrandCompanyName(raw?: string | null, fallback = "FieldZenPro"): string {
  const cleaned = sanitizeCustomerName(raw, "");
  if (!cleaned || /acumen/i.test(cleaned)) return fallback;
  return cleaned;
}

// ───────────────────────── Magic Link & JWT ─────────────────────────

function decodeBase64Utf8(input: string): string {
  let b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let str = "";
  for (let bc = 0, bs = 0, buffer: any, i = 0; (buffer = b64.charAt(i++)); ) {
    buffer = chars.indexOf(buffer);
    if (~buffer) {
      bs = bc % 4 ? bs * 64 + buffer : buffer;
      if (bc++ % 4) str += String.fromCharCode(255 & (bs >> ((-2 * bc) & 6)));
    }
  }
  return decodeURIComponent(
    str
      .split("")
      .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
      .join("")
  );
}

function queryParam(url: string, key: string): string | null {
  const m = url.match(new RegExp("[?&]" + key + "=([^&#]*)"));
  if (!m) return null;
  try {
    return decodeURIComponent(key === "m" ? m[1] : m[1].replace(/\+/g, " "));
  } catch {
    return m[1];
  }
}

export function decodeMagicLinkInput(input: string): MobileMagicProfile | null {
  try {
    const raw = (input || "").trim();
    if (!raw) return null;

    const m = queryParam(raw, "m");
    if (m) {
      const parsed = JSON.parse(decodeBase64Utf8(m));
      if (parsed && typeof parsed === "object") return parsed;
    }

    const company = queryParam(raw, "company");
    if (company) {
      return {
        company,
        contact: queryParam(raw, "contact") || undefined,
        email: queryParam(raw, "email") || undefined,
        phone: queryParam(raw, "phone") || undefined,
        address: queryParam(raw, "address") || undefined,
        city: queryParam(raw, "city") || undefined,
        state: queryParam(raw, "state") || undefined,
        trade: queryParam(raw, "trade") || undefined,
      };
    }

    if (!raw.includes("://") && !raw.includes("?") && !raw.includes("=")) {
      const parsed = JSON.parse(decodeBase64Utf8(raw));
      if (parsed && typeof parsed === "object") return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function isMobileJwtExpired(token?: string | null, savedAtRaw?: string | null): boolean {
  if (!token) return true;
  try {
    const parts = token.split(".");
    if (parts.length < 2) return false;
    const payload = JSON.parse(decodeBase64Utf8(parts[1]));
    if (!payload || typeof payload.exp !== "number") return false;
    const refSec = typeof payload.iat === "number" ? payload.iat : typeof payload.nbf === "number" ? payload.nbf : null;
    const lifetimeMs = refSec !== null && payload.exp > refSec ? (payload.exp - refSec) * 1000 : 8 * 60 * 60 * 1000;
    const savedAtMs = savedAtRaw ? Number(savedAtRaw) : NaN;
    if (Number.isFinite(savedAtMs) && savedAtMs > 0) {
      const elapsedMs = Date.now() - savedAtMs;
      if (elapsedMs < 0) return false;
      return elapsedMs >= lifetimeMs - 5000;
    }
    return false;
  } catch {
    return false;
  }
}

const GENERIC_MAIL_DOMAINS = ["gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", "aol.com", "live.com", "msn.com", "proton.me", "protonmail.com"];

export function deriveWorkspaceNameFromEmail(email: string): string {
  const e = (email || "").trim().toLowerCase();
  const [prefix, domain = ""] = e.split("@");
  const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  if (!prefix) return "Your Workspace";
  if (GENERIC_MAIL_DOMAINS.includes(domain)) return `${cap(prefix.split(/[._-]/)[0])}'s Workspace`;
  return `${cap(domain.split(".")[0])} Workspace`;
}

// ───────────────────────── Seed data (matches the web /try sandbox) ─────────────────────────

export function buildSeedMobileJobs(magic?: MobileMagicProfile | null): {
  companyName: string;
  customers: MobileCustomer[];
  jobs: MobileWorkOrder[];
  invoices: MobileInvoice[];
  quotations: MobileQuotation[];
  smsMessages: MobileSmsMessage[];
} {
  const companyName = magic?.company || "Your Field Service Workspace";
  const isSmallEngine = /engine|equipment|mower|generator/i.test(magic?.trade || "");
  const now = new Date();
  const todayIso = dayIso9(now);
  const tomorrowIso = dayIso9(addDays(now, 1));

  const customers: MobileCustomer[] = [
    { id: 1, name: "Oakridge Medical Plaza", phone: "(207) 555-0148", address: "1402 Congress St, Portland, ME", email: "facilities@oakridgemed.example.com" },
    { id: 2, name: "Harbor View Cold Storage", phone: "(207) 555-0192", address: "88 Commercial Wharf, Portland, ME", email: "ops@harborcold.example.com" },
    { id: 3, name: "Pine Street Bakery", phone: "(207) 555-0114", address: "415 Forest Ave, Portland, ME", email: "owner@pinestreetbakery.example.com" },
    { id: 4, name: "Westbrook Equipment Yard", phone: "(207) 555-0177", address: "90 Larrabee Rd, Westbrook, ME", email: "fleet@westbrookyard.example.com" },
  ];

  const jobs: MobileWorkOrder[] = [
    {
      id: 1041,
      customerId: 1,
      customerName: customers[0].name,
      customerPhone: customers[0].phone,
      customerAddress: customers[0].address,
      description: isSmallEngine
        ? "On-site mobile workshop tune-up: commercial zero-turn mower & standby generator"
        : "Rooftop RTU #2 high-pressure trip — inspect condenser fan & run capacitor",
      status: "Created",
      scheduledDate: null,
      sequenceOrder: 1,
      technicianNotes: isSmallEngine ? "Kohler 25HP | Hydraulic liftgate truck" : "Carrier 7.5-Ton | Roof key at front desk",
      isPriority: true,
    },
    {
      id: 1042,
      customerId: 2,
      customerName: customers[1].name,
      customerPhone: customers[1].phone,
      customerAddress: customers[1].address,
      description: "Walk-in compressor contactor replacement (parts in truck)",
      status: "Assigned",
      scheduledDate: todayIso,
      sequenceOrder: 1,
      technicianId: "tech-mike",
      technicianName: "Mike Reynolds",
      technicianNotes: "Call manager 15 mins before arrival.",
    },
    {
      id: 1043,
      customerId: 3,
      customerName: customers[2].name,
      customerPhone: customers[2].phone,
      customerAddress: customers[2].address,
      description: "Quarterly preventive maintenance & kitchen refrigeration inspection",
      status: "InProgress",
      scheduledDate: todayIso,
      sequenceOrder: 2,
      technicianId: "tech-dave",
      technicianName: "Dave Turner",
      technicianNotes: "Checked in on site.",
    },
    {
      id: 1044,
      customerId: 4,
      customerName: customers[3].name,
      customerPhone: customers[3].phone,
      customerAddress: customers[3].address,
      description: "Standby generator transfer switch & hydraulic lift service",
      status: "WaitingForParts",
      scheduledDate: tomorrowIso,
      sequenceOrder: 1,
      technicianId: "tech-sarah",
      technicianName: "Sarah Kimball",
      technicianNotes: "Parts arrived this morning — ready to dispatch.",
    },
  ];

  const issue = now.toISOString();
  const invoices: MobileInvoice[] = [
    {
      id: 501,
      invoiceNumber: "INV-2026-1040",
      customerId: 4,
      customerName: customers[3].name,
      workOrderId: 1044,
      issueDate: issue,
      dueDate: tomorrowIso,
      status: 2,
      subTotal: 459.72,
      taxAmount: 25.28,
      totalAmount: 485,
      amountPaid: 485,
      paymentMethod: "ACH",
      paymentReference: "ACH-20261225-6789",
      publicPayToken: "demo-pay-inv-501",
      items: [
        { id: 1, description: "Standard Diagnostic & Service Call", quantity: 1, unitPrice: 125, totalPrice: 125, itemCategory: 1 },
        { id: 2, description: "Dual Run Capacitor 45/5 MFD", quantity: 2, unitPrice: 68, totalPrice: 136, itemCategory: 0 },
        { id: 3, description: "Hydraulic lift service labor (2.5 hrs)", quantity: 1, unitPrice: 198.72, totalPrice: 198.72, itemCategory: 1 },
      ],
    },
    {
      id: 503,
      invoiceNumber: "INV-2026-1041",
      customerId: 1,
      customerName: customers[0].name,
      workOrderId: 1041,
      issueDate: issue,
      dueDate: addDays(now, 14).toISOString(),
      status: 1,
      subTotal: 322.27,
      taxAmount: 17.73,
      totalAmount: 340,
      amountPaid: 0,
      publicPayToken: "demo-pay-inv-503",
      items: [
        { id: 4, description: "Rooftop RTU inspection labor", quantity: 1, unitPrice: 245, totalPrice: 245, itemCategory: 1 },
        { id: 5, description: "Mobile Workshop Preventive Tune-Up Kit", quantity: 1, unitPrice: 77.27, totalPrice: 77.27, itemCategory: 0 },
      ],
    },
    {
      id: 502,
      invoiceNumber: "INV-2026-1038",
      customerId: 2,
      customerName: customers[1].name,
      workOrderId: 1042,
      issueDate: addDays(now, -16).toISOString(),
      dueDate: addDays(now, -2).toISOString(),
      status: 3,
      subTotal: 606.64,
      taxAmount: 33.36,
      totalAmount: 640,
      amountPaid: 0,
      publicPayToken: "demo-pay-inv-502",
      items: [
        { id: 6, description: "Walk-in compressor contactor replacement", quantity: 1, unitPrice: 340, totalPrice: 340, itemCategory: 1 },
        { id: 7, description: "Contactor 40A 2-pole", quantity: 1, unitPrice: 266.64, totalPrice: 266.64, itemCategory: 0 },
      ],
    },
  ];

  const quotations: MobileQuotation[] = [
    {
      id: 801,
      quoteNumber: "EST-2026-0801",
      customerId: 1,
      customerName: customers[0].name,
      customerPhone: customers[0].phone,
      title: "Rooftop RTU #2 Condenser & Airflow Restoration",
      status: "SentToCustomer",
      isTiered: true,
      selectedTier: "Better",
      grandTotal: 690,
      publicToken: "demo-est-801",
      createdAt: issue,
      tiers: [
        {
          key: "Good",
          label: "Essential Repair",
          subtitle: "Replace failed dual-run capacitor & restart unit",
          isRecommended: false,
          items: [{ description: "45/5 MFD Capacitor + Diagnostic Labor", quantity: 1, unitPrice: 385 }],
          subTotal: 385,
          taxAmount: 0,
          total: 385,
        },
        {
          key: "Better",
          label: "Recommended Service + Coil Clean",
          subtitle: "Capacitor, contactor upgrade & chemical condenser wash",
          isRecommended: true,
          items: [{ description: "Capacitor, Heavy-Duty Contactor & Coil Wash", quantity: 1, unitPrice: 690 }],
          subTotal: 690,
          taxAmount: 0,
          total: 690,
        },
        {
          key: "Best",
          label: "Complete Reliability Package",
          subtitle: "Fan motor, capacitor, contactor + 12-month PM protection",
          isRecommended: false,
          items: [{ description: "OEM Condenser Fan Motor Assembly + Full Tune-Up", quantity: 1, unitPrice: 1180 }],
          subTotal: 1180,
          taxAmount: 0,
          total: 1180,
        },
      ],
    },
    {
      id: 802,
      quoteNumber: "EST-2026-0802",
      customerId: 2,
      customerName: customers[1].name,
      customerPhone: customers[1].phone,
      title: "Walk-In Cooler Controls & Door Gasket Upgrade",
      status: "Approved",
      isTiered: true,
      selectedTier: "Best",
      grandTotal: 1450,
      publicToken: "demo-est-802",
      createdAt: addDays(now, -2).toISOString(),
      acceptedByName: "Harbor View Ops Manager",
      tiers: [
        {
          key: "Good",
          label: "Contactor Swap Only",
          subtitle: "Direct 40A 2-pole contactor replacement",
          isRecommended: false,
          items: [{ description: "40A 2-Pole Contactor + Labor", quantity: 1, unitPrice: 490 }],
          subTotal: 490,
          taxAmount: 0,
          total: 490,
        },
        {
          key: "Better",
          label: "Contactor + Digital Defrost Timer",
          subtitle: "Prevents overnight icing & short cycling",
          isRecommended: true,
          items: [{ description: "Contactor + Defrost Control Upgrade", quantity: 1, unitPrice: 890 }],
          subTotal: 890,
          taxAmount: 0,
          total: 890,
        },
        {
          key: "Best",
          label: "Full Cold-Room Efficiency Overhaul",
          subtitle: "Controls, magnetic door gasket & condenser service",
          isRecommended: false,
          items: [{ description: "Controls, Magnetic Door Seal & Full PM", quantity: 1, unitPrice: 1450 }],
          subTotal: 1450,
          taxAmount: 0,
          total: 1450,
        },
      ],
    },
  ];

  const smsMessages: MobileSmsMessage[] = [
    {
      id: 9001,
      customerId: 2,
      customerName: customers[1].name,
      workOrderId: 1042,
      direction: "Outbound",
      fromNumber: "+1 (800) 555-0199",
      toNumber: customers[1].phone,
      body: `Hi ${customers[1].name}, Mike from ${companyName} is scheduled today for your walk-in compressor contactor service. Reply here anytime.`,
      status: "Delivered",
      isRead: true,
      category: "Chat",
      createdAt: new Date(now.getTime() - 55 * 60000).toISOString(),
    },
    {
      id: 9002,
      customerId: 2,
      customerName: customers[1].name,
      workOrderId: 1042,
      direction: "Inbound",
      fromNumber: customers[1].phone,
      toNumber: "+1 (800) 555-0199",
      body: "Thanks! Loading dock B is unlocked — ask for Ray when Mike pulls in.",
      status: "Received",
      isRead: false,
      category: "Chat",
      createdAt: new Date(now.getTime() - 32 * 60000).toISOString(),
    },
    {
      id: 9003,
      customerId: 1,
      customerName: customers[0].name,
      workOrderId: 1041,
      direction: "Outbound",
      fromNumber: "+1 (800) 555-0199",
      toNumber: customers[0].phone,
      body: `Hi ${customers[0].name}, ${companyName} prepared your Good / Better / Best estimate (EST-2026-0801). Compare options & approve in 1 tap: https://fieldzenpro.com/estimate/demo-est-801`,
      status: "Delivered",
      isRead: true,
      category: "Quote",
      createdAt: new Date(now.getTime() - 18 * 60000).toISOString(),
    },
  ];

  return { companyName, customers, jobs, invoices, quotations, smsMessages };
}

/** Maps raw backend QuotationDto into MobileQuotation cleanly. */
export function normalizeServerQuotation(raw: any): MobileQuotation {
  let tiers: MobileQuoteTier[] = [];
  if (Array.isArray(raw.tiers) && raw.tiers.length > 0) {
    tiers = raw.tiers.map((t: any) => ({
      key: (t.key === "Good" || t.key === "Best" ? t.key : "Better") as TierKey,
      label: t.label || t.key || "Option",
      subtitle: t.subtitle || "",
      isRecommended: !!t.isRecommended,
      items: Array.isArray(t.items) ? t.items : [],
      subTotal: Number(t.subTotal) || Number(t.total) || 0,
      taxAmount: Number(t.taxAmount) || 0,
      total: Number(t.total) || Number(t.subTotal) || 0,
    }));
  } else if (typeof raw.tierOptionsJson === "string" && raw.tierOptionsJson.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw.tierOptionsJson);
      if (Array.isArray(parsed)) {
        tiers = parsed.map((t: any) => ({
          key: (t.key === "Good" || t.key === "Best" ? t.key : "Better") as TierKey,
          label: t.label || t.key || "Option",
          subtitle: t.subtitle || "",
          isRecommended: !!t.isRecommended,
          items: Array.isArray(t.items) ? t.items : [],
          subTotal: Number(t.subTotal) || Number(t.total) || 0,
          taxAmount: Number(t.taxAmount) || 0,
          total: Number(t.total) || Number(t.subTotal) || 0,
        }));
      }
    } catch {
      /* ignore */
    }
  }
  const grandTotal = Number(raw.grandTotal) || Number(raw.totalAmount) || 0;
  if (tiers.length === 0) {
    tiers = [
      {
        key: "Better",
        label: "Standard Option",
        subtitle: raw.notes || "Complete field service scope",
        isRecommended: true,
        items: Array.isArray(raw.items)
          ? raw.items.map((it: any) => ({ description: it.description || "Service", quantity: Number(it.quantity) || 1, unitPrice: Number(it.unitPrice) || grandTotal }))
          : [{ description: raw.notes || "Field Service Scope", quantity: 1, unitPrice: grandTotal }],
        subTotal: grandTotal,
        taxAmount: 0,
        total: grandTotal,
      },
    ];
  }
  return {
    id: Number(raw.id),
    quoteNumber: raw.quoteNumber || `EST-${raw.id}`,
    customerId: Number(raw.customerId) || 1,
    customerName: sanitizeCustomerName(raw.customerName),
    customerPhone: raw.customerPhone || "",
    title: raw.notes || raw.items?.[0]?.description || "Field Service Estimate",
    status: String(raw.statusString || raw.status || "Draft"),
    isTiered: raw.isTiered !== undefined ? !!raw.isTiered : tiers.length > 1,
    selectedTier: (raw.selectedTier === "Good" || raw.selectedTier === "Best" ? raw.selectedTier : "Better") as TierKey,
    tiers,
    grandTotal,
    publicToken: raw.publicToken || "",
    createdAt: raw.quotationDate || raw.createdAt || new Date().toISOString(),
    acceptedByName: raw.acceptedByName || undefined,
  };
}

// ───────────────────────── Weekly accounting + invoices export ─────────────────────────

export interface WeeklyReportLine {
  invoiceNumber: string;
  customerName: string;
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  invoiceDate: string;
}

export interface WeeklyReport {
  dateFrom: string;
  dateTo: string;
  materialsSalesTotal: number;
  laborServicesSalesTotal: number;
  grandTotal: number;
  paidInvoiceCount: number;
  materialsBreakdown: WeeklyReportLine[];
  laborServicesBreakdown: WeeklyReportLine[];
}

export function computeWeeklyAccountingReport(invoices: MobileInvoice[], startIso: string, endIso: string): WeeklyReport {
  const start = new Date(startIso + "T00:00:00");
  const end = new Date(endIso + "T23:59:59");
  const mats: WeeklyReportLine[] = [];
  const labs: WeeklyReportLine[] = [];
  let count = 0;
  for (const inv of invoices) {
    if (inv.status === 3 || inv.status === 0) continue;
    const d = new Date(inv.issueDate);
    if (d < start || d > end) continue;
    count++;
    for (const it of inv.items || []) {
      const line: WeeklyReportLine = {
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customerName,
        description: it.description,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        lineTotal: it.totalPrice,
        invoiceDate: inv.issueDate,
      };
      (it.itemCategory === 0 ? mats : labs).push(line);
    }
  }
  const mT = mats.reduce((s, r) => s + r.lineTotal, 0);
  const lT = labs.reduce((s, r) => s + r.lineTotal, 0);
  return {
    dateFrom: startIso,
    dateTo: endIso,
    materialsSalesTotal: mT,
    laborServicesSalesTotal: lT,
    grandTotal: mT + lT,
    paidInvoiceCount: count,
    materialsBreakdown: mats,
    laborServicesBreakdown: labs,
  };
}

export function buildQuickBooksWeeklyCsv(report: WeeklyReport): string {
  const q = (s: string) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const rows: string[] = ["Category,Invoice #,Customer,Description,Qty,Unit Price,Line Total,Invoice Date"];
  const add = (items: WeeklyReportLine[], category: string) => {
    items.forEach((r) => {
      rows.push(
        `${q(category)},${q(r.invoiceNumber)},${q(r.customerName)},${q(r.description)},${r.quantity},${r.unitPrice.toFixed(2)},${r.lineTotal.toFixed(2)},${String(r.invoiceDate).split("T")[0]}`
      );
    });
  };
  add(report.materialsBreakdown, "Material");
  add(report.laborServicesBreakdown, "Labor / Flat Rate Service");
  rows.push("");
  rows.push(`,,,,,,,"Materials Total:",${report.materialsSalesTotal.toFixed(2)}`);
  rows.push(`,,,,,,,"Labor & Services Total:",${report.laborServicesSalesTotal.toFixed(2)}`);
  rows.push(`,,,,,,,"Grand Total:",${report.grandTotal.toFixed(2)}`);
  return rows.join("\r\n");
}

export function buildWeeklyInvoicesExportText(invoices: MobileInvoice[], companyName: string): string {
  const monday = mondayOf(new Date());
  const weekStart = monday.getTime();
  let list = invoices.filter((i) => new Date(i.issueDate).getTime() >= weekStart && i.status !== 3 && i.status !== 0);
  if (list.length === 0) list = invoices.filter((i) => i.status !== 0).slice(0, 5);
  const lines: string[] = [];
  lines.push(`${companyName || "FieldZenPro Workspace"} — Weekly Completed Invoices`);
  lines.push(`Week of ${isoDay(monday)}`);
  lines.push("");
  let total = 0;
  list.forEach((inv) => {
    total += inv.totalAmount;
    lines.push(`${inv.invoiceNumber} · ${inv.customerName} · ${fmtMoney(inv.totalAmount)} · ${inv.status === 2 ? "PAID" : "ISSUED"}`);
    (inv.items || []).forEach((it) => lines.push(`   - ${it.description}  x${it.quantity}  ${fmtMoney(it.totalPrice)}`));
  });
  lines.push("");
  lines.push(`${list.length} invoice(s) · Total ${fmtMoney(total)}`);
  return lines.join("\n");
}

export function buildQuickBooksOnlineInvoicesCsv(invoices: MobileInvoice[]): string {
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const fmtDate = (iso?: string) => {
    const d = iso ? new Date(iso) : new Date();
    const valid = Number.isNaN(d.getTime()) ? new Date() : d;
    return `${String(valid.getMonth() + 1).padStart(2, "0")}/${String(valid.getDate()).padStart(2, "0")}/${valid.getFullYear()}`;
  };
  const header = [
    "InvoiceNo",
    "Customer",
    "InvoiceDate",
    "DueDate",
    "Terms",
    "Item(Product/Service)",
    "ItemDescription",
    "ItemQuantity",
    "ItemRate",
    "ItemAmount",
    "ItemTaxCode",
    "TaxAmount",
    "Status",
  ].join(",");
  const rows: string[] = [header];
  for (const inv of invoices) {
    const invNo = String(inv.invoiceNumber || `INV-${inv.id}`);
    const cust = sanitizeCustomerName(inv.customerName);
    const items = inv.items && inv.items.length > 0
      ? inv.items
      : [{ id: 1, description: "Field Service Work", quantity: 1, unitPrice: inv.subTotal || inv.totalAmount, totalPrice: inv.subTotal || inv.totalAmount, itemCategory: 1 as const }];
    items.forEach((it, idx) => {
      rows.push([
        q(invNo),
        q(cust),
        q(fmtDate(inv.issueDate)),
        q(fmtDate(inv.dueDate || inv.issueDate)),
        q("Net 14"),
        q(it.itemCategory === 0 ? "Parts & Materials" : "Field Service Labor"),
        q(it.description),
        it.quantity,
        Number(it.unitPrice || 0).toFixed(2),
        Number(it.totalPrice || 0).toFixed(2),
        q(inv.taxAmount > 0 ? "TAX" : "NON"),
        idx === 0 ? Number(inv.taxAmount || 0).toFixed(2) : "0.00",
        q(inv.status === 2 ? "Paid" : inv.status === 3 ? "Overdue" : "Issued"),
      ].join(","));
    });
  }
  return rows.join("\r\n");
}

export function buildQuickBooksDesktopIif(invoices: MobileInvoice[], companyName = "FieldZenPro"): string {
  const cleanTab = (v: unknown) => String(v ?? "").replace(/[\t\r\n]+/g, " ").trim();
  const fmtDate = (iso?: string) => {
    const d = iso ? new Date(iso) : new Date();
    const valid = Number.isNaN(d.getTime()) ? new Date() : d;
    return `${String(valid.getMonth() + 1).padStart(2, "0")}/${String(valid.getDate()).padStart(2, "0")}/${valid.getFullYear()}`;
  };
  const brand = sanitizeBrandCompanyName(companyName, "FieldZenPro");
  const lines: string[] = [
    "!TRNS\tTRNSID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO\tCLEAR\tTOPRINT",
    "!SPL\tSPLID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO\tCLEAR\tQNTY\tPRICE",
    "!ENDTRNS",
  ];
  invoices.forEach((inv, idx) => {
    const docNum = cleanTab(String(inv.invoiceNumber || `INV-${inv.id}`));
    const cust = cleanTab(sanitizeCustomerName(inv.customerName));
    const dt = fmtDate(inv.issueDate);
    lines.push([
      "TRNS",
      idx + 1,
      "INVOICE",
      dt,
      "Accounts Receivable",
      cust,
      Number(inv.totalAmount || 0).toFixed(2),
      docNum,
      cleanTab(`${brand} Field Invoice`),
      "N",
      "N",
    ].join("\t"));
    const items = inv.items && inv.items.length > 0
      ? inv.items
      : [{ id: 1, description: "Field Service Labor", quantity: 1, unitPrice: inv.subTotal || inv.totalAmount, totalPrice: inv.subTotal || inv.totalAmount, itemCategory: 1 as const }];
    items.forEach((it, sIdx) => {
      const accnt = it.itemCategory === 0 ? "Parts & Materials Income" : "Service Labor Income";
      lines.push([
        "SPL",
        (idx + 1) * 100 + sIdx + 1,
        "INVOICE",
        dt,
        accnt,
        cust,
        (-Math.abs(Number(it.totalPrice || 0))).toFixed(2),
        docNum,
        cleanTab(it.description),
        "N",
        -Math.abs(Number(it.quantity || 1)),
        Number(it.unitPrice || 0).toFixed(2),
      ].join("\t"));
    });
    if (Number(inv.taxAmount || 0) > 0) {
      lines.push([
        "SPL",
        (idx + 1) * 100 + 99,
        "INVOICE",
        dt,
        "Sales Tax Payable",
        "State Tax Agency",
        (-Math.abs(Number(inv.taxAmount))).toFixed(2),
        docNum,
        "Sales Tax",
        "N",
        -1,
        Number(inv.taxAmount).toFixed(2),
      ].join("\t"));
    }
    lines.push("ENDTRNS");
  });
  return lines.join("\r\n");
}

// ───────────────────────── 1-Click Sample CSV Data ─────────────────────────

export interface SampleMobileCsvStop {
  customerName: string;
  phone: string;
  email: string;
  address: string;
  description: string;
  notes: string;
  priority: boolean;
}

export const SAMPLE_MOBILE_CSV_ROWS: SampleMobileCsvStop[] = [
  {
    customerName: "Summit Commercial Properties",
    phone: "(207) 555-0131",
    email: "facilities@summitprops.example.com",
    address: "210 Marginal Way, Portland, ME 04101",
    description: "Rooftop HVAC Unit #3 — low airflow & belt tension inspection",
    notes: "Carrier 10-Ton RTU | Roof hatch code 4412",
    priority: true,
  },
  {
    customerName: "Bayside Pediatric Dental",
    phone: "(207) 555-0164",
    email: "office@baysidedental.example.com",
    address: "75 Pearl St, Portland, ME 04101",
    description: "Quarterly preventive maintenance & thermostat calibration",
    notes: "Check suite B compressor contactor",
    priority: false,
  },
  {
    customerName: "Kennebec Brewery & Taproom",
    phone: "(207) 555-0183",
    email: "ops@kennebecbrew.example.com",
    address: "320 Commercial St, Portland, ME 04101",
    description: "Walk-in glycol chiller temperature alarm — inspect solenoid valve",
    notes: "Urgent cold-room check before noon delivery",
    priority: true,
  },
  {
    customerName: "Casco Bay Marine Supply",
    phone: "(207) 555-0129",
    email: "service@cascobaymarine.example.com",
    address: "118 Custom House Wharf, Portland, ME 04101",
    description: "Standby diesel generator annual load-bank & transfer switch test",
    notes: "Generac 60kW | Dockside gate unlocked",
    priority: false,
  },
  {
    customerName: "Northstar Logistics Warehouse",
    phone: "(207) 555-0156",
    email: "maint@northstarwhse.example.com",
    address: "480 Riverside St, Portland, ME 04103",
    description: "Loading bay unit heater ignition lockout & gas valve test",
    notes: "Bay 4 overhead Reznor heater — scissor lift on site",
    priority: false,
  },
  {
    customerName: "Scarborough Senior Living",
    phone: "(207) 555-0198",
    email: "director@scarboroughliving.example.com",
    address: "145 US Route 1, Scarborough, ME 04074",
    description: "Commercial kitchen make-up air fan bearing replacement",
    notes: "Check in at reception desk",
    priority: false,
  },
];

export const SAMPLE_MOBILE_CSV_TEXT = [
  "Customer Name,Phone,Email,Service Address,Job Description,Equipment Notes,Priority",
  ...SAMPLE_MOBILE_CSV_ROWS.map((r) =>
    [r.customerName, r.phone, r.email, r.address, r.description.trim(), r.notes, r.priority ? "Priority" : "Standard"]
      .map((v) => `"${v.replace(/"/g, '""')}"`)
      .join(",")
  ),
].join("\r\n");

// ───────────────────────── Build Week (local auto-router) ─────────────────────────

const OPEN_STATUSES_EXCLUDED = ["Completed", "Approved", "Cancelled"];

function cityOf(address: string): string {
  const parts = (address || "").split(",").map((p) => p.trim()).filter(Boolean);
  return (parts.length >= 2 ? parts[parts.length - 2] : parts[0] || "").toLowerCase();
}

export interface BuildWeekPlan {
  candidates: MobileWorkOrder[];
  outlierIds: number[];
  reasoning: string;
}

export function computeLocalBuildWeekPlan(jobs: MobileWorkOrder[]): BuildWeekPlan {
  const candidates = (Array.isArray(jobs) ? jobs : []).filter((j) => !OPEN_STATUSES_EXCLUDED.includes(j.status));
  const counts: Record<string, number> = {};
  candidates.forEach((j) => {
    const c = cityOf(j.customerAddress);
    if (c) counts[c] = (counts[c] || 0) + 1;
  });
  const home = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || "";
  const outliers = candidates.filter((j) => {
    const c = cityOf(j.customerAddress);
    return (home && c && c !== home) || /westbrook|larrabee/i.test(`${j.customerName} ${j.customerAddress}`);
  });
  const outlierIds = outliers.map((o) => o.id);
  const reasoning = outliers.length
    ? `${outliers.map((o) => o.customerName).join(", ")} ${outliers.length > 1 ? "are" : "is"} outside your main service cluster${home ? " around " + home.replace(/\b\w/g, (m) => m.toUpperCase()) : ""}. Putting ${outliers.length > 1 ? "them" : "it"} on a separate day saves windshield time.`
    : "All of your stops are clustered tightly together. No route outliers found.";
  return { candidates, outlierIds, reasoning };
}

export interface WeekAssignment {
  id: number;
  dayIndex: number;
  sequence: number;
}

export function buildWeekAssignments(selectedIds: number[], outlierIds: number[]): WeekAssignment[] {
  const clustered = selectedIds.filter((id) => !outlierIds.includes(id));
  const outliers = selectedIds.filter((id) => outlierIds.includes(id));
  const out: WeekAssignment[] = [];
  const perDay = Math.max(1, Math.ceil(clustered.length / 3));
  clustered.forEach((id, i) => {
    const dayIndex = Math.min(2, Math.floor(i / perDay));
    const sequence = (i % perDay) + 1;
    out.push({ id, dayIndex, sequence });
  });
  outliers.forEach((id, i) => out.push({ id, dayIndex: 3, sequence: i + 1 }));
  return out;
}

// ───────────────────────── API ─────────────────────────

const SERVER_PATCH_KEYS = ["status", "scheduledDate", "technicianId", "technicianNotes", "sequenceOrder", "description"] as const;

function toServerPatch(jobId: number, patch: Partial<MobileWorkOrder>): Record<string, any> {
  const body: Record<string, any> = { id: jobId };
  for (const k of SERVER_PATCH_KEYS) {
    if ((patch as any)[k] !== undefined) body[k] = (patch as any)[k];
  }
  if (patch.scheduledDate === null) {
    body.clearScheduledDate = true;
    delete body.scheduledDate;
  }
  return body;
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
      throw new Error(data?.error || data?.Error || data?.message || data?.Message || `HTTP ${res.status}`);
    }
    return data as T;
  },

  async login(email: string, password: string) {
    return this.request<any>("/Auth/login", "POST", { email, password });
  },

  async loginStepTwo(tempToken: string, tenantId: number) {
    return this.request<any>("/Auth/login-step-two", "POST", { tempToken, tenantId });
  },

  async forgotPassword(email: string) {
    return this.request<any>("/Auth/forgot-password", "POST", { email });
  },

  async sendInstantOtp(payload: { email: string; companyName?: string; fullName?: string; phone?: string }) {
    return this.request<any>("/Auth/instant-send-otp", "POST", payload);
  },

  async verifyAndClaimWorkspace(payload: any) {
    return this.request<any>("/Auth/instant-verify-claim", "POST", payload);
  },

  async updateJobResilient(isGuest: boolean, jobId: number, patch: Partial<MobileWorkOrder>, forceOffline = false) {
    const payload = toServerPatch(jobId, patch);
    if (forceOffline) {
      await offlineQueue.enqueue({
        endpoint: `/WorkOrders/${jobId}`,
        method: "PUT",
        payload,
        summary: `Update WO-${String(jobId).padStart(4, "0")} (${patch.status || "details"})`,
        demoOnly: isGuest,
      });
      return { offlineQueued: true };
    }
    if (isGuest) return { offlineQueued: false };
    try {
      await this.request(`/WorkOrders/${jobId}`, "PUT", payload);
      return { offlineQueued: false };
    } catch {
      await offlineQueue.enqueue({
        endpoint: `/WorkOrders/${jobId}`,
        method: "PUT",
        payload,
        summary: `Update WO-${String(jobId).padStart(4, "0")} (${patch.status || "details"})`,
      });
      return { offlineQueued: true };
    }
  },

  async completeJobResilient(isGuest: boolean, jobId: number, notes: string, forceOffline = false) {
    const payload = { notes, result: 1 };
    if (forceOffline) {
      await offlineQueue.enqueue({
        endpoint: `/WorkOrders/${jobId}/complete`,
        method: "POST",
        payload,
        summary: `Complete WO-${String(jobId).padStart(4, "0")}`,
        demoOnly: isGuest,
      });
      return { offlineQueued: true };
    }
    if (isGuest) return { offlineQueued: false };
    try {
      await this.request(`/WorkOrders/${jobId}/complete`, "POST", payload);
      return { offlineQueued: false };
    } catch {
      await offlineQueue.enqueue({
        endpoint: `/WorkOrders/${jobId}/complete`,
        method: "POST",
        payload,
        summary: `Complete WO-${String(jobId).padStart(4, "0")}`,
      });
      return { offlineQueued: true };
    }
  },

  async markNotDoneResilient(isGuest: boolean, jobId: number, notes: string, forceOffline = false) {
    const payload = { notes };
    if (forceOffline) {
      await offlineQueue.enqueue({
        endpoint: `/WorkOrders/${jobId}/not-done`,
        method: "POST",
        payload,
        summary: `Not done: WO-${String(jobId).padStart(4, "0")}`,
        demoOnly: isGuest,
      });
      return { offlineQueued: true };
    }
    if (isGuest) return { offlineQueued: false };
    try {
      await this.request(`/WorkOrders/${jobId}/not-done`, "POST", payload);
      return { offlineQueued: false };
    } catch {
      await offlineQueue.enqueue({
        endpoint: `/WorkOrders/${jobId}/not-done`,
        method: "POST",
        payload,
        summary: `Not done: WO-${String(jobId).padStart(4, "0")}`,
      });
      return { offlineQueued: true };
    }
  },

  // ───────── Two-Way QuickBooks Online Sync ─────────
  async getQuickBooksStatus() {
    return this.request<MobileQuickBooksStatus>("/quickbooks/status");
  },

  async connectQuickBooks(companyName: string) {
    return this.request<MobileQuickBooksStatus>("/quickbooks/connect", "POST", {
      companyName,
      environment: "mirror",
      twoWayEnabled: true,
      autoSyncOnChange: true,
      runInitialSync: true,
    });
  },

  async runTwoWayQuickBooksSync() {
    return this.request<any>("/quickbooks/sync", "POST", { direction: "TwoWay" });
  },

  async simulateQuickBooksPayment(invoiceId?: number, amount?: number) {
    return this.request<any>("/quickbooks/simulate-remote-event", "POST", {
      eventType: "payment",
      invoiceId,
      amount,
    });
  },

  // ───────── Two-Way Customer SMS ─────────
  async getSmsMessages(customerId?: number, phone?: string) {
    const qs: string[] = [];
    if (customerId) qs.push(`customerId=${customerId}`);
    if (phone) qs.push(`phone=${encodeURIComponent(phone)}`);
    return this.request<MobileSmsMessage[]>(`/sms/messages${qs.length ? "?" + qs.join("&") : ""}`);
  },

  async sendSms(payload: { customerId?: number; workOrderId?: number; toNumber?: string; body: string; category?: string }) {
    return this.request<MobileSmsMessage>("/sms/send", "POST", payload);
  },

  async simulateInboundSms(payload: { customerId?: number; fromNumber?: string; body?: string }) {
    return this.request<MobileSmsMessage>("/sms/simulate-inbound", "POST", payload);
  },

  // ───────── Automated Google Reviews ─────────
  async getReviews() {
    return this.request<any[]>("/reviews");
  },

  async sendGoogleReviewForJob(workOrderId: number) {
    return this.request<any>(`/reviews/send/${workOrderId}`, "POST");
  },

  // ───────── Good / Better / Best Estimates ─────────
  async getQuotations() {
    return this.request<any[]>("/Quotation");
  },

  async createQuotation(payload: any) {
    return this.request<any>("/Quotation", "POST", payload);
  },

  async selectQuotationTier(quoteId: number, tierKey: TierKey) {
    return this.request<any>(`/Quotation/${quoteId}/select-tier`, "POST", { tierKey });
  },

  async approveQuotation(quoteId: number) {
    return this.request<any>(`/Quotation/${quoteId}/approve`, "POST");
  },

  async convertQuotationToJob(quoteId: number) {
    return this.request<any>(`/Quotation/${quoteId}/convert-to-workorder`, "POST");
  },

  async sendQuotationSms(quoteId: number, phoneNumber?: string) {
    return this.request<any>(`/Quotation/${quoteId}/send-sms`, "POST", {
      phoneNumber,
      frontendOrigin: "https://fieldzenpro.com",
    });
  },

  // ───────── Native Card & ACH Payment Links & Crew Management ─────────
  async sendInvoicePayLinkSms(invoiceId: number, phoneNumber?: string) {
    return this.request<any>("/Payment/send-link-sms", "POST", {
      invoiceId,
      phoneNumber,
      frontendOrigin: "https://fieldzenpro.com",
    });
  },

  async createCrewUser(payload: { fullName: string; email: string; password: string; role: string }) {
    return this.request<any>("/Auth/create-user", "POST", payload);
  },

  async getSubscriptionPlans() {
    return this.request<any[]>("/subscription/plans");
  },
};
