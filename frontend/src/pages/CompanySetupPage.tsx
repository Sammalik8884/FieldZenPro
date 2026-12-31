import { useState, useEffect, useCallback } from "react";
import { Building2, Save, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { companySettingsService, CompanySettingsDto } from "../services/companyService";
import { useTenantCustomization, EnabledModulesMap } from "../contexts/TenantCustomizationContext";
import { toast } from "react-hot-toast";

const MODULE_TOGGLE_LIST: { key: keyof EnabledModulesMap; label: string; desc: string }[] = [
    { key: "quotes", label: "Estimates & Good/Better/Best Quotes", desc: "3-tier & custom quotes with 1-tap customer approval" },
    { key: "chaseList", label: "Overdue Invoice Chase List", desc: "1-click overdue balance tracker & phone email digest" },
    { key: "contracts", label: "Preventive Maintenance Contracts", desc: "Recurring annual/quarterly service agreements" },
    { key: "assets", label: "Customer Equipment & Serials", desc: "Track site units, brands, models & serial history" },
    { key: "inventory", label: "Warehouse & Truck Inventory", desc: "Main shop & service van parts stock levels" },
    { key: "procurement", label: "Vendors & Purchase Orders", desc: "Order parts from suppliers & receive stock" },
    { key: "checklists", label: "Trade Inspection Checklists", desc: "Custom field safety & diagnostic checklists" },
    { key: "payroll", label: "Team Payroll & Payslips", desc: "Technician base salaries, bonuses & payslips" },
];

export const CompanySetupPage = () => {
    const { refreshCustomization, enabledModules } = useTenantCustomization();
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [moduleFlags, setModuleFlags] = useState<EnabledModulesMap>(enabledModules);
    const [form, setForm] = useState<Partial<CompanySettingsDto>>({
        companyName: "",
        address: "",
        city: "",
        state: "",
        zip: "",
        phone: "",
        companyEmail: "",
        chaseListEmail: "",
        taxRate: 5.5,
        sumUpPaymentUrl: "",
        noShowLaborFee: 45,
        noShowTruckFee: 40,
        smsEnabled: true,
        twilioAccountSid: "",
        twilioAuthToken: "",
        twilioFromNumber: "",
        googleReviewUrl: "",
        autoGoogleReviewOnComplete: true,
        googleReviewSmsTemplate: "Hi [CustomerName], thank you for choosing [CompanyName]! Our technician just completed your service ([JobRef]). Could you take 30 seconds to share a quick Google review? [ReviewUrl]",
        achEnabled: true,
    });

    const loadSettings = useCallback(() => {
        companySettingsService.get()
            .then(data => {
                // Normalize taxRate: if stored as decimal (< 1), convert to percentage for display
                if (data.taxRate !== undefined && data.taxRate < 1) {
                    data.taxRate = data.taxRate * 100;
                }
                setForm(data);
                if (data.customizationJson && data.customizationJson !== "{}") {
                    try {
                        const parsed = JSON.parse(data.customizationJson);
                        if (parsed.enabledModules) {
                            setModuleFlags((prev) => ({ ...prev, ...parsed.enabledModules }));
                        }
                    } catch { }
                }
            })
            .catch(() => toast.error("Failed to load company settings."))
            .finally(() => setLoading(false));
    }, []);

    useEffect(() => {
        loadSettings();
        const onRefresh = () => loadSettings();
        window.addEventListener("fzp-data-refresh", onRefresh);
        return () => window.removeEventListener("fzp-data-refresh", onRefresh);
    }, [loadSettings]);

    useEffect(() => {
        setModuleFlags(enabledModules);
    }, [enabledModules]);

    const handleChange = (field: keyof CompanySettingsDto, value: string | number | boolean) => {
        setForm(prev => ({ ...prev, [field]: value }));
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            let parsedCustom: Record<string, any> = {};
            if (form.customizationJson && form.customizationJson !== "{}") {
                try { parsedCustom = JSON.parse(form.customizationJson); } catch { parsedCustom = {}; }
            }
            parsedCustom.customExplicit = true;
            parsedCustom.enabledModules = { ...(parsedCustom.enabledModules || {}), ...moduleFlags, museAi: true };
            const updatedCustomizationJson = JSON.stringify(parsedCustom);

            // Always send taxRate as a percentage value (e.g. 5.5, not 0.055)
            // The backend will divide by 100 when calculating tax amounts
            await companySettingsService.update({ ...form, customizationJson: updatedCustomizationJson });
            await refreshCustomization();
            toast.success("Company settings saved.");
        } catch {
            toast.error("Failed to save settings.");
        } finally {
            setSaving(false);
        }
    };

    if (loading) return (
        <div className="flex items-center justify-center h-64">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
    );

    return (
        <div className="p-6 max-w-3xl mx-auto space-y-6">
            {/* Header */}
            <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-primary/10 flex items-center justify-center">
                    <Building2 className="h-5 w-5 text-primary" />
                </div>
                <div>
                    <h1 className="text-2xl font-bold text-foreground">Company Setup</h1>
                    <p className="text-muted-foreground text-sm">
                        Single source of truth for all business info. Used on every invoice, receipt, and email.
                    </p>
                </div>
            </div>

            {/* Business Identity */}
            <Section title="Business Identity">
                <Field label="Company Name" value={form.companyName ?? ""} onChange={v => handleChange("companyName", v)} />
                <Field label="Street Address" value={form.address ?? ""} onChange={v => handleChange("address", v)} />
                <div className="grid grid-cols-3 gap-3">
                    <Field label="City" value={form.city ?? ""} onChange={v => handleChange("city", v)} />
                    <Field label="State" value={form.state ?? ""} onChange={v => handleChange("state", v)} placeholder="ME" />
                    <Field label="ZIP" value={form.zip ?? ""} onChange={v => handleChange("zip", v)} />
                </div>
                <Field label="Company Phone" value={form.phone ?? ""} onChange={v => handleChange("phone", v)} placeholder="(207) 555-0100" />
                <Field label="Company Email" value={form.companyEmail ?? ""} onChange={v => handleChange("companyEmail", v)} placeholder="billing@fieldzenpro.com" type="email" />
            </Section>

            {/* Chase List */}
            <Section title="Unpaid Invoice Chase List">
                <div className="p-3 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-800 text-sm flex gap-2">
                    <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                    <span>
                        The chase list is emailed <strong>to you</strong>, not to customers.
                        You contact customers yourself by phone or text.
                    </span>
                </div>
                <Field
                    label="Send Chase List To (your phone / personal email)"
                    value={form.chaseListEmail ?? ""}
                    onChange={v => handleChange("chaseListEmail", v)}
                    placeholder="your-phone-email@carrier.com"
                    type="email"
                />
            </Section>

            {/* Financial Settings */}
            <Section title="Financial Settings">
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="block text-xs font-medium text-muted-foreground mb-1">
                            Tax Rate <span className="text-muted-foreground/60">(enter as a percentage, e.g. 5.5)</span>
                        </label>
                        <div className="flex items-center gap-2">
                            <input
                                type="number"
                                step="0.1"
                                min="0"
                                max="100"
                                value={form.taxRate ?? 5.5}
                                onChange={e => handleChange("taxRate", parseFloat(e.target.value) || 0)}
                                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                            />
                            <span className="text-sm text-muted-foreground whitespace-nowrap">%</span>
                        </div>
                    </div>
                </div>
                <Field
                    label="SumUp Payment Link Base URL"
                    value={form.sumUpPaymentUrl ?? ""}
                    onChange={v => handleChange("sumUpPaymentUrl", v)}
                    placeholder="https://pay.sumup.com/b2c/YOUR_ID"
                />
            </Section>

            {/* No Show Fees */}
            <Section title="No Show Receipt Fees">
                <p className="text-xs text-muted-foreground">
                    When a technician logs a No Show, the receipt is automatically generated using these amounts.
                </p>
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="block text-xs font-medium text-muted-foreground mb-1">Labor Fee ($)</label>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={form.noShowLaborFee ?? 45}
                            onChange={e => handleChange("noShowLaborFee", parseFloat(e.target.value) || 0)}
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-muted-foreground mb-1">Truck Fee ($)</label>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={form.noShowTruckFee ?? 40}
                            onChange={e => handleChange("noShowTruckFee", parseFloat(e.target.value) || 0)}
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                    </div>
                </div>
                <div className="p-3 rounded-lg bg-muted/50 text-sm text-muted-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-green-500" />
                    Total No Show charge: <strong className="text-foreground ml-1">
                        ${((form.noShowLaborFee ?? 45) + (form.noShowTruckFee ?? 40)).toFixed(2)}
                    </strong>
                    &nbsp;+ tax
                </div>
            </Section>

            {/* Automated Google Reviews */}
            <Section title="Automated Google Review Requests (After Job Completion)">
                <label className="flex items-center justify-between p-3 rounded-xl bg-emerald-50 border border-emerald-200 cursor-pointer">
                    <div>
                        <span className="text-sm font-bold text-slate-900 block">
                            Automatically send Google Review request when a job is completed
                        </span>
                        <span className="text-xs text-slate-600">
                            Texts &amp; emails the customer once per completed job (never sends duplicate requests).
                        </span>
                    </div>
                    <input
                        type="checkbox"
                        checked={form.autoGoogleReviewOnComplete ?? true}
                        onChange={e => handleChange("autoGoogleReviewOnComplete", e.target.checked)}
                        className="h-5 w-5 accent-emerald-700"
                    />
                </label>
                <Field
                    label="Your Google Business Review Link"
                    value={form.googleReviewUrl ?? ""}
                    onChange={v => handleChange("googleReviewUrl", v)}
                    placeholder="https://g.page/r/YOUR_GOOGLE_BUSINESS_CODE/review"
                />
                <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                        Automated Review SMS Template <span className="text-muted-foreground/70">(Variables: [CustomerName], [CompanyName], [JobRef], [ReviewUrl])</span>
                    </label>
                    <textarea
                        rows={3}
                        value={form.googleReviewSmsTemplate ?? ""}
                        onChange={e => handleChange("googleReviewSmsTemplate", e.target.value)}
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                    />
                </div>
            </Section>

            {/* 2-Way Customer SMS & Native ACH Bank Payments */}
            <Section title="2-Way Customer SMS & Native ACH Bank Processing">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex items-center justify-between p-3 rounded-xl border border-border bg-background cursor-pointer">
                        <div>
                            <span className="text-sm font-bold text-foreground block">Enable 2-Way Customer SMS</span>
                            <span className="text-xs text-muted-foreground">Works out of the box or via your Twilio number</span>
                        </div>
                        <input
                            type="checkbox"
                            checked={form.smsEnabled ?? true}
                            onChange={e => handleChange("smsEnabled", e.target.checked)}
                            className="h-4 w-4 accent-primary"
                        />
                    </label>
                    <label className="flex items-center justify-between p-3 rounded-xl border border-border bg-background cursor-pointer">
                        <div>
                            <span className="text-sm font-bold text-foreground block">Accept ACH Bank Transfers</span>
                            <span className="text-xs text-muted-foreground">US Checking / Savings on /pay links</span>
                        </div>
                        <input
                            type="checkbox"
                            checked={form.achEnabled ?? true}
                            onChange={e => handleChange("achEnabled", e.target.checked)}
                            className="h-4 w-4 accent-primary"
                        />
                    </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field
                        label="Twilio Account SID (Optional)"
                        value={form.twilioAccountSid ?? ""}
                        onChange={v => handleChange("twilioAccountSid", v)}
                        placeholder="ACxxxxxxxxxxxxxxxx"
                    />
                    <Field
                        label="Twilio Auth Token (Optional)"
                        value={form.twilioAuthToken ?? ""}
                        onChange={v => handleChange("twilioAuthToken", v)}
                        placeholder="Auth token"
                        type="password"
                    />
                    <Field
                        label="Dedicated SMS Number (Optional)"
                        value={form.twilioFromNumber ?? ""}
                        onChange={v => handleChange("twilioFromNumber", v)}
                        placeholder="+1 (512) 555-0199"
                    />
                </div>
            </Section>

            {/* Workspace Modules Visibility (Shop Owner Self-Serve Control) */}
            <Section title="Workspace Modules (Show or Hide in Sidebar)">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                        Keep daily dispatch clean or turn on any advanced module for your shop in one click (or ask Muse AI).
                    </p>
                    <button
                        type="button"
                        onClick={() =>
                            setModuleFlags({
                                quotes: true,
                                chaseList: true,
                                contracts: true,
                                assets: true,
                                inventory: true,
                                procurement: true,
                                checklists: true,
                                payroll: true,
                                museAi: true,
                            })
                        }
                        className="text-xs font-bold text-primary hover:underline"
                    >
                        Enable All Modules
                    </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {MODULE_TOGGLE_LIST.map((mod) => (
                        <label
                            key={mod.key}
                            className="flex items-center justify-between p-3 rounded-xl border border-border bg-background cursor-pointer hover:border-primary/40 transition-colors"
                        >
                            <div className="pr-2">
                                <span className="text-sm font-bold text-foreground block">{mod.label}</span>
                                <span className="text-xs text-muted-foreground">{mod.desc}</span>
                            </div>
                            <input
                                type="checkbox"
                                checked={Boolean(moduleFlags[mod.key])}
                                onChange={(e) =>
                                    setModuleFlags((prev) => ({ ...prev, [mod.key]: e.target.checked }))
                                }
                                className="h-4 w-4 accent-primary shrink-0"
                            />
                        </label>
                    ))}
                </div>
            </Section>

            {/* Save */}
            <div className="flex justify-end pt-2">
                <button
                    onClick={handleSave}
                    disabled={saving}
                    className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-primary text-white font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
                >
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    {saving ? "Saving…" : "Save Settings"}
                </button>
            </div>
        </div>
    );
};

// ── Helpers ──────────────────────────────────────────────────────────────────

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <div className="rounded-xl border border-border bg-card p-5 space-y-4">
        <h2 className="text-sm font-semibold text-foreground uppercase tracking-wide">{title}</h2>
        {children}
    </div>
);

const Field = ({
    label, value, onChange, placeholder, type = "text"
}: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    placeholder?: string;
    type?: string;
}) => (
    <div>
        <label className="block text-xs font-medium text-muted-foreground mb-1">{label}</label>
        <input
            type={type}
            value={value}
            onChange={e => onChange(e.target.value)}
            placeholder={placeholder}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
    </div>
);
