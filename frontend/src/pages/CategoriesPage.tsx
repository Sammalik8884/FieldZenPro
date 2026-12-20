import { ModalPortal } from "../components/common/ModalPortal";
import { useState, useEffect } from "react";
import { FolderTree, Plus, Edit, Trash2, Loader2, Search, Package, Wrench, X } from "lucide-react";
import { categoryService } from "../services/categoryService";
import { CategoryDto, CreateCategoryDto } from "../types/category";
import { toast } from "react-hot-toast";
import { ConfirmModal } from "../components/common/ConfirmModal";

export const CategoriesPage = () => {
    const [categories, setCategories] = useState<CategoryDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [typeFilter, setTypeFilter] = useState<"all" | "Material" | "Service">("all");

    const [confirmModal, setConfirmModal] = useState<{
        isOpen: boolean;
        title: string;
        message: string;
        type: "info" | "warning" | "danger";
        onConfirm: () => void;
    }>({ isOpen: false, title: "", message: "", type: "info", onConfirm: () => {} });

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [formLoading, setFormLoading] = useState(false);
    const [editingCategory, setEditingCategory] = useState<CategoryDto | null>(null);
    const [formData, setFormData] = useState<CreateCategoryDto>({
        name: "",
        description: "",
        categoryType: "Material",
    });

    const fetchCategories = async () => {
        try {
            setLoading(true);
            const data = await categoryService.getAll();
            setCategories(Array.isArray(data) ? data : []);
        } catch {
            toast.error("Failed to load categories.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchCategories();
    }, []);

    const normalizedType = (c: CategoryDto): "Material" | "Service" =>
        (c.categoryType || "Material").toLowerCase() === "service" ? "Service" : "Material";

    const materialCount = categories.filter((c) => normalizedType(c) === "Material").length;
    const serviceCount = categories.filter((c) => normalizedType(c) === "Service").length;

    const filteredCategories = categories.filter((c) => {
        const cType = normalizedType(c);
        if (typeFilter !== "all" && cType !== typeFilter) return false;
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
            c.name.toLowerCase().includes(q) ||
            (c.description || "").toLowerCase().includes(q) ||
            cType.toLowerCase().includes(q)
        );
    });

    const handleOpenModal = (category?: CategoryDto) => {
        if (category) {
            setEditingCategory(category);
            setFormData({
                name: category.name,
                description: category.description || "",
                categoryType: normalizedType(category),
            });
        } else {
            setEditingCategory(null);
            setFormData({ name: "", description: "", categoryType: "Material" });
        }
        setIsModalOpen(true);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormLoading(true);
        try {
            if (editingCategory) {
                await categoryService.update(editingCategory.id, formData);
                toast.success("Category updated successfully");
            } else {
                await categoryService.create(formData);
                toast.success("Category created successfully");
            }
            setIsModalOpen(false);
            fetchCategories();
        } catch (error: any) {
            toast.error(error.response?.data?.Error || error.response?.data?.Message || "Error saving category");
        } finally {
            setFormLoading(false);
        }
    };

    const handleDelete = (id: number) => {
        setConfirmModal({
            isOpen: true,
            title: "Delete Category",
            message: "Are you sure you want to delete this category? Products linked to this category may prevent deletion.",
            type: "danger",
            onConfirm: async () => {
                setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                try {
                    await categoryService.delete(id);
                    toast.success("Category deleted successfully");
                    fetchCategories();
                } catch {
                    toast.error("Failed to delete category. It may be linked to existing products or services.");
                }
            },
        });
    };

    return (
        <div className="max-w-6xl mx-auto space-y-4 pb-16 md:pb-4 animate-in fade-in duration-300">
            {/* Compact Responsive Header */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <div className="h-9 w-9 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
                            <FolderTree className="h-5 w-5 text-primary" />
                        </div>
                        <div>
                            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 leading-tight">
                                Product &amp; Service Categories
                            </h1>
                            <p className="text-xs sm:text-sm text-slate-600">
                                Organize truck parts, materials, and labor services for fast invoice &amp; job selection.
                            </p>
                        </div>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={() => handleOpenModal()}
                    className="bg-primary hover:bg-primary/90 text-white px-4 py-2.5 rounded-xl font-extrabold text-sm shadow-xs flex items-center justify-center gap-2 min-h-[44px] shrink-0 transition-colors"
                >
                    <Plus className="h-4 w-4" />
                    <span>+ Add Category</span>
                </button>
            </div>

            {/* Filter Pills + Search Toolbar (Zero overflow on 360px mobile & 1366px Chromebooks) */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <div className="p-3.5 sm:p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {([
                            { key: "all", label: "All Categories", count: categories.length },
                            { key: "Material", label: "Materials & Parts", count: materialCount },
                            { key: "Service", label: "Labor & Services", count: serviceCount },
                        ] as const).map((pill) => {
                            const active = typeFilter === pill.key;
                            return (
                                <button
                                    key={pill.key}
                                    type="button"
                                    onClick={() => setTypeFilter(pill.key)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors min-h-[36px] inline-flex items-center gap-1.5 ${
                                        active
                                            ? "bg-primary text-white border-primary"
                                            : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                                    }`}
                                >
                                    <span>{pill.label}</span>
                                    <span
                                        className={`px-1.5 py-0.5 rounded-full text-[11px] font-mono ${
                                            active ? "bg-white/20 text-white" : "bg-white text-slate-600 border border-slate-200"
                                        }`}
                                    >
                                        {pill.count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="relative w-full md:w-72">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                            type="text"
                            placeholder="Search category or description..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="bg-slate-50 focus:bg-white border border-slate-300 text-sm text-slate-900 rounded-xl pl-9 pr-8 py-2.5 w-full focus:outline-none focus:border-primary min-h-[42px]"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery("")}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                                aria-label="Clear search"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        )}
                    </div>
                </div>

                {loading ? (
                    <div className="py-12 flex justify-center items-center">
                        <Loader2 className="h-8 w-8 animate-spin text-primary" />
                    </div>
                ) : filteredCategories.length === 0 ? (
                    <div className="p-10 text-center space-y-3">
                        <FolderTree className="h-10 w-10 text-slate-300 mx-auto" />
                        <p className="text-sm font-bold text-slate-700">
                            {searchQuery || typeFilter !== "all"
                                ? "No categories match your current filter."
                                : "No categories created yet."}
                        </p>
                        <button
                            type="button"
                            onClick={() => handleOpenModal()}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-50 text-primary border border-blue-200 text-xs font-extrabold hover:bg-blue-100"
                        >
                            <Plus className="h-4 w-4" />
                            <span>Create First Category</span>
                        </button>
                    </div>
                ) : (
                    <>
                        {/* Mobile Card List (360px - 767px) */}
                        <div className="block md:hidden divide-y divide-slate-200">
                            {filteredCategories.map((category) => {
                                const cType = normalizedType(category);
                                const isService = cType === "Service";
                                return (
                                    <div key={category.id} className="p-4 space-y-2.5">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    {isService ? (
                                                        <Wrench className="h-4 w-4 text-purple-700 shrink-0" />
                                                    ) : (
                                                        <Package className="h-4 w-4 text-primary shrink-0" />
                                                    )}
                                                    <span className="font-extrabold text-base text-slate-900 break-words">
                                                        {category.name}
                                                    </span>
                                                </div>
                                                <p className="text-xs text-slate-600 mt-1">
                                                    {category.description || "No description provided."}
                                                </p>
                                            </div>
                                            <span
                                                className={`text-xs font-extrabold px-2.5 py-1 rounded-full border shrink-0 ${
                                                    isService
                                                        ? "bg-purple-50 text-purple-800 border-purple-200"
                                                        : "bg-blue-50 text-primary border-blue-200"
                                                }`}
                                            >
                                                {isService ? "Service" : "Material"}
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 pt-1">
                                            <button
                                                type="button"
                                                onClick={() => handleOpenModal(category)}
                                                className="min-h-[42px] px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 text-primary text-xs font-extrabold flex items-center justify-center gap-1.5 active:scale-95 transition-transform"
                                            >
                                                <Edit className="h-3.5 w-3.5" />
                                                <span>Edit</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDelete(category.id)}
                                                className="min-h-[42px] px-3 py-2 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-extrabold flex items-center justify-center gap-1.5 active:scale-95 transition-transform"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                                <span>Delete</span>
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {/* Chromebook & Desktop Compact Table (768px+) */}
                        <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-sm text-left">
                                <thead className="text-xs text-slate-600 font-extrabold uppercase tracking-wider bg-slate-50 border-b border-slate-200">
                                    <tr>
                                        <th className="px-5 py-3">Category Name</th>
                                        <th className="px-4 py-3 w-36">Type</th>
                                        <th className="px-4 py-3">Description</th>
                                        <th className="px-5 py-3 w-44 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200">
                                    {filteredCategories.map((category) => {
                                        const cType = normalizedType(category);
                                        const isService = cType === "Service";
                                        return (
                                            <tr key={category.id} className="hover:bg-slate-50/80 transition-colors">
                                                <td className="px-5 py-3 font-bold text-slate-900">
                                                    <div className="flex items-center gap-2.5">
                                                        {isService ? (
                                                            <Wrench className="h-4 w-4 text-purple-700 shrink-0" />
                                                        ) : (
                                                            <Package className="h-4 w-4 text-primary shrink-0" />
                                                        )}
                                                        <span>{category.name}</span>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <span
                                                        className={`inline-flex items-center text-xs font-extrabold px-2.5 py-0.5 rounded-full border ${
                                                            isService
                                                                ? "bg-purple-50 text-purple-800 border-purple-200"
                                                                : "bg-blue-50 text-primary border-blue-200"
                                                        }`}
                                                    >
                                                        {isService ? "Service" : "Material"}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3 text-slate-600 max-w-md truncate">
                                                    {category.description || "—"}
                                                </td>
                                                <td className="px-5 py-3 text-right">
                                                    <div className="inline-flex items-center justify-end gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenModal(category)}
                                                            className="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-primary text-xs font-extrabold inline-flex items-center gap-1 transition-colors min-h-[34px]"
                                                        >
                                                            <Edit className="h-3.5 w-3.5" />
                                                            <span>Edit</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDelete(category.id)}
                                                            className="px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-extrabold inline-flex items-center gap-1 transition-colors min-h-[34px]"
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                            <span>Delete</span>
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </>
                )}
            </div>

            {/* Clean Light-Theme Add / Edit Category Modal */}
            {isModalOpen && (
                <ModalPortal>
                    <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
                        <div className="bg-white border border-slate-300 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
                            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                                    <FolderTree className="h-5 w-5 text-primary" />
                                    <span>{editingCategory ? "Edit Category" : "Add New Category"}</span>
                                </h2>
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                                >
                                    <X className="h-5 w-5" />
                                </button>
                            </div>

                            <form onSubmit={handleSubmit} className="p-5 space-y-4">
                                <div>
                                    <label className="text-xs font-extrabold text-slate-700 mb-1 block">
                                        Category Name *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={formData.name}
                                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                        className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-primary min-h-[44px]"
                                        placeholder="e.g. HVAC Parts, Diagnostic Labor, Plumbing"
                                    />
                                </div>

                                <div>
                                    <label className="text-xs font-extrabold text-slate-700 mb-1 block">
                                        Category Type *
                                    </label>
                                    <select
                                        value={formData.categoryType}
                                        onChange={(e) => setFormData({ ...formData, categoryType: e.target.value })}
                                        className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:outline-none focus:border-primary min-h-[44px]"
                                    >
                                        <option value="Material">Material (Parts / Products)</option>
                                        <option value="Service">Service (Labor / Services)</option>
                                    </select>
                                    <p className="text-xs text-slate-500 mt-1">
                                        Material categories appear in the Parts picker; Service categories appear in the Services picker.
                                    </p>
                                </div>

                                <div>
                                    <label className="text-xs font-extrabold text-slate-700 mb-1 block">
                                        Description (Optional)
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={formData.description}
                                        onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                                        placeholder="Brief summary of items in this folder..."
                                        className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-primary resize-none"
                                    />
                                </div>

                                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
                                    <button
                                        type="button"
                                        onClick={() => setIsModalOpen(false)}
                                        className="px-4 py-2.5 text-sm font-bold text-slate-700 border border-slate-300 hover:bg-slate-100 rounded-xl transition-colors min-h-[42px]"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={formLoading}
                                        className="px-5 py-2.5 text-sm font-extrabold bg-primary hover:bg-primary/90 text-white rounded-xl transition-colors flex items-center gap-2 min-h-[42px] disabled:opacity-50"
                                    >
                                        {formLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                                        <span>Save Category</span>
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </ModalPortal>
            )}

            <ConfirmModal
                isOpen={confirmModal.isOpen}
                title={confirmModal.title}
                message={confirmModal.message}
                type={confirmModal.type}
                confirmText="Delete"
                onConfirm={confirmModal.onConfirm}
                onCancel={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
            />
        </div>
    );
};
