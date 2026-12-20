export const SAMPLE_IMPORT_FILENAME = "sample-fieldzenpro-import.csv";

export const SAMPLE_IMPORT_CSV_CONTENT = [
    "Customer Name,Street Address,City,State,Phone,Scheduled Date,Item,Job Description,Status",
    '"Northstar Medical Clinic","410 Congress St","Portland","ME","(207) 555-0181","2025-12-22","HVAC","Rooftop RTU #1 blower belt & dual run capacitor replacement","Assigned"',
    '"Bayside Seafood Market","72 Commercial St","Portland","ME","(207) 555-0182","2025-12-22","Refrigeration","Walk-in freezer evaporator defrost heater & thermostat check","Assigned"',
    '"Cumberland Fleet Services","185 Warren Ave","Westbrook","ME","(207) 555-0183","2025-12-23","Equipment","Hydraulic truck liftgate cylinder seal & standby generator tune-up","Assigned"',
    '"Casco Dental Associates","305 Brighton Ave","Portland","ME","(207) 555-0184","2025-12-23","Plumbing","Backflow preventer annual certification & booster pump check","Assigned"',
    '"Kennebunk Inn & Kitchen","54 Main St","Kennebunk","ME","(207) 555-0185","2025-12-24","Electrical","200A kitchen sub-panel thermal scan & emergency transfer switch test","Assigned"',
    '"Summit Logistics Warehouse","920 Riverside St","Portland","ME","(207) 555-0186","2025-12-24","HVAC","Warehouse unit heater #3 ignition control board replacement","Assigned"',
].join("\r\n");

export function createSampleImportFile(): File {
    const blob = new Blob([SAMPLE_IMPORT_CSV_CONTENT], { type: "text/csv;charset=utf-8;" });
    return new File([blob], SAMPLE_IMPORT_FILENAME, { type: "text/csv" });
}

export function downloadSampleImportCsv(): void {
    const blob = new Blob([SAMPLE_IMPORT_CSV_CONTENT], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = SAMPLE_IMPORT_FILENAME;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}
