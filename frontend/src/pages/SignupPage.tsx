import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Mail, Briefcase, Phone, User, Users, FileText, Zap, ShieldCheck, CheckCircle, Play, ArrowRight } from "lucide-react";
import { apiClient } from "../services/apiClient";
import { useAuth } from "../auth/AuthContext";
import { parseMagicFromUrl } from "../services/guestSandboxStore";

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
    const params = new URLSearchParams(location.search);
    const [mode, setMode] = useState<"instant" | "custom">(params.get("mode") === "custom" ? "custom" : "instant");

    const [step, setStep] = useState<1 | 2 | 3>(1);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [otp, setOtp] = useState("");
    const [formData, setFormData] = useState<FormData>({
        companyName: params.get("company") || "",
        contactPerson: params.get("contact") || "",
        email: params.get("email") || "",
        phoneNumber: params.get("phone") || "",
        numberOfUsers: "1-5",
        details: "",
    });

    const handleLaunchInstant = () => {
        const magic = parseMagicFromUrl(location.search);
        startInstantTrial(magic);
        navigate("/dashboard");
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
            <div className="lg:w-5/12 bg-primary p-8 lg:p-14 text-white flex flex-col justify-between">
                <div>
                    <a href="/" className="inline-flex items-center gap-2.5 mb-10 text-decoration-none">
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
                    <p className="text-base text-blue-100 mb-10 leading-relaxed">
                        Zero friction: jump straight into a working 1-screen FieldZenPro workspace immediately, and verify your email with a 2-step code only when you want to save your project.
                    </p>

                    <div className="space-y-5">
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
                                <ShieldCheck className="w-5 h-5 text-emerald-300" />
                            </div>
                            <div>
                                <h3 className="font-bold text-white text-base">Custom Workflow Per Company</h3>
                                <p className="text-blue-100 text-sm mt-0.5">Modules, terminology, and custom job fields configured around how you already work.</p>
                            </div>
                        </div>
                    </div>
                </div>

                <p className="text-xs text-blue-200 mt-8">Plans from $49.99/mo (up to 5 users) &middot; Month-to-month &middot; Cancel anytime</p>
            </div>

            {/* Right Interactive Area */}
            <div className="flex-1 flex flex-col justify-center px-5 py-10 lg:px-16">
                <div className="w-full max-w-xl mx-auto">
                    {/* Mode Switcher */}
                    <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-200/80 rounded-2xl mb-7">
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
                        <div className="bg-white border-2 border-slate-200 rounded-2xl p-8 shadow-sm">
                            <span className="inline-block text-xs font-extrabold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1 rounded-full mb-3">
                                Zero-Friction Access &middot; No Form Required First
                            </span>
                            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mb-3">
                                Open Live FieldZenPro Immediately
                            </h2>
                            <p className="text-slate-600 text-base leading-relaxed mb-6">
                                Click below to enter the full 1-Screen Dispatch Cockpit, Truck Simple Mode, and Muse AI Copilot right now with sample jobs preloaded. When you create or save a project, we will prompt you to save permanently via 2-step email verification.
                            </p>

                            <button
                                type="button"
                                onClick={handleLaunchInstant}
                                className="w-full py-4 px-6 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-lg shadow-md flex items-center justify-center gap-3 transition-all min-h-[58px]"
                            >
                                <Play className="h-5 w-5 fill-current" />
                                <span>Enter Product Workspace Now</span>
                                <ArrowRight className="h-5 w-5" />
                            </button>

                            <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between text-sm text-slate-600 flex-wrap gap-2">
                                <span>Already saved a workspace? <Link to="/login" className="text-primary font-bold hover:underline">Sign in</Link></span>
                                <button type="button" onClick={() => setMode("custom")} className="text-primary font-bold hover:underline">
                                    Or ask our engineers to customize for you &rarr;
                                </button>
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
                                                    <input required name="companyName" value={formData.companyName} onChange={handleChange} className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-base" placeholder="Acumen Service Co" />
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
                                                <textarea required name="details" value={formData.details} onChange={handleChange} rows={3} className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-base resize-none" placeholder="E.g., Simple 1-screen dispatch for 4 mobile repair trucks, equipment serial fields, and quick invoices..." />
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
                                        We sent a verification code to <strong>{formData.email}</strong>.
                                    </p>
                                    {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold">{error}</div>}
                                    <form onSubmit={handleVerifyOtp} className="space-y-4">
                                        <input
                                            type="text"
                                            required
                                            maxLength={6}
                                            value={otp}
                                            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                                            className="w-full text-center text-3xl tracking-[0.6em] py-4 bg-white border-2 border-slate-300 rounded-xl font-mono font-extrabold"
                                            placeholder="000000"
                                        />
                                        <button type="submit" disabled={loading || otp.length !== 6} className="w-full py-3.5 bg-emerald-700 text-white rounded-xl font-extrabold">
                                            {loading ? "Verifying..." : "Confirm & Submit Request"}
                                        </button>
                                    </form>
                                </div>
                            )}

                            {step === 3 && (
                                <div className="text-center py-4 space-y-4">
                                    <div className="w-16 h-16 bg-emerald-50 border border-emerald-200 rounded-full flex items-center justify-center mx-auto">
                                        <CheckCircle className="w-9 h-9 text-emerald-700" />
                                    </div>
                                    <h2 className="text-2xl font-extrabold text-slate-900">Custom Workflow Request Verified!</h2>
                                    <p className="text-slate-600 text-base">
                                        Thank you, <strong>{formData.contactPerson}</strong>. While our engineers review your workflow, you can test the live workspace right now:
                                    </p>
                                    <button type="button" onClick={handleLaunchInstant} className="w-full py-3.5 bg-primary text-white rounded-xl font-extrabold">
                                        Explore Live Product Workspace Now &rarr;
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
