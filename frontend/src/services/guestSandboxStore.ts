import type { InternalAxiosRequestConfig, AxiosResponse } from "axios";
import { isTabGuestMode, setTabGuestMode, setTabSession } from "../auth/tabAuthStorage";

export interface MagicLinkProfile {
    company?: string;
    contact?: string;
    email?: string;
    phone?: string;
    address?: string;
    city?: string;
    state?: string;
    trade?: string;
}

interface GuestSandboxState {
    companySettings: any;
    users: any[];
    customers: any[];
    workOrders: any[];
    invoices: any[];
    products: any[];
    categories: any[];
    quotations?: any[];
    smsMessages?: any[];
    reviewRequests?: any[];
    quickbooks?: any;
    unsavedChanges: number;
    magicProfile: MagicLinkProfile | null;
}

const GUEST_MODE_KEY = "fzp_guest_mode";
const GUEST_STATE_KEY = "fzp_guest_sandbox_v2";

// ───────── Binary helpers so guest invoice downloads are real files ─────────
const CRC_TABLE = (() => {
    const t: number[] = [];
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();

function crc32(bytes: Uint8Array): number {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function asciiBytes(s: string): Uint8Array {
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out;
}

export function buildUncompressedZipBytes(files: { name: string; data: Uint8Array }[]): Uint8Array {
    const chunks: Uint8Array[] = [];
    const central: Uint8Array[] = [];
    let offset = 0;
    const u16 = (v: number) => [v & 0xff, (v >>> 8) & 0xff];
    const u32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
    for (const f of files) {
        const nameBytes = asciiBytes(f.name);
        const crc = crc32(f.data);
        const local = new Uint8Array([
            ...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0x21),
            ...u32(crc), ...u32(f.data.length), ...u32(f.data.length), ...u16(nameBytes.length), ...u16(0),
            ...nameBytes,
        ]);
        chunks.push(local, f.data);
        central.push(new Uint8Array([
            ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0x21),
            ...u32(crc), ...u32(f.data.length), ...u32(f.data.length), ...u16(nameBytes.length),
            ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset),
            ...nameBytes,
        ]));
        offset += local.length + f.data.length;
    }
    const centralSize = central.reduce((s, c) => s + c.length, 0);
    const eocd = new Uint8Array([
        ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length),
        ...u32(centralSize), ...u32(offset), ...u16(0),
    ]);
    const all = [...chunks, ...central, eocd];
    const total = all.reduce((s, c) => s + c.length, 0);
    const out = new Uint8Array(total);
    let p = 0;
    for (const c of all) { out.set(c, p); p += c.length; }
    return out;
}

function pdfEsc(s: string): string {
    return String(s ?? "").replace(/[^\x20-\x7e]/g, "-").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

export function buildGuestInvoicePdfBytes(inv: any, companyName: string): Uint8Array {
    const lines: string[] = [];
    let y = 760;
    const add = (txt: string, size = 11) => { lines.push(`BT /F1 ${size} Tf 50 ${y} Td (${pdfEsc(txt)}) Tj ET`); y -= size + 8; };
    add(companyName || "FieldZenPro Workspace", 18);
    add(`Invoice ${inv.invoiceNumber}`, 14);
    add(`Customer: ${inv.customerName || "Customer"}`);
    add(`Issued: ${String(inv.issueDate || "").slice(0, 10)}   Due: ${String(inv.dueDate || "").slice(0, 10)}`);
    y -= 8;
    add("Description                                   Qty      Rate       Amount", 10);
    for (const it of inv.items || []) {
        add(`${String(it.description).slice(0, 42).padEnd(44, " ")} ${String(it.quantity).padStart(3, " ")}   $${Number(it.unitPrice).toFixed(2).padStart(8, " ")}   $${Number(it.totalPrice).toFixed(2).padStart(8, " ")}`, 10);
    }
    y -= 8;
    add(`Subtotal: $${Number(inv.subTotal || 0).toFixed(2)}   Tax: $${Number(inv.taxAmount || 0).toFixed(2)}`);
    add(`TOTAL DUE: $${Number(inv.totalAmount || 0).toFixed(2)}`, 14);
    add("Generated in the FieldZenPro live instant workspace.", 9);

    const stream = lines.join("\n");
    const objs = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
        "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
    ];
    let pdf = "%PDF-1.4\n";
    const offsets: number[] = [];
    objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xrefPos = pdf.length;
    pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    offsets.forEach((o) => { pdf += `${String(o).padStart(10, "0")} 00000 n \n`; });
    pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
    return asciiBytes(pdf);
}

export function decodeMagicToken(token: string): MagicLinkProfile | null {
    try {
        let b64 = token.replace(/-/g, "+").replace(/_/g, "/");
        while (b64.length % 4) b64 += "=";
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        return null;
    }
}

export function parseMagicFromUrl(search: string): MagicLinkProfile | null {
    const params = new URLSearchParams(search);
    const m = params.get("m");
    if (m) {
        const parsed = decodeMagicToken(m);
        if (parsed) return parsed;
    }
    if (params.get("company")) {
        return {
            company: params.get("company") || undefined,
            contact: params.get("contact") || undefined,
            email: params.get("email") || undefined,
            phone: params.get("phone") || undefined,
            address: params.get("address") || undefined,
            city: params.get("city") || undefined,
            state: params.get("state") || undefined,
            trade: params.get("trade") || undefined,
        };
    }
    return null;
}

function isPaidStatus(s: any): boolean {
    return s === 2 || s === "Paid";
}

export function isGuestSandboxActive(): boolean {
    return isTabGuestMode();
}

function seedProducts(): any[] {
    const labor = { id: 1, name: "Labor & Service" };
    const parts = { id: 2, name: "Replacement Parts" };
    return [
        { id: 1, name: "Standard Diagnostic & Service Call", itemCode: "SVC-100", sku: "SVC-100", price: 125, categoryId: 1, category: labor, description: "Standard diagnostic dispatch & first 30 mins labor", isTaxable: false },
        { id: 2, name: "Dual Run Capacitor 45/5 MFD", itemCode: "PRT-204", sku: "PRT-204", price: 68, categoryId: 2, category: parts, description: "Heavy-duty 370/440V oval run capacitor", isTaxable: true },
        { id: 3, name: "Mobile Workshop Preventive Tune-Up Kit", itemCode: "PRT-310", sku: "PRT-310", price: 95, categoryId: 2, category: parts, description: "Filter, belt, and terminal maintenance kit", isTaxable: true },
    ];
}

