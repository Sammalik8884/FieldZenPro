import type { InternalAxiosRequestConfig, AxiosResponse } from "axios";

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
    unsavedChanges: number;
    magicProfile: MagicLinkProfile | null;
}

const GUEST_MODE_KEY = "fzp_guest_mode";
const GUEST_STATE_KEY = "fzp_guest_sandbox_v1";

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

export function isGuestSandboxActive(): boolean {
    return localStorage.getItem(GUEST_MODE_KEY) === "true";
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

    const workOrders = handoffJobs && Array.isArray(handoffJobs) && handoffJobs.length > 0
        ? handoffJobs.map((hj: any, i: number) => ({
            id: hj.id || (1041 + i),
            description: hj.desc || hj.description || "Field service inspection & repair",
            status: hj.status === "Priority" ? "Created" : (hj.status || "Assigned"),
            scheduledDate: hj.status === "Priority" ? null : todayStr,
            sequenceOrder: i + 1,
            contractId: 0,
            customerId: (i % customers.length) + 1,
            customerName: hj.cust || customers[i % customers.length].name,
            customerPhone: hj.phone || customers[i % customers.length].phone,
            customerAddress: hj.addr || customers[i % customers.length].address,
            siteName: "",
            technicianId: hj.tech && hj.tech !== "Unassigned" ? "tech-mike" : null,
            technicianName: hj.tech && hj.tech !== "Unassigned" ? hj.tech : undefined,
            technicianNotes: hj.custom || "",
            result: "Pending",
            isPriority: hj.status === "Priority",
        }))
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
                description: "Quarterly preventive maintenance & safety checklist inspection",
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

    const invoices = [
        {
            id: 501,
            invoiceNumber: "INV-2026-1040",
            customerId: 4,
            customerName: customers[3].name,
            issueDate: new Date().toISOString(),
            dueDate: tomorrowStr,
            status: "Paid",
            totalAmount: 485,
            amountPaid: 485,
        },
        {
            id: 502,
            invoiceNumber: "INV-2026-1038",
            customerId: 2,
            customerName: customers[1].name,
            issueDate: new Date(Date.now() - 16 * 86400000).toISOString(),
            dueDate: new Date(Date.now() - 2 * 86400000).toISOString(),
            status: "Overdue",
            totalAmount: 640,
            amountPaid: 0,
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
            customizationJson: JSON.stringify({
                enabledModules: { quotes: true, contracts: true, inventory: true, procurement: false, assets: true, checklists: true, payroll: false, chaseList: true, museAi: true },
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
        products: [
            { id: 1, name: "Standard Diagnostic & Service Call", sku: "SVC-100", price: 125, stockQuantity: 999, categoryName: "Labor" },
            { id: 2, name: "Dual Run Capacitor 45/5 MFD", sku: "PRT-204", price: 68, stockQuantity: 14, categoryName: "Parts" },
            { id: 3, name: "Mobile Workshop Preventive Tune-Up Kit", sku: "PRT-310", price: 95, stockQuantity: 22, categoryName: "Parts" },
        ],
        categories: [
            { id: 1, name: "Labor & Service", description: "Standard field service rates" },
            { id: 2, name: "Replacement Parts", description: "Truck & shop stock items" },
        ],
    };
}

export function getGuestSandboxState(): GuestSandboxState {
    try {
        const raw = localStorage.getItem(GUEST_STATE_KEY);
        if (raw) return JSON.parse(raw);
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

    localStorage.setItem(GUEST_MODE_KEY, "true");
    const state = getGuestSandboxState();
    const guestUser = {
        id: "guest-owner",
        email: magic?.email || "guest@instant-trial.local",
        fullName: magic?.contact || `${state.companySettings.companyName} (Live Preview)`,
        roles: ["Admin", "Manager", "Technician"],
        planFeatures: 31,
    };
    localStorage.setItem("token", "guest-instant-sandbox-token");
    localStorage.setItem("user", JSON.stringify(guestUser));
    return guestUser;
}

export function clearGuestSandboxSession() {
    localStorage.removeItem(GUEST_MODE_KEY);
    localStorage.removeItem(GUEST_STATE_KEY);
}

export function handleGuestApiRequest(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
    const state = getGuestSandboxState();
    const method = (config.method || "get").toLowerCase();
    const rawUrl = (config.url || "").replace(/^https?:\/\/[^/]+\/api/i, "");
    const path = rawUrl.split("?")[0];
    const body = typeof config.data === "string" ? (() => { try { return JSON.parse(config.data); } catch { return {}; } })() : (config.data || {});

    const ok = (data: any): Promise<AxiosResponse> =>
        Promise.resolve({
            data,
            status: 200,
            statusText: "OK",
            headers: {},
            config,
        });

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
            outstandingInvoicesAmountThisWeek: state.invoices.filter(i => i.status !== "Paid").reduce((s, i) => s + (i.totalAmount - i.amountPaid), 0),
            outstandingInvoicesCountThisWeek: state.invoices.filter(i => i.status !== "Paid").length,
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
        if (completeMatch && method === "post") {
            const wid = Number(completeMatch[1]);
            const wo = state.workOrders.find(w => w.id === wid);
            if (wo) {
                wo.status = "Completed";
                wo.completedDate = new Date().toISOString();
                if (body.notes) wo.technicianNotes = body.notes;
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
        if (path.toLowerCase().includes("preview")) {
            const wid = Number(path.split("/").pop()) || state.workOrders[0]?.id;
            const wo = state.workOrders.find(w => w.id === wid) || state.workOrders[0];
            return ok({ workOrderId: wo?.id, customerId: wo?.customerId || 1, laborCost: 245 });
        }
        if (method === "post") {
            const nextId = state.invoices.length + 505;
            const cust = state.customers.find(c => c.id === Number(body.customerId)) || state.customers[0];
            const created = {
                id: nextId,
                invoiceNumber: `INV-2026-${1040 + nextId}`,
                customerId: cust?.id || 1,
                customerName: cust?.name || "Service Client",
                issueDate: new Date().toISOString(),
                dueDate: new Date(Date.now() + 14 * 86400000).toISOString(),
                status: "Issued",
                totalAmount: Number(body.totalAmount) || 285,
                amountPaid: 0,
            };
            state.invoices.unshift(created);
            saveState(state, true);
            return ok(created);
        }
        return ok(state.invoices);
    }
    if (path.toLowerCase().startsWith("/chaselist")) {
        return ok(
            state.invoices
                .filter(i => i.status !== "Paid")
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
        const unpaid = state.invoices.filter(i => i.status !== "Paid");
        const snap = `**Live Sandbox Summary (${state.companySettings.companyName}):**\n• **${state.workOrders.length}** active jobs on your board\n• **${unpaid.length}** overdue invoice ($${unpaid.reduce((s, i) => s + i.totalAmount, 0)})\n\nTry a command like *"Assign priority jobs to Mike"* or *"Create job for Harbor View walk-in cooler"*.`;
        return ok({ response: snap, reply: snap, proposedActions: [], success: true });
    }

    // Fallback empty list/object for any secondary endpoint in guest mode
    return ok(method === "get" ? [] : { success: true });
}
