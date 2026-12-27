import { ModalPortal } from "../components/common/ModalPortal";
import { useState, useEffect } from "react";
import { Plus, Shield, Mail, CheckCircle, XCircle, Loader2, Eye, EyeOff, Edit2, Trash2 } from "lucide-react";
import { authService } from "../services/authService";
import { toast } from "react-hot-toast";
import { ConfirmModal } from "../components/common/ConfirmModal";

export const UsersPage = () => {
    const [users, setUsers] = useState<any[]>([]);
    const [roles, setRoles] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);

    // Modal State
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isEditMode, setIsEditMode] = useState(false);
    const [editingUserId, setEditingUserId] = useState<string | null>(null);
    const [formLoading, setFormLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [formData, setFormData] = useState({
        fullName: "",
        email: "",
        password: "",
        role: "Technician",
    });

    const [confirmModal, setConfirmModal] = useState<{
        isOpen: boolean;
        title: string;
        message: string;
        type: "info" | "warning" | "danger";
        confirmText: string;
        onConfirm: () => void;
    }>({
        isOpen: false,
        title: "",
        message: "",
        type: "info",
        confirmText: "Confirm",
        onConfirm: () => {},
    });

    const confirmAction = (
        title: string,
        message: string,
        type: "info" | "warning" | "danger",
        confirmText: string,
        action: () => Promise<void>
    ) => {
        setConfirmModal({
            isOpen: true,
            title,
            message,
            type,
            confirmText,
            onConfirm: async () => {
                setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                await action();
            },
        });
    };

    const fetchData = async () => {
        try {
            setLoading(true);
            const [usersData, rolesData] = await Promise.all([authService.getUsers(), authService.getRoles()]);
            setUsers(usersData);
            const validRoles = ["Technician", "Manager", "Engineer", "Customer", "PhotoUpload"];
            const filteredRoles = validRoles.filter((r: string) => rolesData.includes(r));
            const resolvedRoles = filteredRoles.length > 0 ? filteredRoles : ["Technician", "Manager", "Engineer"];
            setRoles(resolvedRoles);
            const defaultRole = resolvedRoles.includes("Technician") ? "Technician" : resolvedRoles[0];
            setFormData((prev) => ({ ...prev, role: defaultRole }));
        } catch {
            toast.error("Failed to load users or roles. You may not have permission.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const handleOpenModal = () => {
        setIsEditMode(false);
        setEditingUserId(null);
        const defaultRole = roles.includes("Technician") ? "Technician" : roles[0] || "Technician";
        setFormData({
            fullName: "",
            email: "",
            password: "",
            role: defaultRole,
        });
        setIsModalOpen(true);
    };

    const handleEditUser = (user: any) => {
        setIsEditMode(true);
        setEditingUserId(user.id);
        setFormData({
            fullName: user.fullName || "",
            email: user.email || "",
            password: "",
            role: user.roles && user.roles.length > 0 ? user.roles[0] : roles.length > 0 ? roles[0] : "",
        });
        setIsModalOpen(true);
    };

    const handleDeleteUser = (user: any) => {
        confirmAction(
            "Delete User",
            `Are you sure you want to delete ${user.fullName || user.email}? This action cannot be undone.`,
            "danger",
            "Delete",
            async () => {
                try {
                    await authService.deleteUser(user.id);
                    toast.success("User deleted successfully.");
                    fetchData();
                } catch (error: any) {
                    const data = error.response?.data;
                    const msg =
                        data?.error ||
                        data?.Error ||
                        data?.message ||
                        data?.Message ||
                        error.message ||
                        "Failed to delete user.";
                    toast.error(msg);
                }
            }
        );
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormLoading(true);
        try {
            if (isEditMode && editingUserId) {
                await authService.updateUser(editingUserId, formData);
                toast.success("User updated successfully");
            } else {
                const res = await authService.createUser(formData);
                toast.success(res.message || "User created successfully");
            }
            setIsModalOpen(false);
            fetchData();
        } catch (error: any) {
            const status = error.response?.status;
            const data = error.response?.data;
            if (status === 403) {
                toast.error("You don't have permission to modify users.");
            } else if (status === 401) {
                toast.error("Your session has expired. Please log in again.");
            } else {
                const msg =
                    data?.error ||
                    data?.Error ||
                    data?.message ||
                    data?.Message ||
                    (Array.isArray(data?.errors) ? data.errors.join(", ") : null) ||
                    error.message ||
                    "An error occurred.";
                toast.error(msg);
            }
        } finally {
            setFormLoading(false);
        }
    };

    return (
        <>
            <div className="p-3 sm:p-6 lg:p-8 max-w-full overflow-x-hidden animate-in fade-in duration-500">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-5 sm:mb-8">
                    <div className="min-w-0">
                        <h1 className="text-2xl sm:text-3xl font-bold text-foreground">Users &amp; Roles</h1>
                        <p className="text-muted-foreground mt-1 text-xs sm:text-sm">
                            Manage access and roles for your organization.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={handleOpenModal}
                        className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground px-4 py-2.5 rounded-xl font-semibold hover:-translate-y-0.5 transition-all shadow-sm inline-flex items-center justify-center gap-2 shrink-0"
                    >
                        <Plus className="h-5 w-5" />
                        <span>Invite User</span>
                    </button>
                </div>

                <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
                    {/* Mobile Stacked Cards (< 768px) — Zero left-right horizontal scrolling */}
                    <div className="md:hidden divide-y divide-border/50">
                        {loading ? (
                            <div className="px-4 py-12 text-center">
                                <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary opacity-50" />
                            </div>
                        ) : users.length === 0 ? (
                            <div className="px-4 py-12 text-center text-sm text-muted-foreground">No users found.</div>
                        ) : (
                            users.map((user) => (
                                <div key={user.id} className="p-4 space-y-3">
                                    <div className="flex items-start justify-between gap-2.5">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="h-10 w-10 rounded-full bg-gradient-to-br from-primary/20 to-accent/20 border border-border flex items-center justify-center shrink-0">
                                                <span className="font-bold text-primary">
                                                    {user.fullName?.charAt(0) || "U"}
                                                </span>
                                            </div>
                                            <div className="min-w-0">
                                                <div className="font-semibold text-foreground text-sm truncate">
                                                    {user.fullName || "Unnamed User"}
                                                </div>
                                                <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 min-w-0">
                                                    <Mail className="h-3 w-3 shrink-0" />
                                                    <span className="truncate">{user.email}</span>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="shrink-0">
                                            {user.isActive !== false ? (
                                                <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md text-xs font-semibold">
                                                    <CheckCircle className="h-3 w-3" />
                                                    <span>Active</span>
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1 text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded-md text-xs font-semibold">
                                                    <XCircle className="h-3 w-3" />
                                                    <span>Inactive</span>
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                        <div className="flex flex-wrap gap-1.5 min-w-0">
                                            {(user.roles || []).map((role: string) => (
                                                <span
                                                    key={role}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-primary/10 text-primary border border-primary/20"
                                                >
                                                    <Shield className="h-3 w-3 shrink-0" />
                                                    <span>{role}</span>
                                                </span>
                                            ))}
                                            {(!user.roles || user.roles.length === 0) && (
                                                <span className="text-muted-foreground italic text-xs">
                                                    No roles assigned
                                                </span>
                                            )}
                                        </div>

                                        <div className="flex items-center gap-2 ml-auto shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => handleEditUser(user)}
                                                className="min-h-[38px] px-3 py-1.5 border border-border text-foreground hover:bg-secondary/50 rounded-lg transition-colors inline-flex items-center gap-1.5 text-xs font-semibold"
                                                title="Edit User"
                                            >
                                                <Edit2 className="h-3.5 w-3.5 text-primary" />
                                                <span>Edit</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteUser(user)}
                                                className="min-h-[38px] px-2.5 py-1.5 border border-destructive/30 text-destructive hover:bg-destructive/10 rounded-lg transition-colors inline-flex items-center justify-center"
                                                title="Delete User"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>

                    {/* Desktop Table (>= 768px) */}
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="text-xs text-muted-foreground uppercase bg-muted border-b border-border">
                                <tr>
                                    <th className="px-6 py-4 font-medium">User</th>
                                    <th className="px-6 py-4 font-medium">Role(s)</th>
                                    <th className="px-6 py-4 font-medium text-center">Status</th>
                                    <th className="px-6 py-4 font-medium text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border/30">
                                {loading ? (
                                    <tr>
                                        <td colSpan={4} className="px-6 py-12 text-center">
                                            <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary opacity-50" />
                                        </td>
                                    </tr>
                                ) : users.length === 0 ? (
                                    <tr>
                                        <td colSpan={4} className="px-6 py-12 text-center text-muted-foreground">
                                            No users found.
                                        </td>
                                    </tr>
                                ) : (
                                    users.map((user) => (
                                        <tr key={user.id} className="hover:bg-muted transition-colors group">
                                            <td className="px-6 py-4">
                                                <div className="flex items-center space-x-3">
                                                    <div className="h-10 w-10 rounded-full bg-gradient-to-br from-primary/20 to-accent/20 border border-border flex items-center justify-center shrink-0">
                                                        <span className="font-bold text-primary">
                                                            {user.fullName?.charAt(0) || "U"}
                                                        </span>
                                                    </div>
                                                    <div className="flex flex-col">
                                                        <span className="font-medium text-foreground">
                                                            {user.fullName || "Unnamed User"}
                                                        </span>
                                                        <span className="text-xs text-muted-foreground flex items-center mt-0.5">
                                                            <Mail className="h-3 w-3 mr-1" />
                                                            {user.email}
                                                        </span>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex flex-wrap gap-2">
                                                    {(user.roles || []).map((role: string) => (
                                                        <span
                                                            key={role}
                                                            className="flex items-center space-x-1 px-2.5 py-1 rounded-full text-xs font-medium bg-primary/10 text-primary border border-primary/20"
                                                        >
                                                            <Shield className="h-3 w-3" />
                                                            <span>{role}</span>
                                                        </span>
                                                    ))}
                                                    {(!user.roles || user.roles.length === 0) && (
                                                        <span className="text-muted-foreground italic text-xs">
                                                            No roles assigned
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-center">
                                                {user.isActive !== false ? (
                                                    <span className="inline-flex items-center space-x-1 text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded-md text-xs font-medium">
                                                        <CheckCircle className="h-3 w-3" />
                                                        <span>Active</span>
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center space-x-1 text-red-700 bg-red-50 border border-red-200 px-2 py-1 rounded-md text-xs font-medium">
                                                        <XCircle className="h-3 w-3" />
                                                        <span>Inactive</span>
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex justify-end space-x-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleEditUser(user)}
                                                        className="p-2 border border-border text-muted-foreground hover:bg-secondary/50 rounded-lg transition-colors flex items-center space-x-1"
                                                        title="Edit User"
                                                    >
                                                        <Edit2 className="h-4 w-4" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteUser(user)}
                                                        className="p-2 border border-destructive/30 text-destructive hover:bg-destructive/10 rounded-lg transition-colors flex items-center space-x-1"
                                                        title="Delete User"
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {/* Add/Edit Modal */}
            {isModalOpen && (
                <ModalPortal>
                    <div className="fixed inset-0 z-[200] p-4 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
                        <div className="bg-card border border-border w-full max-w-md rounded-2xl shadow-2xl overflow-hidden relative">
                            <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-primary to-accent" />
                            <div className="p-5 sm:p-6">
                                <h2 className="text-xl font-bold mb-5 flex items-center gap-2">
                                    <Shield className="h-5 w-5 text-primary" />
                                    {isEditMode ? "Edit User" : "Add New User"}
                                </h2>

                                <form onSubmit={handleSubmit} className="space-y-4">
                                    <div>
                                        <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                            Full Name *
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={formData.fullName}
                                            onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                                            className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary"
                                            placeholder="John Doe"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                            Email Address *
                                        </label>
                                        <input
                                            type="email"
                                            required
                                            value={formData.email}
                                            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                            className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary"
                                            placeholder="john@example.com"
                                        />
                                    </div>
                                    {!isEditMode && (
                                        <div>
                                            <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                                Temporary Password *
                                            </label>
                                            <div className="relative group">
                                                <input
                                                    type={showPassword ? "text" : "password"}
                                                    required
                                                    minLength={6}
                                                    value={formData.password}
                                                    onChange={(e) =>
                                                        setFormData({ ...formData, password: e.target.value })
                                                    }
                                                    className="w-full bg-background border border-border rounded-lg pl-3 pr-10 py-2 text-sm focus:outline-none focus:border-primary"
                                                    placeholder="Min 6 chars, 1 uppercase, 1 symbol"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setShowPassword(!showPassword)}
                                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-1"
                                                >
                                                    {showPassword ? (
                                                        <EyeOff className="h-4 w-4" />
                                                    ) : (
                                                        <Eye className="h-4 w-4" />
                                                    )}
                                                </button>
                                            </div>
                                            <p className="text-[10px] text-muted-foreground mt-1">
                                                Password must contain an uppercase letter, lowercase letter, number, and special character.
                                            </p>
                                        </div>
                                    )}
                                    <div>
                                        <label className="text-xs font-semibold text-muted-foreground mb-1 block">
                                            Assign Role *
                                        </label>
                                        <select
                                            required
                                            value={formData.role}
                                            onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                                            className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary"
                                        >
                                            <option value="" disabled>
                                                Select a role...
                                            </option>
                                            {roles.map((role) => (
                                                <option key={role} value={role}>
                                                    {role}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div className="flex justify-end space-x-3 pt-4 mt-6 border-t border-border">
                                        <button
                                            type="button"
                                            onClick={() => setIsModalOpen(false)}
                                            className="px-4 py-2 text-sm font-medium hover:bg-muted rounded-lg transition-colors"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={formLoading}
                                            className="px-4 py-2 text-sm font-medium bg-primary text-primary-foreground rounded-lg hover:-translate-y-0.5 transition-transform flex items-center space-x-2"
                                        >
                                            {formLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                                            <span>{isEditMode ? "Save Changes" : "Create User"}</span>
                                        </button>
                                    </div>
                                </form>
                            </div>
                        </div>
                    </div>
                </ModalPortal>
            )}

            <ConfirmModal
                isOpen={confirmModal.isOpen}
                title={confirmModal.title}
                message={confirmModal.message}
                type={confirmModal.type}
                confirmText={confirmModal.confirmText}
                onConfirm={confirmModal.onConfirm}
                onCancel={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
            />
        </>
    );
};