function defaultState(magic?: MagicLinkProfile | null): GuestSandboxState {
    const todayStr = new Date().toISOString().slice(0, 10) + "T09:00:00";
    const tomorrowDate = new Date();
    tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const tomorrowStr = tomorrowDate.toISOString().slice(0, 10) + "T10:00:00";

    const trade = (magic?.trade || "general").toLowerCase();
    const isSmallEngine = /engine|equipment|mower|generator/.test(trade);

    const companyName = magic?.company || "Your Field Service Workspace";

    // Check if visitor interacted with the landing page sandbox before entering /try
    let handoffJobs: any[] | null = null;
    try {
        const rawHandoff = localStorage.getItem("fzp_landing_sandbox_jobs");
        if (rawHandoff) handoffJobs = JSON.parse(rawHandoff);
    } catch { /* ignore */ }

    const users = [
        { id: "tech-mike", fullName: "Mike Reynolds", email: "mike@fieldcrew.local", roles: ["Technician"], isActive: true },
        { id: "tech-dave", fullName: "Dave Turner", email: "dave@fieldcrew.local", roles: ["Technician"], isActive: true },
        { id: "tech-sarah", fullName: "Sarah Kimball", email: "sarah@fieldcrew.local", roles: ["Technician"], isActive: true },
    ];

    const customers = [
        { id: 1, name: "Oakridge Medical Plaza", companyName: "Oakridge Medical Plaza", email: "facilities@oakridge.example", phone: "(207) 555-0148", address: "1402 Congress St, Portland, ME", siteName: "Main Building" },
        { id: 2, name: "Harbor View Cold Storage", companyName: "Harbor View Cold Storage", email: "ops@harborcold.example", phone: "(207) 555-0192", address: "88 Commercial Wharf, Portland, ME", siteName: "Dock B" },
        { id: 3, name: "Pine Street Bakery", companyName: "Pine Street Bakery", email: "owner@pinestbakery.example", phone: "(207) 555-0114", address: "415 Forest Ave, Portland, ME", siteName: "Kitchen" },
        { id: 4, name: "Westbrook Equipment Yard", companyName: "Westbrook Equipment Yard", email: "fleet@westbrookyard.example", phone: "(207) 555-0177", address: "90 Larrabee Rd, Westbrook, ME", siteName: "Fleet Shop" },
    ];

    const weekMonday = new Date();
    weekMonday.setHours(0, 0, 0, 0);
    weekMonday.setDate(weekMonday.getDate() - ((weekMonday.getDay() + 6) % 7));
    const dayIso = (d: number) => {
        const x = new Date(weekMonday);
        x.setDate(weekMonday.getDate() + d);
        return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}T09:00:00`;
    };

    const workOrders = handoffJobs && Array.isArray(handoffJobs) && handoffJobs.length > 0
        ? handoffJobs.map((hj: any, i: number) => {
            const hasDay = typeof hj.day === "number";
            const techAssigned = hj.tech && hj.tech !== "Unassigned";
            const done = hj.status === "Completed";
            return {
                id: hj.id || (1041 + i),
                description: hj.desc || hj.description || "Field service inspection & repair",
                status: done ? "Completed" : (hasDay ? (techAssigned ? "Assigned" : "Created") : (hj.status === "Priority" ? "Created" : (hj.status || "Assigned"))),
                scheduledDate: hasDay ? dayIso(hj.day) : (hj.status === "Priority" ? null : todayStr),
                sequenceOrder: hj.seq || i + 1,
                contractId: 0,
                customerId: (i % customers.length) + 1,
                customerName: hj.cust || customers[i % customers.length].name,
                customerPhone: hj.phone || customers[i % customers.length].phone,
                customerAddress: hj.addr || customers[i % customers.length].address,
                siteName: "",
                technicianId: techAssigned ? (/dave/i.test(hj.tech) ? "tech-dave" : /sarah/i.test(hj.tech) ? "tech-sarah" : "tech-mike") : null,
                technicianName: techAssigned ? (/dave/i.test(hj.tech) ? "Dave Turner" : /sarah/i.test(hj.tech) ? "Sarah Kimball" : "Mike Reynolds") : undefined,
                technicianNotes: hj.custom || "",
                result: "Pending",
                isPriority: hj.status === "Priority" && !hasDay,
            };
        })
        : [
            {
                id: 1041,
                description: isSmallEngine
                    ? "On-site mobile truck tune-up: commercial zero-turn mower & standby generator"
                    : "Rooftop RTU #2 high-pressure trip — inspect condenser fan & run capacitor",
                status: "Created",
                scheduledDate: null,
                sequenceOrder: 1,
                contractId: 0,
                customerId: 1,
                customerName: customers[0].name,
                customerPhone: customers[0].phone,
                customerAddress: customers[0].address,
                siteName: "Main Building",
                technicianId: null,
                technicianName: undefined,
                technicianNotes: isSmallEngine ? "Kohler 25HP | Bring hydraulic liftgate truck" : "Carrier 7.5-Ton | Roof hatch key at front desk",
                result: "Pending",
                isPriority: true,
            },
            {
                id: 1042,
                description: "Walk-in compressor contactor replacement (parts loaded on truck)",
                status: "Assigned",
                scheduledDate: todayStr,
                sequenceOrder: 1,
                contractId: 0,
                customerId: 2,
                customerName: customers[1].name,
                customerPhone: customers[1].phone,
                customerAddress: customers[1].address,
                siteName: "Dock B",
                technicianId: "tech-mike",
                technicianName: "Mike Reynolds",
                technicianNotes: "Call manager 15 mins prior to arrival.",
                result: "Pending",
                isPriority: false,
            },
            {
                id: 1043,
                description: "Quarterly preventive maintenance & kitchen refrigeration inspection",
                status: "InProgress",
                scheduledDate: todayStr,
                sequenceOrder: 2,
                contractId: 0,
                customerId: 3,
                customerName: customers[2].name,
                customerPhone: customers[2].phone,
                customerAddress: customers[2].address,
                siteName: "Kitchen",
                technicianId: "tech-dave",
                technicianName: "Dave Turner",
                technicianNotes: "Checked in on site at 9:12 AM.",
                result: "Pending",
                isPriority: false,
            },
            {
                id: 1044,
                description: "Standby generator transfer switch & hydraulic lift service",
                status: "WaitingForParts",
                scheduledDate: tomorrowStr,
                sequenceOrder: 1,
                contractId: 0,
                customerId: 4,
                customerName: customers[3].name,
                customerPhone: customers[3].phone,
                customerAddress: customers[3].address,
                siteName: "Fleet Shop",
                technicianId: "tech-sarah",
                technicianName: "Sarah Kimball",
                technicianNotes: "Parts arrived this morning — ready to dispatch!",
                result: "Pending",
                isPriority: false,
            },
        ];

    // Invoice status enum: 0=Draft, 1=Issued, 2=Paid, 3=Overdue
    const invoices = [
        {
            id: 501,
            invoiceNumber: "INV-2026-1040",
            customerId: 4,
            customerName: customers[3].name,
            workOrderId: 1044,
            issueDate: new Date().toISOString(),
            dueDate: tomorrowStr,
            status: 2,
            subTotal: 459.72,
            taxAmount: 25.28,
            totalAmount: 485,
            amountPaid: 485,
            paymentReference: "CHK-4521",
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
            issueDate: new Date().toISOString(),
            dueDate: new Date(Date.now() + 14 * 86400000).toISOString(),
            status: 1,
            subTotal: 322.27,
            taxAmount: 17.73,
            totalAmount: 340,
            amountPaid: 0,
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
            issueDate: new Date(Date.now() - 16 * 86400000).toISOString(),
            dueDate: new Date(Date.now() - 2 * 86400000).toISOString(),
            status: 3,
            subTotal: 606.64,
            taxAmount: 33.36,
            totalAmount: 640,
            amountPaid: 0,
            items: [
                { id: 6, description: "Walk-in compressor contactor replacement", quantity: 1, unitPrice: 340, totalPrice: 340, itemCategory: 1 },
                { id: 7, description: "Contactor 40A 2-pole", quantity: 1, unitPrice: 266.64, totalPrice: 266.64, itemCategory: 0 },
            ],
        },
    ];

    return {
        magicProfile: magic || null,
        unsavedChanges: 0,
        companySettings: {
            id: 1,
            tenantId: 99999,
            companyName,
            contactPerson: magic?.contact || "",
            address: magic?.address || "",
            city: magic?.city || "",
            state: magic?.state || "",
            zip: "",
            phone: magic?.phone || "",
            companyEmail: magic?.email || "",
            chaseListEmail: magic?.email || "",
            taxRate: 0.055,
            sumUpPaymentUrl: "",
            noShowLaborFee: 45,
            noShowTruckFee: 40,
            tradePreset: isSmallEngine ? "small_engine" : (magic?.trade || "general"),
            uiMode: "simple",
            brandColor: "#1E3A8A",
            smsEnabled: true,
            autoGoogleReviewOnComplete: true,
            achEnabled: true,
            googleReviewUrl: "",
            googleReviewSmsTemplate: "Hi [CustomerName], thank you for choosing [CompanyName]! Our technician just completed your service ([JobRef]). Could you take 30 seconds to share a quick Google review? [ReviewUrl]",
            customizationJson: JSON.stringify({
                enabledModules: { quotes: true, contracts: false, inventory: false, procurement: false, assets: false, checklists: false, payroll: false, chaseList: true, museAi: true },
                labels: isSmallEngine
                    ? { workOrders: "Mobile Repair Stops", customers: "Equipment Owners", assets: "Engines & Machines", technicians: "Mechanics" }
                    : { workOrders: "Jobs & Dispatch", customers: "Customers", assets: "Equipment", technicians: "Technicians" },
                customFields: isSmallEngine
                    ? [{ key: "engine_serial", label: "Equipment / Engine Serial #", type: "text" }]
                    : [{ key: "equipment_note", label: "Equipment / Unit Note", type: "text" }],
                workflowStages: ["Created", "Assigned", "InProgress", "WaitingForParts", "Completed"],
            }),
            updatedAt: new Date().toISOString(),
        },
        users,
        customers,
        workOrders,
        invoices,
        products: seedProducts(),
        categories: [
            { id: 1, name: "Labor & Service", description: "Standard field service rates" },
            { id: 2, name: "Replacement Parts", description: "Truck & shop stock items" },
        ],
    };
}

export function getGuestSandboxState(): GuestSandboxState {
    try {
        const raw = localStorage.getItem(GUEST_STATE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed.products) && parsed.products.some((p: any) => !p.category || !p.itemCode)) {
                parsed.products = seedProducts();
            }
            return parsed;
        }
    } catch { /* ignore */ }
    let magic: MagicLinkProfile | null = null;
    try {
        const m = localStorage.getItem("fzp_magic_profile");
        if (m) magic = JSON.parse(m);
    } catch { /* ignore */ }
    const fresh = defaultState(magic);
    localStorage.setItem(GUEST_STATE_KEY, JSON.stringify(fresh));
    return fresh;
}

function saveState(state: GuestSandboxState, mutated = false) {
    if (mutated) {
        state.unsavedChanges = (state.unsavedChanges || 0) + 1;
    }
    localStorage.setItem(GUEST_STATE_KEY, JSON.stringify(state));
    if (mutated) {
        window.dispatchEvent(new CustomEvent("fzp-guest-mutated", { detail: { count: state.unsavedChanges } }));
    }
}

export function initGuestSandboxSession(magicOverride?: MagicLinkProfile | null) {
    let magic = magicOverride || null;
    if (!magic) {
        try {
            const stored = localStorage.getItem("fzp_magic_profile");
            if (stored) magic = JSON.parse(stored);
        } catch { /* ignore */ }
    } else {
        localStorage.setItem("fzp_magic_profile", JSON.stringify(magic));
    }

    const existingRaw = localStorage.getItem(GUEST_STATE_KEY);
    if (!existingRaw || magicOverride) {
        const fresh = defaultState(magic);
        localStorage.setItem(GUEST_STATE_KEY, JSON.stringify(fresh));
    }

    setTabGuestMode(true);
    const state = getGuestSandboxState();
    const guestUser = {
        id: "guest-owner",
        email: magic?.email || "guest@instant-trial.local",
        fullName: magic?.contact || `${state.companySettings.companyName} (Live Preview)`,
        roles: ["Admin", "Manager", "Technician"],
        planFeatures: 31,
    };
    setTabSession("guest-instant-sandbox-token", guestUser, { isGuest: true, persistAsLastDefault: false });
    return guestUser;
}

export function clearGuestSandboxSession() {
    setTabGuestMode(false);
    localStorage.removeItem(GUEST_MODE_KEY);
    localStorage.removeItem(GUEST_STATE_KEY);
}

export async function handleGuestApiRequest(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
    const state = getGuestSandboxState();
    const method = (config.method || "get").toLowerCase();
    const rawUrl = (config.url || "").replace(/^https?:\/\/[^/]+\/api/i, "");
    const path = rawUrl.split("?")[0];
    const isForm = typeof FormData !== "undefined" && config.data instanceof FormData;
    const fdObj: Record<string, any> = {};
    if (isForm) (config.data as FormData).forEach((v, k) => { fdObj[k] = v; });
    const body: any = isForm ? fdObj : typeof config.data === "string" ? (() => { try { return JSON.parse(config.data); } catch { return {}; } })() : (config.data || {});

    const ok = (data: any): Promise<AxiosResponse> =>
        Promise.resolve({
            data,
            status: 200,
            statusText: "OK",
            headers: {},
            config,
        });


    const lp0 = path.toLowerCase();
    const idTail = (re: RegExp) => { const m = path.match(re); return m ? m[1] : null; };

    // Subscription plans (shown to trial users)
    if (lp0 === "/subscription/plans") {
        return ok([
            { id: 1, name: "Basic", stripePriceId: "basic", monthlyPrice: 49.99, maxUsers: 5, isActive: true },
            { id: 2, name: "Pro", stripePriceId: "pro", monthlyPrice: 149.99, maxUsers: 25, isActive: true },
            { id: 3, name: "Enterprise", stripePriceId: "enterprise", monthlyPrice: 249.99, maxUsers: 999999, isActive: true },
        ]);
    }
    if (lp0 === "/subscription/status") {
        return ok({ hasSubscription: false, status: "Trial", currentPeriodEnd: null, plan: null });
    }

    // Users & roles
    if (lp0 === "/auth/roles") return ok(["Manager", "Engineer", "Technician", "Customer", "PhotoUpload"]);
    if (lp0 === "/auth/create-user" && method === "post") {
        state.users.push({ id: "user-" + Date.now(), fullName: body.fullName || "New Team Member", email: body.email || "", roles: [body.role || "Technician"], isActive: true });
        saveState(state, true);
        return ok({ message: "Team member invited in live workspace!" });
    }
    {
        const uid = idTail(/\/auth\/users\/([^/]+)$/i);
        if (uid) {
            const found = state.users.find((u: any) => u.id === uid);
            if (method === "put" && found) {
                found.fullName = body.fullName ?? found.fullName;
                found.email = body.email ?? found.email;
                if (body.role) found.roles = [body.role];
                saveState(state, true);
                return ok({ message: "User updated" });
            }
            if (method === "delete") {
                state.users = state.users.filter((u: any) => u.id !== uid);
                saveState(state, true);
                return ok({ message: "User removed" });
            }
        }
    }

    // Customers: activate / deactivate
    {
        const m = path.match(/\/customers\/(\d+)\/(activate|deactivate)/i);
        if (m && method === "patch") {
            const c = state.customers.find((x: any) => x.id === Number(m[1]));
            if (c) { c.isActive = m[2].toLowerCase() === "activate"; saveState(state, true); }
            return ok({ message: m[2].toLowerCase() === "activate" ? "Customer reactivated" : "Customer deactivated" });
        }
    }
    // Work orders for one customer
    {
        const m = path.match(/\/workorders\/by-customer\/(\d+)/i);
        if (m) return ok(state.workOrders.filter((w: any) => Number(w.customerId) === Number(m[1])));
    }

    // Catalog items
    if (lp0.startsWith("/product")) {
        const catFor = (id: any) => state.categories.find((c: any) => c.id === Number(id)) || state.categories[0];
        if (lp0 === "/product/import-excel") return ok({ message: "Import preview complete. Verify your email via Save Workspace to import real files." });
        if (lp0 === "/product/create-manual" && method === "post") {
            const nextId = state.products.reduce((m: number, x: any) => Math.max(m, x.id), 0) + 1;
            const cat = catFor(body.categoryId);
            const created = { id: nextId, name: body.name || "New Item", itemCode: body.itemCode || "", sku: body.itemCode || "", price: Number(body.price) || 0, categoryId: cat?.id, category: cat ? { id: cat.id, name: cat.name } : undefined, description: body.description || "", isTaxable: String(body.isTaxable) === "true" };
            state.products.unshift(created);
            saveState(state, true);
            return ok({ message: "Created", id: nextId });
        }
        const pid = idTail(/\/product\/(\d+)$/i);
        if (pid) {
            const found = state.products.find((x: any) => x.id === Number(pid));
            if (method === "put" && found) {
                const cat = catFor(body.categoryId ?? found.categoryId);
                Object.assign(found, { name: body.name ?? found.name, itemCode: body.itemCode ?? found.itemCode, price: body.price !== undefined ? Number(body.price) : found.price, description: body.description ?? found.description, categoryId: cat?.id, category: cat ? { id: cat.id, name: cat.name } : found.category, isTaxable: body.isTaxable !== undefined ? String(body.isTaxable) === "true" : found.isTaxable });
                saveState(state, true);
                return ok({ message: "Updated" });
            }
            if (method === "delete") {
                state.products = state.products.filter((x: any) => x.id !== Number(pid));
                saveState(state, true);
                return ok({ message: "Deleted" });
            }
            return ok(found || {});
        }
        const q = (new URLSearchParams(rawUrl.split("?")[1] || "").get("searchText") || "").toLowerCase();
        return ok(q ? state.products.filter((x: any) => (x.name + " " + (x.itemCode || "")).toLowerCase().includes(q)) : state.products);
    }

    // Categories
    if (lp0.startsWith("/categories")) {
        if (method === "post") {
            const nextId = state.categories.reduce((m: number, x: any) => Math.max(m, x.id), 0) + 1;
            state.categories.push({ id: nextId, name: body.name || "New Category", description: body.description || "", categoryType: body.categoryType || "Material" });
            saveState(state, true);
            return ok({ message: "Created", id: nextId });
        }
        const cid = idTail(/\/categories\/(\d+)$/i);
        if (cid && method === "put") {
            const f = state.categories.find((x: any) => x.id === Number(cid));
            if (f) { Object.assign(f, { name: body.name ?? f.name, description: body.description ?? f.description, categoryType: body.categoryType ?? f.categoryType }); saveState(state, true); }
            return ok({ message: "Updated" });
        }
        if (cid && method === "delete") {
            state.categories = state.categories.filter((x: any) => x.id !== Number(cid));
            saveState(state, true);
            return ok({ message: "Deleted" });
        }
        return ok(state.categories);
    }

    // Chase list email
    if (lp0 === "/chaselist/email" && method === "post") {
        return ok({ message: "Chase list ready! Verify your email via Save Workspace to have it delivered to your phone." });
    }

    // CSV import (supports quoted fields and standard 9-column FieldZenPro / FSM exports)
    if (lp0 === "/import/preview" && method === "post") {
        const parseCsvRow = (line: string): string[] => {
            const out: string[] = [];
            let cur = "";
            let inQuotes = false;
            for (let i = 0; i < line.length; i++) {
                const ch = line[i];
                if (ch === '"') { inQuotes = !inQuotes; continue; }
                if (ch === "," && !inQuotes) { out.push(cur.trim()); cur = ""; continue; }
                cur += ch;
            }
            out.push(cur.trim());
            return out;
        };
        const cleanCell = (v?: string) => (v || "").replace(/^[\uFEFF\uFFFD?]+\s*/, "").trim();

        const f: any = fdObj.file;
        const text = f && typeof f.text === "function" ? await f.text() : (typeof body?.csvText === "string" ? body.csvText : "");
        const lines = text.split(/\r?\n/).filter((l: string) => l.trim());
        const rows: any[] = [];
        if (lines.length > 1) {
            const head = parseCsvRow(lines[0]).map((h: string) => cleanCell(h).toLowerCase());
            const ix = (re: RegExp) => head.findIndex((h: string) => re.test(h));
            const iName = ix(/customer|name|client/);
            const iStreet = ix(/street|address/);
            const iCity = ix(/^city$/);
            const iState = ix(/^state$/);
            const iPhone = ix(/phone/);
            const iDate = ix(/date|scheduled/);
            const iDesc = ix(/desc|issue|service|work/);

            lines.slice(1, 51).forEach((ln: string, i: number) => {
                const c = parseCsvRow(ln).map(cleanCell);
                const name = c[iName >= 0 ? iName : 0] || "";
                if (!name) return;
                const street = iStreet >= 0 ? c[iStreet] || "" : "";
                const city = iCity >= 0 ? c[iCity] || "" : "";
                const st = iState >= 0 ? c[iState] || "" : "";
                const fullAddress = [street, city, st].filter(Boolean).join(", ");
                const phone = iPhone >= 0 ? c[iPhone] || "" : "";
                const dateStr = iDate >= 0 ? c[iDate] || "" : "";
                const parsedDate = dateStr && !isNaN(Date.parse(dateStr)) ? new Date(dateStr).toISOString() : null;
                const description = iDesc >= 0 ? c[iDesc] || "Imported service call" : (c[7] || "Imported service call");
                const normDigits = phone.replace(/\D/g, "");
                const match = state.customers.find((x: any) =>
                    x.name.toLowerCase() === name.toLowerCase() ||
                    (normDigits.length >= 7 && String(x.phone || "").replace(/\D/g, "") === normDigits)
                );
                rows.push({
                    rowIndex: i + 1,
                    customerName: name,
                    phone,
                    street,
                    city,
                    state: st,
                    fullAddress: fullAddress || street,
                    description,
                    scheduledDate: parsedDate,
                    matchedCustomerId: match ? match.id : null,
                    matchedCustomerName: match ? match.name : null,
                    conflictReason: match ? "Customer already exists" : null,
                    action: match ? "use_existing" : "create_new",
                });
            });
        }
        if (rows.length === 0) {
            rows.push({ rowIndex: 1, customerName: "Cedar Ridge Dental", phone: "(207) 555-0166", street: "12 Pine St", city: "Portland", state: "ME", fullAddress: "12 Pine St, Portland, ME", description: "Ice machine condenser & water valve service", scheduledDate: null, matchedCustomerId: null, matchedCustomerName: null, conflictReason: null, action: "create_new" });
            rows.push({ rowIndex: 2, customerName: state.customers[0]?.name || "Oakridge Medical Plaza", phone: "(207) 555-0148", street: "1402 Congress St", city: "Portland", state: "ME", fullAddress: state.customers[0]?.address || "1402 Congress St, Portland, ME", description: "Quarterly rooftop HVAC preventive maintenance", scheduledDate: null, matchedCustomerId: state.customers[0]?.id ?? 1, matchedCustomerName: state.customers[0]?.name || "Oakridge Medical Plaza", conflictReason: "Customer already exists", action: "use_existing" });
        }
        return ok({ rows, totalRows: rows.length });
    }
    if (lp0 === "/import/confirm" && method === "post") {
        let imported = 0, skipped = 0;
        for (const r of (body.rows || [])) {
            if (r.action === "skip") { skipped++; continue; }
            let custId = r.existingCustomerId;
            if (r.action === "create_new" || !custId) {
                custId = state.customers.reduce((m: number, x: any) => Math.max(m, x.id), 0) + 1;
                state.customers.unshift({ id: custId, name: r.customerName, companyName: r.customerName, email: "", phone: r.phone || "", address: r.fullAddress || "", siteName: "" });
            }
            const cust = state.customers.find((x: any) => x.id === custId) || state.customers[0];
            const nextId = state.workOrders.reduce((m: number, x: any) => Math.max(m, x.id), 1040) + 1;
            state.workOrders.unshift({ id: nextId, description: r.description || "Imported job", status: "Created", scheduledDate: r.scheduledDate || null, sequenceOrder: state.workOrders.length + 1, contractId: 0, customerId: cust.id, customerName: cust.name, customerPhone: cust.phone, customerAddress: cust.address, siteName: "", technicianId: null, result: "Pending", isPriority: false });
            imported++;
        }
        saveState(state, true);
        return ok({ imported, skipped, errors: [] });
    }

    // Subscription / Trial Banner
    if (path.toLowerCase().includes("/subscription/trial-status")) {
        return ok({ isOnTrial: true, hasActivePlan: false, isExpired: false, daysRemaining: 14, trialEndsAt: null });
    }
    if (path.toLowerCase().includes("/subscription/refresh-features")) {
        return ok({ planFeatures: 31, planName: "Instant Sandbox", status: "Active" });
    }

    // Notifications & Global Search
    if (path.toLowerCase().startsWith("/notifications")) {
        return ok([]);
    }
    if (path.toLowerCase().startsWith("/search")) {
        return ok(
            state.workOrders.slice(0, 4).map(w => ({
                id: w.id,
                type: "WorkOrder",
                title: `WO-${String(w.id).padStart(4, "0")} — ${w.customerName}`,
                subtitle: w.description,
                path: "/dashboard",
            }))
        );
    }

    // Company Settings & Customization
    if (path.toLowerCase().startsWith("/companysettings")) {
        if (method === "put") {
            state.companySettings = { ...state.companySettings, ...body, updatedAt: new Date().toISOString() };
            saveState(state, true);
        }
        try {
            const parsed = JSON.parse(state.companySettings.customizationJson || "{}");
            parsed.enabledModules = { ...(parsed.enabledModules || {}), quotes: true };
            state.companySettings.customizationJson = JSON.stringify(parsed);
        } catch { /* ignore */ }
        return ok(state.companySettings);
    }

    // Dashboard Metrics
    if (path.toLowerCase().includes("/dashboard/admin-metrics")) {
        return ok({
            jobsScheduledThisWeek: state.workOrders.filter(w => !!w.scheduledDate).length,
            jobsCompletedThisWeek: state.workOrders.filter(w => w.status === "Completed").length,
            jobsWaitingForParts: state.workOrders.filter(w => w.status === "WaitingForParts").length,
            jobsWaitingForQuote: state.workOrders.filter(w => w.status === "PendingQuote").length,
            unscheduledJobs: state.workOrders.filter(w => !w.scheduledDate).length,
            outstandingInvoicesAmountThisWeek: state.invoices.filter(i => !isPaidStatus(i.status)).reduce((s, i) => s + (i.totalAmount - i.amountPaid), 0),
            outstandingInvoicesCountThisWeek: state.invoices.filter(i => !isPaidStatus(i.status)).length,
            weeklyJobsBreakdown: [
                { name: "Mon", value: 4 }, { name: "Tue", value: 6 }, { name: "Wed", value: 5 }, { name: "Thu", value: 7 }, { name: "Fri", value: 5 }
            ],
        });
    }
    if (path.toLowerCase().includes("/dashboard/technician-metrics")) {
        return ok({
            jobsAssignedToday: state.workOrders.filter(w => w.status !== "Completed").length,
            jobsCompletedToday: state.workOrders.filter(w => w.status === "Completed").length,
            jobsInProgress: state.workOrders.filter(w => w.status === "InProgress").length,
            myJobsBreakdown: [],
        });
    }
    if (path.toLowerCase().includes("/dashboard/metrics")) {
        return ok({
            totalQuotations: 6,
            totalQuotationValue: 14850,
            pendingQuotations: 2,
            revenueOverTime: [
                { name: "Jul", value: 18400 }, { name: "Aug", value: 22100 }, { name: "Sep", value: 24900 }, { name: "Oct", value: 27300 }, { name: "Nov", value: 31200 }, { name: "Dec", value: 34600 }
            ],
            workOrdersByStatus: [
                { name: "Assigned", value: state.workOrders.filter(w => w.status === "Assigned").length },
                { name: "InProgress", value: state.workOrders.filter(w => w.status === "InProgress").length },
                { name: "Completed", value: state.workOrders.filter(w => w.status === "Completed").length + 12 },
            ],
            quotationsByStatus: [{ name: "Approved", value: 4 }, { name: "Pending", value: 2 }],
            topCustomersByRevenue: state.customers.map((c, idx) => ({ name: c.name, value: 4800 - idx * 850 })),
            jobsCompletedOverTime: [{ name: "W1", value: 14 }, { name: "W2", value: 18 }, { name: "W3", value: 19 }, { name: "W4", value: 22 }],
            invoiceStatusBreakdown: [{ name: "Paid", value: 18 }, { name: "Overdue", value: 1 }],
        });
    }

    // Users
    if (path.toLowerCase() === "/auth/users") {
        return ok(state.users);
    }

    // Customers
    if (path.toLowerCase().startsWith("/customers")) {
        if (method === "post") {
            const nextId = state.customers.reduce((m, c) => Math.max(m, c.id), 0) + 1;
            const created = {
                id: nextId,
                name: body.name || body.companyName || "New Customer",
                companyName: body.companyName || body.name || "New Customer",
                email: body.email || "",
                phone: body.phone || "",
                altPhone: body.altPhone || "",
                address: body.address || "",
                siteName: body.siteName || "",
            };
            state.customers.unshift(created);
            saveState(state, true);
            return ok(created);
        }
        const idMatch = path.match(/\/customers\/(\d+)/i);
        if (idMatch) {
            const cid = Number(idMatch[1]);
            const found = state.customers.find(c => c.id === cid) || state.customers[0];
            if (method === "put") {
                Object.assign(found, body);
                saveState(state, true);
            }
            if (method === "delete") {
                state.customers = state.customers.filter(c => c.id !== cid);
                saveState(state, true);
            }
            return ok(found);
        }
        return ok(state.customers);
    }

    // Work Orders
    if (path.toLowerCase().startsWith("/workorders")) {
        if (path.toLowerCase().includes("/my-jobs")) {
            return ok(state.workOrders);
        }
        const completeMatch = path.match(/\/workorders\/(\d+)\/complete/i);
        const subMatch = path.match(/\/workorders\/(\d+)\/(assign|unassign|not-done|waiting-for-parts|initialize|reopen|approve|items|checklist|evidence)(?:\/(\d+))?/i);
        if (subMatch) {
            const wid = Number(subMatch[1]);
            const action = subMatch[2].toLowerCase();
            const wo = state.workOrders.find(w => w.id === wid);
            if (action === "items") {
                wo && (wo.items = wo.items || []);
                if (method === "post" && wo) {
                    const it = { id: Date.now() % 1000000, workOrderId: wid, description: body.description || "Item", quantity: Number(body.quantity) || 1, unitPrice: Number(body.unitPrice) || 0, isTaxable: !!body.isTaxable, total: (Number(body.quantity) || 1) * (Number(body.unitPrice) || 0), createdAt: new Date().toISOString() };
                    wo.items.push(it);
                    saveState(state, true);
                    return ok(it);
                }
                if (method === "delete" && wo && subMatch[3]) {
                    wo.items = wo.items.filter((i: any) => i.id !== Number(subMatch[3]));
                    saveState(state, true);
                    return ok({ message: "Deleted" });
                }
                return ok(wo?.items || []);
            }
            if (action === "checklist" || action === "evidence") return ok(method === "get" ? [] : { message: "Saved" });
            if (wo) {
                if (action === "assign") {
                    const tech = state.users.find(u => u.id === body.technicianId);
                    wo.technicianId = tech?.id || null;
                    wo.technicianName = tech?.fullName;
                    if (tech && (wo.status === "Created" || wo.status === "Unscheduled")) wo.status = "Assigned";
                } else if (action === "unassign") {
                    wo.technicianId = null;
                    wo.technicianName = undefined;
                    if (wo.status === "Assigned") wo.status = "Unscheduled";
                } else if (action === "not-done") {
                    wo.status = "NotDone"; wo.isPriority = true; wo.scheduledDate = null; wo.technicianId = null; wo.technicianName = undefined;
                } else if (action === "waiting-for-parts") {
                    wo.status = "WaitingForParts";
                    if (body.notes) wo.technicianNotes = body.notes;
                } else if (action === "initialize") {
                    wo.status = "InProgress";
                } else if (action === "reopen") {
                    wo.status = "Assigned";
                } else if (action === "approve") {
                    wo.status = body === false ? "Rejected" : "Approved";
                }
                saveState(state, true);
            }
            return ok({ message: "Updated", id: wid });
        }
        if (completeMatch && method === "post") {
            const wid = Number(completeMatch[1]);
            const wo = state.workOrders.find(w => w.id === wid);
            if (wo) {
                wo.status = "Completed";
                wo.completedDate = new Date().toISOString();
                if (body.notes) wo.technicianNotes = body.notes;
                triggerGuestGoogleReview(state, wo);
                saveState(state, true);
            }
            return ok({ message: "Job completed!" });
        }
        const idMatch = path.match(/\/workorders\/(\d+)/i);
        if (idMatch) {
            const wid = Number(idMatch[1]);
            const wo = state.workOrders.find(w => w.id === wid);
            if (method === "get") return ok(wo || state.workOrders[0]);
            if (method === "put" && wo) {
                const prevSt = wo.status;
                if (body.description !== undefined) wo.description = body.description;
                if (body.status !== undefined) wo.status = body.status;
                if (body.clearScheduledDate) wo.scheduledDate = null;
                else if (body.scheduledDate !== undefined) wo.scheduledDate = body.scheduledDate;
                if (body.technicianId !== undefined) {
                    wo.technicianId = body.technicianId;
                    const tech = state.users.find(u => u.id === body.technicianId);
                    wo.technicianName = tech ? tech.fullName : undefined;
                }
                if (body.technicianNotes !== undefined) wo.technicianNotes = body.technicianNotes;
                if (body.sequenceOrder !== undefined) wo.sequenceOrder = body.sequenceOrder;
                if (prevSt !== "Completed" && wo.status === "Completed") {
                    triggerGuestGoogleReview(state, wo);
                }
                saveState(state, true);
                return ok(wo);
            }
            if (method === "delete") {
                state.workOrders = state.workOrders.filter(w => w.id !== wid);
                saveState(state, true);
                return ok({ message: "Deleted" });
            }
            return ok(wo || {});
        }
        if (method === "post") {
            const nextId = state.workOrders.reduce((m, w) => Math.max(m, w.id), 1040) + 1;
            const cust = state.customers.find(c => c.id === Number(body.customerId)) || state.customers[0];
            const tech = state.users.find(u => u.id === body.technicianId);
            const created = {
                id: nextId,
                description: body.description || "New Service Call",
                status: tech ? "Assigned" : "Created",
                scheduledDate: body.scheduledDate || new Date().toISOString().slice(0, 10) + "T09:00:00",
                sequenceOrder: state.workOrders.length + 1,
                contractId: 0,
                customerId: cust?.id || 1,
                customerName: cust?.name || "Walk-In Client",
                customerPhone: cust?.phone || "",
                customerAddress: cust?.address || "",
                siteName: cust?.siteName || "",
                technicianId: tech?.id || null,
                technicianName: tech?.fullName,
                technicianNotes: body.technicianNotes || "",
                result: "Pending",
                isPriority: false,
            };
            state.workOrders.unshift(created);
            saveState(state, true);
            return ok(created);
        }
        return ok(state.workOrders);
    }

    // Invoices & Chase List
    if (path.toLowerCase().startsWith("/invoice")) {
        const lp = path.toLowerCase();
        const companyName = state.companySettings?.companyName || "FieldZenPro Workspace";

        if (lp.includes("preview")) {
            const wid = Number(path.split("/").pop()) || state.workOrders[0]?.id;
            const wo = state.workOrders.find(w => w.id === wid) || state.workOrders[0];
            return ok({ workOrderId: wo?.id, customerId: wo?.customerId || 1, laborCost: 245 });
        }
        // Weekly invoices ZIP (real downloadable file)
        if (lp.includes("export-weekly-completed")) {
            const weekStart = new Date(); weekStart.setHours(0, 0, 0, 0); weekStart.setDate(weekStart.getDate() - weekStart.getDay());
            let list = state.invoices.filter(i => new Date(i.issueDate) >= weekStart && i.status !== 3);
            if (list.length === 0) list = state.invoices.slice(0, 5);
            const files = list.map(i => ({ name: `Invoice_${i.invoiceNumber}.pdf`, data: buildGuestInvoicePdfBytes(i, companyName) }));
            return ok(new Blob([buildUncompressedZipBytes(files) as BlobPart], { type: "application/zip" }));
        }
        // Weekly accounting report (QuickBooks CSV data)
        if (lp.includes("weekly-report")) {
            if (method === "post") return ok({ message: "Weekly report sent successfully" });
            const q = new URLSearchParams(rawUrl.split("?")[1] || "");
            const start = q.get("start") ? new Date(String(q.get("start")) + "T00:00:00") : new Date(Date.now() - 6 * 86400000);
            const end = q.get("end") ? new Date(String(q.get("end")) + "T23:59:59") : new Date();
            const mats: any[] = [];
            const labs: any[] = [];
            let paidCount = 0;
            for (const inv of state.invoices) {
                if (inv.status === 3) continue;
                const d = new Date(inv.issueDate);
                if (d < start || d > end) continue;
                paidCount++;
                for (const it of inv.items || []) {
                    const line = { invoiceNumber: inv.invoiceNumber, customerName: inv.customerName, description: it.description, quantity: it.quantity, unitPrice: it.unitPrice, lineTotal: it.totalPrice, invoiceDate: inv.issueDate };
                    (it.itemCategory === 0 ? mats : labs).push(line);
                }
            }
            const mT = mats.reduce((s, r) => s + r.lineTotal, 0);
            const lT = labs.reduce((s, r) => s + r.lineTotal, 0);
            return ok({ dateFrom: start.toISOString(), dateTo: end.toISOString(), materialsSalesTotal: mT, laborServicesSalesTotal: lT, grandTotal: mT + lT, paidInvoiceCount: paidCount, materialsBreakdown: mats, laborServicesBreakdown: labs });
        }
        // Single invoice PDF
        const pdfMatch = path.match(/\/invoice\/(\d+)\/pdf/i);
        if (pdfMatch) {
            const inv = state.invoices.find(i => i.id === Number(pdfMatch[1])) || state.invoices[0];
            return ok(new Blob([buildGuestInvoicePdfBytes(inv, companyName) as BlobPart], { type: "application/pdf" }));
        }
        // Status / mark-paid / send
        const actMatch = path.match(/\/invoice\/(\d+)\/(status|mark-paid|send)/i);
        if (actMatch) {
            const inv = state.invoices.find(i => i.id === Number(actMatch[1]));
            if (inv) {
                if (actMatch[2].toLowerCase() === "status") {
                    inv.status = Number(body);
                    if (inv.status === 2) inv.amountPaid = inv.totalAmount;
                } else if (actMatch[2].toLowerCase() === "mark-paid") {
                    inv.status = 2; inv.amountPaid = inv.totalAmount; inv.paymentReference = body.paymentReference || ""; inv.paymentMethod = body.paymentMethod || "ACH";
                }
                saveState(state, true);
            }
            return ok({ message: "OK" });
        }
        if (lp.includes("generate-from-job") || lp.includes("/from-quote")) {
            const wid = Number(path.split("/").pop());
            const wo = state.workOrders.find(w => w.id === wid) || state.workOrders[0];
            const nextId = state.invoices.reduce((m, i) => Math.max(m, i.id), 500) + 1;
            const created = {
                id: nextId, invoiceNumber: `INV-2026-${1040 + nextId - 500}`, customerId: wo?.customerId || 1, customerName: wo?.customerName || "Service Client",
                workOrderId: wo?.id, issueDate: new Date().toISOString(), dueDate: new Date(Date.now() + 14 * 86400000).toISOString(),
                status: 1, subTotal: 245, taxAmount: 13.48, totalAmount: 258.48, amountPaid: 0,
                items: [{ id: nextId * 10, description: wo?.description || "Service labor", quantity: 1, unitPrice: 245, totalPrice: 245, itemCategory: 1 }],
            };
            if (wo) wo.status = "Completed";
            state.invoices.unshift(created);
            saveState(state, true);
            return ok({ message: "Invoice Generated Successfully", invoiceId: nextId });
        }
        if (lp.includes("no-show-receipt")) {
            return ok({ receiptType: "NoShow", invoiceId: 0, invoiceNumber: "NS-DEMO", totalAmount: 85, lineItems: [] });
        }
        if (method === "post") {
            const nextId = state.invoices.reduce((m, i) => Math.max(m, i.id), 500) + 1;
            const cust = state.customers.find(c => c.id === Number(body.customerId)) || state.customers[0];
            const items = Array.isArray(body.items) ? body.items.map((it: any, idx: number) => ({
                id: nextId * 10 + idx, description: it.description || "Service", quantity: Number(it.quantity) || 1, unitPrice: Number(it.unitPrice) || 0,
                totalPrice: (Number(it.quantity) || 1) * (Number(it.unitPrice) || 0), itemCategory: it.itemCategory ?? 1,
            })) : [{ id: nextId * 10, description: "Service call", quantity: 1, unitPrice: 285, totalPrice: 285, itemCategory: 1 }];
            const sub = items.reduce((s: number, it: any) => s + it.totalPrice, 0);
            const created = {
                id: nextId,
                invoiceNumber: `INV-2026-${1040 + nextId - 500}`,
                customerId: cust?.id || 1,
                customerName: cust?.name || "Service Client",
                workOrderId: body.workOrderId || null,
                issueDate: new Date().toISOString(),
                dueDate: new Date(Date.now() + 14 * 86400000).toISOString(),
                status: Number(body.status ?? 1),
                subTotal: sub,
                taxAmount: Number(body.taxAmount) || 0,
                totalAmount: Number(body.totalAmount) || sub,
                amountPaid: 0,
                items,
            };
            if (body.workOrderId) {
                const wo = state.workOrders.find(w => w.id === Number(body.workOrderId));
                if (wo) wo.status = "Completed";
            }
            state.invoices.unshift(created);
            saveState(state, true);
            return ok({ message: "Custom Invoice Generated Successfully", invoiceId: nextId, invoiceNumber: created.invoiceNumber });
        }
        const byId = path.match(/\/invoice\/(\d+)$/i);
        if (byId) return ok(state.invoices.find(i => i.id === Number(byId[1])) || state.invoices[0]);
        return ok(state.invoices);
    }
    if (path.toLowerCase().startsWith("/chaselist")) {
        return ok(
            state.invoices
                .filter(i => !isPaidStatus(i.status))
                .map(i => ({
                    invoiceId: i.id,
                    invoiceNumber: i.invoiceNumber,
                    customerId: i.customerId,
                    customerName: i.customerName,
                    customerPhone: "(207) 555-0192",
                    customerAddress: "88 Commercial Wharf",
                    totalAmount: i.totalAmount,
                    amountPaid: i.amountPaid,
                    balanceDue: i.totalAmount - i.amountPaid,
                    dueDate: i.dueDate,
                    daysOverdue: 3,
                    status: i.status,
                }))
        );
    }

    // Products & Categories
    if (path.toLowerCase().startsWith("/product")) return ok(state.products);
    if (path.toLowerCase().startsWith("/categories")) return ok(state.categories);

    // Muse AI Copilot in Guest Sandbox Mode!
    if (path.toLowerCase().startsWith("/muse")) {
        if (path.toLowerCase().endsWith("/routing-candidates")) {
            return ok(
                state.workOrders
                    .filter(w => !["Completed", "Approved", "Cancelled"].includes(w.status))
                    .map(w => ({
                        id: w.id,
                        woNumber: String(w.id).padStart(4, "0"),
                        customerName: w.customerName || "Service Client",
                        address: w.customerAddress || "1402 Congress St, Portland, ME",
                        phone: w.customerPhone || "(207) 555-0148",
                        description: w.description || "",
                        daysSinceCreated: 2,
                        hasPartsReady: w.status !== "WaitingForParts",
                        status: w.status,
                        scheduledDate: w.scheduledDate || null,
                    }))
            );
        }
        if (path.toLowerCase().endsWith("/identify-outliers")) {
            const jobsIn: any[] = Array.isArray(body) ? body : (Array.isArray(body?.jobs) ? body.jobs : []);
            const out = jobsIn.find(j => /westbrook|larrabee/i.test(`${j.customerName} ${j.address}`));
            return ok({
                outlierIds: out ? [out.id] : [],
                reasoning: out
                    ? `${out.customerName} is about 6 miles west of your downtown Portland cluster. Slotting it on its own day saves roughly 28 minutes of windshield time.`
                    : "All of your stops are clustered tightly around downtown Portland. No route outliers found.",
            });
        }
        if (path.toLowerCase().endsWith("/status")) {
            return ok({ configured: true, llmConnected: false, engine: "FieldZenPro Instant Action Copilot" });
        }
        if (path.toLowerCase().endsWith("/context")) {
            return ok({ context: `${state.workOrders.length} open work orders in instant sandbox.` });
        }
        if (path.toLowerCase().endsWith("/execute-action")) {
            const act = body;
            if (act.actionType === "batch_dispatch") {
                state.workOrders.forEach(w => {
                    if ((act.workOrderIds || []).includes(w.id) || !w.technicianId) {
                        w.technicianId = "tech-mike";
                        w.technicianName = "Mike Reynolds";
                        w.status = "Assigned";
                        w.scheduledDate = (act.targetDate || new Date().toISOString().slice(0, 10)) + "T09:00:00";
                    }
                });
                saveState(state, true);
                return ok({ success: true, message: "Dispatched jobs to Mike Reynolds!" });
            }
            if (act.actionType === "create_wo") {
                const nextId = state.workOrders.reduce((m, w) => Math.max(m, w.id), 1040) + 1;
                state.workOrders.unshift({
                    id: nextId,
                    description: act.description || "Service Call",
                    status: "Assigned",
                    scheduledDate: new Date().toISOString().slice(0, 10) + "T10:00:00",
                    sequenceOrder: 1,
                    contractId: 0,
                    customerId: 1,
                    customerName: act.customerName || "New Service Client",
                    customerPhone: "(207) 555-0155",
                    customerAddress: "Portland, ME",
                    siteName: "",
                    technicianId: "tech-mike",
                    technicianName: "Mike Reynolds",
                    result: "Pending",
                });
                saveState(state, true);
                return ok({ success: true, message: `Created & dispatched WO-${nextId}!` });
            }
            return ok({ success: true, message: "Action executed in live sandbox!" });
        }
        // /muse/chat or /muse/command
        const msg = String(body.message || "").trim();
        const lower = msg.toLowerCase();
        if (lower.includes("assign") || lower.includes("dispatch") || lower.includes("priority") || lower.includes("parts")) {
            const targetIds = state.workOrders.filter(w => !w.technicianId || w.status === "WaitingForParts" || w.isPriority).map(w => w.id);
            const proposed = [{
                actionId: "guest-act-1",
                actionType: "batch_dispatch",
                summary: `Dispatch ${Math.max(1, targetIds.length)} priority/parts-ready job(s) to Mike Reynolds for today`,
                workOrderIds: targetIds.length ? targetIds : [state.workOrders[0]?.id],
                technicianId: "tech-mike",
                technicianName: "Mike Reynolds",
                targetDate: new Date().toISOString().slice(0, 10),
            }];
            const reply = `I prepared your dispatch plan for **${Math.max(1, targetIds.length)} work order(s)**. Click **Confirm & Run** below to update your schedule instantly.`;
            return ok({ response: reply, reply, proposedActions: proposed, success: true });
        }
        if (lower.includes("create") || lower.includes("add") || lower.includes("new")) {
            const proposed = [{
                actionId: "guest-act-create",
                actionType: "create_wo",
                summary: `Create & dispatch job: "${msg}"`,
                customerName: state.customers[0]?.name || "Service Client",
                description: msg,
            }];
            return ok({ response: "Ready to create this job in 1 click:", reply: "Ready to create this job in 1 click:", proposedActions: proposed, success: true });
        }
        const unpaid = state.invoices.filter(i => !isPaidStatus(i.status));
        const snap = `**Live Sandbox Summary (${state.companySettings.companyName}):**\n• **${state.workOrders.length}** active jobs on your board\n• **${unpaid.length}** overdue invoice ($${unpaid.reduce((s, i) => s + i.totalAmount, 0)})\n\nTry a command like *"Assign priority jobs to Mike"* or *"Create job for Harbor View walk-in cooler"*.`;
        return ok({ response: snap, reply: snap, proposedActions: [], success: true });
    }

    // ── Two-Way QuickBooks, 2-Way SMS, Google Reviews, Good/Better/Best Quotes & Native ACH Sandbox ──
    ensureGuestExtras(state);

    if (path.toLowerCase().startsWith("/quickbooks")) {
        const lp = path.toLowerCase();
        const qb = state.quickbooks;
        const buildQbStatus = () => ({
            isConnected: qb.isConnected,
            realmId: qb.realmId,
            companyName: qb.companyName || `${state.companySettings.companyName || "FieldZenPro"} — QuickBooks Online`,
            environment: qb.environment || "mirror",
            twoWayEnabled: qb.twoWayEnabled ?? true,
            autoSyncOnChange: qb.autoSyncOnChange ?? true,
            hasOAuthAppConfigured: false,
            connectedAt: qb.connectedAt,
            lastOutboundSyncAt: qb.lastOutboundSyncAt,
            lastInboundSyncAt: qb.lastInboundSyncAt,
            lastSyncStatus: qb.lastSyncStatus || "Ready",
            lastSyncSummary: qb.lastSyncSummary || "",
            mappedCustomersCount: state.customers.length,
            mappedInvoicesCount: state.invoices.length,
            mappedPaymentsCount: state.invoices.filter(i => isPaidStatus(i.status)).length,
            recentMappings: qb.mappings || [],
            recentLogs: qb.logs || [],
        });

        if (lp.endsWith("/status")) return ok(buildQbStatus());
        if (lp.endsWith("/oauth-url")) return ok({ url: null, mode: "mirror", message: "Instant 2-Way QuickBooks Sandbox ready." });
        if (lp.endsWith("/connect")) {
            qb.isConnected = true;
            qb.realmId = body.realmId || "91303599998821";
            qb.companyName = body.companyName || `${state.companySettings.companyName || "FieldZenPro"} — QuickBooks Online`;
            qb.connectedAt = new Date().toISOString();
            qb.lastOutboundSyncAt = new Date().toISOString();
            qb.lastInboundSyncAt = new Date().toISOString();
            const log = {
                id: Date.now(),
                direction: "TwoWay",
                triggerSource: "Manual",
                customersPushed: state.customers.length,
                customersPulled: 0,
                invoicesPushed: state.invoices.length,
                invoicesPulled: 0,
                paymentsPushed: state.invoices.filter(i => isPaidStatus(i.status)).length,
                paymentsPulled: 0,
                status: "Success",
                summary: `2-Way Sync Complete — Pushed ${state.customers.length} customer(s), ${state.invoices.length} invoice(s), and ${state.invoices.filter(i => isPaidStatus(i.status)).length} payment(s) to QuickBooks Online.`,
                createdAt: new Date().toISOString(),
            };
            qb.logs.unshift(log);
            qb.lastSyncStatus = "Success";
            qb.lastSyncSummary = log.summary;
            saveState(state, true);
            return ok(buildQbStatus());
        }
        if (lp.endsWith("/settings")) {
            if (body.twoWayEnabled !== undefined) qb.twoWayEnabled = body.twoWayEnabled;
            if (body.autoSyncOnChange !== undefined) qb.autoSyncOnChange = body.autoSyncOnChange;
            saveState(state, true);
            return ok(buildQbStatus());
        }
        if (lp.endsWith("/disconnect")) {
            qb.isConnected = false;
            saveState(state, true);
            return ok(buildQbStatus());
        }
        if (lp.endsWith("/sync")) {
            qb.isConnected = true;
            qb.lastOutboundSyncAt = new Date().toISOString();
            qb.lastInboundSyncAt = new Date().toISOString();
            const log = {
                id: Date.now(),
                direction: body.direction || "TwoWay",
                triggerSource: "Manual",
                customersPushed: state.customers.length,
                customersPulled: 0,
                invoicesPushed: state.invoices.length,
                invoicesPulled: 0,
                paymentsPushed: state.invoices.filter(i => isPaidStatus(i.status)).length,
                paymentsPulled: 0,
                status: "Success",
                summary: `2-Way Sync Complete — Synced ${state.customers.length} customer(s) & ${state.invoices.length} invoice(s) with QuickBooks Online.`,
                createdAt: new Date().toISOString(),
            };
            qb.logs.unshift(log);
            qb.lastSyncSummary = log.summary;
            saveState(state, true);
            return ok({ log, status: buildQbStatus() });
        }
        if (lp.endsWith("/simulate-remote-event")) {
            qb.isConnected = true;
            qb.lastInboundSyncAt = new Date().toISOString();
            let log: any;
            if (body.eventType === "customer") {
                const nextId = state.customers.reduce((m, c) => Math.max(m, c.id), 0) + 1;
                const name = body.customerName || `QBO Commercial Account #${nextId}`;
                state.customers.unshift({
                    id: nextId,
                    name,
                    companyName: name,
                    email: `ap${nextId}@qbo-client.example`,
                    phone: "(207) 555-0188",
                    address: "250 Commercial St, Portland, ME",
                    siteName: "Main Office",
                });
                log = {
                    id: Date.now(),
                    direction: "Inbound",
                    triggerSource: "Webhook",
                    customersPushed: 0,
                    customersPulled: 1,
                    invoicesPushed: 0,
                    invoicesPulled: 0,
                    paymentsPushed: 0,
                    paymentsPulled: 0,
                    status: "Success",
                    summary: `Inbound QuickBooks Sync: Pulled new customer '${name}' from QuickBooks Online into FieldZenPro.`,
                    createdAt: new Date().toISOString(),
                };
            } else {
                const target = state.invoices.find(i => !isPaidStatus(i.status)) || state.invoices[0];
                const ref = `QBO-PMT-${Math.floor(100000 + Math.random() * 900000)}`;
                if (target) {
                    target.status = 2;
                    target.amountPaid = target.totalAmount;
                    target.paymentMethod = "QuickBooks Sync";
                    target.paymentReference = ref;
                }
                log = {
                    id: Date.now(),
                    direction: "Inbound",
                    triggerSource: "Webhook",
                    customersPushed: 0,
                    customersPulled: 0,
                    invoicesPushed: 0,
                    invoicesPulled: 0,
                    paymentsPushed: 0,
                    paymentsPulled: 1,
                    status: "Success",
                    summary: `Inbound QuickBooks Payment Sync: Invoice ${target?.invoiceNumber || ""} marked PAID automatically from QuickBooks (${ref}).`,
                    createdAt: new Date().toISOString(),
                };
            }
            qb.logs.unshift(log);
            qb.lastSyncSummary = log.summary;
            saveState(state, true);
            return ok({ log, status: buildQbStatus() });
        }
    }

    if (path.toLowerCase().startsWith("/sms")) {
        const lp = path.toLowerCase();
        const msgs = state.smsMessages!;
        if (lp.endsWith("/threads")) {
            const threads = state.customers.map(c => {
                const cMsgs = msgs.filter(m => m.customerId === c.id);
                const last = cMsgs[cMsgs.length - 1];
                return {
                    threadKey: `cust:${c.id}`,
                    customerId: c.id,
                    customerName: c.name,
                    phone: c.phone || "(207) 555-0148",
                    lastMessageBody: last ? last.body : "Tap to start 2-way SMS conversation",
                    lastDirection: last ? last.direction : "Outbound",
                    lastMessageAt: last ? last.createdAt : null,
                    unreadCount: cMsgs.filter(m => m.direction === "Inbound" && !m.isRead).length,
                    totalMessages: cMsgs.length,
                };
            });
            return ok(threads);
        }
        if (lp.includes("/messages")) {
            const q = new URLSearchParams(rawUrl.split("?")[1] || "");
            const cid = Number(q.get("customerId") || 0);
            const filtered = cid ? msgs.filter(m => m.customerId === cid) : msgs;
            filtered.forEach(m => { m.isRead = true; });
            saveState(state, false);
            return ok(filtered);
        }
        if (lp.endsWith("/send") && method === "post") {
            const cust = state.customers.find(c => c.id === Number(body.customerId)) || state.customers[0];
            const created = {
                id: Date.now(),
                customerId: body.customerId ?? cust?.id,
                customerName: cust?.name || body.toNumber || "Customer",
                workOrderId: body.workOrderId || null,
                direction: "Outbound",
                fromNumber: "+1 (800) 555-0199",
                toNumber: body.toNumber || cust?.phone || "(207) 555-0148",
                body: body.body || "",
                provider: "Simulated",
                providerMessageSid: `SIM-${Date.now()}`,
                status: "Delivered",
                isRead: true,
                category: body.category || "Chat",
                createdAt: new Date().toISOString(),
            };
            msgs.push(created);
            saveState(state, true);
            return ok(created);
        }
        if (lp.endsWith("/simulate-inbound") && method === "post") {
            const cust = state.customers.find(c => c.id === Number(body.customerId)) || state.customers[0];
            const created = {
                id: Date.now(),
                customerId: body.customerId ?? cust?.id,
                customerName: cust?.name || "Customer",
                direction: "Inbound",
                fromNumber: body.fromNumber || cust?.phone || "(207) 555-0148",
                toNumber: "+1 (800) 555-0199",
                body: body.body || "Sounds great, the side gate is unlocked. Thank you!",
                provider: "Simulated",
                providerMessageSid: `INB-${Date.now()}`,
                status: "Received",
                isRead: false,
                category: "Chat",
                createdAt: new Date().toISOString(),
            };
            msgs.push(created);
            saveState(state, true);
            return ok(created);
        }
    }

    if (path.toLowerCase().startsWith("/reviews")) {
        const jobMatch = path.match(/\/reviews\/job\/(\d+)/i);
        if (jobMatch) {
            const wid = Number(jobMatch[1]);
            const found = state.reviewRequests!.find(r => r.workOrderId === wid) || null;
            return ok({ sent: Boolean(found), request: found });
        }
        const sendMatch = path.match(/\/reviews\/send\/(\d+)/i);
        if (sendMatch && method === "post") {
            const wid = Number(sendMatch[1]);
            const wo = state.workOrders.find(w => w.id === wid) || state.workOrders[0];
            const req = triggerGuestGoogleReview(state, wo, true);
            saveState(state, true);
            return ok(req);
        }
        return ok(state.reviewRequests!);
    }

    if (path.toLowerCase().startsWith("/quotation")) {
        const quotes = state.quotations!;
        const pubAccept = path.match(/\/quotation\/public\/([^/]+)\/accept/i);
        if (pubAccept && method === "post") {
            const tok = pubAccept[1];
            const q = quotes.find(x => x.publicToken === tok) || quotes[0];
            if (q) {
                if (q.isTiered && body.tierKey) {
                    q.selectedTier = body.tierKey;
                    const t = (q.tiers || []).find((x: any) => x.key === body.tierKey);
                    if (t) {
                        q.subTotal = t.subTotal;
                        q.gstAmount = t.taxAmount;
                        q.grandTotal = t.total;
                        q.items = t.items.map((it: any, idx: number) => ({ id: idx + 1, productId: 0, description: it.description, quantity: it.quantity, unitPrice: it.unitPrice, lineTotal: it.unitPrice * it.quantity }));
                    }
                }
                q.status = "Approved";
                q.acceptedByName = body.customerName || q.customerName;
                q.approvedAt = new Date().toISOString();
                saveState(state, true);
            }
            return ok({ message: "Estimate approved!", estimate: q });
        }
        const pubGet = path.match(/\/quotation\/public\/([^/]+)$/i);
        if (pubGet) {
            const tok = pubGet[1];
            const q = quotes.find(x => x.publicToken === tok) || quotes[0];
            return ok({
                company: {
                    name: state.companySettings.companyName || "FieldZenPro Service Team",
                    phone: state.companySettings.phone || "(207) 555-0100",
                    email: state.companySettings.companyEmail || "",
                    brandColor: state.companySettings.brandColor || "#1E3A8A",
                },
                estimate: q,
            });
        }
        const actMatch = path.match(/\/quotation\/(\d+)\/(approve|submit|reject|send-sms|send-email|select-tier|convert-to-workorder|pdf)/i);
        if (actMatch) {
            const qid = Number(actMatch[1]);
            const act = actMatch[2].toLowerCase();
            const q = quotes.find(x => x.id === qid) || quotes[0];
            if (act === "pdf") {
                return ok(new Blob([buildGuestInvoicePdfBytes({ invoiceNumber: q.quoteNumber, customerName: q.customerName, issueDate: q.createdAt, dueDate: q.validUntil, subTotal: q.subTotal, taxAmount: q.gstAmount, totalAmount: q.grandTotal, items: (q.items || []).map((i: any) => ({ ...i, totalPrice: i.lineTotal })) }, state.companySettings.companyName) as BlobPart], { type: "application/pdf" }));
            }
            if (act === "approve") { q.status = "Approved"; saveState(state, true); return ok("Approved"); }
            if (act === "submit") { q.status = "PendingApproval"; saveState(state, true); return ok("Submitted"); }
            if (act === "send-sms" || act === "send-email") {
                q.status = q.status === "Draft" ? "SentToCustomer" : q.status;
                const url = `${window.location.origin}/estimate/${q.publicToken}`;
                state.smsMessages!.push({
                    id: Date.now(),
                    customerId: q.customerId,
                    customerName: q.customerName,
                    direction: "Outbound",
                    fromNumber: "+1 (800) 555-0199",
                    toNumber: body?.phoneNumber || q.customerPhone || "(207) 555-0148",
                    body: `Hi ${q.customerName}, compare your Good / Better / Best options for ${q.quoteNumber} & approve online: ${url}`,
                    provider: "Simulated",
                    providerMessageSid: `SIM-${Date.now()}`,
                    status: "Delivered",
                    isRead: true,
                    category: "Quote",
                    createdAt: new Date().toISOString(),
                });
                saveState(state, true);
                return ok({ message: "Estimate link texted to customer!", approvalUrl: url });
            }
            if (act === "select-tier" && body.tierKey) {
                q.selectedTier = body.tierKey;
                saveState(state, true);
                return ok(q);
            }
            if (act === "convert-to-workorder") {
                const nextWoId = state.workOrders.reduce((m, w) => Math.max(m, w.id), 1040) + 1;
                state.workOrders.unshift({
                    id: nextWoId,
                    description: `Estimate #${q.quoteNumber} (${q.selectedTier || "Approved"}) — ${q.customerName}`,
                    status: "Created",
                    scheduledDate: new Date().toISOString().slice(0, 10) + "T09:00:00",
                    sequenceOrder: 1,
                    contractId: 0,
                    customerId: q.customerId,
                    customerName: q.customerName,
                    customerPhone: q.customerPhone || "(207) 555-0148",
                    customerAddress: "1402 Congress St, Portland, ME",
                    siteName: "Main Building",
                    technicianId: null,
                    result: "Pending",
                    isPriority: false,
                });
                q.status = "Converted";
                saveState(state, true);
                return ok({ message: "Converted to Job!", workOrderId: nextWoId });
            }
        }
        const byId = path.match(/\/quotation\/(\d+)$/i);
        if (byId) {
            const qid = Number(byId[1]);
            const idx = quotes.findIndex(x => x.id === qid);
            if (method === "delete" && idx >= 0) {
                quotes.splice(idx, 1);
                saveState(state, true);
                return ok({});
            }
            if (method === "put" && idx >= 0) {
                const cust = state.customers.find(c => c.id === Number(body.customerId)) || state.customers[0];
                const items = (body.items || []).map((it: any, j: number) => ({
                    id: j + 1, productId: 0, description: it.description, quantity: it.quantity || 1, unitPrice: it.unitPrice || 0, lineTotal: (it.quantity || 1) * (it.unitPrice || 0),
                }));
                const sub = items.reduce((s: number, i: any) => s + i.lineTotal, 0);
                const tax = Math.round(sub * ((body.gstPercentage || 0) / 100) * 100) / 100;
                quotes[idx] = { ...quotes[idx], ...body, customerName: cust?.name || quotes[idx].customerName, items, subTotal: sub, gstAmount: tax, grandTotal: sub + tax };
                saveState(state, true);
                return ok(quotes[idx]);
            }
            return ok(quotes[idx] || quotes[0]);
        }
        if (method === "post") {
            const nextId = quotes.reduce((m, x) => Math.max(m, x.id), 100) + 1;
            const cust = state.customers.find(c => c.id === Number(body.customerId)) || state.customers[0];
            const items = (body.items || []).map((it: any, j: number) => ({
                id: j + 1, productId: 0, description: it.description, quantity: Number(it.quantity) || 1, unitPrice: Number(it.unitPrice) || 0, lineTotal: (Number(it.quantity) || 1) * (Number(it.unitPrice) || 0),
            }));
            const sub = items.reduce((s: number, i: any) => s + i.lineTotal, 0);
            const tax = Math.round(sub * ((Number(body.gstPercentage) || 0) / 100) * 100) / 100;
            const created = {
                id: nextId,
                quoteNumber: `EST-2026-${nextId}`,
                validUntil: new Date(Date.now() + 30 * 86400000).toISOString(),
                status: body.sendImmediately ? "SentToCustomer" : "Draft",
                createdAt: new Date().toISOString(),
                customerId: cust?.id || 1,
                customerName: cust?.name || "Customer",
                customerPhone: cust?.phone || "(207) 555-0148",
                customerEmail: cust?.email || "",
                currency: "USD",
                subTotal: sub,
                gstPercentage: Number(body.gstPercentage) || 0,
                gstAmount: tax,
                incomeTaxPercentage: 0,
                incomeTaxAmount: 0,
                adjustment: 0,
                grandTotal: sub + tax,
                notes: body.notes || "",
                isTiered: Boolean(body.isTiered),
                tiers: body.tiers || [],
                selectedTier: body.selectedTier || "Better",
                publicToken: `guest-est-${nextId}`,
                items,
            };
            quotes.unshift(created);
            saveState(state, true);
            return ok(created);
        }
        return ok(quotes);
    }

    if (path.toLowerCase().startsWith("/payment")) {
        const pubCheckout = path.match(/\/payment\/public\/([^/]+)\/checkout/i);
        if (pubCheckout && method === "post") {
            const tok = pubCheckout[1];
            const inv = state.invoices.find(i => i.publicPayToken === tok) || state.invoices.find(i => !isPaidStatus(i.status)) || state.invoices[0];
            const m = (body.method || "ach").toLowerCase() === "ach" ? "ACH" : "CreditCard";
            const ref = `${m}-${Date.now().toString().slice(-6)}`;
            if (inv) {
                inv.status = 2;
                inv.amountPaid = inv.totalAmount;
                inv.paymentMethod = m;
                inv.paymentReference = ref;
                saveState(state, true);
            }
            return ok({ paid: true, invoiceNumber: inv?.invoiceNumber, amountPaid: inv?.totalAmount, paymentMethod: m, paymentReference: ref, message: `${m} payment processed (${ref})!` });
        }
        const pubGet = path.match(/\/payment\/public\/([^/]+)$/i);
        if (pubGet) {
            const tok = pubGet[1];
            const inv = state.invoices.find(i => i.publicPayToken === tok) || state.invoices[0];
            return ok({
                company: {
                    name: state.companySettings.companyName || "FieldZenPro Service Team",
                    phone: state.companySettings.phone || "(207) 555-0100",
                    email: state.companySettings.companyEmail || "",
                    brandColor: "#1E3A8A",
                    achEnabled: state.companySettings.achEnabled ?? true,
                    stripeHostedAvailable: false,
                },
                invoice: {
                    ...inv,
                    balanceDue: Math.max(0, inv.totalAmount - (inv.amountPaid || 0)),
                    statusString: inv.status === 2 ? "Paid" : "Issued",
                },
            });
        }
        if (path.toLowerCase().endsWith("/send-link-sms")) {
            const inv = state.invoices.find(i => i.id === Number(body.invoiceId)) || state.invoices[0];
            const payUrl = `${window.location.origin}/pay/${inv.publicPayToken}`;
            state.smsMessages!.push({
                id: Date.now(),
                customerId: inv.customerId,
                customerName: inv.customerName,
                direction: "Outbound",
                fromNumber: "+1 (800) 555-0199",
                toNumber: body.phoneNumber || "(207) 555-0148",
                body: `Hi ${inv.customerName}, pay invoice ${inv.invoiceNumber} ($${inv.totalAmount.toFixed(2)}) via ACH Bank Transfer or Card: ${payUrl}`,
                provider: "Simulated",
                providerMessageSid: `SIM-${Date.now()}`,
                status: "Delivered",
                isRead: true,
                category: "Invoice",
                createdAt: new Date().toISOString(),
            });
            saveState(state, true);
            return ok({ message: "Card & ACH payment link texted!", payUrl });
        }
        if (path.toLowerCase().endsWith("/initiate")) {
            const inv = state.invoices.find(i => i.id === Number(body.invoiceId)) || state.invoices[0];
            return ok({ checkoutUrl: `/pay/${inv.publicPayToken}?method=${body.paymentMethodPreference || "ach"}` });
        }
    }

    // Fallback empty list/object for any secondary endpoint in guest mode
    return ok(method === "get" ? [] : { success: true });
}

