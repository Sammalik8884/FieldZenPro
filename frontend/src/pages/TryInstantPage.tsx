import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { parseMagicFromUrl } from "../services/guestSandboxStore";
import { Loader2 } from "lucide-react";

export const TryInstantPage = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const { startInstantTrial } = useAuth();

    useEffect(() => {
        const magic = parseMagicFromUrl(location.search);
        startInstantTrial(magic);
        navigate("/dashboard", { replace: true });
    }, [location.search]);

    return (
        <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6 text-center">
            <Loader2 className="h-10 w-10 animate-spin text-primary mb-4" />
            <h1 className="text-2xl font-extrabold text-slate-900">Opening Your Instant FieldZenPro Workspace...</h1>
            <p className="text-slate-600 mt-1">Zero signup forms upfront. Verify your email only when you choose to save.</p>
        </div>
    );
};
