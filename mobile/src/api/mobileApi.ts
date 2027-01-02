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

export interface MobileCatalogItem {
  id: number;
  name: string;
  sku: string;
  itemType: "Product" | "Service";
  unitPrice: number;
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
  items?: MobileQuoteTierItem[];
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

export interface MobileMuseProposedAction {
  actionId: string;
  actionType: string;
  moduleBadge?: string;
  summary: string;
  workOrderId?: number;
  workOrderIds?: number[];
  technicianId?: string;
  technicianName?: string;
  technicianNotes?: string;
  targetDate?: string;
  newStatus?: string;
  isPriority?: boolean;
  customerId?: number;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  customerEmail?: string;
  description?: string;
  amount?: number;
  isTiered?: boolean;
  isTaxable?: boolean;
  invoiceId?: number;
  invoiceNumber?: string;
  paymentMethod?: string;
  smsBody?: string;
  itemName?: string;
  itemType?: string;
  categoryType?: string;
  quantity?: number;
  binLocation?: string;
  serialNumber?: string;
  brand?: string;
  model?: string;
  frequencyMonths?: number;
  payloadJson?: string;
}

export interface MobileMuseChatResponse {
  response: string;
  proposedActions?: MobileMuseProposedAction[];
  success: boolean;
  planTier?: string;
  isPaid?: boolean;
  monthlyLimit?: number;
  usedThisMonth?: number;
  remainingThisMonth?: number;
}

export const FZP_MOBILE_PLANS: MobileSubscriptionPlan[] = [
  {
    id: 1,
    name: "Starter",
    monthlyPrice: 49.99,
    usersLabel: "Up to 5 team users · Month-to-month · Guided setup included",
    highlights: [
      "1-Screen Job View & Drag-and-Drop Weekly Dispatch Board",
      "High-contrast Truck Simple Mode for veteran crews",
      "Works Offline in Basements & Dead Zones (0 Cell Bars)",
      "Custom Estimates, Field Invoicing & Photo Proof",
      "Card & Bank (ACH) Pay Links + QuickBooks CSV/.IIF Export",
    ],
  },
  {
    id: 2,
    name: "Pro Operations",
    monthlyPrice: 149.99,
    usersLabel: "Up to 25 team users · Most Popular · 1-on-1 setup included",
    popular: true,
    highlights: [
      "Everything in Starter for up to 25 team users",
      "Live Automatic 2-Way QuickBooks Online Sync",
      "Good / Better / Best 3-Tier Quotes & 1-Tap E-Sign Links",
      "2-Way Customer SMS Inbox & Auto Google Review Requests",
      "All-Module Muse AI Copilot, Checklists, Procurement & Stock",
    ],
  },
  {
    id: 3,
    name: "Enterprise Custom",
    monthlyPrice: 249.99,
    usersLabel: "Unlimited users & technicians · Custom shop workflow",
    highlights: [
      "Everything in Pro Operations for unlimited users & crews",
      "Dedicated custom equipment fields, stages & PDF layouts",
      "Maintenance Contracts, Response-Time Tracking & Activity Log",
      "White-glove CSV migration & direct engineering customization",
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

function encodeBase64UrlUtf8(obj: unknown): string {
  try {
    const utf8 = unescape(encodeURIComponent(JSON.stringify(obj)));
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let out = "";
    for (let i = 0; i < utf8.length; i += 3) {
      const b1 = utf8.charCodeAt(i);
      const has2 = i + 1 < utf8.length;
      const has3 = i + 2 < utf8.length;
      const b2 = has2 ? utf8.charCodeAt(i + 1) : 0;
      const b3 = has3 ? utf8.charCodeAt(i + 2) : 0;
      const triplet = (b1 << 16) | (b2 << 8) | b3;
      out += chars[(triplet >> 18) & 0x3f];
      out += chars[(triplet >> 12) & 0x3f];
      if (has2) out += chars[(triplet >> 6) & 0x3f];
      if (has3) out += chars[triplet & 0x3f];
    }
    return out.replace(/\+/g, "-").replace(/\//g, "_");
  } catch {
    return "";
  }
}

/** Builds a self-contained guest/offline estimate token 100% compatible with https://fieldzenpro.com/estimate/:token */
export function buildMobilePublicEstimateToken(
  q: {
    id: number;
    quoteNumber: string;
    customerName: string;
    title: string;
    isTiered: boolean;
    selectedTier?: TierKey;
    tiers?: MobileQuoteTier[];
    items?: MobileQuoteTierItem[];
    grandTotal: number;
  },
  companyName = "FieldZenPro Service Team",
  companyPhone = "(512) 555-0100"
): string {
  const base = `guest-est-${q.id || 801}`;
  const lineItems =
    q.items && q.items.length > 0
      ? q.items.map((it) => ({
          description: it.description,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          total: Math.round(it.quantity * it.unitPrice * 100) / 100,
        }))
      : [];
  const snap = encodeBase64UrlUtf8({
    id: q.id || 801,
    qn: q.quoteNumber || `EST-2026-0${q.id || 801}`,
    vu: new Date(Date.now() + 21 * 86400000).toISOString(),
    cn: sanitizeCustomerName(q.customerName),
    co: sanitizeBrandCompanyName(companyName, "FieldZenPro Service Team"),
    ph: companyPhone,
    em: "",
    tx: 0,
    nt: q.title || "",
    tr: Boolean(q.isTiered),
    st: q.selectedTier || "Better",
    ts: q.tiers || [],
    it: lineItems,
    gt: q.grandTotal || 0,
    sb: q.grandTotal || 0,
    ga: 0,
  });
  return snap ? `${base}.${snap}` : base;
}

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

function resolveMobileTradeKey(tradeRaw?: string | null, companyName?: string | null): string {
  const s = `${tradeRaw || ""} ${companyName || ""}`.toLowerCase();
  if (/garage\s*door|overhead\s*door|door\s*opener|torsion\s*spring|roll[\s-]*up|gate\s*operator/.test(s)) return "garage_door";
  if (/small\s*engine|lawn\s*mower|zero[\s-]*turn|snow\s*blower|outdoor\s*power|liftgate|mobile\s*equipment/.test(s)) return "small_engine";
  if (/appliance|washer|dryer\s*repair|dishwasher|oven\s*repair|sub[\s-]*zero/.test(s)) return "appliance";
  if (/pest|termite|exterminat|mosquito|rodent|wildlife/.test(s)) return "pest_control";
  if (/locksmith|lock\s*&\s*key|deadbolt|rekey|access\s*control|cctv|security/.test(s)) return "locksmith";
  if (/fire\s*protection|fire\s*alarm|fire\s*sprinkler|extinguisher|hood\s*suppression|life\s*safety/.test(s)) return "fire_protection";
  if (/chimney|fireplace|hearth|dryer\s*vent|duct\s*clean/.test(s)) return "chimney";
  if (/irrigation|sprinkler|well\s*pump|pool\s*service|spa\s*repair/.test(s)) return "irrigation";
  if (/roofing|roofer|roof\s*repair|gutter|siding/.test(s)) return "roofing";
  if (/refrigeration|walk[\s-]*in\s*cooler|walk[\s-]*in\s*freezer|ice\s*machine|cold\s*storage/.test(s)) return "refrigeration";
  if (/plumb|rooter|septic|sewer|drain|water\s*heater|backflow/.test(s)) return "plumbing";
  if (/electric|panel\s*upgrade|rewire|breaker|generator|ev\s*charger/.test(s)) return "electrical";
  if (/hvac|air\s*conditioning|heating|furnace|heat\s*pump|cooling|mechanical/.test(s)) return "hvac";
  if (/handyman|facility\s*maintenance|property\s*maintenance|carpentry/.test(s)) return "handyman";
  return "hvac";
}

const MOBILE_NICHE_SEEDS: Record<string, {
  clients: [string, string, string, string];
  jobs: [string, string, string, string];
  notes: [string, string, string, string];
  quoteTitle: string;
  tiers: [{ l: string; p: number }, { l: string; p: number }, { l: string; p: number }];
}> = {
  hvac: {
    clients: ["Oakridge Medical Plaza", "Maple Grove Dental", "Riverside Family Bistro", "Summit Ridge Residence"],
    jobs: [
      "Rooftop RTU #2 high-pressure trip — inspect condenser fan & dual run capacitor",
      "Split-system heat pump blowing warm air — test contactor & subcooling",
      "Seasonal preventive HVAC tune-up, coil wash & belt tension check",
      "ECM variable-speed blower module replacement (part on truck)",
    ],
    notes: ["Carrier 7.5-Ton RTU", "Trane XR16 4-Ton", "Lennox 5-Ton", "Rheem 3.5-Ton"],
    quoteTitle: "Condenser Electrical & Airflow Restoration",
    tiers: [{ l: "Essential Capacitor Repair", p: 290 }, { l: "Capacitor + Contactor & Coil Wash", p: 530 }, { l: "Full Electrical Rebuild & Surge Guard", p: 890 }],
  },
  refrigeration: {
    clients: ["Harbor View Cold Storage", "Downtown Steakhouse", "FreshMart Grocer", "Artisan Bakery Commissary"],
    jobs: [
      "Walk-in freezer high-temp alarm (24°F) — iced evap coil & defrost timer check",
      "Hoshizaki ice machine harvest fault — descale & float switch replacement",
      "Quarterly commercial reach-in & condenser degrease PM",
      "Replace torn 36x78 magnetic walk-in door gasket (on truck)",
    ],
    notes: ["Copeland Scroll R-448A", "Hoshizaki KM-901", "True T-49F", "Kolpak Walk-In"],
    quoteTitle: "Walk-In Cooler Controls & Defrost Upgrade",
    tiers: [{ l: "Defrost Sensor & De-Ice", p: 385 }, { l: "Digital Defrost Timer + Coil Clean", p: 650 }, { l: "Full Cold-Room Controls & Door Seal", p: 1020 }],
  },
  plumbing: {
    clients: ["Westwood Medical Clinic", "Henderson Residence", "Cornerstone Cafe", "Creekside Townhomes HOA"],
    jobs: [
      "Main sewer line backup — hydro-jet 4-inch cleanout & HD sewer camera scan",
      "50-gal gas water heater pilot/thermocouple & T&P relief valve service",
      "Kitchen grease line jetting & annual RPZ backflow certification",
      "Replace 1-inch brass Pressure Reducing Valve (PRV) & expansion tank",
    ],
    notes: ["4\" Rear Cleanout", "Bradford White 50-Gal", "Watts 1\" RPZ", "Zurn Wilkins PRV"],
    quoteTitle: "Water Heater & Home Pressure Protection",
    tiers: [{ l: "Essential Valve & Burner Repair", p: 320 }, { l: "Repair + Thermal Expansion Tank & Flush", p: 585 }, { l: "Whole-Home Brass PRV + Full Rebuild", p: 920 }],
  },
  electrical: {
    clients: ["Oakridge Dental Suite", "Carter Residence", "Harbor Point Marina", "Artisan Warehouse"],
    jobs: [
      "Flickering circuits & warm 100A subpanel lug — thermal scan & breaker repair",
      "Install 60A dedicated Level-2 EV charger circuit & Type-2 surge arrestor",
      "Annual 22kW standby generator load-transfer test & battery/oil tune-up",
      "Warehouse LED high-bay retrofit & GFCI breaker swap",
    ],
    notes: ["Square D QO 200A", "Siemens 200A Copper Bus", "Generac 22kW + ATS", "277V Lighting Bay 2"],
    quoteTitle: "200A Panel Safety & Whole-Home Surge Protection",
    tiers: [{ l: "Targeted Breaker & Lug Repair", p: 314 }, { l: "Panel Torque Tune-Up + 80kA Surge Guard", p: 620 }, { l: "Panel Upgrade + 50A Generator Inlet", p: 1130 }],
  },
  small_engine: {
    clients: ["GreenScape Property Care", "Meadowbrook Estates", "Northwood Logistics Fleet", "Ridgeview Homestead"],
    jobs: [
      "On-site mobile truck service: Scag 61\" zero-turn surging — carb/EFI & spindles",
      "John Deere riding mower annual tune-up, blade sharpen & hydro filter",
      "Mobile hydraulic liftgate seal check & Honda GX630 generator tune-up",
      "Ariens 28\" snowblower carburetor kit, friction disc & shear pins",
    ],
    notes: ["Kawasaki FX850V 27HP", "John Deere X350", "Honda GX630 Liftgate", "Ariens Deluxe 28"],
    quoteTitle: "On-Site Zero-Turn Mower & Small Engine Tune-Up",
    tiers: [{ l: "Fuel System & Start-Up Repair", p: 250 }, { l: "Full V-Twin Tune-Up & Blade Balance", p: 360 }, { l: "Fleet Overhaul + Kevlar Belt & Blades", p: 590 }],
  },
  garage_door: {
    clients: ["Miller Residence (Car Trapped)", "Metro Fleet Bay", "Brookside Townhomes", "Parkview Distribution"],
    jobs: [
      "Emergency broken torsion spring on 16x7 insulated door — replace matched pair",
      "12x14 commercial sectional overhead door off-track — reset cables & drums",
      "LiftMaster DC belt-drive Wi-Fi opener install & safety photo-eye alignment",
      "Install 10 quiet sealed nylon ball-bearing rollers & bottom weather seal",
    ],
    notes: ["16x7 Steel .250x2\" Pair", "LiftMaster Commercial Hoist", "LiftMaster 87504 Belt", "10x10 Dock Door #3"],
    quoteTitle: "High-Cycle Torsion Spring & Quiet Roller Options",
    tiers: [{ l: "Matched Dual Torsion Spring Pair", p: 345 }, { l: "25k-Cycle Springs + 10 Quiet Nylon Rollers", p: 525 }, { l: "Lifetime Springs, Rollers, Cables & Seal", p: 745 }],
  },
  appliance: {
    clients: ["Reynolds Family", "Dawson Residence", "Patterson Home", "Bennett Kitchen"],
    jobs: [
      "Sub-Zero built-in refrigerator at 48°F — replace evaporator fan & thermistor",
      "LG front-load washer OE drain fault — install OEM drain pump assembly",
      "Whirlpool gas dryer no-heat — replace igniter, radiant sensor & gas coils",
      "Bosch dishwasher E15 flood sensor — install OEM sump seal & inlet valve",
    ],
    notes: ["Sub-Zero BI-36U/S", "LG WM4000HWA", "Whirlpool Gas Dryer", "Bosch 800 Series"],
    quoteTitle: "Refrigerator Cooling & Sensor Repair Options",
    tiers: [{ l: "Direct OEM Fan Motor Repair", p: 275 }, { l: "Fan Motor + Updated Sensor & Coil Clean", p: 410 }, { l: "Complete Cooling Rebuild + Surge Guard", p: 555 }],
  },
  pest_control: {
    clients: ["Harbor Bistro & Taproom", "Callahan Residence", "Oakwood Estates", "Sunnyvale Daycare"],
    jobs: [
      "Commercial monthly IPM: inspect 12 exterior rodent stations & drain bio-foam",
      "Carpenter ant & spider clean-out: crack/crevice + 3-ft foundation barrier",
      "Rodent exclusion sealing: galvanized hardware cloth on 4 gable/soffit vents",
      "Botanical mosquito/tick yard barrier & eave wasp nest sweep",
    ],
    notes: ["12 EVO Locked Stations", "Termidor SC Barrier", "4 Attic Entry Gaps", "Zero Re-Entry Botanical"],
    quoteTitle: "Perimeter Pest, Rodent & Termite Shield",
    tiers: [{ l: "One-Time Interior/Exterior Clean-Out", p: 229 }, { l: "4-Season Perimeter Shield + Free Re-Service", p: 509 }, { l: "Total Pest, Rodent Exclusion & Termite Guard", p: 890 }],
  },
  locksmith: {
    clients: ["First Choice Medical Suite", "Apex Distribution Center", "Morgan Residence", "Downtown Co-Working"],
    jobs: [
      "Urgent turnover rekey: rekey 6 commercial cylinders to 2-level master key",
      "Install UL Rim Panic Exit Bar, Grade-1 lever trim & tune hydraulic closer",
      "Homeowner rekey (4 doors matched) + Wi-Fi smart keypad deadbolt install",
      "Lobby electric strike & PoE keycard reader troubleshooting",
    ],
    notes: ["Schlage SC1 / Adams Rite", "Von Duprin 99 + LCN Closer", "Schlage Encode Keypad", "HES 5000C Strike"],
    quoteTitle: "Commercial Rekey & Grade-1 Security Options",
    tiers: [{ l: "Standard Rekey & Latch Alignment", p: 213 }, { l: "Rekey + Grade-1 Heavy-Duty Deadbolt", p: 380 }, { l: "Restricted High-Security Key Control Upgrade", p: 670 }],
  },
  fire_protection: {
    clients: ["Oakridge Medical Plaza", "Harbor Smokehouse", "Westgate Logistics", "Summit Office Tower"],
    jobs: [
      "FACP supervisory trouble — test OS&Y tamper switch & swap 12V 18Ah batteries",
      "Semi-annual Ansul R-102 kitchen hood inspection, fusible links & K-Class tag",
      "Annual NFPA 10 barcoded tagging for 28 ABC extinguishers & 6 exit signs",
      "NFPA 25 quarterly wet sprinkler riser waterflow test & gauge swap",
    ],
    notes: ["Notifier NFS-320 FACP", "Ansul R-102 3-Gal", "28x Amerex 10lb ABC", "4\" Viking Wet Riser"],
    quoteTitle: "NFPA Fire Panel & Annual Compliance Options",
    tiers: [{ l: "FACP Trouble Repair & Battery Pair", p: 310 }, { l: "Panel Repair + Extinguisher & Exit Tags", p: 585 }, { l: "Full NFPA 72 + 25 + 10 Annual Bundle", p: 940 }],
  },
  roofing: {
    clients: ["Oakridge Medical Plaza", "Wallace Residence", "Heritage Oaks HOA", "Riverbend Retail"],
    jobs: [
      "Active leak near north roof curb — heat-weld TPO flashing & scupper seal",
      "Wind-lifted architectural shingles & 2 cracked plumbing vent pipe boots",
      "6-inch seamless K-style gutter re-pitch, downspout flush & miter seal",
      "Parapet counter-flashing reglet & elastomeric seam membrane install",
    ],
    notes: ["60-mil White TPO", "CertainTeed Landmark 7/12", "140 LF 6\" Gutter", "24-Ga Kynar Steel"],
    quoteTitle: "Roof Penetration Leak & Flashing Tune-Up",
    tiers: [{ l: "Active Pipe Boot & Ice-Shield Repair", p: 365 }, { l: "Leak Repair + Whole-Roof Flashing Tune-Up", p: 665 }, { l: "Full Roof Restoration + Gutter Flow Guard", p: 980 }],
  },
  irrigation: {
    clients: ["Oakridge Corporate Park", "Sullivan Residence", "Willow Creek HOA", "Graham Estate"],
    jobs: [
      "Zone 3 stuck open — rebuild 1.5\" Hunter ICV diaphragm valve & solenoid",
      "8-zone wet-check: replace 4 broken Rain Bird 5004 rotors & adjust arcs",
      "State-certified PVB/RPZ backflow test + wireless rain/freeze sensor install",
      "Upgrade timer to Hunter Hydrawise 12-zone Wi-Fi smart weather controller",
    ],
    notes: ["Hunter ACC2 18-Zone", "Rain Bird ESP-TM2", "Wilkins 1\" RPZ", "Hunter Hydrawise Wi-Fi"],
    quoteTitle: "Sprinkler Zone Repair & Smart Wi-Fi Controller",
    tiers: [{ l: "Zone Valve Rebuild & Broken Rotors", p: 291 }, { l: "Repair + 8-Zone Tune-Up & Rain Sensor", p: 460 }, { l: "Repairs + Hunter Hydrawise Smart Controller", p: 725 }],
  },
  chimney: {
    clients: ["Hawthorne Residence", "Creekside Townhomes", "Fletcher Home", "Lancaster Colonial"],
    jobs: [
      "NFPA 211 Level-2 video inspection, HEPA creosote sweep & stainless cap",
      "Rotary dryer vent line cleaning + digital CFM airflow test (4 units)",
      "Direct-vent gas fireplace annual tune-up, thermopile clean & CO test",
      "Apply elastomeric chimney crown seal & breathable masonry waterproofing",
    ],
    notes: ["13x13 Clay Tile Flue", "22-ft Roof Dryer Vent", "Heat & Glo Nat Gas", "34x48 Masonry Crown"],
    quoteTitle: "HEPA Chimney Sweep, Stainless Cap & Crown Seal",
    tiers: [{ l: "HEPA Chimney Sweep & Video Scan", p: 199 }, { l: "Sweep + 304 Stainless Animal/Rain Cap", p: 414 }, { l: "Sweep, Cap, Crown Seal & Waterproofing", p: 780 }],
  },
  handyman: {
    clients: ["Oakridge Medical Suite", "Anderson Residence", "Harbor Boutique", "Parkside Turnover"],
    jobs: [
      "Storefront entry door adjustment, 4 ceiling tiles & ADA restroom grab bar",
      "Half-day punch list: rot-proof PVC exterior brickmold, disposal & drywall",
      "Mount commercial slatwall into metal studs & caulk breakroom counter",
      "Tenant turnover: swap 3 interior lever sets, patio weatherstrip & GFCI",
    ],
    notes: ["Suite 104 Punch List", "Azek PVC + Drywall", "16\" OC Metal Studs", "Unit 2B Move-In"],
    quoteTitle: "Property Repair & Craftsman Punch-List Options",
    tiers: [{ l: "2-Hour Priority Single Repair Block", p: 225 }, { l: "Half-Day (4-Hr) Punch-List + Materials", p: 460 }, { l: "Full-Day (8-Hr) Complete Property Refresh", p: 860 }],
  },
};

export function buildSeedMobileJobs(magic?: MobileMagicProfile | null): {
  companyName: string;
  customers: MobileCustomer[];
  jobs: MobileWorkOrder[];
  invoices: MobileInvoice[];
  quotations: MobileQuotation[];
  smsMessages: MobileSmsMessage[];
  catalogItems: MobileCatalogItem[];
} {
  const companyName = magic?.company || "Your Field Service Workspace";
  const tradeKey = resolveMobileTradeKey(magic?.trade, magic?.company);
  const seed = MOBILE_NICHE_SEEDS[tradeKey] || MOBILE_NICHE_SEEDS.hvac;
  const cityState = [magic?.city, magic?.state].filter(Boolean).join(", ") || "Austin, TX";
  const digits = String(magic?.phone || "").replace(/\D/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  const area = ten.length === 10 && ten[0] >= "2" ? ten.slice(0, 3) : "512";

  const now = new Date();
  const todayIso = dayIso9(now);
  const tomorrowIso = dayIso9(addDays(now, 1));

  const customers: MobileCustomer[] = [
    { id: 1, name: seed.clients[0], phone: `(${area}) 555-0148`, address: `1402 Main St, ${cityState}`, email: "client1@service.example.com" },
    { id: 2, name: seed.clients[1], phone: `(${area}) 555-0192`, address: `310 Oak Ave, ${cityState}`, email: "client2@service.example.com" },
    { id: 3, name: seed.clients[2], phone: `(${area}) 555-0114`, address: `415 Market St, ${cityState}`, email: "client3@service.example.com" },
    { id: 4, name: seed.clients[3], phone: `(${area}) 555-0177`, address: `88 Commerce Way, ${cityState}`, email: "client4@service.example.com" },
  ];

  const jobs: MobileWorkOrder[] = [
    {
      id: 1041,
      customerId: 1,
      customerName: customers[0].name,
      customerPhone: customers[0].phone,
      customerAddress: customers[0].address,
      description: seed.jobs[0],
      status: "Created",
      scheduledDate: null,
      sequenceOrder: 1,
      technicianNotes: seed.notes[0],
      isPriority: true,
    },
    {
      id: 1042,
      customerId: 2,
      customerName: customers[1].name,
      customerPhone: customers[1].phone,
      customerAddress: customers[1].address,
      description: seed.jobs[1],
      status: "Assigned",
      scheduledDate: todayIso,
      sequenceOrder: 1,
      technicianId: "tech-mike",
      technicianName: "Mike Reynolds",
      technicianNotes: seed.notes[1],
    },
    {
      id: 1043,
      customerId: 3,
      customerName: customers[2].name,
      customerPhone: customers[2].phone,
      customerAddress: customers[2].address,
      description: seed.jobs[2],
      status: "InProgress",
      scheduledDate: todayIso,
      sequenceOrder: 2,
      technicianId: "tech-dave",
      technicianName: "Dave Turner",
      technicianNotes: seed.notes[2],
    },
    {
      id: 1044,
      customerId: 4,
      customerName: customers[3].name,
      customerPhone: customers[3].phone,
      customerAddress: customers[3].address,
      description: seed.jobs[3],
      status: "WaitingForParts",
      scheduledDate: tomorrowIso,
      sequenceOrder: 1,
      technicianId: "tech-sarah",
      technicianName: "Sarah Kimball",
      technicianNotes: seed.notes[3],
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
        { id: 1, description: "Diagnostic & Service Call", quantity: 1, unitPrice: 125, totalPrice: 125, itemCategory: 1 },
        { id: 2, description: `${seed.notes[0]} OEM Parts`, quantity: 1, unitPrice: 136, totalPrice: 136, itemCategory: 0 },
        { id: 3, description: seed.jobs[3].slice(0, 48), quantity: 1, unitPrice: 198.72, totalPrice: 198.72, itemCategory: 1 },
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
        { id: 4, description: seed.jobs[0].slice(0, 48), quantity: 1, unitPrice: 245, totalPrice: 245, itemCategory: 1 },
        { id: 5, description: `${seed.notes[0]} Service Kit`, quantity: 1, unitPrice: 77.27, totalPrice: 77.27, itemCategory: 0 },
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
        { id: 6, description: seed.jobs[1].slice(0, 48), quantity: 1, unitPrice: 340, totalPrice: 340, itemCategory: 1 },
        { id: 7, description: `${seed.notes[1]} Replacement Hardware`, quantity: 1, unitPrice: 266.64, totalPrice: 266.64, itemCategory: 0 },
      ],
    },
  ];

  const seedTiers: MobileQuoteTier[] = [
    {
      key: "Good",
      label: seed.tiers[0].l,
      subtitle: "Essential repair with standard workmanship warranty",
      isRecommended: false,
      items: [{ description: seed.tiers[0].l, quantity: 1, unitPrice: seed.tiers[0].p }],
      subTotal: seed.tiers[0].p,
      taxAmount: 0,
      total: seed.tiers[0].p,
    },
    {
      key: "Better",
      label: seed.tiers[1].l,
      subtitle: "Recommended complete repair + preventive tune-up",
      isRecommended: true,
      items: [{ description: seed.tiers[1].l, quantity: 1, unitPrice: seed.tiers[1].p }],
      subTotal: seed.tiers[1].p,
      taxAmount: 0,
      total: seed.tiers[1].p,
    },
    {
      key: "Best",
      label: seed.tiers[2].l,
      subtitle: "Full reliability upgrade & extended warranty coverage",
      isRecommended: false,
      items: [{ description: seed.tiers[2].l, quantity: 1, unitPrice: seed.tiers[2].p }],
      subTotal: seed.tiers[2].p,
      taxAmount: 0,
      total: seed.tiers[2].p,
    },
  ];

  const seedPublicToken = buildMobilePublicEstimateToken(
    {
      id: 801,
      quoteNumber: "EST-2026-0801",
      customerName: customers[0].name,
      title: seed.quoteTitle,
      isTiered: true,
      selectedTier: "Better",
      tiers: seedTiers,
      grandTotal: seed.tiers[1].p,
    },
    companyName,
    `(${area}) 555-0100`
  );

  const quotations: MobileQuotation[] = [
    {
      id: 801,
      quoteNumber: "EST-2026-0801",
      customerId: 1,
      customerName: customers[0].name,
      customerPhone: customers[0].phone,
      title: seed.quoteTitle,
      status: "SentToCustomer",
      isTiered: true,
      selectedTier: "Better",
      grandTotal: seed.tiers[1].p,
      publicToken: seedPublicToken,
      createdAt: issue,
      tiers: seedTiers,
    },
  ];

  const catalogItems: MobileCatalogItem[] = [
    { id: 301, name: "Diagnostic & Safety Inspection", sku: "SVC-DIAG-01", itemType: "Service", unitPrice: 95 },
    { id: 302, name: seed.tiers[0].l, sku: "SVC-STD-02", itemType: "Service", unitPrice: seed.tiers[0].p },
    { id: 303, name: seed.tiers[1].l, sku: "SVC-PRO-03", itemType: "Service", unitPrice: seed.tiers[1].p },
    { id: 304, name: `${seed.notes[0]} OEM Replacement Part`, sku: "PRT-OEM-10", itemType: "Product", unitPrice: 145 },
    { id: 305, name: `${seed.notes[1]} Service & Hardware Kit`, sku: "PRT-KIT-11", itemType: "Product", unitPrice: 185 },
    { id: 306, name: "Whole-Unit Surge & Wear Protection Kit", sku: "PRT-SRG-12", itemType: "Product", unitPrice: 245 },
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
      body: `Hi ${customers[1].name}, Mike from ${companyName} is 15 minutes away for: ${seed.jobs[1]}. Reply here anytime.`,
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
      body: "Thanks for the heads-up! Access gate is unlocked — see Mike shortly.",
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
      body: `Hi ${customers[0].name}, ${companyName} prepared your Good / Better / Best options for ${seed.quoteTitle} (EST-2026-0801). Approve in 1 tap: https://fieldzenpro.com/estimate/${seedPublicToken}`,
      status: "Delivered",
      isRead: true,
      category: "Quote",
      createdAt: new Date(now.getTime() - 18 * 60000).toISOString(),
    },
  ];

  return { companyName, customers, jobs, invoices, quotations, smsMessages, catalogItems };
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
    items: Array.isArray(raw.items)
      ? raw.items.map((it: any) => ({
          description: it.description || "Service",
          quantity: Number(it.quantity) || 1,
          unitPrice: Number(it.unitPrice) || 0,
        }))
      : tiers[0]?.items || [],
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

export const SAMPLE_MOBILE_PRODUCTS_CSV_ROWS: Omit<MobileCatalogItem, "id">[] = [
  { itemType: "Service", name: "Diagnostic & Full Safety Inspection", sku: "SVC-DIAG-100", unitPrice: 95 },
  { itemType: "Service", name: "Annual Preventive Tune-Up & Coil Wash", sku: "SVC-PM-200", unitPrice: 189 },
  { itemType: "Service", name: "After-Hours Emergency Dispatch Labor (1 Hr)", sku: "SVC-EMERG-300", unitPrice: 225 },
  { itemType: "Product", name: "45/5 MFD Dual Run Oval Capacitor (440V)", sku: "PRT-CAP-455", unitPrice: 135 },
  { itemType: "Product", name: "2-Pole 40A Heavy-Duty Definite Purpose Contactor", sku: "PRT-CNT-240", unitPrice: 165 },
  { itemType: "Product", name: "Whole-Unit Surge Arrestor & Disconnect Kit", sku: "PRT-SRG-800", unitPrice: 265 },
];

export const SAMPLE_MOBILE_PRODUCTS_CSV_TEXT = [
  "Type (Product or Service),Name,SKU / Code,Category,Sell Price ($),Unit Cost ($),Stock Qty,Taxable (Yes/No)",
  ...SAMPLE_MOBILE_PRODUCTS_CSV_ROWS.map((p) =>
    [
      p.itemType,
      p.name,
      p.sku,
      p.itemType === "Service" ? "Field Labor & Flat-Rate Services" : "Truck Parts & Materials",
      p.unitPrice.toFixed(2),
      (Math.round(p.unitPrice * 0.42 * 100) / 100).toFixed(2),
      p.itemType === "Service" ? "0" : "12",
      p.itemType === "Product" ? "Yes" : "No",
    ]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`)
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

  async getProducts() {
    return this.request<any[]>("/Product");
  },

  // ───────── All-Module Muse AI Copilot ─────────
  async getMuseStatus() {
    return this.request<any>("/muse/status", "GET");
  },

  async museChat(message: string, context?: string) {
    return this.request<MobileMuseChatResponse>("/muse/chat", "POST", { message, context });
  },

  async executeMuseAction(action: MobileMuseProposedAction) {
    return this.request<{
      success: boolean;
      message: string;
      entityId?: number;
      navigationPath?: string;
      refreshSettings?: boolean;
    }>("/muse/execute-action", "POST", action);
  },
};