function ensureGuestExtras(state: GuestSandboxState) {
    state.invoices.forEach((inv: any) => {
        if (!inv.publicPayToken) inv.publicPayToken = `guest-pay-${inv.id}`;
    });
    if (!state.smsMessages) {
        state.smsMessages = [
            {
                id: 9001,
                customerId: 2,
                customerName: "Harbor View Cold Storage",
                workOrderId: 1042,
                direction: "Outbound",
                fromNumber: "+1 (800) 555-0199",
                toNumber: "(207) 555-0192",
                body: "Hi Harbor View! Mike Reynolds is on the way with the replacement contactor and will arrive in 15 minutes.",
                provider: "Simulated",
                providerMessageSid: "SIM-9001",
                status: "Delivered",
                isRead: true,
                category: "Dispatch",
                createdAt: new Date(Date.now() - 1800000).toISOString(),
            },
            {
                id: 9002,
                customerId: 2,
                customerName: "Harbor View Cold Storage",
                workOrderId: 1042,
                direction: "Inbound",
                fromNumber: "(207) 555-0192",
                toNumber: "+1 (800) 555-0199",
                body: "Awesome, Dock B loading door is open for Mike. Thanks!",
                provider: "Simulated",
                providerMessageSid: "INB-9002",
                status: "Received",
                isRead: true,
                category: "Chat",
                createdAt: new Date(Date.now() - 1500000).toISOString(),
            },
        ];
    }
    if (!state.reviewRequests) {
        state.reviewRequests = [];
    }
    if (!state.quotations) {
        state.quotations = [
            {
                id: 101,
                quoteNumber: "EST-2026-101",
                validUntil: new Date(Date.now() + 21 * 86400000).toISOString(),
                status: "SentToCustomer",
                createdAt: new Date(Date.now() - 86400000).toISOString(),
                customerId: 1,
                customerName: "Oakridge Medical Plaza",
                customerPhone: "(207) 555-0148",
                customerEmail: "facilities@oakridge.example",
                currency: "USD",
                subTotal: 525,
                gstPercentage: 5.5,
                gstAmount: 28.88,
                incomeTaxPercentage: 0,
                incomeTaxAmount: 0,
                adjustment: 0,
                grandTotal: 553.88,
                notes: "All options include flat-rate labor and same-day dispatch.",
                isTiered: true,
                selectedTier: "Better",
                publicToken: "guest-est-101",
                tiers: [
                    {
                        key: "Good",
                        label: "Good — Essential Repair",
                        subtitle: "Standard run capacitor replacement & 90-day warranty.",
                        isRecommended: false,
                        items: [{ description: "Diagnostic & run capacitor replacement", quantity: 1, unitPrice: 285 }],
                        subTotal: 285,
                        taxAmount: 15.68,
                        total: 300.68,
                    },
                    {
                        key: "Better",
                        label: "Better — Repair + Full Rooftop Tune-Up",
                        subtitle: "Heavy-duty OEM capacitor, contactor & coil tune-up with 1-year warranty.",
                        isRecommended: true,
                        items: [
                            { description: "OEM dual run capacitor + contactor", quantity: 1, unitPrice: 380 },
                            { description: "Condenser coil wash & amp-draw calibration", quantity: 1, unitPrice: 145 },
                        ],
                        subTotal: 525,
                        taxAmount: 28.88,
                        total: 553.88,
                    },
                    {
                        key: "Best",
                        label: "Best — Full Upgrade & Hard-Start Protection",
                        subtitle: "OEM electrical rebuild, compressor hard-start saver & 3-year coverage.",
                        isRecommended: false,
                        items: [
                            { description: "Complete RTU electrical rebuild + hard-start kit", quantity: 1, unitPrice: 690 },
                            { description: "Surge protector & 3-year priority warranty", quantity: 1, unitPrice: 200 },
                        ],
                        subTotal: 890,
                        taxAmount: 48.95,
                        total: 938.95,
                    },
                ],
                items: [
                    { id: 1, productId: 0, description: "OEM dual run capacitor + contactor", quantity: 1, unitPrice: 380, lineTotal: 380 },
                    { id: 2, productId: 0, description: "Condenser coil wash & amp-draw calibration", quantity: 1, unitPrice: 145, lineTotal: 145 },
                ],
            },
        ];
    }
    if (!state.quickbooks) {
        state.quickbooks = {
            isConnected: false,
            realmId: "91303599998821",
            companyName: `${state.companySettings?.companyName || "FieldZenPro"} — QuickBooks Online`,
            environment: "mirror",
            twoWayEnabled: true,
            autoSyncOnChange: true,
            connectedAt: null,
            lastOutboundSyncAt: null,
            lastInboundSyncAt: null,
            lastSyncStatus: "",
            lastSyncSummary: "",
            mappings: [],
            logs: [],
        };
    }
}

