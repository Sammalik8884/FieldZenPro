import React, { useState, useEffect } from "react";
import { ShieldCheck, Mail, X, Loader2, CheckCircle2 } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { apiClient } from "../services/apiClient";
import { getGuestSandboxState } from "../services/guestSandboxStore";
import {
    trackFeature,
    recordSaveModalEmailDraft,
    setSaveModalTrackingState,
    markTrialWorkspaceSaved,
} from "../services/engagementTracker";
import { toast } from "react-hot-toast";

export const SaveWorkspaceOtpModal: React.FC = () => {
    const { isGuestSandbox, saveModalOpen, setSaveModalOpen, completeGuestClaim } = useAuth();
    const [step, setStep] = useState<1 | 2>(1);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [email, setEmail] = useState("");
    const [otpCode, setOtpCode] = useState("");

    useEffect(() => {
        if (!isGuestSandbox) return;
        setSaveModalTrackingState(saveModalOpen);
        if (saveModalOpen) {
            const st = getGuestSandboxState();
            const cs = st.companySettings || {};
            const mp = st.magicProfile || {};
            setEmail(mp.email || cs.companyEmail || "");
            setOtpCode("");
            setStep(1);
            setError("");
            trackFeature("trial_save_email_open", "Save Workspace modal opened");
        }
    }, [saveModalOpen, isGuestSandbox]);

    if (!isGuestSandbox || !saveModalOpen) return null;

    const handleSendOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setLoading(true);
        try {
            recordSaveModalEmailDraft(email.trim(), false);
            await apiClient.post("/Auth/instant-send-otp", { email: email.trim() });
            recordSaveModalEmailDraft(email.trim(), true);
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
            const mp = st.magicProfile || {};
            const res = await apiClient.post("/Auth/instant-verify-claim", {
                email: email.trim(),
                otpCode: otpCode.trim(),
                companyName: mp.company || (cs.companyName !== "Your Field Service Workspace" ? cs.companyName : "") || "",
                fullName: mp.contact || "",
                phone: mp.phone || "",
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
                markTrialWorkspaceSaved(email.trim());
                completeGuestClaim(res.data, email.trim());
                toast.success("Workspace verified & permanently saved!");
            } else {
                setError("Verified. Please sign in with your email.");
            }
        } catch (err: any) {
            setError(err.response?.data?.error || err.message || "Invalid or expired 6-digit verification code.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-fade-in">
            <div className="bg-white border border-slate-300 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
                <div className="bg-slate-50 border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                            <ShieldCheck className="h-5 w-5" />
                        </div>
                        <div>
                            <h2 className="text-base font-extrabold text-slate-900">
                                {step === 1 ? "Save your workspace" : "Enter your 6-digit code"}
                            </h2>
                            <p className="text-xs text-slate-600 font-medium">2-step email verification &middot; No credit card</p>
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

                <div className="p-5">
                    {error && (
                        <div className="mb-4 rounded-xl bg-red-50 border border-red-200 text-red-700 px-4 py-3 text-sm font-semibold">
                            {error}
                        </div>
                    )}

                    {step === 1 ? (
                        <form onSubmit={handleSendOtp} className="space-y-4">
                            <div className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 text-sm text-blue-900 font-medium flex items-start gap-2">
                                <CheckCircle2 className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                                <span>All jobs and customers on your board will be saved to your private company account. Just your email &mdash; we&apos;ll ask for anything else later.</span>
                            </div>

                            <div>
                                <label className="block text-sm font-bold text-slate-800 mb-1">Work email</label>
                                <div className="relative">
                                    <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="email"
                                        required
                                        autoFocus
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        onBlur={() => recordSaveModalEmailDraft(email, false)}
                                        placeholder="you@yourcompany.com"
                                        className="w-full pl-9 pr-3 py-3 rounded-xl border border-slate-300 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary"
                                    />
                                </div>
                            </div>

                            <div className="flex items-center gap-2.5 pt-1">
                                <button
                                    type="button"
                                    onClick={() => setSaveModalOpen(false)}
                                    className="px-4 py-3 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                                >
                                    Keep testing
                                </button>
                                <button
                                    type="submit"
                                    disabled={loading}
                                    className="flex-1 py-3 px-4 rounded-xl bg-primary text-white text-sm font-extrabold hover:bg-primary/90 flex items-center justify-center gap-2 min-h-[48px] whitespace-nowrap disabled:opacity-60"
                                >
                                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                                    <span>Send 6-digit code &rarr;</span>
                                </button>
                            </div>
                        </form>
                    ) : (
                        <form onSubmit={handleVerifyAndSave} className="space-y-5">
                            <p className="text-sm text-slate-700 leading-relaxed">
                                We emailed a 6-digit verification code to <strong className="text-slate-900">{email}</strong>. Enter it below to save your workspace:
                            </p>

                            <input
                                type="text"
                                inputMode="numeric"
                                required
                                autoFocus
                                maxLength={6}
                                value={otpCode}
                                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                                placeholder="000000"
                                className="w-full text-center font-mono text-3xl font-extrabold tracking-[0.5em] py-3.5 rounded-xl border-2 border-slate-300 text-slate-900 focus:outline-none focus:border-primary"
                            />

                            <div className="flex items-center gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setStep(1)}
                                    className="px-4 py-3 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                                >
                                    &larr; Edit email
                                </button>
                                <button
                                    type="submit"
                                    disabled={loading || otpCode.length !== 6}
                                    className="flex-1 py-3 px-4 rounded-xl bg-emerald-700 text-white text-sm font-extrabold hover:bg-emerald-800 disabled:opacity-60 flex items-center justify-center gap-2 min-h-[48px] whitespace-nowrap"
                                >
                                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                                    <span>Verify &amp; save workspace</span>
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
};
