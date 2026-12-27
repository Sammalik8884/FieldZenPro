export const SAMPLE_IMPORT_FILENAME = "sample-fieldzenpro-import.csv";

export const SAMPLE_IMPORT_CSV_CONTENT = [
    "Customer Name,Street Address,City,State,Phone,Scheduled Date,Item,Job Description,Status",
    '"Northstar Medical Clinic","410 Congress St","Portland","ME","(207) 555-0181","2026-12-22","HVAC","Rooftop RTU #1 blower belt & dual run capacitor replacement","Assigned"',
    '"Bayside Seafood Market","72 Commercial St","Portland","ME","(207) 555-0182","2026-12-22","Refrigeration","Walk-in freezer evaporator defrost heater & thermostat check","Assigned"',
    '"Cumberland Fleet Services","185 Warren Ave","Westbrook","ME","(207) 555-0183","2026-12-23","Equipment","Hydraulic truck liftgate cylinder seal & standby generator tune-up","Assigned"',
    '"Casco Dental Associates","305 Brighton Ave","Portland","ME","(207) 555-0184","2026-12-23","Plumbing","Backflow preventer annual certification & booster pump check","Assigned"',
    '"Kennebunk Inn & Kitchen","54 Main St","Kennebunk","ME","(207) 555-0185","2026-12-24","Electrical","200A kitchen sub-panel thermal scan & emergency transfer switch test","Assigned"',
    '"Summit Logistics Warehouse","920 Riverside St","Portland","ME","(207) 555-0186","2026-12-24","HVAC","Warehouse unit heater #3 ignition control board replacement","Assigned"',
].join("\r\n");

export const SAMPLE_PRODUCTS_FILENAME = "sample-fieldzenpro-products.csv";

export const SAMPLE_PRODUCTS_CSV_CONTENT = [
    "Item Code,Item Name,Category,Type,Price (USD),Taxable,Description",
    '"SRV-DIAG-95","Standard Diagnostic & Safety Inspection","Labor & Service","Service","95.00","No","On-site troubleshooting, amp draw test, and written repair quote"',
    '"SRV-TUNE-149","Seasonal Preventive Maintenance Tune-Up","Labor & Service","Service","149.00","No","21-point preventive inspection, coil/drain flush, and safety check"',
    '"SRV-EMERG-185","After-Hours Emergency Dispatch & Diagnostic","Labor & Service","Service","185.00","No","Priority same-day emergency dispatch and system stabilization"',
    '"PRT-CAP-455","45/5 MFD 440V Dual Run Capacitor","Parts & Products","Product","89.00","Yes","Heavy-duty OEM replacement dual run capacitor"',
    '"PRT-CONT-40A","2-Pole 40A 24V Sealed Contactor","Parts & Products","Product","115.00","Yes","Silver-alloy 40A heavy-duty contactor replacement"',
    '"PRT-SURGE-240","Whole-Unit 240V Surge & Brownout Protector","Parts & Products","Product","195.00","Yes","Weatherproof disconnect-mounted surge protection module"',
].join("\r\n");

export const SAMPLE_CUSTOMERS_FILENAME = "sample-fieldzenpro-customers.csv";

export const SAMPLE_CUSTOMERS_CSV_CONTENT = [
    "Customer Name,Email,Phone,Street Address,City,State,Tax Number",
    '"Oakridge Medical Plaza","facilities@oakridgemed.example","(512) 555-0141","1402 Congress Ave","Austin","TX","TX-884120"',
    '"Harbor View Cold Storage","ops@harborcold.example","(512) 555-0142","480 Industrial Pkwy","Round Rock","TX","TX-992314"',
    '"Cedar Creek Family Dental","office@cedarcreekdental.example","(512) 555-0143","305 Brodie Ln","Austin","TX",""',
    '"Lone Star Artisan Bakery","kitchen@lonestarbakery.example","(512) 555-0144","88 South Lamar Blvd","Austin","TX","TX-441098"',
    '"Margaret Henderson","m.henderson@homeowner.example","(512) 555-0145","2214 Barton Hills Dr","Austin","TX",""',
    '"Westlake Property Group","maintenance@westlakeprop.example","(512) 555-0146","710 Bee Cave Rd","West Lake Hills","TX","TX-773201"',
].join("\r\n");

function triggerCsvDownload(content: string, filename: string): void {
    // Include UTF-8 BOM so Microsoft Excel on Windows opens columns and symbols cleanly
    const bomContent = content.startsWith("\uFEFF") ? content : `\uFEFF${content}`;
    const blob = new Blob([bomContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

export function createSampleImportFile(): File {
    const blob = new Blob([SAMPLE_IMPORT_CSV_CONTENT], { type: "text/csv;charset=utf-8;" });
    return new File([blob], SAMPLE_IMPORT_FILENAME, { type: "text/csv" });
}

export function downloadSampleImportCsv(): void {
    triggerCsvDownload(SAMPLE_IMPORT_CSV_CONTENT, SAMPLE_IMPORT_FILENAME);
}

export function createSampleProductsFile(): File {
    const blob = new Blob([SAMPLE_PRODUCTS_CSV_CONTENT], { type: "text/csv;charset=utf-8;" });
    return new File([blob], SAMPLE_PRODUCTS_FILENAME, { type: "text/csv" });
}

export function downloadSampleProductsCsv(): void {
    triggerCsvDownload(SAMPLE_PRODUCTS_CSV_CONTENT, SAMPLE_PRODUCTS_FILENAME);
}

export function createSampleCustomersFile(): File {
    const blob = new Blob([SAMPLE_CUSTOMERS_CSV_CONTENT], { type: "text/csv;charset=utf-8;" });
    return new File([blob], SAMPLE_CUSTOMERS_FILENAME, { type: "text/csv" });
}

export function downloadSampleCustomersCsv(): void {
    triggerCsvDownload(SAMPLE_CUSTOMERS_CSV_CONTENT, SAMPLE_CUSTOMERS_FILENAME);
}