function triggerGuestGoogleReview(state: GuestSandboxState, wo: any, force = false) {
    ensureGuestExtras(state);
    if (!wo) return null;
    if (!force && state.companySettings?.autoGoogleReviewOnComplete === false) return null;
    const existing = state.reviewRequests!.find(r => r.workOrderId === wo.id);
    if (existing && !force) return existing;

    const co = state.companySettings?.companyName || "FieldZenPro Service Team";
    const url = state.companySettings?.googleReviewUrl || `https://search.google.com/local/writereview?company=${encodeURIComponent(co)}`;
    const tpl = state.companySettings?.googleReviewSmsTemplate ||
        "Hi [CustomerName], thank you for choosing [CompanyName]! Our technician just completed your service ([JobRef]). Could you take 30 seconds to share a quick Google review? [ReviewUrl]";
    const msgBody = tpl
        .replace(/\[CustomerName\]|\{CustomerName\}/gi, wo.customerName || "there")
        .replace(/\[CompanyName\]|\{CompanyName\}/gi, co)
        .replace(/\[JobRef\]|\{JobRef\}/gi, `WO-${String(wo.id).padStart(4, "0")}`)
        .replace(/\[ReviewUrl\]|\{ReviewUrl\}/gi, url);

    const req = {
        id: Date.now(),
        workOrderId: wo.id,
        customerId: wo.customerId || 1,
        customerName: wo.customerName || "Customer",
        customerPhone: wo.customerPhone || "(207) 555-0148",
        customerEmail: "",
        channel: "SMS",
        reviewUrl: url,
        messageBody: msgBody,
        status: "Sent",
        sentAt: new Date().toISOString(),
    };
    state.reviewRequests!.unshift(req);
    state.smsMessages!.push({
        id: Date.now() + 1,
        customerId: req.customerId,
        customerName: req.customerName,
        workOrderId: wo.id,
        direction: "Outbound",
        fromNumber: "+1 (800) 555-0199",
        toNumber: req.customerPhone,
        body: msgBody,
        provider: "Simulated",
        providerMessageSid: `REV-${Date.now()}`,
        status: "Delivered",
        isRead: true,
        category: "GoogleReview",
        createdAt: new Date().toISOString(),
    });
    return req;
}
