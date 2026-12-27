import type { QuoteTierDto } from "../services/quotationService";

export type TradePresetKey =
    | "hvac"
    | "refrigeration"
    | "plumbing"
    | "electrical"
    | "small_engine"
    | "garage_door"
    | "appliance"
    | "pest_control"
    | "locksmith"
    | "fire_protection"
    | "roofing"
    | "irrigation"
    | "chimney"
    | "handyman";

export interface TradeCatalogSeedItem {
    id: number;
    name: string;
    itemCode: string;
    price: number;
    description: string;
    kind: "Service" | "Product";
    isTaxable: boolean;
}

export interface TradeJobSeed {
    customerBaseName: string;
    street: string;
    siteName: string;
    description: string;
    equipmentNote: string;
    status: "Created" | "Assigned" | "InProgress" | "WaitingForParts";
    isPriority?: boolean;
    amount: number;
}

export interface TradePresetDefinition {
    key: TradePresetKey;
    displayName: string;
    labels: {
        workOrders: string;
        customers: string;
        assets: string;
        technicians: string;
    };
    customField: {
        key: string;
        label: string;
    };
    jobs: [TradeJobSeed, TradeJobSeed, TradeJobSeed, TradeJobSeed];
    catalog: TradeCatalogSeedItem[];
    defaultTiers: () => QuoteTierDto[];
    quoteTitle: string;
    smsOutboundSample: string;
    smsInboundSample: string;
}

/**
 * Resolves any raw trade code, Google Maps category, or company name into one of 14 authentic FSM presets.
 * Checks specific trades before broader keywords so e.g. "Overhead Garage Door" -> garage_door,
 * "Commercial Walk-In Refrigeration" -> refrigeration, "Rooter & Plumbing" -> plumbing, etc.
 */
export function resolveTradePresetKey(tradeRaw?: string | null, companyName?: string | null): TradePresetKey {
    const exact = String(tradeRaw || "").trim().toLowerCase();
    const validExact: TradePresetKey[] = [
        "hvac",
        "refrigeration",
        "plumbing",
        "electrical",
        "small_engine",
        "garage_door",
        "appliance",
        "pest_control",
        "locksmith",
        "fire_protection",
        "roofing",
        "irrigation",
        "chimney",
        "handyman",
    ];
    if ((validExact as string[]).includes(exact)) {
        return exact as TradePresetKey;
    }

    const matchFromText = (txt: string): TradePresetKey | null => {
        const s = txt.toLowerCase();
        if (!s) return null;
        if (/garage\s*door|overhead\s*door|door\s*opener|torsion\s*spring|roll[\s-]*up\s*door|gate\s*operator/.test(s)) {
            return "garage_door";
        }
        if (/small\s*engine|lawn\s*mower|zero[\s-]*turn|snow\s*blower|outdoor\s*power|liftgate|mobile\s*equipment|tractor\s*repair|chainsaw/.test(s)) {
            return "small_engine";
        }
        if (/appliance|washer|dryer\s*repair|dishwasher|oven\s*repair|stove\s*repair|sub[\s-]*zero/.test(s)) {
            return "appliance";
        }
        if (/pest|termite|exterminat|bug|mosquito|rodent|wildlife\s*control/.test(s)) {
            return "pest_control";
        }
        if (/locksmith|lock\s*&\s*key|deadbolt|rekey|safe\s*&\s*lock|access\s*control|security\s*camera|cctv|alarm\s*system/.test(s)) {
            return "locksmith";
        }
        if (/fire\s*protection|fire\s*alarm|fire\s*sprinkler|fire\s*extinguisher|hood\s*suppression|life\s*safety/.test(s)) {
            return "fire_protection";
        }
        if (/chimney|fireplace|hearth|dryer\s*vent|air\s*duct\s*clean|duct\s*cleaning/.test(s)) {
            return "chimney";
        }
        if (/irrigation|lawn\s*sprinkler|sprinkler\s*system|well\s*pump|pool\s*service|pool\s*repair|spa\s*repair/.test(s)) {
            return "irrigation";
        }
        if (/roofing|roofer|roof\s*repair|gutter|siding|exterior/.test(s)) {
            return "roofing";
        }
        if (/refrigeration|walk[\s-]*in\s*cooler|walk[\s-]*in\s*freezer|ice\s*machine|cold\s*storage/.test(s)) {
            return "refrigeration";
        }
        if (/plumb|rooter|septic|sewer|drain|water\s*heater|backflow|pipe|leak\s*detection/.test(s)) {
            return "plumbing";
        }
        if (/electric|panel\s*upgrade|rewire|breaker|generator|lighting|ev\s*charger|solar/.test(s)) {
            return "electrical";
        }
        if (/hvac|air\s*conditioning|heating|furnace|heat\s*pump|cooling|mechanical|a\/c|\bac\s*repair|boiler|climate/.test(s)) {
            return "hvac";
        }
        if (/handyman|facility\s*maintenance|property\s*maintenance|carpentry|door\s*&\s*window|remodel|maintenance/.test(s)) {
            return "handyman";
        }
        return null;
    };

    return matchFromText(`${tradeRaw || ""} ${companyName || ""}`) || "hvac";
}

function makeTiers(
    good: { label: string; subtitle: string; items: { description: string; quantity: number; unitPrice: number }[] },
    better: { label: string; subtitle: string; items: { description: string; quantity: number; unitPrice: number }[] },
    best: { label: string; subtitle: string; items: { description: string; quantity: number; unitPrice: number }[] }
): QuoteTierDto[] {
    const build = (
        key: "Good" | "Better" | "Best",
        src: { label: string; subtitle: string; items: { description: string; quantity: number; unitPrice: number }[] },
        isRecommended: boolean
    ): QuoteTierDto => {
        const subTotal = src.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
        return {
            key,
            label: src.label,
            subtitle: src.subtitle,
            isRecommended,
            items: src.items.map((i) => ({ ...i })),
            subTotal,
            taxAmount: 0,
            total: subTotal,
        };
    };
    return [build("Good", good, false), build("Better", better, true), build("Best", best, false)];
}

