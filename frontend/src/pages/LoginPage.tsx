import { useState, useEffect } from "react";
import { useAuth } from "../auth/AuthContext";
import { useNavigate, Link } from "react-router-dom";
import { Briefcase, KeyRound, Mail, AlertCircle, Loader2, X, Eye, EyeOff, ArrowRight, PlayCircle, CheckCircle2 } from "lucide-react";
import { apiClient } from "../services/apiClient";

export const LoginPage = () => {
    const { login, loginStepTwo, isAuthenticated, isGuestSandbox, user } = useAuth();
    const navigate = useNavigate();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    const [step, setStep] = useState<"credentials" | "tenant-selection">("credentials");
    const [tempToken, setTempToken] = useState("");
    const [tenants, setTenants] = useState<{ tenantId: number; companyName: string; userId: string }[]>([]);

    useEffect(() => {
        apiClient.get("/health").catch(() => {});
    }, []);

    const routeForRoles = (roles?: string[]) => {
        const list = Array.isArray(roles) ? roles : [];
        const isTechOnly = list.includes("Technician") && !list.some(r => r === "Admin" || r === "Manager" || r === "SuperAdmin");
        return isTechOnly ? "/my-jobs" : "/app";
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setLoading(true);
        try {
            const data = await login({ email, password });
            if (data && data.requiresTenantSelection) {
                setTempToken(data.tempToken);
                setTenants(data.tenants);
                setStep("tenant-selection");
            } else {
                navigate(routeForRoles(data?.roles), { replace: true });
            }
        } catch (err: any) {
            setError(err?.message || "Invalid email or password.");
        } finally {
            setLoading(false);
        }
    };

    const handleTenantSelect = async (tenantId: number) => {
        setError("");
        setLoading(true);
        try {
            await loginStepTwo(tempToken, tenantId, { email, password });
            navigate("/app");
        } catch (err: any) {
            setError(err?.message || "Failed to enter workspace.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-[100dvh] bg-slate-50 text-slate-900 flex flex-col items-center justify-center px-4 py-8">
            <div className="w-full max-w-md">
                <div className="mb-6 flex items-center justify-between">
                    <a href="/" className="inline-flex items-center gap-2.5 text-decoration-none">
                        <div className="h-10 w-10 rounded-xl bg-primary flex items-center justify-center text-white shadow-xs">
                            <Briefcase className="h-5 w-5" />
                        </div>
                        <span className="text-2xl font-extrabold tracking-tight">
                            <span className="text-primary">Field</span>
                            <span className="text-orange-500">Zen</span>
                            <span className="text-primary">Pro</span>
                        </span>
                    </a>
                    <Link
                        to="/try"
                        className="inline-flex items-center gap-1.5 text-sm font-bold text-primary bg-blue-50 border border-blue-200 px-3.5 py-2 rounded-xl hover:bg-blue-100"
                    >
                        <PlayCircle className="h-4 w-4 text-orange-500" />
                        <span>Try Instantly</span>
                    </Link>
                </div>

                <div className="bg-white border-2 border-slate-200 rounded-2xl p-7 sm:p-8 shadow-sm">
                    {isAuthenticated && !isGuestSandbox && user && step === "credentials" && (
                        <div className="mb-5 p-3.5 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <p className="text-xs font-extrabold text-primary flex items-center gap-1.5">
                                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                                    <span>Signed in on this tab</span>
                                </p>
                                <p className="text-xs text-slate-700 truncate mt-0.5">
                                    {user.email} ({(user.roles || []).join(", ")})
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => navigate(routeForRoles(user.roles))}
                                className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-extrabold shrink-0 hover:bg-primary/90"
                            >
                                Open Workspace &rarr;
                            </button>
                        </div>
                    )}
                    {step === "credentials" ? (
                        <>
                            <div className="mb-6">
                                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">Sign In to Your Shop</h1>
                                <p className="text-slate-600 mt-1 text-base">
                                    Enter your email and password to open your workspace.
                                </p>
                            </div>

                            <form onSubmit={handleSubmit} className="space-y-5">
                                {error && (
                                    <div className="bg-red-50 border border-red-200 text-red-700 text-sm font-semibold p-3.5 rounded-xl flex items-start gap-2.5 relative pr-9">
                                        <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
                                        <span>{error}</span>
                                        <button
                                            type="button"
                                            onClick={() => setError("")}
                                            className="absolute top-3 right-2.5 text-red-500 hover:text-red-800"
                                        >
                                            <X className="h-4 w-4" />
                                        </button>
                                    </div>
                                )}

                                <div className="space-y-4">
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

                                    <div>
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="text-sm font-bold text-slate-800">Password</label>
                                            <Link to="/forgot-password" className="text-sm text-primary font-bold hover:underline">
                                                Forgot password?
                                            </Link>
                                        </div>
                                        <div className="relative">
                                            <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
                                            <input
                                                type={showPassword ? "text" : "password"}
                                                required
                                                value={password}
                                                onChange={(e) => setPassword(e.target.value)}
                                                className="w-full bg-white border border-slate-300 rounded-xl pl-11 pr-12 py-3.5 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
                                                placeholder="Enter your password"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPassword(!showPassword)}
                                                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 p-1"
                                            >
                                                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <button
                                    type="submit"
                                    disabled={loading}
                                    className="w-full bg-primary text-white font-extrabold text-base py-3.5 rounded-xl hover:bg-primary/90 transition-colors flex items-center justify-center gap-2 min-h-[52px]"
                                >
                                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <><span>Sign In</span><ArrowRight className="h-5 w-5" /></>}
                                </button>
                            </form>

                            <div className="mt-6 pt-5 border-t border-slate-200 space-y-3 text-center">
                                <Link
                                    to="/try"
                                    className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-orange-50 border border-orange-200 text-orange-900 font-extrabold text-sm hover:bg-orange-100"
                                >
                                    <span>New here? Test Full Product Without Signing Up &rarr;</span>
                                </Link>
                                <p className="text-sm text-slate-600">
                                    Need a custom workflow engineered for your shop?{" "}
                                    <Link to="/signup?mode=custom" className="text-primary font-bold hover:underline">
                                        Request Custom Build
                                    </Link>
                                </p>
                            </div>
                        </>
                    ) : (
                        <div className="space-y-4">
                            <h2 className="text-2xl font-extrabold text-slate-900">Select Company Workspace</h2>
                            <p className="text-sm text-slate-600">Your email belongs to multiple companies. Choose one to open:</p>
                            <div className="space-y-2.5">
                                {tenants.map((t) => (
                                    <button
                                        key={t.tenantId}
                                        onClick={() => handleTenantSelect(t.tenantId)}
                                        disabled={loading}
                                        className="w-full p-4 rounded-xl border-2 border-slate-200 hover:border-primary hover:bg-blue-50 text-left font-bold text-slate-900 flex items-center justify-between"
                                    >
                                        <span>{t.companyName}</span>
                                        <ArrowRight className="h-5 w-5 text-primary" />
                                    </button>
                                ))}
                            </div>
                            <button
                                type="button"
                                onClick={() => setStep("credentials")}
                                className="w-full py-2.5 text-sm font-bold text-slate-600 hover:text-slate-900"
                            >
                                &larr; Back to Sign In
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
