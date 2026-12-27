import { useState, useRef, useCallback, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
    Upload,
    CheckCircle,
    AlertTriangle,
    XCircle,
    FileText,
    ArrowRight,
    RefreshCw,
    Download,
    Zap,
    Users,
    Package,
} from "lucide-react";
import { importService, ImportPreviewRow, ConfirmedImportRow } from "../services/importService";
import {
    createSampleImportFile,
    downloadSampleImportCsv,
    downloadSampleCustomersCsv,
    downloadSampleProductsCsv,
} from "../utils/sampleImportCsv";
import { toast } from "react-hot-toast";

type RowAction = "use_existing" | "create_new" | "skip";

interface PreviewRowState extends ImportPreviewRow {
    userAction: RowAction;
}

export const ImportPage = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const [isDragging, setIsDragging] = useState(false);
    const [file, setFile] = useState<File | null>(null);
    const [rows, setRows] = useState<PreviewRowState[]>([]);
    const [loading, setLoading] = useState(false);
    const [importing, setImporting] = useState(false);
    const [result, setResult] = useState<{ imported: number; skipped: number; errors: string[] } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        const f = e.dataTransfer.files[0];
        if (f && f.name.endsWith(".csv")) loadFile(f);
        else setError("Please drop a CSV file.");
    }, []);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        if (f) loadFile(f);
    };

    const loadFile = async (f: File) => {
        setFile(f);
        setResult(null);
        setError(null);
        setLoading(true);
        try {
            const data = await importService.preview(f);
            setRows(
                data.rows.map((r) => ({
                    ...r,
                    userAction: r.action,
                }))
            );
        } catch (err: any) {
            setError(err?.response?.data?.Error || err?.message || "Failed to preview file.");
        } finally {
            setLoading(false);
        }
    };

    const loadSampleOneClick = async () => {
        const sample = createSampleImportFile();
        toast.success("Loaded 6-stop sample CSV — review & click Confirm Import below!");
        await loadFile(sample);
    };

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        if (params.get("autoload") === "1" && !file && rows.length === 0) {
            void loadSampleOneClick();
        }
    }, [location.search]);

    const setAction = (rowIndex: number, action: RowAction) => {
        setRows((prev) =>
            prev.map((r) => (r.rowIndex === rowIndex ? { ...r, userAction: action } : r))
        );
    };

    const handleImport = async () => {
        setImporting(true);
        setError(null);
        try {
            const payload: ConfirmedImportRow[] = rows.map((r) => ({
                rowIndex: r.rowIndex,
                action: r.userAction,
                existingCustomerId:
                    r.userAction === "use_existing" ? r.matchedCustomerId : null,
                customerName: r.customerName,
                phone: r.phone,
                fullAddress: r.fullAddress,
                description: r.description,
                scheduledDate: r.scheduledDate,
            }));
            const res = await importService.confirm(payload);
            setResult(res);
            if (res.imported > 0) {
                setRows([]);
                setFile(null);
            }
        } catch (err: any) {
            setError(err?.response?.data?.Error || err?.message || "Import failed.");
        } finally {
            setImporting(false);
        }
    };

    const reset = () => {
        setFile(null);
        setRows([]);
        setResult(null);
        setError(null);
        if (fileRef.current) fileRef.current.value = "";
    };

    const conflictCount = rows.filter((r) => r.conflictReason).length;
    const createCount = rows.filter((r) => r.userAction === "create_new").length;
    const useExistingCount = rows.filter((r) => r.userAction === "use_existing").length;
    const skipCount = rows.filter((r) => r.userAction === "skip").length;

    return (
        <div className="animate-in fade-in duration-500">
            {/* Page Header */}
            <div className="flex justify-between items-center mb-6">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold text-foreground flex items-center gap-2">
                        <Upload className="h-6 w-6 md:h-8 md:w-8 text-primary" />
                        Import / Export
                    </h1>
                    <p className="text-muted-foreground mt-0.5 text-sm">
                        Import Muse CSV files — customers and work orders with duplicate detection.
                    </p>
                </div>
                {(file || result) && (
                    <button
                        onClick={reset}
                        className="flex items-center gap-2 px-4 py-2 rounded-xl border border-border text-sm text-muted-foreground hover:text-foreground hover:border-foreground/30 transition-all"
                    >
                        <RefreshCw className="h-4 w-4" />
                        Start Over
                    </button>
                )}
            </div>

            {/* 1-Click Sample CSV Testing Bar */}
            <div className="mb-5 bg-blue-50/80 border border-blue-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <p className="text-xs font-extrabold uppercase tracking-wider text-primary">
                        Instant 1-Click CSV Test &amp; Template
                    </p>
                    <p className="text-sm text-slate-700 font-medium mt-0.5">
                        Test duplicate-safe customer &amp; work order importing immediately with our 6-job contractor sample CSV, or download the template to fill in your own jobs.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => void loadSampleOneClick()}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs sm:text-sm font-extrabold shadow-xs min-h-[42px] transition-colors"
                    >
                        <Zap className="h-4 w-4" />
                        <span>1-Click Test Sample CSV</span>
                    </button>
                    <button
                        type="button"
                        onClick={downloadSampleImportCsv}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs sm:text-sm font-bold min-h-[42px] transition-colors"
                    >
                        <Download className="h-4 w-4 text-primary" />
                        <span>Download Jobs Sample CSV</span>
                    </button>
                </div>
            </div>

            {/* Dedicated Sample CSV Templates for Customers Only & Products/Catalog */}
            <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                            <Users className="h-4 w-4 text-primary shrink-0" />
                            <span>Customers Sample CSV (Excel-Ready)</span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">
                            Columns: Customer Name, Email, Phone, Street Address, City, State, Tax Number
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                downloadSampleCustomersCsv();
                                toast.success("Downloaded sample-fieldzenpro-customers.csv");
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-bold min-h-[38px]"
                        >
                            <Download className="h-3.5 w-3.5 text-primary" />
                            <span>Sample CSV</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate("/customers?import=1")}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-primary text-white text-xs font-extrabold min-h-[38px]"
                        >
                            <span>Import Customers</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                    </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                            <Package className="h-4 w-4 text-primary shrink-0" />
                            <span>Products &amp; Services Sample CSV (Excel-Ready)</span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">
                            Columns: Item Code, Item Name, Category, Type, Price (USD), Taxable, Description
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                downloadSampleProductsCsv();
                                toast.success("Downloaded sample-fieldzenpro-products.csv");
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-bold min-h-[38px]"
                        >
                            <Download className="h-3.5 w-3.5 text-primary" />
                            <span>Sample CSV</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate("/products?import=1")}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-primary text-white text-xs font-extrabold min-h-[38px]"
                        >
                            <span>Import Products</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                    </div>
                </div>
            </div>

            {/* Success Result */}
            {result && (
                <div className="mb-6 bg-card border border-border rounded-2xl p-6">
                    <div className="flex items-center gap-3 mb-4">
                        <CheckCircle className="h-6 w-6 text-green-500" />
                        <h2 className="text-lg font-semibold text-foreground">Import Complete</h2>
                    </div>
                    <div className="grid grid-cols-3 gap-4 mb-4">
                        <div className="bg-green-500/10 border border-green-500/20 rounded-xl p-4 text-center">
                            <p className="text-2xl font-bold text-green-600">{result.imported}</p>
                            <p className="text-sm text-muted-foreground">Imported</p>
                        </div>
                        <div className="bg-muted border border-border rounded-xl p-4 text-center">
                            <p className="text-2xl font-bold text-foreground">{result.skipped}</p>
                            <p className="text-sm text-muted-foreground">Skipped</p>
                        </div>
                        <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-center">
                            <p className="text-2xl font-bold text-red-600">{result.errors.length}</p>
                            <p className="text-sm text-muted-foreground">Errors</p>
                        </div>
                    </div>
                    {result.errors.length > 0 && (
                        <div className="bg-red-500/5 border border-red-500/20 rounded-xl p-4">
                            <p className="text-sm font-medium text-red-600 mb-2">Errors:</p>
                            {result.errors.map((e, i) => (
                                <p key={i} className="text-xs text-red-500">
                                    {e}
                                </p>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Error Banner */}
            {error && (
                <div className="mb-4 bg-red-500/10 border border-red-500/20 rounded-xl p-4 flex items-center gap-3">
                    <XCircle className="h-5 w-5 text-red-500 flex-shrink-0" />
                    <p className="text-sm text-red-600">{error}</p>
                </div>
            )}

            {/* Drop Zone */}
            {!file && !loading && !result && (
                <div
                    onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    onClick={() => fileRef.current?.click()}
                    className={`border-2 border-dashed rounded-2xl p-16 text-center cursor-pointer transition-all ${
                        isDragging
                            ? "border-primary bg-primary/5"
                            : "border-border hover:border-primary/50 hover:bg-primary/5"
                    }`}
                >
                    <FileText className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                    <p className="text-lg font-semibold text-foreground mb-1">
                        Drop your Muse CSV here
                    </p>
                    <p className="text-sm text-muted-foreground mb-4">
                        or click to browse. Expects columns: Customer Name, Street Address, City, State,
                        Phone, Date, Item, Job Description, Status
                    </p>
                    <div className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-xl font-semibold text-sm">
                        <Upload className="h-4 w-4" />
                        Choose File
                    </div>
                    <input
                        ref={fileRef}
                        type="file"
                        accept=".csv"
                        className="hidden"
                        onChange={handleFileChange}
                    />
                </div>
            )}

            {/* Loading */}
            {loading && (
                <div className="bg-card border border-border rounded-2xl p-16 text-center">
                    <RefreshCw className="h-10 w-10 text-primary animate-spin mx-auto mb-4" />
                    <p className="text-muted-foreground">Analysing CSV and checking for duplicates…</p>
                </div>
            )}

            {/* Preview Table */}
            {rows.length > 0 && !result && (
                <>
                    {/* Summary Bar */}
                    <div className="mb-4 bg-card border border-border rounded-2xl px-5 py-4 flex flex-wrap items-center gap-4">
                        <div className="flex items-center gap-2 text-sm">
                            <FileText className="h-4 w-4 text-muted-foreground" />
                            <span className="font-medium text-foreground">{file?.name}</span>
                            <span className="text-muted-foreground">— {rows.length} rows</span>
                        </div>
                        {conflictCount > 0 && (
                            <span className="inline-flex items-center gap-1.5 bg-orange-500/10 text-orange-600 text-xs font-medium px-3 py-1 rounded-full border border-orange-500/20">
                                <AlertTriangle className="h-3 w-3" />
                                {conflictCount} conflicts
                            </span>
                        )}
                        <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
                            <span className="text-green-600 font-medium">{createCount} new</span>
                            <span>·</span>
                            <span className="text-blue-600 font-medium">{useExistingCount} merge</span>
                            <span>·</span>
                            <span>{skipCount} skip</span>
                        </div>
                    </div>

                    {/* Table */}
                    <div className="bg-card border border-border rounded-2xl overflow-hidden mb-4">
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 border-b border-border">
                                    <tr>
                                        <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Customer</th>
                                        <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Phone</th>
                                        <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Address</th>
                                        <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Description</th>
                                        <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Conflict</th>
                                        <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {rows.map((row) => (
                                        <tr
                                            key={row.rowIndex}
                                            className={`hover:bg-muted/30 transition-colors ${
                                                row.userAction === "skip" ? "opacity-40" : ""
                                            }`}
                                        >
                                            <td className="px-4 py-3 font-medium text-foreground whitespace-nowrap">
                                                {row.customerName}
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                                                {row.phone}
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground max-w-[180px] truncate">
                                                {row.fullAddress}
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground max-w-[200px] truncate">
                                                {row.description}
                                            </td>
                                            <td className="px-4 py-3">
                                                {row.conflictReason ? (
                                                    <div>
                                                        <span className="inline-flex items-center gap-1 bg-orange-500/10 text-orange-600 text-xs font-medium px-2 py-0.5 rounded-full border border-orange-500/20">
                                                            <AlertTriangle className="h-3 w-3" />
                                                            {row.conflictReason}
                                                        </span>
                                                        {row.matchedCustomerName && (
                                                            <p className="text-xs text-muted-foreground mt-1">
                                                                Match: <span className="font-medium">{row.matchedCustomerName}</span>
                                                            </p>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-xs text-muted-foreground">—</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3">
                                                <select
                                                    value={row.userAction}
                                                    onChange={(e) =>
                                                        setAction(row.rowIndex, e.target.value as RowAction)
                                                    }
                                                    className="text-xs bg-background border border-border rounded-lg px-2 py-1.5 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                                                >
                                                    <option value="create_new">➕ Create New</option>
                                                    {row.matchedCustomerId && (
                                                        <option value="use_existing">🔗 Use Existing</option>
                                                    )}
                                                    <option value="skip">⏭ Skip</option>
                                                </select>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Import Button */}
                    <div className="flex justify-end gap-3">
                        <button
                            onClick={reset}
                            className="px-5 py-2.5 rounded-xl border border-border text-sm text-muted-foreground hover:text-foreground hover:border-foreground/30 transition-all"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={handleImport}
                            disabled={importing || rows.filter(r => r.userAction !== "skip").length === 0}
                            className="bg-primary text-primary-foreground px-6 py-2.5 rounded-xl flex items-center gap-2 font-semibold text-sm hover:bg-primary/90 active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                        >
                            {importing ? (
                                <>
                                    <RefreshCw className="h-4 w-4 animate-spin" />
                                    Importing…
                                </>
                            ) : (
                                <>
                                    <Download className="h-4 w-4" />
                                    Import {rows.filter(r => r.userAction !== "skip").length} Records
                                    <ArrowRight className="h-4 w-4" />
                                </>
                            )}
                        </button>
                    </div>
                </>
            )}
        </div>
    );
};
