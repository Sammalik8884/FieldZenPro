import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Briefcase, KeyRound, Loader2, AlertCircle, CheckCircle2, Eye, EyeOff, ArrowRight } from "lucide-react";
import { authService } from "../services/authService";
import { isAxiosError } from "axios";

export const ResetPasswordPage = () => {
    const [searchParams] = useSearchParams();
    const email = searchParams.get("email") || "";
    const token = searchParams.get("token") || "";

    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);

    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState("");
    const [isSuccess, setIsSuccess] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!email || !token) {
            setMessage("Invalid password reset link. Please request a new one.");
            setIsSuccess(false);
            return;
        }
        if (newPassword !== confirmPassword) {
            setMessage("Passwords do not match.");
            setIsSuccess(false);
            return;
        }
        if (newPassword.length < 6) {
            setMessage("Password must be at least 6 characters long.");
            setIsSuccess(false);
            return;
        }

        setLoading(true);
        setMessage("");
        setIsSuccess(false);
        try {
            const res = await authService.resetPassword({ email, token, newPassword });
            setIsSuccess(true);
            setMessage(res.message || "Password has been successfully reset.");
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
                    <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">Create a new password</h1>
                    <p className="text-slate-600 mt-1 text-base">Choose a password you will remember (6+ characters).</p>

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
                            <label className="block text-sm font-bold text-slate-800 mb-1.5">New Password</label>
                            <div className="relative">
                                <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
                                <input
                                    type={showPassword ? "text" : "password"}
                                    required
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    className="w-full bg-white border border-slate-300 rounded-xl pl-11 pr-12 py-3.5 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
                                    placeholder="New password"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 p-1"
                                    aria-label="Show or hide password"
                                >
                                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                                </button>
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-bold text-slate-800 mb-1.5">Confirm Password</label>
                            <div className="relative">
                                <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
                                <input
                                    type={showPassword ? "text" : "password"}
                                    required
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    className="w-full bg-white border border-slate-300 rounded-xl pl-11 pr-4 py-3.5 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
                                    placeholder="Repeat new password"
                                />
                            </div>
                        </div>

                        {!isSuccess ? (
                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full bg-primary text-white font-extrabold text-base py-3.5 rounded-xl hover:bg-primary/90 transition-colors flex items-center justify-center gap-2 min-h-[52px] disabled:opacity-70"
                            >
                                {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <><span>Reset Password</span><ArrowRight className="h-5 w-5" /></>}
                            </button>
                        ) : (
                            <Link
                                to="/login"
                                className="w-full bg-primary text-white font-extrabold text-base py-3.5 rounded-xl hover:bg-primary/90 transition-colors flex items-center justify-center gap-2 min-h-[52px]"
                            >
                                Continue to sign in
                            </Link>
                        )}
                    </form>

                    {!isSuccess && (
                        <p className="mt-6 text-center text-sm text-slate-600">
                            Remember your password?{" "}
                            <Link to="/login" className="text-primary font-bold hover:underline">Back to sign in</Link>
                        </p>
                    )}
                </div>
            </div>
        </div>
    );
};
