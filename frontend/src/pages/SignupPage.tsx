import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
    Mail,
    Briefcase,
    Phone,
    User,
    Users,
    FileText,
    Zap,
    ShieldCheck,
    CheckCircle,
    Play,
    ArrowRight,
    Download,
    Upload,
    CloudOff,
    Wifi,
    Receipt,
} from "lucide-react";
import { apiClient } from "../services/apiClient";
import { useAuth } from "../auth/AuthContext";
import { useSync } from "../contexts/SyncContext";
import { parseMagicFromUrl } from "../services/guestSandboxStore";
import { downloadSampleImportCsv } from "../utils/sampleImportCsv";
import {
    downloadQuickBooksDesktopIif,
    downloadQuickBooksOnlineInvoicesCsv,
} from "../utils/quickbooksExport";
import { toast } from "react-hot-toast";

interface FormData {
    companyName: string;
    contactPerson: string;
    email: string;
    phoneNumber: string;
    numberOfUsers: string;
    details: string;
}

export const SignupPage: React.FC = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const { startInstantTrial } = useAuth();
    const { setSimulatedOffline } = useSync();
    const params = new URLSearchParams(location.search);
    const [mode, setMode] = useState<"instant" | "custom">(params.get("mode") === "custom" ? "custom" : "instant");

    const [step, setStep] = useState<1 | 2 | 3>(1);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [otp, setOtp] = useState("");

    // Inline mini Offline Simulator on Signup Page so user can test offline before even entering /try
    const [miniOffline, setMiniOffline] = useState(false);
    const [miniQueued, setMiniQueued] = useState(0);
    const [miniSyncedMsg, setMiniSyncedMsg] = useState("");

    const initialMagic = parseMagicFromUrl(location.search);
    const [formData, setFormData] = useState<FormData>({
        companyName: params.get("company") || initialMagic?.company || "",
        contactPerson: params.get("contact") || initialMagic?.contact || "",
        email: params.get("email") || initialMagic?.email || "",
        phoneNumber: params.get("phone") || initialMagic?.phone || "",
        numberOfUsers: "1-5",
        details: "",
    });

    const handleLaunchInstant = () => {
        const magic = parseMagicFromUrl(location.search);
        startInstantTrial(magic);
        navigate("/dashboard");
    };

    const handleLaunchSampleCsvImport = () => {
        const magic = parseMagicFromUrl(location.search);
        startInstantTrial(magic);
        navigate("/import?autoload=1");
    };

    const handleLaunchOfflineWorkspace = async () => {
        const magic = parseMagicFromUrl(location.search);
        startInstantTrial(magic);
        await setSimulatedOffline(true);
        navigate("/my-jobs");
    };

    const handleLaunchQuickBooksWorkspace = () => {
        const magic = parseMagicFromUrl(location.search);
        startInstantTrial(magic);
        navigate("/invoices?qb=1");
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
    };

    const handleRequestOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setLoading(true);
        try {
            await apiClient.post("/leads/send-otp", formData);
            setStep(2);
        } catch (err: any) {
            setError(err.response?.data?.message || "Failed to send verification code. Please check your email format.");
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setLoading(true);
        try {
            await apiClient.post("/leads/verify-and-submit", {
                email: formData.email,
                otpCode: otp,
                requestData: formData,
            });
            setStep(3);
        } catch (err: any) {
            setError(err.response?.data?.error || "Invalid verification code. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
            {/* Left Value Prop Column */}
            <div className="lg:w-5/12 bg-primary p-8 lg:p-12 text-white flex flex-col justify-between">
                <div>
                    <a href="/" className="inline-flex items-center gap-2.5 mb-8 text-decoration-none">
                        <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center">
                            <Briefcase className="w-5 h-5 text-primary" />
                        </div>
                        <span className="text-2xl font-extrabold tracking-tight text-white">
                            Field<span className="text-orange-400">Zen</span>Pro
                        </span>
                    </a>

                    <h1 className="text-3xl lg:text-4xl font-extrabold mb-4 leading-tight text-white">
                        Test the Product Right Now &mdash; Custom-Tailored to Your Shop.
                    </h1>
                    <p className="text-base text-blue-100 mb-8 leading-relaxed">
                        Zero friction: jump straight into a working 1-screen FieldZenPro workspace immediately, test CSV importing, Offline Truck Mode, and QuickBooks exports in one click, and verify your email only when you want to save.
                    </p>

                    <div className="space-y-4">
                        <div className="flex items-start gap-3.5">
                            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                                <Zap className="w-5 h-5 text-orange-300" />
                            </div>
                            <div>
                                <h3 className="font-bold text-white text-base">One-Screen Operations &amp; 50+ Truck Simple Mode</h3>
                                <p className="text-blue-100 text-sm mt-0.5">No scrolling marathons or hidden drawers. Built for veteran field crews.</p>
                            </div>
                        </div>
                        <div className="flex items-start gap-3.5">
                            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                                <CloudOff className="w-5 h-5 text-amber-300" />
                            </div>
                            <div>
                                <h3 className="font-bold text-white text-base">Offline-First Basement &amp; Rural Sync</h3>
                                <p className="text-blue-100 text-sm mt-0.5">Saves check-ins, checklists &amp; invoices right on the phone with zero cell bars.</p>
                            </div>
                        </div>
                        <div className="flex items-start gap-3.5">
                            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                                <ShieldCheck className="w-5 h-5 text-emerald-300" />
                            </div>
                            <div>
                                <h3 className="font-bold text-white text-base">1-Click CSV Import &amp; QuickBooks Online / Desktop Sync</h3>
                                <p className="text-blue-100 text-sm mt-0.5">Import customer jobs with duplicate guard and export QBO CSV or Desktop .IIF batches.</p>
                            </div>
                        </div>
                    </div>
                </div>

                <p className="text-xs text-blue-200 mt-8">Plans from $49.99/mo (up to 5 users) &middot; Month-to-month &middot; &copy; 2026 FieldZenPro</p>
            </div>

            {/* Right Interactive Area */}
            <div className="flex-1 flex flex-col justify-center px-5 py-8 lg:px-14">
                <div className="w-full max-w-2xl mx-auto">
                    {/* Mode Switcher */}
                    <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-200/80 rounded-2xl mb-6">
                        <button
                            type="button"
                            onClick={() => setMode("instant")}
                            className={`py-3 px-4 rounded-xl text-sm font-extrabold transition-all ${
                                mode === "instant" ? "bg-white text-primary shadow-xs" : "text-slate-600 hover:text-slate-900"
                            }`}
                        >
                            1. Instant Product Trial
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode("custom")}
                            className={`py-3 px-4 rounded-xl text-sm font-extrabold transition-all ${
                                mode === "custom" ? "bg-white text-primary shadow-xs" : "text-slate-600 hover:text-slate-900"
                            }`}
                        >
                            2. Request Custom Build
                        </button>
                    </div>

                    {mode === "instant" ? (
                        <div className="space-y-4">
                            <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 sm:p-7 shadow-sm">
                                <span className="inline-block text-xs font-extrabold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1 rounded-full mb-3">
                                    Zero-Friction Access &middot; No Form Required First
                                </span>
                                <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mb-2">
                                    Open Live FieldZenPro Immediately
                                </h2>
                                <p className="text-slate-600 text-sm sm:text-base leading-relaxed mb-5">
                                    Enter the full 1-Screen Dispatch Cockpit, Truck Simple Mode, and Muse AI Copilot right now with sample jobs preloaded. Verify your email with a 6-digit code only when you choose to save.
                                </p>

                                <button
                                    type="button"
                                    onClick={handleLaunchInstant}
                                    className="w-full py-4 px-6 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-base sm:text-lg shadow-md flex items-center justify-center gap-3 transition-all min-h-[56px]"
                                >
                                    <Play className="h-5 w-5 fill-current" />
                                    <span>Enter Product Workspace Now</span>
                                    <ArrowRight className="h-5 w-5" />
                                </button>

                                {/* 1-Click Test Suite: CSV Import + Offline Mode + QuickBooks */}
                                <div className="mt-6 pt-5 border-t border-slate-200 space-y-3">
                                    <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                                        1-Click Feature Proof &mdash; Test Any Capability Right Now:
                                    </p>

                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                        {/* Card 1: 1-Click Sample CSV */}
                                        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between gap-2">
                                            <div>
                                                <div className="flex items-center gap-1.5 text-xs font-extrabold text-primary">
                                                    <Upload className="h-3.5 w-3.5" />
                                                    <span>1-Click CSV Import</span>
                                                </div>
                                                <p className="text-[11.5px] text-slate-600 mt-1">
                                                    Test importing 6 contractor stops with duplicate detection.
                                                </p>
                                            </div>
                                            <div className="flex flex-col gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={handleLaunchSampleCsvImport}
                                                    className="w-full py-1.5 px-2.5 rounded-lg bg-primary text-white text-xs font-extrabold hover:bg-primary/90"
                                                >
                                                    Test Import Live &rarr;
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        downloadSampleImportCsv();
                                                        toast.success("Downloaded sample-fieldzenpro-import.csv!");
                                                    }}
                                                    className="w-full py-1.5 px-2.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-[11px] font-bold hover:bg-slate-100 inline-flex items-center justify-center gap-1"
                                                >
                                                    <Download className="h-3 w-3" />
                                                    <span>Sample CSV File</span>
                                                </button>
                                            </div>
                                        </div>

                                        {/* Card 2: 1-Click Offline Truck Mode */}
                                        <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/50 flex flex-col justify-between gap-2">
                                            <div>
                                                <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                                                    {miniOffline ? <CloudOff className="h-3.5 w-3.5 text-amber-600" /> : <Wifi className="h-3.5 w-3.5 text-emerald-600" />}
                                                    <span>Offline Truck Mode</span>
                                                </div>
                                                <p className="text-[11.5px] text-slate-600 mt-1">
                                                    {miniOffline
                                                        ? `0 Bars Active · ${miniQueued} action(s) cached locally.`
                                                        : miniSyncedMsg || "Test zero-signal basement check-in & auto-sync."}
                                                </p>
                                            </div>
                                            <div className="flex flex-col gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => void handleLaunchOfflineWorkspace()}
                                                    className="w-full py-1.5 px-2.5 rounded-lg bg-amber-600 text-white text-xs font-extrabold hover:bg-amber-700"
                                                >
                                                    Launch Offline App &rarr;
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (!miniOffline) {
                                                            setMiniOffline(true);
                                                            setMiniQueued(2);
                                                            setMiniSyncedMsg("");
                                                            toast("Simulated 0-bar basement: 2 truck actions queued locally!", { icon: "📡" });
                                                        } else {
                                                            setMiniOffline(false);
                                                            setMiniSyncedMsg(`Synced ${miniQueued} actions!`);
                                                            setMiniQueued(0);
                                                            toast.success("Signal restored — queued actions auto-synced!");
                                                        }
                                                    }}
                                                    className="w-full py-1.5 px-2.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-[11px] font-bold hover:bg-amber-100"
                                                >
                                                    {miniOffline ? `Reconnect & Sync (${miniQueued})` : "Simulate 0-Signal Here"}
                                                </button>
                                            </div>
                                        </div>

                                        {/* Card 3: 1-Click QuickBooks Sync */}
                                        <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50 flex flex-col justify-between gap-2">
                                            <div>
                                                <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-900">
                                                    <Receipt className="h-3.5 w-3.5 text-emerald-700" />
                                                    <span>QuickBooks Sync</span>
                                                </div>
                                                <p className="text-[11.5px] text-slate-600 mt-1">
                                                    Test QBO Invoices CSV &amp; QuickBooks Desktop .IIF exports.
                                                </p>
                                            </div>
                                            <div className="flex flex-col gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={handleLaunchQuickBooksWorkspace}
                                                    className="w-full py-1.5 px-2.5 rounded-lg bg-emerald-700 text-white text-xs font-extrabold hover:bg-emerald-800"
                                                >
                                                    Open QB Hub Live &rarr;
                                                </button>
                                                <div className="grid grid-cols-2 gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            downloadQuickBooksOnlineInvoicesCsv();
                                                            toast.success("Downloaded QuickBooks Online CSV!");
                                                        }}
                                                        className="py-1.5 px-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-900 text-[10.5px] font-bold hover:bg-emerald-100"
                                                    >
                                                        QBO .CSV
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            downloadQuickBooksDesktopIif();
                                                            toast.success("Downloaded QuickBooks Desktop .IIF!");
                                                        }}
                                                        className="py-1.5 px-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-900 text-[10.5px] font-bold hover:bg-emerald-100"
                                                    >
                                                        QB .IIF
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="mt-5 pt-4 border-t border-slate-200 flex items-center justify-between text-sm text-slate-600 flex-wrap gap-2">
                                    <span>Already saved a workspace? <Link to="/login" className="text-primary font-bold hover:underline">Sign in</Link></span>
                                    <button type="button" onClick={() => setMode("custom")} className="text-primary font-bold hover:underline">
                                        Or ask our engineers to customize for you &rarr;
                                    </button>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="bg-white border-2 border-slate-200 rounded-2xl p-7 sm:p-8 shadow-sm">
                            {step === 1 && (
                                <>
                                    <div className="mb-6">
                                        <h2 className="text-2xl font-extrabold text-slate-900">Request Done-For-You Custom Workflow</h2>
                                        <p className="text-slate-600 text-sm mt-1">
                                            Tell us how your shop operates. Our engineers configure your exact modules, custom fields, and checklists risk-free.
                                        </p>
                                    </div>

                                    {error && (
                                        <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold">
                                            {error}
                                        </div>
                                    )}

                                    <form onSubmit={handleRequestOtp} className="space-y-4">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-sm font-bold text-slate-800 mb-1">Your Name</label>
                                                <div className="relative">
                                                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                                    <input required name="contactPerson" value={formData.contactPerson} onChange={handleChange} className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-base" placeholder="Mark Reynolds" />
                                                </div>
                                            </div>
                                            <div>
                                                <label className="block text-sm font-bold text-slate-800 mb-1">Company Name</label>
                                                <div className="relative">
                                                    <Briefcase className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                                    <input required name="companyName" value={formData.companyName} onChange={handleChange} className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-base" placeholder="Northstar Field Service" />
                                                </div>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-sm font-bold text-slate-800 mb-1">Work Email</label>
                                                <div className="relative">
                                                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                                    <input type="email" required name="email" value={formData.email} onChange={handleChange} className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-base" placeholder="you@company.com" />
                                                </div>
                                            </div>
                                            <div>
                                                <label className="block text-sm font-bold text-slate-800 mb-1">Phone Number</label>
                                                <div className="relative">
                                                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                                    <input required name="phoneNumber" value={formData.phoneNumber} onChange={handleChange} className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-base" placeholder="(207) 555-0140" />
                                                </div>
                                            </div>
                                        </div>

                                        <div>
                                            <label className="block text-sm font-bold text-slate-800 mb-1">Team Size</label>
                                            <div className="relative">
                                                <Users className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                                <select name="numberOfUsers" value={formData.numberOfUsers} onChange={handleChange} className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-base">
                                                    <option value="1-5">1 - 5 Users ($49.99/mo)</option>
                                                    <option value="6-25">6 - 25 Users ($149.99/mo)</option>
                                                    <option value="25+">25+ Unlimited Users ($249.99/mo)</option>
                                                </select>
                                            </div>
                                        </div>

                                        <div>
                                            <label className="block text-sm font-bold text-slate-800 mb-1">Describe your ideal workflow</label>
                                            <div className="relative">
                                                <FileText className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
                                                <textarea required name="details" value={formData.details} onChange={handleChange} rows={3} className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-base resize-none" placeholder="E.g., Simple 1-screen dispatch for 4 mobile repair trucks, equipment serial fields, offline truck mode, and QuickBooks CSV sync..." />
                                            </div>
                                        </div>

                                        <button type="submit" disabled={loading} className="w-full py-3.5 bg-primary text-white rounded-xl font-extrabold text-base hover:bg-primary/90 min-h-[50px]">
                                            {loading ? "Sending 6-Digit Code..." : "Verify Email & Submit Custom Request"}
                                        </button>
                                    </form>
                                </>
                            )}

                            {step === 2 && (
                                <div className="space-y-5">
                                    <h2 className="text-2xl font-extrabold text-slate-900">Enter 6-Digit Email Code</h2>
                                    <p className="text-sm text-slate-600">
                                        We sent a 6-digit verification code to <strong>{formData.email}</strong>.
                                    </p>
                                    {error && (
                                        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold">
                                            {error}
                                        </div>
                                    )}
                                    <form onSubmit={handleVerifyOtp} className="space-y-4">
                                        <input
                                            type="text"
                                            required
                                            maxLength={6}
                                            value={otp}
                                            onChange={(e) => setOtp(e.target.value)}
                                            placeholder="123456"
                                            className="w-full text-center tracking-[0.5em] text-2xl font-mono font-extrabold py-3.5 bg-white border-2 border-slate-300 rounded-xl"
                                        />
                                        <button type="submit" disabled={loading} className="w-full py-3.5 bg-primary text-white rounded-xl font-extrabold text-base">
                                            {loading ? "Verifying..." : "Confirm & Submit Request"}
                                        </button>
                                    </form>
                                </div>
                            )}

                            {step === 3 && (
                                <div className="text-center py-6 space-y-4">
                                    <div className="w-14 h-14 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto">
                                        <CheckCircle className="w-8 h-8" />
                                    </div>
                                    <h2 className="text-2xl font-extrabold text-slate-900">Custom Workflow Request Received!</h2>
                                    <p className="text-slate-600 text-base">
                                        Our team is configuring an isolated FieldZenPro workspace tailored for <strong>{formData.companyName}</strong>. While we prepare your custom fields, you can test the base workspace right now:
                                    </p>
                                    <button
                                        type="button"
                                        onClick={handleLaunchInstant}
                                        className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-orange-500 text-white font-extrabold"
                                    >
                                        <span>Explore Instant Sandbox Now &rarr;</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
