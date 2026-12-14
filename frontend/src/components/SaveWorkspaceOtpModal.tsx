import React, { useState, useEffect } from "react";
import { ShieldCheck, Mail, Lock, Building2, User, Phone, X, Loader2, CheckCircle2 } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { apiClient } from "../services/apiClient";
import { getGuestSandboxState } from "../services/guestSandboxStore";
import { toast } from "react-hot-toast";

export const SaveWorkspaceOtpModal: React.FC = () => {
    const { isGuestSandbox, saveModalOpen, setSaveModalOpen, completeGuestClaim } = useAuth();
    const [step, setStep] = useState<1 | 2>(1);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const [companyName, setCompanyName] = useState("");
    const [fullName, setFullName] = useState("");
    const [email, setEmail] = useState("");
    const [phone, setPhone] = useState("");
    const [password, setPassword] = useState("");
    const [otpCode, setOtpCode] = useState("");

    useEffect(() => {
        if (saveModalOpen && isGuestSandbox) {
            const st = getGuestSandboxState();
            const cs = st.companySettings || {};
            const mp = st.magicProfile || {};
            setCompanyName(mp.company || (cs.companyName !== "Your Field Service Workspace" ? cs.companyName : "") || "");
            setFullName(mp.contact || cs.contactPerson || "");
            setEmail(mp.email || cs.companyEmail || "");
            setPhone(mp.phone || cs.phone || "");
            setStep(1);
            setError("");
        }
    }, [saveModalOpen, isGuestSandbox]);

    if (!isGuestSandbox || !saveModalOpen) return null;

    const handleSendOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        if (password.length < 6) {
            setError("Please choose a password with at least 6 characters.");
            return;
        }
        setLoading(true);
        try {
            await apiClient.post("/Auth/instant-send-otp", {
                email: email.trim(),
                companyName: companyName.trim() || "My Service Company",
                fullName: fullName.trim() || "Owner",
                phone: phone.trim(),
            });
            setStep(2);
            toast.success(`6-digit verification code sent to ${email.trim()}`);
        } catch (err: any) {
            setError(err.response?.data?.error || err.message || "Could not send verification code. Please check your email.");
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyAndSave = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setLoading(true);
        try {
            const st = getGuestSandboxState();
            const cs = st.companySettings || {};
            const res = await apiClient.post("/Auth/instant-verify-claim", {
                email: email.trim(),
                otpCode: otpCode.trim(),
                password,
                companyName: companyName.trim() || "My Service Company",
                fullName: fullName.trim() || "Owner",
                phone: phone.trim(),
                address: cs.address || "",
                city: cs.city || "",
                state: cs.state || "",
                tradePreset: cs.tradePreset || "general",
                uiMode: cs.uiMode || "simple",
                draftCustomers: (st.customers || []).map((c: any) => ({
                    name: c.name,
                    email: c.email,
                    phone: c.phone,
                    address: c.address,
                })),
                draftWorkOrders: (st.workOrders || []).map((w: any) => ({
                    description: w.description,
                    customerName: w.customerName,
                    customerPhone: w.customerPhone,
                    customerAddress: w.customerAddress,
                    status: w.status,
                    scheduledDate: w.scheduledDate,
                    isPriority: !!w.isPriority,
                    technicianNotes: w.technicianNotes || "",
                })),
            });

            if (res.data?.token) {
                completeGuestClaim(res.data, email.trim(), password);
                toast.success("Workspace verified & permanently saved!");
            } else {
                setError("Verified, please sign in with your email and password.");
            }
        } catch (err: any) {
            setError(err.response?.data?.error || err.message || "Invalid or expired 6-digit verification code.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-fade-in">
            <div className="bg-white border-2 border-slate-300 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
                <div className="bg-slate-50 border-b border-slate-200 px-6 py-4 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                            <ShieldCheck className="h-5 w-5" />
                        </div>
                        <div>
                            <h2 className="text-lg font-extrabold text-slate-900">
                                {step === 1 ? "Save Your Workspace via Email" : "Enter 6-Digit Email Code"}
                            </h2>
                            <p className="text-xs text-slate-600 font-medium">
                                2-Step Email Verification &middot; 14-Day Free Trial &middot; No Credit Card
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setSaveModalOpen(false)}
                        className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                        title="Continue testing without saving yet"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="p-6">
                    {error && (
                        <div className="mb-4 rounded-xl bg-red-50 border border-red-200 text-red-700 px-4 py-3 text-sm font-semibold">
                            {error}
                        </div>
                    )}

                    {step === 1 ? (
                        <form onSubmit={handleSendOtp} className="space-y-4">
                            <div className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 text-sm text-blue-900 font-medium flex items-start gap-2">
                                <CheckCircle2 className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                                <span>All jobs and customers currently on your board will be saved to your private company account.</span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <div>
                                    <label className="block text-sm font-bold text-slate-800 mb-1">Company Name</label>
                                    <div className="relative">
                                        <Building2 className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                        <input
                                            type="text"
                                            required
                                            value={companyName}
                                            onChange={(e) => setCompanyName(e.target.value)}
                                            placeholder="Acumen Service Co"
                                            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary"
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-sm font-bold text-slate-800 mb-1">Your Name</label>
                                    <div className="relative">
                                        <User className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                        <input
                                            type="text"
                                            required
                                            value={fullName}
                                            onChange={(e) => setFullName(e.target.value)}
                                            placeholder="Mark Reynolds"
                                            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <div>
                                    <label className="block text-sm font-bold text-slate-800 mb-1">Work Email (for 2-Step Code)</label>
                                    <div className="relative">
                                        <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                        <input
                                            type="email"
                                            required
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                            placeholder="you@yourcompany.com"
                                            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary"
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-sm font-bold text-slate-800 mb-1">Phone (Optional)</label>
                                    <div className="relative">
                                        <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                        <input
                                            type="tel"
                                            value={phone}
                                            onChange={(e) => setPhone(e.target.value)}
                                            placeholder="(207) 555-0140"
                                            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div>
                                <label className="block text-sm font-bold text-slate-800 mb-1">Create Password (min 6 characters)</label>
                                <div className="relative">
                                    <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="password"
                                        required
                                        minLength={6}
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        placeholder="Choose a password for future sign-ins"
                                        className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary"
                                    />
                                </div>
                            </div>

                            <div className="flex items-center justify-between gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setSaveModalOpen(false)}
                                    className="px-4 py-3 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-100"
                                >
                                    Keep Testing First
                                </button>
                                <button
                                    type="submit"
                                    disabled={loading}
                                    className="flex-1 py-3 px-5 rounded-xl bg-primary text-white text-base font-extrabold hover:bg-primary/90 flex items-center justify-center gap-2 min-h-[48px]"
                                >
                                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                                    <span>Send 6-Digit Verification Code &rarr;</span>
                                </button>
                            </div>
                        </form>
                    ) : (
                        <form onSubmit={handleVerifyAndSave} className="space-y-5">
                            <p className="text-sm text-slate-700 leading-relaxed">
                                We emailed a 6-digit verification code to <strong className="text-slate-900">{email}</strong>. Enter it below to complete 2-step verification and save <strong>{companyName || "your workspace"}</strong>:
                            </p>

                            <input
                                type="text"
                                inputMode="numeric"
                                required
                                maxLength={6}
                                value={otpCode}
                                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                                placeholder="000000"
                                className="w-full text-center font-mono text-3xl font-extrabold tracking-[0.6em] py-4 rounded-xl border-2 border-slate-300 text-slate-900 focus:outline-none focus:border-primary"
                            />

                            <div className="flex items-center justify-between gap-3">
                                <button
                                    type="button"
                                    onClick={() => setStep(1)}
                                    className="px-4 py-3 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-100"
                                >
                                    &larr; Edit Email
                                </button>
                                <button
                                    type="submit"
                                    disabled={loading || otpCode.length !== 6}
                                    className="flex-1 py-3 px-5 rounded-xl bg-emerald-700 text-white text-base font-extrabold hover:bg-emerald-800 disabled:opacity-60 flex items-center justify-center gap-2 min-h-[48px]"
                                >
                                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                                    <span>Verify &amp; Save Workspace</span>
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
};