export const TRADE_PRESETS: Record<TradePresetKey, TradePresetDefinition> = {
    hvac: {
        key: "hvac",
        displayName: "HVAC & Mechanical Service",
        labels: { workOrders: "Jobs & Dispatch", customers: "Customers", assets: "HVAC Units", technicians: "Technicians" },
        customField: { key: "hvac_unit", label: "HVAC Make / Tonnage / Serial #" },
        quoteTitle: "Condenser Electrical & Airflow Restoration Options",
        smsOutboundSample: "Hi! Mike from our HVAC crew is 15 minutes away with the OEM capacitor and contactor for your unit.",
        smsInboundSample: "Awesome, the side mechanical gate is unlocked. Thank you!",
        jobs: [
            {
                customerBaseName: "Oakridge Medical Plaza",
                street: "1402 Main St",
                siteName: "Roof Zone B",
                description: "Rooftop RTU #2 high-pressure trip — inspect condenser fan motor & dual run capacitor",
                equipmentNote: "Carrier 7.5-Ton RTU | Model 48TCED08",
                status: "Created",
                isPriority: true,
                amount: 340,
            },
            {
                customerBaseName: "Maple Grove Dental",
                street: "310 Oak Ave",
                siteName: "Suite 200",
                description: "Split-system heat pump blowing warm air — test contactor, charge & TXV subcooling",
                equipmentNote: "Trane XR16 4-Ton | R-410A",
                status: "Assigned",
                amount: 425,
            },
            {
                customerBaseName: "Riverside Family Bistro",
                street: "415 Market St",
                siteName: "Dining Room HVAC",
                description: "Seasonal preventive tune-up: coil chemical wash, belt tension & drain pan treatment",
                equipmentNote: "Lennox Landmark 5-Ton",
                status: "InProgress",
                amount: 265,
            },
            {
                customerBaseName: "Summit Ridge Residence",
                street: "88 Pinecrest Dr",
                siteName: "Attic Air Handler",
                description: "ECM blower motor module replacement (OEM module arrived on truck)",
                equipmentNote: "Rheem 3.5-Ton Variable Speed",
                status: "WaitingForParts",
                amount: 685,
            },
        ],
        catalog: [
            { id: 101, name: "HVAC Diagnostic & Safety Inspection", itemCode: "SVC-HVAC-01", price: 115, description: "Full electrical, static pressure & refrigerant diagnostic", kind: "Service", isTaxable: false },
            { id: 102, name: "21-Point Seasonal AC / Heat Pump Tune-Up", itemCode: "SVC-HVAC-02", price: 165, description: "Condenser coil wash, amp-draw check & condensate flush", kind: "Service", isTaxable: false },
            { id: 103, name: "Refrigerant Leak Search & Evacuation Labor", itemCode: "SVC-HVAC-03", price: 245, description: "Electronic + nitrogen pressure test & vacuum decay", kind: "Service", isTaxable: false },
            { id: 104, name: "Blower / Condenser Fan Motor Installation Labor", itemCode: "SVC-HVAC-04", price: 220, description: "Flat-rate motor swap, blade balance & run-test", kind: "Service", isTaxable: false },
            { id: 201, name: "OEM Dual Run Capacitor 45/5 MFD 440V", itemCode: "PRT-HVAC-10", price: 78, description: "USA heavy-duty oval dual run capacitor", kind: "Product", isTaxable: true },
            { id: 202, name: "2-Pole 40A Sealed Condenser Contactor", itemCode: "PRT-HVAC-11", price: 84, description: "24V coil heavy-duty silver-lug contactor", kind: "Product", isTaxable: true },
            { id: 203, name: "Compressor Hard-Start & Surge Saver Kit", itemCode: "PRT-HVAC-12", price: 195, description: "5-2-1 potential relay start kit + outdoor surge arrestor", kind: "Product", isTaxable: true },
            { id: 204, name: "1/3 HP Rescue Condenser Fan Motor", itemCode: "PRT-HVAC-13", price: 265, description: "208-230V 1075 RPM reversible ball-bearing motor", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — Essential Capacitor Repair",
                    subtitle: "Gets cooling running safely today with standard 90-day workmanship warranty.",
                    items: [
                        { description: "HVAC diagnostic & electrical safety test", quantity: 1, unitPrice: 115 },
                        { description: "OEM dual run capacitor 45/5 MFD & installation", quantity: 1, unitPrice: 175 },
                    ],
                },
                {
                    label: "Better — Capacitor + Contactor & Coil Tune-Up",
                    subtitle: "Most popular: replaces pitted contactor, washes condenser coil & includes 1-year warranty.",
                    items: [
                        { description: "OEM dual run capacitor + 40A sealed contactor", quantity: 1, unitPrice: 365 },
                        { description: "Chemical condenser coil wash & subcooling calibration", quantity: 1, unitPrice: 165 },
                    ],
                },
                {
                    label: "Best — Full Electrical Rebuild & Surge Protection",
                    subtitle: "Maximum compressor life: hard-start kit, surge arrestor & 3-year parts + labor coverage.",
                    items: [
                        { description: "Complete electrical rebuild (capacitor, contactor & wiring)", quantity: 1, unitPrice: 445 },
                        { description: "Compressor hard-start saver & whole-unit surge protector", quantity: 1, unitPrice: 285 },
                        { description: "3-Year Priority Seasonal Warranty Coverage", quantity: 1, unitPrice: 160 },
                    ],
                }
            ),
    },

    refrigeration: {
        key: "refrigeration",
        displayName: "Commercial Refrigeration",
        labels: { workOrders: "Service Calls", customers: "Commercial Accounts", assets: "Coolers & Ice Machines", technicians: "Refrigeration Techs" },
        customField: { key: "refrig_asset", label: "Box Temp / Refrigerant / Serial #" },
        quoteTitle: "Walk-In Cooler Controls & Defrost Reliability Options",
        smsOutboundSample: "Hi! Mike is en route to your kitchen dock with the Copeland contactor and defrost sensor.",
        smsInboundSample: "Thanks! Loading dock door B is unlocked — ask for the kitchen manager.",
        jobs: [
            {
                customerBaseName: "Harbor View Cold Storage",
                street: "88 Commercial Pkwy",
                siteName: "Walk-In Freezer #1",
                description: "Emergency high-temp alarm (24°F) — iced evaporator coil, inspect defrost heater & timer",
                equipmentNote: "Copeland Scroll | R-448A | Box #1",
                status: "Created",
                isPriority: true,
                amount: 495,
            },
            {
                customerBaseName: "Downtown Steakhouse & Grill",
                street: "214 Central Ave",
                siteName: "Main Kitchen",
                description: "Hoshizaki ice machine harvest cycle fault — descale water circuit & replace float switch",
                equipmentNote: "Hoshizaki KM-901MAJ | 900 lb/day",
                status: "Assigned",
                amount: 385,
            },
            {
                customerBaseName: "FreshMart Neighborhood Grocer",
                street: "620 Commerce Blvd",
                siteName: "Dairy Reach-In Line",
                description: "Quarterly refrigeration PM: clean condensers, verify superheat & inspect magnetic door gaskets",
                equipmentNote: "True T-49F + Hussmann Display Case",
                status: "InProgress",
                amount: 320,
            },
            {
                customerBaseName: "Artisan Bakery & Commissary",
                street: "415 Baker St",
                siteName: "Prep Cooler",
                description: "Replace torn 36x78 magnetic door gasket & evaporator fan blade (parts arrived)",
                equipmentNote: "Kolpak Walk-In Cooler | R-290",
                status: "WaitingForParts",
                amount: 440,
            },
        ],
        catalog: [
            { id: 101, name: "Commercial Refrigeration Emergency Diagnostic", itemCode: "SVC-REF-01", price: 145, description: "Superheat/subcooling, defrost circuit & compressor check", kind: "Service", isTaxable: false },
            { id: 102, name: "Ice Machine Sanitize & Nickel-Safe Descale Service", itemCode: "SVC-REF-02", price: 245, description: "Full evaporator descale, bin sanitize & harvest calibration", kind: "Service", isTaxable: false },
            { id: 103, name: "Walk-In Cooler / Freezer Quarterly PM", itemCode: "SVC-REF-03", price: 215, description: "Condenser brush/wash, drain line heater & gasket check", kind: "Service", isTaxable: false },
            { id: 201, name: "Digital Electronic Defrost Control Timer", itemCode: "PRT-REF-10", price: 235, description: "Universal 120/240V demand defrost controller", kind: "Product", isTaxable: true },
            { id: 202, name: "Custom Walk-In Magnetic Door Gasket", itemCode: "PRT-REF-11", price: 185, description: "NSF 4-sided welded magnetic perimeter seal", kind: "Product", isTaxable: true },
            { id: 203, name: "EC Variable-Speed Evaporator Fan Motor", itemCode: "PRT-REF-12", price: 165, description: "High-efficiency sealed cold-room fan motor", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — Defrost Sensor & De-Ice Recovery",
                    subtitle: "Clears evaporator ice buildup and restores box temperature today.",
                    items: [
                        { description: "Emergency refrigeration diagnostic & coil de-icing", quantity: 1, unitPrice: 195 },
                        { description: "Defrost termination thermostat replacement", quantity: 1, unitPrice: 190 },
                    ],
                },
                {
                    label: "Better — Digital Defrost Upgrade & Condenser Clean",
                    subtitle: "Most popular: prevents repeat overnight freeze-ups + full condenser wash.",
                    items: [
                        { description: "Digital defrost timer + termination sensor installation", quantity: 1, unitPrice: 465 },
                        { description: "High-pressure condenser degrease & superheat check", quantity: 1, unitPrice: 185 },
                    ],
                },
                {
                    label: "Best — Complete Cold-Room Efficiency Overhaul",
                    subtitle: "Digital controls, new magnetic door seal & 1-year priority product-loss protection.",
                    items: [
                        { description: "Digital defrost control, contactor & EC evap fan motor", quantity: 1, unitPrice: 740 },
                        { description: "NSF walk-in magnetic door gasket & sweep replacement", quantity: 1, unitPrice: 280 },
                    ],
                }
            ),
    },

    plumbing: {
        key: "plumbing",
        displayName: "Plumbing, Drain & Water Heater Service",
        labels: { workOrders: "Service Calls", customers: "Customers", assets: "Plumbing Fixtures", technicians: "Plumbers" },
        customField: { key: "plumbing_fixture", label: "Fixture / Water Heater / Cleanout Note" },
        quoteTitle: "Water Heater & Pressure Protection Options",
        smsOutboundSample: "Hi! Master Plumber Mike is 15 minutes away with the 50-gallon water heater parts and hydro-jetter.",
        smsInboundSample: "Great, driveway is clear and basement access door is unlocked!",
        jobs: [
            {
                customerBaseName: "Westwood Medical Clinic",
                street: "1402 Main St",
                siteName: " ground-floor Restrooms",
                description: "Main sewer line backup — hydro-jet 4-inch cleanout & run HD sewer camera inspection",
                equipmentNote: "4\" Cast-to-PVC Cleanout | Rear Alley",
                status: "Created",
                isPriority: true,
                amount: 465,
            },
            {
                customerBaseName: "henderson Family Residence",
                street: "318 Maple Ave",
                siteName: "Utility Basement",
                description: "50-gallon gas water heater pilot/thermocouple failure & T&P relief valve weeping",
                equipmentNote: "Bradford White 50-Gal Nat Gas | 78 PSI street pressure",
                status: "Assigned",
                amount: 345,
            },
            {
                customerBaseName: "Cornerstone Cafe & Bakery",
                street: "415 Market St",
                siteName: "Prep Kitchen",
                description: " grease trap line jetting + annual RPZ backflow preventer certification test",
                equipmentNote: "Watts 1\" 009M2QT RPZ Backflow",
                status: "InProgress",
                amount: 295,
            },
            {
                customerBaseName: "Creekside Townhomes HOA",
                street: "90 Cedar Ridge Ln",
                siteName: "Meter Vault #3",
                description: "Replace failed 1-inch brass Pressure Reducing Valve (PRV) & thermal expansion tank",
                equipmentNote: "Zurn Wilkins NR3XL 1\" PRV",
                status: "WaitingForParts",
                amount: 540,
            },
        ],
        catalog: [
            { id: 101, name: "Plumbing Diagnostic & Water Pressure Test", itemCode: "SVC-PLB-01", price: 95, description: "On-site leak/fixture diagnostic & static PSI test", kind: "Service", isTaxable: false },
            { id: 102, name: "Main Sewer Line Cabling & Camera Locate", itemCode: "SVC-PLB-02", price: 325, description: "Clear up to 100 ft via cleanout + HD color camera scan", kind: "Service", isTaxable: false },
            { id: 103, name: "High-Pressure Hydro-Jetting Service", itemCode: "SVC-PLB-03", price: 485, description: "4,000 PSI grease, scale & root scouring with camera proof", kind: "Service", isTaxable: false },
            { id: 104, name: "Water Heater Flush, Anode & Safety Tune-Up", itemCode: "SVC-PLB-04", price: 185, description: "Sediment flush, burner clean, T&P check & gas leak test", kind: "Service", isTaxable: false },
            { id: 201, name: "3/4\" Lead-Free Brass Pressure Reducing Valve (PRV)", itemCode: "PRT-PLB-10", price: 165, description: "Zurn Wilkins double-union brass PRV (25–75 PSI)", kind: "Product", isTaxable: true },
            { id: 202, name: "2.1-Gallon Potable Thermal Expansion Tank", itemCode: "PRT-PLB-11", price: 115, description: "Amtrol Therm-X-Trol stainless-connection expansion tank", kind: "Product", isTaxable: true },
            { id: 203, name: "1/2 HP Cast-Iron Sump / Ejector Pump", itemCode: "PRT-PLB-12", price: 295, description: "Zoeller M53 heavy-duty submersible pump with vertical float", kind: "Product", isTaxable: true },
            { id: 204, name: "Quarter-Turn Brass Quarter Ball Shutoff & Supply Kit", itemCode: "PRT-PLB-13", price: 58, description: "Lead-free brass ball valve + braided stainless supply line", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — Essential Leak & Valve Repair",
                    subtitle: "Stops active leak and restores hot water today with 90-day warranty.",
                    items: [
                        { description: "Plumbing diagnostic & static water pressure test", quantity: 1, unitPrice: 95 },
                        { description: "T&P relief valve + gas thermocouple replacement & labor", quantity: 1, unitPrice: 225 },
                    ],
                },
                {
                    label: "Better — Repair + Expansion Tank & Tank Flush",
                    subtitle: "Most popular: relieves excess house pressure, flushes sediment & adds 1-year warranty.",
                    items: [
                        { description: "Valve & burner assembly repair + full tank sediment flush", quantity: 1, unitPrice: 340 },
                        { description: "Potable thermal expansion tank + quarter-turn brass shutoff", quantity: 1, unitPrice: 245 },
                    ],
                },
                {
                    label: "Best — Whole-Home Pressure Protection Package",
                    subtitle: "New brass PRV regulator, thermal expansion tank, full rebuild & 3-year coverage.",
                    items: [
                        { description: "Lead-free brass Pressure Reducing Valve (PRV) installed", quantity: 1, unitPrice: 445 },
                        { description: "Water heater rebuild, expansion tank & braided stainless lines", quantity: 1, unitPrice: 475 },
                    ],
                }
            ),
    },

    electrical: {
        key: "electrical",
        displayName: "Electrical & Generator Service",
        labels: { workOrders: "Electrical Jobs", customers: "Customers", assets: "Panels & Generators", technicians: "Electricians" },
        customField: { key: "panel_spec", label: "Panel Amperage / Breaker / Permit #" },
        quoteTitle: "200A Panel Safety & Whole-Home Surge Options",
        smsOutboundSample: "Hi! Licensed Electrician Mike is 15 minutes away to inspect your main breaker panel and transfer switch.",
        smsInboundSample: "Sounds good! Garage side door is open where the main panel is located.",
        jobs: [
            {
                customerBaseName: "Oakridge Dental Associates",
                street: "1402 Main St",
                siteName: "Main Electrical Closet",
                description: "Flickering suite circuits & warm 100A subpanel lug — thermal scan & torque/breaker repair",
                equipmentNote: "Square D QO 200A Main | 3-Phase Subpanel",
                status: "Created",
                isPriority: true,
                amount: 395,
            },
            {
                customerBaseName: "Carter Residence",
                street: "512 Highland Dr",
                siteName: "Attached Garage",
                description: "Install 60A dedicated Level-2 EV charger circuit & whole-home Type-2 surge protector",
                equipmentNote: "200A Siemens Copper Bus Panel | Permit #EL-4412",
                status: "Assigned",
                amount: 645,
            },
            {
                customerBaseName: "Harbor Point Marina",
                street: "77 Marina Way",
                siteName: "Standby Pad",
                description: "Annual 22kW standby generator service: load-bank transfer test, battery & oil/plug kit",
                equipmentNote: "Generac Guardian 22kW + 200A ATS",
                status: "InProgress",
                amount: 335,
            },
            {
                customerBaseName: "Artisan Roasters Warehouse",
                street: "90 Industrial Pkwy",
                siteName: "Bay 2",
                description: "LED high-bay warehouse retrofit & GFCI breaker swap (breakers on truck)",
                equipmentNote: "480V/277V Lighting Circuit",
                status: "WaitingForParts",
                amount: 780,
            },
        ],
        catalog: [
            { id: 101, name: "Electrical Troubleshooting & Thermal Panel Scan", itemCode: "SVC-ELC-01", price: 129, description: "Infrared load scan, voltage drop test & NEC safety check", kind: "Service", isTaxable: false },
            { id: 102, name: "60A Dedicated EV Charger Circuit Installation Labor", itemCode: "SVC-ELC-02", price: 425, description: "Load calc, dedicated run up to 25 ft, torque & test", kind: "Service", isTaxable: false },
            { id: 103, name: "Standby Generator Annual Load & Transfer Tune-Up", itemCode: "SVC-ELC-03", price: 285, description: "ATS simulated outage test, oil/filter, battery & firmware check", kind: "Service", isTaxable: false },
            { id: 201, name: "Whole-Home Type-2 Panel Surge Protector (80kA)", itemCode: "PRT-ELC-10", price: 215, description: "UL 1449 panel-mounted LED surge protection device", kind: "Product", isTaxable: true },
            { id: 202, name: "Dual-Function AFCI/GFCI 20A Circuit Breaker", itemCode: "PRT-ELC-11", price: 74, description: "NEC-compliant arc-fault + ground-fault combo breaker", kind: "Product", isTaxable: true },
            { id: 203, name: "50A Generator Power Inlet Box & Interlock Kit", itemCode: "PRT-ELC-12", price: 195, description: "NEMA SS2-50P weatherproof inlet + code mechanical interlock", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — Targeted Breaker & Lug Repair",
                    subtitle: "Replaces overheated breaker, re-terminates neutral/ground & tests load.",
                    items: [
                        { description: "Infrared electrical diagnostic & busbar inspection", quantity: 1, unitPrice: 129 },
                        { description: "OEM replacement breaker & copper lug re-termination", quantity: 1, unitPrice: 185 },
                    ],
                },
                {
                    label: "Better — Panel Rejuvenation + Whole-Home Surge",
                    subtitle: "Most popular: full panel torque tune-up + 80kA whole-home surge protection.",
                    items: [
                        { description: "Complete panel bus clean, lug re-torque & breaker swap", quantity: 1, unitPrice: 295 },
                        { description: "80kA Whole-Home Panel Surge Protector installed", quantity: 1, unitPrice: 325 },
                    ],
                },
                {
                    label: "Best — Panel Safety Upgrade + Generator Interlock",
                    subtitle: "AFCI/GFCI protection, whole-home surge arrestor & 50A portable generator inlet.",
                    items: [
                        { description: "Panel rejuvenation, surge protector & critical AFCI/GFCI breakers", quantity: 1, unitPrice: 685 },
                        { description: "50A weatherproof generator inlet box & code interlock kit", quantity: 1, unitPrice: 445 },
                    ],
                }
            ),
    },

    small_engine: {
        key: "small_engine",
        displayName: "Mobile Equipment & Small Engine Repair",
        labels: { workOrders: "Mobile Repair Stops", customers: "Equipment Owners", assets: "Engines & Machines", technicians: "Mobile Mechanics" },
        customField: { key: "engine_serial", label: "Machine / Engine Make, HP & Serial #" },
        quoteTitle: "On-Site Zero-Turn Mower & Small Engine Service Options",
        smsOutboundSample: "Hi! Mobile Mechanic Mike is 15 minutes out in the hydraulic liftgate workshop truck.",
        smsInboundSample: "Great! The mower and snowblower are rolled out by the barn driveway.",
        jobs: [
            {
                customerBaseName: "GreenScape Property Care",
                street: "410 Industrial Pkwy",
                siteName: "Equipment Yard",
                description: "On-site mobile truck service: Scag 61\" zero-turn surging under load — ultrasonic carb/EFI & deck spindles",
                equipmentNote: "Kawasaki FX850V 27HP | Hydraulic Liftgate Stop",
                status: "Created",
                isPriority: true,
                amount: 315,
            },
            {
                customerBaseName: "Meadowbrook Estates",
                street: "225 Orchard Ln",
                siteName: "Detached Garage",
                description: "John Deere riding mower annual tune-up: blades sharpened, hydro filter, belts & charging check",
                equipmentNote: "John Deere X350 | Kawasaki 21.5HP",
                status: "Assigned",
                amount: 245,
            },
            {
                customerBaseName: "Northwood Logistics Fleet",
                street: "90 Fleet Way",
                siteName: "Bay 4",
                description: "Mobile hydraulic liftgate cylinder seal check + Honda GX630 truck generator service",
                equipmentNote: "Honda GX630 | Waltco Liftgate #4",
                status: "InProgress",
                amount: 390,
            },
            {
                customerBaseName: "ridgeview Homestead",
                street: "78 Birchwood Rd",
                siteName: "Driveway Workshop",
                description: "Ariens 28\" two-stage snowblower carburetor kit, friction disc & shear pins (parts on truck)",
                equipmentNote: "Ariens Deluxe 28 SHO | 306cc",
                status: "WaitingForParts",
                amount: 235,
            },
        ],
        catalog: [
            { id: 101, name: "Mobile Workshop On-Site Diagnostic & Travel", itemCode: "SVC-ENG-01", price: 95, description: "Liftgate mobile shop dispatch, compression, spark & fuel test", kind: "Service", isTaxable: false },
            { id: 102, name: "Zero-Turn / Riding Mower Full Annual Tune-Up", itemCode: "SVC-ENG-02", price: 215, description: "Oil/filter, plugs, fuel system flush, blade balance & deck level", kind: "Service", isTaxable: false },
            { id: 103, name: "Carburetor Ultrasonic Rebuild & Fuel Line Flush", itemCode: "SVC-ENG-03", price: 145, description: "Tank drain, fresh ethanol-free fuel, fuel shutoff & carb tune", kind: "Service", isTaxable: false },
            { id: 201, name: "Kawasaki / Kohler V-Twin Full Tune-Up Filter Kit", itemCode: "PRT-ENG-10", price: 68, description: "OEM oil filter, dual-stage air element, fuel filter & NGK plugs", kind: "Product", isTaxable: true },
            { id: 202, name: "Heavy-Duty Kevlar Deck Drive Belt", itemCode: "PRT-ENG-11", price: 79, description: "Aramid-cord commercial mower deck belt", kind: "Product", isTaxable: true },
            { id: 203, name: "High-Lift Commercial Mower Blade Set (3-Pack)", itemCode: "PRT-ENG-12", price: 84, description: "Hardened marbain steel 61-inch deck blade set", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — Fuel System & Start-Up Repair",
                    subtitle: "Gets your machine starting and running smoothly on-site today.",
                    items: [
                        { description: "Mobile workshop diagnostic, tank flush & fresh non-ethanol fuel", quantity: 1, unitPrice: 95 },
                        { description: "Carburetor rebuild / solenoid kit & spark plug swap", quantity: 1, unitPrice: 155 },
                    ],
                },
                {
                    label: "Better — Complete On-Site Season Tune-Up",
                    subtitle: "Most popular: engine tune-up kit, blade sharpen/balance & deck belt tension.",
                    items: [
                        { description: "Full V-Twin oil, air/fuel filters & spark plugs tune-up", quantity: 1, unitPrice: 235 },
                        { description: "3-blade sharpen/balance, spindle grease & deck leveling", quantity: 1, unitPrice: 125 },
                    ],
                },
                {
                    label: "Best — Commercial Fleet Overhaul Package",
                    subtitle: "New Kevlar belt, new high-lift blade set, hydro service & full engine tune-up.",
                    items: [
                        { description: "Complete engine + hydro transmission fluid & filter service", quantity: 1, unitPrice: 365 },
                        { description: "New Kevlar deck belt + 3-pack high-lift blades installed", quantity: 1, unitPrice: 225 },
                    ],
                }
            ),
    },

    garage_door: {
        key: "garage_door",
        displayName: "Garage Door & Overhead Door Service",
        labels: { workOrders: "Door Service Calls", customers: "Customers", assets: "Doors & Openers", technicians: "Door Technicians" },
        customField: { key: "door_spec", label: "Door Size / Spring Pair / Opener Model" },
        quoteTitle: "Broken Torsion Spring & Quiet Roller Overhaul Options",
        smsOutboundSample: "Hi! Garage Door Tech Mike is 15 minutes away with high-cycle torsion springs and nylon rollers on the truck.",
        smsInboundSample: "Thank you! My car is trapped inside the garage — see you in 15 mins!",
        jobs: [
            {
                customerBaseName: "Miller Residence (Car Trapped)",
                street: "312 Oakwood Dr",
                siteName: "2-Car Attached Garage",
                description: "Emergency broken torsion spring on 16x7 insulated steel door — replace dual spring pair & balance",
                equipmentNote: "16x7 Steel Door | .250 x 2\" x 33\" Pair",
                status: "Created",
                isPriority: true,
                amount: 385,
            },
            {
                customerBaseName: "Metro Fire & Fleet Bay",
                street: "88 Industrial Blvd",
                siteName: "Bay Door #2",
                description: "12x14 commercial sectional overhead door off-track — reset lift cables, drums & bottom bracket",
                equipmentNote: "LiftMaster T501L5 Commercial Hoist Operator",
                status: "Assigned",
                amount: 545,
            },
            {
                customerBaseName: "brookside Townhomes",
                street: "415 Willow Ln",
                siteName: "Unit 14",
                description: "Belt-drive smart Wi-Fi opener installation, safety photo-eye alignment & keypad programming",
                equipmentNote: "LiftMaster 87504-267 Belt Drive w/ Battery Backup",
                status: "InProgress",
                amount: 625,
            },
            {
                customerBaseName: "Parkview Distribution",
                street: "90 Commerce Way",
                siteName: "Loading Dock #3",
                description: "Replace bottom weather astragal seal & 10 sealed nylon ball-bearing rollers (loaded on truck)",
                equipmentNote: "10x10 Insulated Commercial Door",
                status: "WaitingForParts",
                amount: 310,
            },
        ],
        catalog: [
            { id: 101, name: "Garage Door 25-Point Balance & Safety Tune-Up", itemCode: "SVC-GD-01", price: 99, description: "Spring balance test, track alignment, hinge lube & force reversal check", kind: "Service", isTaxable: false },
            { id: 102, name: "Dual Torsion Spring Conversion & Balance Labor", itemCode: "SVC-GD-02", price: 185, description: "Safe unwind, dual-spring shaft balance, cable tension & cycle test", kind: "Service", isTaxable: false },
            { id: 103, name: "Off-Track Door Recovery & Cable Reset Service", itemCode: "SVC-GD-03", price: 225, description: "Re-hang rollers, reset drums/cables, true vertical tracks & test", kind: "Service", isTaxable: false },
            { id: 201, name: "High-Cycle Oil-Tempered Torsion Spring Pair (25,000+ Cycles)", itemCode: "PRT-GD-10", price: 195, description: "Matched left/right high-cycle powder-coated torsion springs", kind: "Product", isTaxable: true },
            { id: 202, name: "13-Ball Sealed Nylon Quiet Roller Set (10-Pack)", itemCode: "PRT-GD-11", price: 120, description: "Ultra-quiet sealed bearing nylon rollers (cuts door noise 75%)", kind: "Product", isTaxable: true },
            { id: 203, name: "LiftMaster DC Belt-Drive Smart Opener w/ Battery Backup", itemCode: "PRT-GD-12", price: 485, description: "Ultra-quiet DC motor, myQ Wi-Fi, LED ring & battery backup", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — Matched Dual Torsion Spring Repair",
                    subtitle: "Replaces both torsion springs safely with 1-year warranty.",
                    items: [
                        { description: "Matched torsion spring pair + safe installation & balance", quantity: 1, unitPrice: 345 },
                    ],
                },
                {
                    label: "Better — High-Cycle Springs + Quiet Nylon Rollers",
                    subtitle: "Most popular: 25,000-cycle springs, 10 quiet sealed nylon rollers & 3-year warranty.",
                    items: [
                        { description: "25,000-cycle heavy-duty torsion spring pair installed", quantity: 1, unitPrice: 380 },
                        { description: "10 sealed 13-ball nylon rollers, center bearing & full tune-up", quantity: 1, unitPrice: 145 },
                    ],
                },
                {
                    label: "Best — Lifetime Door Hardware Overhaul",
                    subtitle: "High-cycle springs, nylon rollers, aircraft lift cables, bottom weather seal & 5-yr coverage.",
                    items: [
                        { description: "High-cycle springs, center/end bearings & 7x19 aircraft cables", quantity: 1, unitPrice: 520 },
                        { description: "10 quiet nylon rollers + bottom weather seal & opener calibration", quantity: 1, unitPrice: 225 },
                    ],
                }
            ),
    },

    appliance: {
        key: "appliance",
        displayName: "Residential & Commercial Appliance Repair",
        labels: { workOrders: "Repair Calls", customers: "Homeowners", assets: "Appliances", technicians: "Appliance Techs" },
        customField: { key: "appliance_model", label: "Appliance Brand / Model # / Serial #" },
        quoteTitle: "Refrigerator Cooling & Control Repair Options",
        smsOutboundSample: "Hi! Appliance Tech Mike is 15 minutes away with your OEM control board and evaporator fan motor.",
        smsInboundSample: "Perfect, come right to the front door — refrigerator is emptied and ready!",
        jobs: [
            {
                customerBaseName: " Reynolds Family",
                street: "214 Elmwood Ave",
                siteName: "Main Kitchen",
                description: "Sub-Zero built-in refrigerator fresh-food compartment at 48°F — test evaporator fan & thermistor",
                equipmentNote: "Sub-Zero BI-36U/S | Serial #4129883",
                status: "Created",
                isPriority: true,
                amount: 345,
            },
            {
                customerBaseName: "Dawson Residence",
                street: "508 Meadow Ln",
                siteName: "Laundry Room",
                description: "LG front-load washer OE drain error — replace drain pump assembly & clean coin trap",
                equipmentNote: "LG WM4000HWA Front-Load Washer",
                status: "Assigned",
                amount: 265,
            },
            {
                customerBaseName: "patterson Home",
                street: "119 Heritage Ct",
                siteName: "Laundry Room",
                description: "Whirlpool gas dryer tumbling with no heat — replace igniter, radiant sensor & gas coils, clean vent",
                equipmentNote: "Whirlpool WED5000DW Gas Dryer",
                status: "InProgress",
                amount: 245,
            },
            {
                customerBaseName: "Bennett Kitchen",
                street: "74 Ridgeway Dr",
                siteName: "Kitchen Island",
                description: "Bosch dishwasher E15 base flood fault — install OEM sump seal kit & water inlet valve",
                equipmentNote: "Bosch 800 Series SHPM78Z55N",
                status: "WaitingForParts",
                amount: 310,
            },
        ],
        catalog: [
            { id: 101, name: "Appliance Diagnostic & Electronic Fault Test (Applied to Repair)", itemCode: "SVC-APL-01", price: 99, description: "Service mode test, multimeter component check & upfront quote", kind: "Service", isTaxable: false },
            { id: 102, name: "Refrigerator Sealed-System / Cooling Repair Labor", itemCode: "SVC-APL-02", price: 195, description: "Flat-rate cooling/air-flow component installation & temp log", kind: "Service", isTaxable: false },
            { id: 103, name: "Washer / Dryer Drive & Heat Rebuild Labor", itemCode: "SVC-APL-03", price: 165, description: "Disassembly, internal lint vacuuming, part install & cycle test", kind: "Service", isTaxable: false },
            { id: 201, name: "OEM DC Evaporator Fan Motor & Thermistor Kit", itemCode: "PRT-APL-10", price: 148, description: "Factory OEM evaporator fan assembly + updated sensor", kind: "Product", isTaxable: true },
            { id: 202, name: "Washer Heavy-Duty Drain Pump Assembly", itemCode: "PRT-APL-11", price: 118, description: "OEM 120V direct-fit drain pump motor & housing", kind: "Product", isTaxable: true },
            { id: 203, name: "Dryer Complete Roller, Idler Pulley & Belt Kit", itemCode: "PRT-APL-12", price: 94, description: "4 drum rollers, belt, idler pulley & thermal fuse kit", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — Direct Failed Part Replacement",
                    subtitle: "Replaces failed OEM component with 90-day parts & labor warranty.",
                    items: [
                        { description: "OEM evaporator fan motor replacement & diagnostic credit", quantity: 1, unitPrice: 275 },
                    ],
                },
                {
                    label: "Better — Repair + Updated Sensor & Condenser Clean",
                    subtitle: "Most popular: prevents repeat icing, cleans under-unit coils & 1-year warranty.",
                    items: [
                        { description: "OEM evaporator fan motor + updated defrost thermistor", quantity: 1, unitPrice: 335 },
                        { description: "Condenser coil vacuum/brush & drain tube flush", quantity: 1, unitPrice: 75 },
                    ],
                },
                {
                    label: "Best — Complete Appliance Rejuvenation & Surge Guard",
                    subtitle: "Fan, thermistor, condenser service, appliance surge protector & 2-year coverage.",
                    items: [
                        { description: "Full cooling airflow rebuild + condenser & door seal tune-up", quantity: 1, unitPrice: 430 },
                        { description: "Dedicated appliance voltage/surge protector + 2-yr warranty", quantity: 1, unitPrice: 125 },
                    ],
                }
            ),
    },

    pest_control: {
        key: "pest_control",
        displayName: "Pest, Termite & Wildlife Control",
        labels: { workOrders: "Route Stops", customers: "Accounts", assets: "Bait Stations & Zones", technicians: "Route Technicians" },
        customField: { key: "pest_target", label: "Target Pest / EPA Product / Bait Stations" },
        quoteTitle: "Perimeter Pest & Termite Protection Options",
        smsOutboundSample: "Hi! Route Tech Mike is 15 minutes away for your exterior perimeter & eaves treatment. Please secure pets in the yard.",
        smsInboundSample: "Thanks for the heads-up! Dogs are inside and the backyard gate is unlatched.",
        jobs: [
            {
                customerBaseName: "Harbor Bistro & Taproom",
                street: "1402 Main St",
                siteName: "Kitchen & Dry Storage",
                description: "Commercial monthly IPM inspection: check 12 exterior rodent stations, drain bio-foam & logbook sign-off",
                equipmentNote: "12 Exterior EVO Stations | Health Dept Log",
                status: "Created",
                isPriority: true,
                amount: 195,
            },
            {
                customerBaseName: "Callahan Residence",
                street: "315 Sycamore Dr",
                siteName: "Crawlspace & Perimeter",
                description: "Initial carpenter ant & spider clean-out: crack/crevice interior + 3-ft up / 3-ft out foundation barrier",
                equipmentNote: "Termidor SC Perimeter | Pet-Safe Dry Time 30m",
                status: "Assigned",
                amount: 249,
            },
            {
                customerBaseName: "Oakwood Estates",
                street: "420 Timberline Rd",
                siteName: "Attic & Soffits",
                description: "Rodent exclusion sealing: 1/4-inch galvanized hardware cloth on 4 gable vents + attic snap-trap check",
                equipmentNote: "4 Entry Points | Ridge & Soffit Junction",
                status: "InProgress",
                amount: 485,
            },
            {
                customerBaseName: "Sunnyvale Daycare Center",
                street: "88 Park Ave",
                siteName: "Play Yard Perimeter",
                description: "After-hours botanical mosquito/tick misting & wasp eave sweep",
                equipmentNote: "Botanical Exempt Formula | Zero Re-Entry Delay",
                status: "WaitingForParts",
                amount: 185,
            },
        ],
        catalog: [
            { id: 101, name: "Initial Interior & Exterior Pest Clean-Out Service", itemCode: "SVC-PST-01", price: 229, description: "Eave de-webbing, foundation granulation & crack/crevice barrier", kind: "Service", isTaxable: false },
            { id: 102, name: "Quarterly Exterior Perimeter Protection Visit", itemCode: "SVC-PST-02", price: 129, description: "Seasonal 3-ft foundation barrier, wasp sweep & free re-service", kind: "Service", isTaxable: false },
            { id: 103, name: "Rodent Entry Exclusion & Sealing (Up to 5 Gaps)", itemCode: "SVC-PST-03", price: 395, description: "Copper mesh, steel hardware cloth & elastomeric entry sealing", kind: "Service", isTaxable: false },
            { id: 201, name: "Tamper-Resistant Weighted Exterior Rodent Bait Station", itemCode: "PRT-PST-10", price: 45, description: "Locked commercial-grade weatherproof exterior station", kind: "Product", isTaxable: true },
            { id: 202, name: "In-Ground Termite Monitoring & Bait Cartridge Station", itemCode: "PRT-PST-11", price: 68, description: "Subterranean termite interception station", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — One-Time Targeted Clean-Out",
                    subtitle: "Full interior & exterior knock-down treatment with 30-day guarantee.",
                    items: [
                        { description: "Complete interior crack/crevice & exterior perimeter treatment", quantity: 1, unitPrice: 229 },
                    ],
                },
                {
                    label: "Better — Year-Round Perimeter Shield",
                    subtitle: "Most popular: initial clean-out + 4 seasonal barrier visits & unlimited free re-treatments.",
                    items: [
                        { description: "Initial interior/exterior clean-out + eave de-webbing", quantity: 1, unitPrice: 149 },
                        { description: "Annual 4-season exterior barrier & rodent station service", quantity: 1, unitPrice: 360 },
                    ],
                },
                {
                    label: "Best — Total Home Pest, Rodent & Termite Guard",
                    subtitle: "4-season pest shield, 2 locked rodent stations, entry exclusion & termite monitoring.",
                    items: [
                        { description: "Annual 4-season pest shield + minor entry gap exclusion", quantity: 1, unitPrice: 540 },
                        { description: "Perimeter termite & locked rodent bait stations installed", quantity: 1, unitPrice: 350 },
                    ],
                }
            ),
    },

    locksmith: {
        key: "locksmith",
        displayName: "Locksmith & Access Control Service",
        labels: { workOrders: "Dispatch Calls", customers: "Clients", assets: "Doors & Access Systems", technicians: "Locksmiths" },
        customField: { key: "keyway_spec", label: "Keyway / Cylinder / Door Hardware" },
        quoteTitle: "Commercial Rekey & Grade-1 Hardware Upgrade Options",
        smsOutboundSample: "Hi! Locksmith Mike is 15 minutes away in the mobile key-cutting van.",
        smsInboundSample: "Great! Meet our office manager at the main glass storefront entrance.",
        jobs: [
            {
                customerBaseName: "First Choice Medical Suite",
                street: "1402 Main St",
                siteName: "Front Storefront & 5 Offices",
                description: "Urgent employee-turnover rekey: rekey 6 Schlage C cylinders to 2-level master key system & cut 12 keys",
                equipmentNote: "Schlage SC1 / Adams Rite Storefront Mortise",
                status: "Created",
                isPriority: true,
                amount: 295,
            },
            {
                customerBaseName: "Apex Distribution Center",
                street: "88 Commerce Dr",
                siteName: "Rear Fire Exit",
                description: "Install UL panic Rim Exit Bar + exterior Grade-1 clutch lever trim & adjust hydraulic closer",
                equipmentNote: "Von Duprin 99 / LCN 4040XP Closer",
                status: "Assigned",
                amount: 565,
            },
            {
                customerBaseName: "Morgan Residence",
                street: "310 Birch Ln",
                siteName: "Front & Garage Entry",
                description: "New homeowner rekey (4 exterior doors matched to 1 key) + Schlage Encode Wi-Fi keypad deadbolt install",
                equipmentNote: "Schlage SC1 | Satin Nickel Finish",
                status: "InProgress",
                amount: 340,
            },
            {
                customerBaseName: "Downtown Co-Working Loft",
                street: "415 Market St",
                siteName: "Lobby Entry",
                description: "Electric strike & PoE keycard reader troubleshooting (fail-secure solenoid swap on van)",
                equipmentNote: "HES 5000C Strike | HID Signo Reader",
                status: "WaitingForParts",
                amount: 425,
            },
        ],
        catalog: [
            { id: 101, name: "Mobile Locksmith Dispatch & Door Alignment Check", itemCode: "SVC-LCK-01", price: 85, description: "Mobile van arrival, strike/latch alignment & cylinder inspection", kind: "Service", isTaxable: false },
            { id: 102, name: "Precision Lock Cylinder Rekey (Per Cylinder + 2 Keys)", itemCode: "SVC-LCK-02", price: 32, description: "Re-pin cylinder to new key code, lubricate & test smooth throw", kind: "Service", isTaxable: false },
            { id: 103, name: "Commercial Panic Bar / Hydraulic Closer Install Labor", itemCode: "SVC-LCK-03", price: 195, description: "Code-compliant mounting, sweep/latch speed tune & fire-latch test", kind: "Service", isTaxable: false },
            { id: 201, name: "Commercial Grade-1 Heavy-Duty Lever Lockset", itemCode: "PRT-LCK-10", price: 165, description: "ANSI Grade-1 ADA clutch lever, UL 3-hour fire rated", kind: "Product", isTaxable: true },
            { id: 202, name: "Heavy-Duty Commercial Hydraulic Door Closer", itemCode: "PRT-LCK-11", price: 175, description: "Grade-1 cast aluminum adjustable multi-size door closer", kind: "Product", isTaxable: true },
            { id: 203, name: "Restricted High-Security Pick-Resistant Deadbolt", itemCode: "PRT-LCK-12", price: 185, description: "Drill/bump-resistant deadbolt with patented key control", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — Standard Rekey & Strike Alignment",
                    subtitle: "Rekeys existing cylinders to a fresh key set and aligns sticky latches.",
                    items: [
                        { description: "Mobile locksmith service call & strike plate alignment", quantity: 1, unitPrice: 85 },
                        { description: "Rekey 4 lock cylinders + 4 precision-cut brass keys", quantity: 4, unitPrice: 32 },
                    ],
                },
                {
                    label: "Better — Rekey + Grade-1 Heavy-Duty Deadbolt",
                    subtitle: "Most popular: fresh key security plus reinforced Grade-1 main entry deadbolt.",
                    items: [
                        { description: "Mobile service call + rekey all secondary cylinders", quantity: 1, unitPrice: 185 },
                        { description: "Grade-1 heavy-duty deadbolt + 3-inch frame security screws", quantity: 1, unitPrice: 195 },
                    ],
                },
                {
                    label: "Best — Restricted High-Security Key Control Upgrade",
                    subtitle: "Do-Not-Duplicate patented keyway cylinders + Grade-1 hardware & closer tune-up.",
                    items: [
                        { description: "Patented restricted-keyway cylinders installed (zero unauthorized copies)", quantity: 4, unitPrice: 115 },
                        { description: "Grade-1 entry hardware + hydraulic door closer adjustment", quantity: 1, unitPrice: 210 },
                    ],
                }
            ),
    },

    fire_protection: {
        key: "fire_protection",
        displayName: "Fire Protection & Life Safety",
        labels: { workOrders: "Inspections & Calls", customers: "Facilities", assets: "Risers, Alarms & Hoods", technicians: "Life-Safety Techs" },
        customField: { key: "nfpa_system", label: "NFPA System / Panel / Tag Due Date" },
        quoteTitle: "NFPA Annual Fire Inspection & Deficiency Repair Options",
        smsOutboundSample: "Hi! NICET Tech Mike is arriving in 15 minutes for your NFPA sprinkler & extinguisher tag inspection.",
        smsInboundSample: "Confirmed! Front desk has the riser room keys ready for Mike.",
        jobs: [
            {
                customerBaseName: "Oakridge Medical Plaza",
                street: "1402 Main St",
                siteName: "Main Riser & FACP",
                description: "FACP supervisory trouble trouble code — test tamper switch on OS&Y valve & replace two 12V 18Ah SLA batteries",
                equipmentNote: "Notifier NFS-320 FACP | Wet Riser #1",
                status: "Created",
                isPriority: true,
                amount: 395,
            },
            {
                customerBaseName: "Harbor Grill & Smokehouse",
                street: "210 Market St",
                siteName: "Commercial Kitchen",
                description: "Semi-annual Ansul R-102 kitchen hood suppression inspection, fusible links swap & 2 K-Class extinguisher tags",
                equipmentNote: "Ansul R-102 3-Gallon | 450°F Fusible Links",
                status: "Assigned",
                amount: 365,
            },
            {
                customerBaseName: "Westgate Logistics Park",
                street: "90 Commerce Blvd",
                siteName: "Warehouse A",
                description: "Annual NFPA 10 inspection & barcoded tagging for 28 ABC portable fire extinguishers + 6 exit signs",
                equipmentNote: "28x Amerex 10lb ABC | NFPA 10 Report",
                status: "InProgress",
                amount: 440,
            },
            {
                customerBaseName: "Summit Office Tower",
                street: "500 Central Pkwy",
                siteName: "Floor 3 Mech",
                description: "NFPA 25 quarterly wet-pipe sprinkler flow/tamper test & 5-year internal gauge replacement",
                equipmentNote: "4\" Viking Wet Riser | Central Station Test Mode",
                status: "WaitingForParts",
                amount: 520,
            },
        ],
        catalog: [
            { id: 101, name: "NFPA 72 Fire Alarm Trouble Diagnostic & Central Station Test", itemCode: "SVC-FIR-01", price: 165, description: "Put account on test, isolate ground/NAC fault & clear panel", kind: "Service", isTaxable: false },
            { id: 102, name: "NFPA 25 Annual Wet Sprinkler Riser Inspection", itemCode: "SVC-FIR-02", price: 325, description: "Main drain test, waterflow/tamper test & AHJ compliance report", kind: "Service", isTaxable: false },
            { id: 103, name: "UL-300 Kitchen Hood Suppression Semi-Annual Certification", itemCode: "SVC-FIR-03", price: 245, description: "Cartridge weight check, nozzle blow-through, new links & tag", kind: "Service", isTaxable: false },
            { id: 201, name: "Amerex 10 lb Multi-Purpose ABC Fire Extinguisher (Tagged)", itemCode: "PRT-FIR-10", price: 118, description: "UL 4A:80B:C steel cylinder w/ wall bracket & annual certification tag", kind: "Product", isTaxable: true },
            { id: 202, name: "12V 18Ah Sealed Lead-Acid FACP Backup Battery Pair", itemCode: "PRT-FIR-11", price: 145, description: "UL-listed fire alarm panel 24-hour standby battery pair", kind: "Product", isTaxable: true },
            { id: 203, name: "LED Emergency Exit Sign / Combo Battery Unit", itemCode: "PRT-FIR-12", price: 96, description: "UL 924 90-minute NiCad backup LED exit combo", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — Fire Panel Trouble Repair & Retest",
                    subtitle: "Clears active FACP supervisory/battery trouble and restores normal monitoring.",
                    items: [
                        { description: "FACP diagnostic, central-station test & battery pair swap", quantity: 1, unitPrice: 310 },
                    ],
                },
                {
                    label: "Better — Repair + Full NFPA Extinguisher & Exit Sign Cert",
                    subtitle: "Most popular: clears panel deficiency + updates all annual extinguisher & exit tags.",
                    items: [
                        { description: "FACP battery swap, tamper switch tune & AHJ compliance report", quantity: 1, unitPrice: 345 },
                        { description: "Annual NFPA 10 extinguisher tags + 90-min exit light load test", quantity: 1, unitPrice: 240 },
                    ],
                },
                {
                    label: "Best — Complete Annual Life-Safety Compliance Bundle",
                    subtitle: "NFPA 72 alarm, NFPA 25 sprinkler riser, NFPA 10 extinguishers & AHJ portal filing.",
                    items: [
                        { description: "Annual NFPA 72 fire alarm + NFPA 25 sprinkler riser certification", quantity: 1, unitPrice: 625 },
                        { description: "Extinguisher tagging, backup batteries & AHJ compliance filing", quantity: 1, unitPrice: 315 },
                    ],
                }
            ),
    },

    roofing: {
        key: "roofing",
        displayName: "Roofing, Leak Repair & Gutter Service",
        labels: { workOrders: "Roof Inspections & Repairs", customers: "Property Owners", assets: "Roof Sections", technicians: "Roofing Crew" },
        customField: { key: "roof_spec", label: "Roof Type / Pitch / Flashing Area" },
        quoteTitle: "Roof Leak Flashing & Preventive Tune-Up Options",
        smsOutboundSample: "Hi! Roofing Lead Mike is 15 minutes away to inspect the roof valley leak and take drone/attic photos.",
        smsInboundSample: "Thank you! Driveway is open for your ladder truck.",
        jobs: [
            {
                customerBaseName: "Oakridge Medical Plaza",
                street: "1402 Main St",
                siteName: "North TPO Roof",
                description: "Active ceiling stain near HVAC curb #2 — heat-weld TPO pitch pocket & reseal scupper flashing",
                equipmentNote: "60-mil White TPO | 24\" Curb Flashing",
                status: "Created",
                isPriority: true,
                amount: 485,
            },
            {
                customerBaseName: "Wallace Residence",
                street: "318 Crestview Dr",
                siteName: "Main Gable & Chimney",
                description: "Wind-lifted architectural shingles & cracked neoprene plumbing pipe boots — replace 2 lead/silicone boots",
                equipmentNote: "CertainTeed Landmark Charcoal | 7/12 Pitch",
                status: "Assigned",
                amount: 395,
            },
            {
                customerBaseName: "Heritage Oaks HOA",
                street: "415 Oak Hollow Ln",
                siteName: "Building C",
                description: "6-inch seamless K-style gutter re-pitch, downspout clean-out & miter corner sealant restoration",
                equipmentNote: "140 LF 6\" Bronze Aluminum Gutter",
                status: "InProgress",
                amount: 340,
            },
            {
                customerBaseName: "Riverbend Retail Strip",
                street: "90 Market Pkwy",
                siteName: "Unit 4 Parapet",
                description: "Install new counter-flashing reglet & elastomeric coping seam membrane (material loaded)",
                equipmentNote: "24-Gauge Kynar Steel Flashing",
                status: "WaitingForParts",
                amount: 640,
            },
        ],
        catalog: [
            { id: 101, name: "18-Point Roof & Attic Moisture Photo Inspection", itemCode: "SVC-ROF-01", price: 125, description: "Flashing, valley, pipe-boot & attic moisture scan with photo report", kind: "Service", isTaxable: false },
            { id: 102, name: "Pipe Boot & Penetration Leak Repair Service", itemCode: "SVC-ROF-02", price: 325, description: "Remove cracked boot, ice/water underlayment seal & matching shingles", kind: "Service", isTaxable: false },
            { id: 103, name: "Complete Roof Tune-Up & Nail-Pop Reseal", itemCode: "SVC-ROF-03", price: 445, description: "Reseal all flashings, exposed nail heads, vents & clear valleys/gutters", kind: "Service", isTaxable: false },
            { id: 201, name: "Lifetime Silicone / Lead Plumbing Vent Flashing Boot", itemCode: "PRT-ROF-10", price: 72, description: "UV-proof lifetime silicone-collar roof pipe flashing", kind: "Product", isTaxable: true },
            { id: 202, name: "Architectural Dimensional Shingle Bundle (Matched Color)", itemCode: "PRT-ROF-11", price: 54, description: "130-MPH wind-rated architectural shingle bundle", kind: "Product", isTaxable: true },
            { id: 203, name: "Stainless Micro-Mesh Gutter Guard Section (20 LF)", itemCode: "PRT-ROF-12", price: 145, description: "Surgical-grade stainless micro-mesh leaf guard", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — Active Penetration Leak Repair",
                    subtitle: "Stops active leak with new lifetime silicone pipe flashing & ice-shield seal.",
                    items: [
                        { description: "Replace failed vent pipe boot, ice/water seal & shingle tie-in", quantity: 1, unitPrice: 365 },
                    ],
                },
                {
                    label: "Better — Leak Repair + Whole-Roof Preventive Tune-Up",
                    subtitle: "Most popular: fixes active leak + reseals all flashings, nail pops & chimney counter-flashing.",
                    items: [
                        { description: "Lifetime silicone pipe boots (up to 3 penetrations) installed", quantity: 1, unitPrice: 440 },
                        { description: "Full roof nail-pop, ridge/chimney sealant & valley cleanout", quantity: 1, unitPrice: 225 },
                    ],
                },
                {
                    label: "Best — Full Roof Restoration & Gutter Flow Package",
                    subtitle: "All penetrations upgraded, chimney cricket/flashing rebuild, gutter clean & 3-yr leak warranty.",
                    items: [
                        { description: "Complete roof flashing, pipe boots & ridge cap wind reinforcement", quantity: 1, unitPrice: 695 },
                        { description: "Gutter clean, downspout flush, hanger re-secure & 3-yr leak warranty", quantity: 1, unitPrice: 285 },
                    ],
                }
            ),
    },

    irrigation: {
        key: "irrigation",
        displayName: "Irrigation, Sprinkler & Outdoor Water Systems",
        labels: { workOrders: "Sprinkler Calls", customers: "Properties", assets: "Controllers & Zones", technicians: "Irrigation Techs" },
        customField: { key: "zone_spec", label: "Controller / Zone Count / Backflow #" },
        quoteTitle: "Sprinkler Zone Valve & Smart Controller Options",
        smsOutboundSample: "Hi! Irrigation Tech Mike is 15 minutes away to test your sprinkler zones and backflow preventer.",
        smsInboundSample: "Awesome! Controller is on the left garage wall — side gate is open.",
        jobs: [
            {
                customerBaseName: "Oakridge Corporate Park",
                street: "1402 Main St",
                siteName: "Front Lawn Zones 1–8",
                description: "Zone 3 stuck open flooding sidewalk — rebuild 1.5\" Hunter ICV diaphragm valve & test solenoid",
                equipmentNote: "Hunter ACC2 18-Zone | 1\" Febco 765 PVB",
                status: "Created",
                isPriority: true,
                amount: 285,
            },
            {
                customerBaseName: "Sullivan Residence",
                street: "312 Meadowbrook Dr",
                siteName: "Front & Rear Yard",
                description: "8-zone system wet-check: replace 4 broken Rain Bird 5004 rotors, clear clogged nozzles & adjust arcs",
                equipmentNote: "Rain Bird ESP-TM2 8-Zone Controller",
                status: "Assigned",
                amount: 245,
            },
            {
                customerBaseName: "Willow Creek HOA",
                street: "415 Parkside Blvd",
                siteName: "Clubhouse Turf",
                description: "Annual state-certified PVB/RPZ backflow testing & filing + rain/freeze sensor replacement",
                equipmentNote: "Wilkins 1\" 975XL2 RPZ",
                status: "InProgress",
                amount: 215,
            },
            {
                customerBaseName: "graham Estate",
                street: "88 Lakeview Ct",
                siteName: "Garage Controller",
                description: "Upgrade failed timer to Hunter Hydrawise Wi-Fi 12-zone smart weather controller (unit on truck)",
                equipmentNote: "Hunter HPC-400 Hydrawise Wi-Fi",
                status: "WaitingForParts",
                amount: 465,
            },
        ],
        catalog: [
            { id: 101, name: "Full System Wet-Check & Zone Coverage Audit (Up to 8 Zones)", itemCode: "SVC-IRR-01", price: 110, description: "Run every zone, flag leaks, straighten heads & adjust spray arcs", kind: "Service", isTaxable: false },
            { id: 102, name: "Certified Backflow Preventer Test & Water Utility Filing", itemCode: "SVC-IRR-02", price: 125, description: "Calibrated gauge test & official municipal compliance filing", kind: "Service", isTaxable: false },
            { id: 103, name: "Manifold Zone Valve Locate & Excavation Labor", itemCode: "SVC-IRR-03", price: 165, description: "Electronic wire/valve locate, turf-safe dig & manifold repair", kind: "Service", isTaxable: false },
            { id: 201, name: "Rain Bird 5004 Plus 4\" Gear-Drive Rotor Head", itemCode: "PRT-IRR-10", price: 38, description: "Commercial pressure-regulated gear rotor with nozzle rack", kind: "Product", isTaxable: true },
            { id: 202, name: "Hunter PGV 1\" Heavy-Duty Electric Zone Valve", itemCode: "PRT-IRR-11", price: 54, description: "1\" globe valve with flow control & encapsulated 24VAC solenoid", kind: "Product", isTaxable: true },
            { id: 203, name: "Hunter Hydrawise Wi-Fi Smart Weather Controller", itemCode: "PRT-IRR-12", price: 275, description: "EPA WaterSense smart Wi-Fi controller (cuts water waste 35%)", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — Stuck Zone Valve & Broken Head Repair",
                    subtitle: "Fixes leaking valve and broken rotor heads to stop water waste today.",
                    items: [
                        { description: "System wet-check + Hunter 1\" zone valve rebuild", quantity: 1, unitPrice: 195 },
                        { description: "Rain Bird 5004 rotor head replacements installed", quantity: 2, unitPrice: 48 },
                    ],
                },
                {
                    label: "Better — Repair + Full 8-Zone Tune-Up & Rain Sensor",
                    subtitle: "Most popular: fixes leaks, aligns every nozzle & adds wireless rain/freeze shutoff.",
                    items: [
                        { description: "Zone valve rebuild, rotor swaps & full 8-zone arc calibration", quantity: 1, unitPrice: 315 },
                        { description: "Wireless rain/freeze shutoff sensor installed", quantity: 1, unitPrice: 145 },
                    ],
                },
                {
                    label: "Best — Smart Wi-Fi Hydrawise Upgrade & Full Tune-Up",
                    subtitle: "Valve/head repairs + Hunter Hydrawise smart phone controller (35% water savings).",
                    items: [
                        { description: "All zone valve/head repairs & pressure-regulated nozzle tune", quantity: 1, unitPrice: 315 },
                        { description: "Hunter Hydrawise Wi-Fi Smart Controller installed & programmed", quantity: 1, unitPrice: 410 },
                    ],
                }
            ),
    },

    chimney: {
        key: "chimney",
        displayName: "Chimney, Fireplace & Vent Cleaning",
        labels: { workOrders: "Sweep & Vent Stops", customers: "Homeowners", assets: "Flues & Fireplaces", technicians: "CSIA Technicians" },
        customField: { key: "flue_spec", label: "Flue Liner / Appliance / Vent Run" },
        quoteTitle: "NFPA 211 Chimney Sweep, Cap & Waterproofing Options",
        smsOutboundSample: "Hi! Chimney Tech Mike is 15 minutes away with HEPA dust-free vacs and internal flue camera.",
        smsInboundSample: "Wonderful! We stopped burning the fireplace yesterday so it is completely cool.",
        jobs: [
            {
                customerBaseName: "hawthorne Residence",
                street: "312 Colonial Way",
                siteName: "Living Room Masonry Flue",
                description: "NFPA 211 Level-2 camera inspection + rotary creosote sweep & stainless spark-arrestor cap install",
                equipmentNote: "13x13 Clay Tile Flue | Wood-Burning Insert",
                status: "Created",
                isPriority: true,
                amount: 365,
            },
            {
                customerBaseName: "Creekside Townhomes (4 Units)",
                street: "415 Willow Ct",
                siteName: "Laundry Roof Vents",
                description: "High-airflow rotary dryer vent cleaning + digital CFM back-pressure test & bird-guard transition swap",
                equipmentNote: "22-ft Vertical Roof Dryer Run",
                status: "Assigned",
                amount: 245,
            },
            {
                customerBaseName: "Fletcher Home",
                street: "88 Maple Ridge Rd",
                siteName: "Family Room Hearth",
                description: "Direct-vent gas fireplace annual service: clean thermopile/pilot, glass ceramic polish & CO safety test",
                equipmentNote: "Heat & Glo SL-750TR Nat Gas",
                status: "InProgress",
                amount: 225,
            },
            {
                customerBaseName: "lancaster Colonial",
                street: "204 Heritage Ave",
                siteName: "Main Chimney Crown",
                description: "Apply CrownCoat flexible elastomeric crown membrane & ChimneySaver breathable masonry water-repellent",
                equipmentNote: "Brick Shoulder + 34x48 Mortar Crown",
                status: "WaitingForParts",
                amount: 540,
            },
        ],
        catalog: [
            { id: 101, name: "HEPA Dust-Free Chimney Sweep & Level-1 Video Scan", itemCode: "SVC-CHM-01", price: 199, description: "Rotary creosote sweep, firebox clean & internal flue camera check", kind: "Service", isTaxable: false },
            { id: 102, name: "Rotary Dryer Vent Line Cleaning & Airflow CFM Test", itemCode: "SVC-CHM-02", price: 149, description: "Full duct lint extraction from dryer to roof/wall hood + CFM verification", kind: "Service", isTaxable: false },
            { id: 103, name: "Gas Fireplace Tune-Up, Thermopile Clean & CO Check", itemCode: "SVC-CHM-03", price: 195, description: "Burner/pilot assembly service, ember refresh, ceramic glass clean & leak test", kind: "Service", isTaxable: false },
            { id: 201, name: "304 Stainless Steel Animal-Guard Chimney Cap", itemCode: "PRT-CHM-10", price: 185, description: "Lifetime rust-free stainless rain & critter spark-arrestor cap", kind: "Product", isTaxable: true },
            { id: 202, name: "Elastomeric Chimney Crown Seal & Waterproofing Treatment", itemCode: "PRT-CHM-11", price: 295, description: "Flexible brush-on crown membrane + 10-year vapor-permeable brick repellent", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — HEPA Chimney Sweep & Video Flue Inspection",
                    subtitle: "Removes flammable creosote buildup with zero dust inside your living room.",
                    items: [
                        { description: "HEPA dust-free chimney sweep + internal video flue scan", quantity: 1, unitPrice: 199 },
                    ],
                },
                {
                    label: "Better — Sweep + Lifetime Stainless Animal/Rain Cap",
                    subtitle: "Most popular: full sweep plus rust-free 304 stainless cap to block rain, squirrels & sparks.",
                    items: [
                        { description: "HEPA chimney sweep + Level-1 video inspection", quantity: 1, unitPrice: 199 },
                        { description: "304 stainless steel chimney cap installed", quantity: 1, unitPrice: 215 },
                    ],
                },
                {
                    label: "Best — Complete Chimney Crown & Masonry Weather Shield",
                    subtitle: "Sweep, stainless cap, elastomeric crown crack seal, masonry waterproofing & dryer vent clean.",
                    items: [
                        { description: "HEPA sweep + 304 stainless steel chimney cap installed", quantity: 1, unitPrice: 395 },
                        { description: "Elastomeric crown seal, breathable waterproofing & dryer vent clean", quantity: 1, unitPrice: 385 },
                    ],
                }
            ),
    },

    handyman: {
        key: "handyman",
        displayName: "Handyman & Facility Maintenance",
        labels: { workOrders: "Work Orders", customers: "Clients", assets: "Properties & Units", technicians: "Service Pros" },
        customField: { key: "property_area", label: "Room / Suite / Materials Needed" },
        quoteTitle: "Property Repair & Half-Day Punch-List Options",
        smsOutboundSample: "Hi! Service Pro Mike is 15 minutes away with trim lumber, drywall compound, and door hardware.",
        smsInboundSample: "Thanks! Front lockbox code is 4820 if we're in a meeting.",
        jobs: [
            {
                customerBaseName: "Oakridge Medical Office",
                street: "1402 Main St",
                siteName: "Suite 104",
                description: "Commercial storefront door dragging frame + replace 4 water-stained 2x4 acoustic ceiling tiles & restroom grab bar",
                equipmentNote: "ADA Restroom + Lobby Entry Door",
                status: "Created",
                isPriority: true,
                amount: 345,
            },
            {
                customerBaseName: "Anderson Residence",
                street: "318 Maple Ave",
                siteName: "Exterior & Kitchen",
                description: "Half-day punch list: rot-free PVC exterior doorbrickmold swap, garbage disposal jam & drywall patch",
                equipmentNote: "Azek PVC Brickmold + Level-4 Texture Match",
                status: "Assigned",
                amount: 420,
            },
            {
                customerBaseName: "Harbor Retail Boutique",
                street: "415 Market St",
                siteName: "Sales Floor",
                description: "Mount commercial slatwall shelving into metal studs, adjust 2 cabinet hinges & caulk breakroom sink",
                equipmentNote: "3/16\" SnapToggle Anchors | 16\" OC Metal Studs",
                status: "InProgress",
                amount: 285,
            },
            {
                customerBaseName: "Parkside Rental Turnover",
                street: "90 Cedar Ln",
                siteName: "Unit 2B",
                description: "Tenant turnover refresh: swap 3 interior passage levers, weatherstrip patio door & GFCI outlet plate",
                equipmentNote: "Move-In Inspection Tomorrow 9 AM",
                status: "WaitingForParts",
                amount: 360,
            },
        ],
        catalog: [
            { id: 101, name: "2-Hour Priority Repair & Punch-List Block", itemCode: "SVC-HND-01", price: 195, description: "Skilled multi-trade technician + fully stocked van for priority repairs", kind: "Service", isTaxable: false },
            { id: 102, name: "Half-Day (4-Hour) Property Punch-List Package", itemCode: "SVC-HND-02", price: 365, description: "Knock out 4–8 doors, drywall, trim, caulk & fixture items in one visit", kind: "Service", isTaxable: false },
            { id: 103, name: "Full-Day (8-Hour) Craftsman Turnover Package", itemCode: "SVC-HND-03", price: 695, description: "Dedicated senior craftsman for full property or commercial suite refresh", kind: "Service", isTaxable: false },
            { id: 201, name: "Rot-Proof Cellular PVC Exterior Trim & Sealant Kit", itemCode: "PRT-HND-10", price: 78, description: "PVC brickmold/jamb trim, stainless fasteners & OSI Quad sealant", kind: "Product", isTaxable: true },
            { id: 202, name: "Hot-Mud Drywall Patch, Tape & Primer Supply Kit", itemCode: "PRT-HND-11", price: 42, description: "20-min setting compound, mesh backing & stain-block primer", kind: "Product", isTaxable: true },
            { id: 203, name: "Heavy-Duty Exterior Weatherstripping & Door Sweep Kit", itemCode: "PRT-HND-12", price: 54, description: "Compression kerf weatherseal + aluminum vinyl-fin threshold sweep", kind: "Product", isTaxable: true },
        ],
        defaultTiers: () =>
            makeTiers(
                {
                    label: "Good — Priority Single Repair Visit",
                    subtitle: "Completes your primary repair item cleanly today with 1-year workmanship warranty.",
                    items: [
                        { description: "2-Hour priority repair block + fasteners & shop consumables", quantity: 1, unitPrice: 225 },
                    ],
                },
                {
                    label: "Better — Half-Day Home / Office Punch-List",
                    subtitle: "Most popular: knocks out your main repair plus 3–5 nagging door, drywall & trim items.",
                    items: [
                        { description: "Half-day (4-Hour) multi-trade craftsman block", quantity: 1, unitPrice: 365 },
                        { description: "PVC trim, weatherstripping & drywall patch material kit", quantity: 1, unitPrice: 95 },
                    ],
                },
                {
                    label: "Best — Full-Day Complete Property Refresh",
                    subtitle: "Dedicated craftsman all day for interior/exterior repairs, caulking, doors & hardware.",
                    items: [
                        { description: "Full-day (8-Hour) senior craftsman turnover package", quantity: 1, unitPrice: 695 },
                        { description: "Complete exterior trim, hardware & sealant material allowance", quantity: 1, unitPrice: 165 },
                    ],
                }
            ),
    },
};

export function getActiveTradePresetFromStorage(): TradePresetDefinition {
    try {
        const rawGuest = localStorage.getItem("fzp_guest_sandbox_v2");
        if (rawGuest) {
            const parsed = JSON.parse(rawGuest);
            const key = resolveTradePresetKey(
                parsed?.companySettings?.tradePreset || parsed?.magicProfile?.trade,
                parsed?.companySettings?.companyName || parsed?.magicProfile?.company
            );
            return TRADE_PRESETS[key];
        }
        const rawMagic = localStorage.getItem("fzp_magic_profile");
        if (rawMagic) {
            const magic = JSON.parse(rawMagic);
            return TRADE_PRESETS[resolveTradePresetKey(magic?.trade, magic?.company)];
        }
    } catch {
        // ignore storage errors
    }
    return TRADE_PRESETS.hvac;
}
