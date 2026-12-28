import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useSync } from "../contexts/SyncContext";
import { parseMagicFromUrl } from "../services/guestSandboxStore";
import { recordTrialEntry } from "../services/engagementTracker";
import { Loader2 } from "lucide-react";

export const TryInstantPage = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const { startInstantTrial } = useAuth();
    const { setSimulatedOffline } = useSync();

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const magic = parseMagicFromUrl(location.search);
        startInstantTrial(magic);
        recordTrialEntry(location.search, magic);

        if (params.get("offline") === "1") {
            void setSimulatedOffline(true);
            navigate("/my-jobs", { replace: true });
            return;
        }
        if (params.get("import") === "1" || params.get("autoloadCsv") === "1") {
            navigate("/import?autoload=1", { replace: true });
            return;
        }
        if (params.get("quickbooks") === "1") {
            navigate("/invoices?qb=1", { replace: true });
            return;
        }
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
