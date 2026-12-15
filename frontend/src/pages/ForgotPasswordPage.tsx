import { useState } from "react";
import { Link } from "react-router-dom";
import { Briefcase, Mail, Loader2, AlertCircle, CheckCircle2, ArrowRight } from "lucide-react";
import { authService } from "../services/authService";
import { isAxiosError } from "axios";

export const ForgotPasswordPage = () => {
    const [email, setEmail] = useState("");
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState("");
    const [isSuccess, setIsSuccess] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setMessage("");
        setIsSuccess(false);
        try {
            const res = await authService.forgotPassword({ email });
            setIsSuccess(true);
            setMessage(res.message || "Reset link has been sent to your inbox.");
        } catch (error: any) {
            setIsSuccess(false);
            if (isAxiosError(error) && error.response?.data?.error) {
                setMessage(error.response.data.error);
            } else {
                setMessage("An error occurred. Please try again later.");
            }
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-[100dvh] bg-slate-50 text-slate-900 flex flex-col items-center justify-center px-4 py-8">
            <div className="w-full max-w-md">
                <a href="/" className="mb-6 inline-flex items-center gap-2.5">
                    <div className="h-10 w-10 rounded-xl bg-primary flex items-center justify-center text-white">
                        <Briefcase className="h-5 w-5" />
                    </div>
                    <span className="text-2xl font-extrabold tracking-tight">
                        <span className="text-primary">Field</span>
                        <span className="text-orange-500">Zen</span>
                        <span className="text-primary">Pro</span>
                    </span>
                </a>

                <div className="bg-white border-2 border-slate-200 rounded-2xl p-7 sm:p-8 shadow-sm">
                    <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">Reset your password</h1>
                    <p className="text-slate-600 mt-1 text-base">Enter your email and we will send you a reset link.</p>

                    <form onSubmit={handleSubmit} className="space-y-5 mt-6">
                        {message && (
                            <div
                                className={`border text-sm font-semibold p-3.5 rounded-xl flex items-start gap-2.5 ${
                                    isSuccess ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-red-50 border-red-200 text-red-700"
                                }`}
                            >
                                {isSuccess ? <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" /> : <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />}
                                <span>{message}</span>
                            </div>
                        )}

                        <div>
                            <label className="block text-sm font-bold text-slate-800 mb-1.5">Email Address</label>
                            <div className="relative">
                                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
                                <input
                                    type="email"
                                    required
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="w-full bg-white border border-slate-300 rounded-xl pl-11 pr-4 py-3.5 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
                                    placeholder="you@yourcompany.com"
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full bg-primary text-white font-extrabold text-base py-3.5 rounded-xl hover:bg-primary/90 transition-colors flex items-center justify-center gap-2 min-h-[52px] disabled:opacity-70"
                        >
                            {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <><span>Send Reset Link</span><ArrowRight className="h-5 w-5" /></>}
                        </button>
                    </form>

                    <p className="mt-6 text-center text-sm text-slate-600">
                        Remember your password?{" "}
                        <Link to="/login" className="text-primary font-bold hover:underline">Back to sign in</Link>
                    </p>
                </div>
            </div>
        </div>
    );
};
