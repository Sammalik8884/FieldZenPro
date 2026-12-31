import { ModalPortal } from "../components/common/ModalPortal";
import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Plus, Edit, Trash2, Loader2, Search, Users, Phone, Mail, MapPin, UserX, UserCheck, Upload, MessageSquare, Download, Zap, CheckCircle2, X } from "lucide-react";
import { StatCard } from "../components/dashboard/StatCard";
import { customerService } from "../services/customerService";
import { CustomerDto, CreateCustomerDto } from "../types/customer";
import { ConfirmModal } from "../components/common/ConfirmModal";
import { CustomerSmsDrawer } from "../components/CustomerSmsDrawer";
import { createSampleCustomersFile, downloadSampleCustomersCsv } from "../utils/sampleImportCsv";
import { toast } from "react-hot-toast";

export const CustomersPage = () => {
 const navigate = useNavigate();
 const location = useLocation();
 const [customers, setCustomers] = useState<CustomerDto[]>([]);
 const [loading, setLoading] = useState(true);
 const [searchQuery, setSearchQuery] = useState("");
 const [isImportModalOpen, setIsImportModalOpen] = useState(false);
 const [importFile, setImportFile] = useState<File | null>(null);
 const [importLoading, setImportLoading] = useState(false);

 // Modal State
 const [isModalOpen, setIsModalOpen] = useState(false);
 const [formLoading, setFormLoading] = useState(false);
 const [editingCustomer, setEditingCustomer] = useState<CustomerDto | null>(null);
 const [smsTarget, setSmsTarget] = useState<CustomerDto | null>(null);
 const [formData, setFormData] = useState<CreateCustomerDto>({
  name: "",
  email: "",
  phone: "",
  altPhone: "",
  address: "",
  taxNumber: ""
 });

 const [confirmModal, setConfirmModal] = useState<{ isOpen: boolean; title: string; message: string; type: 'info' | 'warning' | 'danger'; onConfirm: () => void }>({ isOpen: false, title: "", message: "", type: "info", onConfirm: () => { } });

 const confirmAction = (title: string, message: string, type: 'info' | 'warning' | 'danger', action: () => Promise<void>) => {
  setConfirmModal({
   isOpen: true, title, message, type,
   onConfirm: async () => {
    setConfirmModal(prev => ({ ...prev, isOpen: false }));
    await action();
   }
  });
 };

 const fetchCustomers = async () => {
  try {
   setLoading(true);
   const data = await customerService.getAll();
   setCustomers(data);
  } catch (error) {
   toast.error("Failed to load customers.");
  } finally {
   setLoading(false);
  }
 };

 useEffect(() => {
  fetchCustomers();
 }, []);

 useEffect(() => {
  const params = new URLSearchParams(location.search);
  if (params.get("import") === "1") {
   setIsImportModalOpen(true);
  }
 }, [location.search]);

 const handleCustomerImportSubmit = async (e: React.FormEvent) => {
  e.preventDefault();
  if (!importFile) {
   toast.error("Please choose a CSV or Excel file (or click 1-Click Load Sample).");
   return;
  }
  setImportLoading(true);
  try {
   const res = await customerService.importFile(importFile);
   toast.success(res.message || "Customers imported successfully");
   setIsImportModalOpen(false);
   setImportFile(null);
   fetchCustomers();
  } catch (error: any) {
   toast.error(error.response?.data?.Error || error.response?.data?.error || error.message || "Failed to import customers");
  } finally {
   setImportLoading(false);
  }
 };

 const filteredCustomers = customers.filter(c =>
  c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
  c.email.toLowerCase().includes(searchQuery.toLowerCase())
 );

 const handleOpenModal = (customer?: CustomerDto) => {
  if (customer) {
   setEditingCustomer(customer);
   setFormData({
    name: customer.name,
    email: customer.email,
    phone: customer.phone || "",
    altPhone: (customer as any).altPhone || "",
    address: customer.address || "",
    taxNumber: ""
   });
  } else {
   setEditingCustomer(null);
   setFormData({ name: "", email: "", phone: "", altPhone: "", address: "", taxNumber: "" });
  }
  setIsModalOpen(true);
 };

 const handleSubmit = async (e: React.FormEvent) => {
  e.preventDefault();
  setFormLoading(true);
  try {
   if (editingCustomer) {
    await customerService.update(editingCustomer.id, formData);
    toast.success("Customer updated successfully");
   } else {
    await customerService.create(formData);
    toast.success("Customer created successfully");
   }
   setIsModalOpen(false);
   fetchCustomers();
  } catch (error: any) {
   toast.error(error.response?.data?.Error || error.response?.data?.Message || "Error saving customer");
  } finally {
   setFormLoading(false);
  }
 };

 const handleToggleActive = (customer: CustomerDto) => {
  const isInactive = customer.isActive === false;
  const title = isInactive ? 'Activate Customer' : 'Deactivate Customer';
  const msg = isInactive
   ? customer.name + ' will be selectable on new jobs again.'
   : 'Deactivate ' + customer.name + '? Their history is preserved. They will not appear in new job selections.';
  confirmAction(title, msg, isInactive ? 'info' : 'warning', async () => {
   try {
    if (isInactive) {
     await customerService.activate(customer.id);
     toast.success(customer.name + ' reactivated.');
    } else {
     await customerService.deactivate(customer.id);
     toast.success(customer.name + ' deactivated.');
    }
    fetchCustomers();
   } catch (error: any) {
    toast.error(error.response?.data?.Error || error.message || 'Error updating customer status');
   }
  });
 };

 const handleDelete = (id: number) => {
  confirmAction("Delete Customer", "Are you sure you want to delete this customer? This action cannot be undone.", "danger", async () => {
   try {
    await customerService.delete(id);
    toast.success("Customer deleted successfully");
    fetchCustomers();
   } catch (error: any) {
    const bodyStr = typeof error.response?.data === 'object' ? JSON.stringify(error.response?.data) : error.response?.data;
    const errorMsg = error.response?.data?.Error || error.response?.data?.error || bodyStr || error.message;
    toast.error(errorMsg);
   }
  });
 };

 return (
  <>
  <div className="animate-in fade-in duration-500">
   {/* Page Header */}
   <div className="flex justify-between items-center mb-6">
    <div>
     <h1 className="text-2xl md:text-3xl font-bold text-foreground">Customers</h1>
     <p className="text-muted-foreground mt-0.5 text-sm">Manage your client base and contacts.</p>
    </div>
    <div className="flex items-center gap-2">
     <button
      type="button"
      onClick={() => setIsImportModalOpen(true)}
      className="bg-white border border-slate-300 text-slate-800 px-3 py-2 md:px-4 md:py-2.5 rounded-xl font-bold hover:bg-slate-50 active:scale-95 transition-all shadow-xs flex items-center gap-2 min-h-[44px] text-xs sm:text-sm"
     >
      <Upload className="h-4 w-4 text-primary" />
      <span>Import CSV</span>
     </button>
     <button
      onClick={() => handleOpenModal()}
      className="bg-primary text-primary-foreground px-3 py-2 md:px-4 md:py-2.5 rounded-xl font-medium hover:bg-primary/90 active:scale-95 transition-all shadow-sm flex items-center gap-2 min-h-[44px]"
     >
      <Plus className="h-5 w-5" />
      <span className="hidden sm:inline">Add Customer</span>
     </button>
    </div>
   </div>

   {/* Stats */}
   <div className="mb-6 grid gap-4 grid-cols-1 md:grid-cols-3 lg:grid-cols-4">
    <StatCard
     title="Total Customers"
     value={customers.length}
     subtitle="Registered accounts"
     icon={Users}
     href="#"
     accentColor="blue"
    />
   </div>

   {/* Search */}
   <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
    <div className="p-4 border-b border-border">
     <div className="relative">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
      <input
       type="text"
       placeholder="Search customers..."
       value={searchQuery}
       onChange={(e) => setSearchQuery(e.target.value)}
       className="bg-background/50 border border-border text-sm rounded-xl pl-9 pr-4 py-2.5 w-full focus:outline-none focus:ring-2 focus:ring-primary/40 min-h-[44px]"
      />
     </div>
    </div>

    {loading ? (
     <div className="flex justify-center p-12">
      <Loader2 className="h-8 w-8 animate-spin text-primary opacity-50" />
     </div>
    ) : filteredCustomers.length === 0 ? (
     <div className="p-12 text-center text-muted-foreground">
      <Users className="h-12 w-12 mx-auto mb-3 opacity-20" />
      <p className="font-medium">No customers found</p>
      <p className="text-sm mt-1">Try adjusting your search or add a new customer.</p>
     </div>
    ) : (
     <>
      {/* Mobile & Tablet Card List (< 1024px) — Stacked Details + Clean Action Row (Zero Overlap) */}
      <div className="block lg:hidden divide-y divide-border/40">
       {filteredCustomers.map((customer) => (
        <div key={customer.id} className="p-4 hover:bg-muted/30 transition-colors">
         <div className="w-full min-w-0">
          <div className="flex items-start justify-between gap-2">
           <p className="font-bold text-base text-foreground break-words leading-snug min-w-0 flex-1">
            {customer.name}
           </p>
           {customer.isActive === false && (
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-500/10 text-red-600 border border-red-500/20 shrink-0">
             Inactive
            </span>
           )}
          </div>
          {customer.email && (
           <div className="flex items-center gap-1.5 mt-1.5 min-w-0">
            <Mail className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <p className="text-sm text-muted-foreground break-all min-w-0">{customer.email}</p>
           </div>
          )}
          {customer.phone && (
           <div className="flex items-center gap-1.5 mt-1 min-w-0">
            <Phone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <a href={`tel:${customer.phone}`} className="text-sm font-medium text-primary break-words" onClick={e => e.stopPropagation()}>
             {customer.phone}
            </a>
           </div>
          )}
          {customer.address && (
           <div className="flex items-start gap-1.5 mt-1 min-w-0">
            <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" />
            <p className="text-xs text-muted-foreground break-words min-w-0">{customer.address}</p>
           </div>
          )}
         </div>

         <div className="mt-3 pt-3 border-t border-border/40 flex flex-wrap items-center gap-2">
          <button
           type="button"
           onClick={() => setSmsTarget(customer)}
           title="2-Way SMS"
           className="px-3 py-2 border border-blue-500/30 bg-blue-50/60 text-primary hover:bg-blue-100/70 rounded-xl transition-colors min-h-[40px] inline-flex items-center gap-1.5 text-xs font-bold shrink-0"
          >
           <MessageSquare className="h-3.5 w-3.5 shrink-0" />
           <span>Text</span>
          </button>
          <button
           type="button"
           onClick={() => handleOpenModal(customer)}
           className="px-3 py-2 border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 rounded-xl transition-colors min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold shrink-0"
          >
           <Edit className="h-3.5 w-3.5 shrink-0" />
           <span>Edit</span>
          </button>
          <button
           type="button"
           onClick={() => navigate(`/customers/${customer.id}`)}
           className="px-3 py-2 border border-border bg-secondary/40 text-secondary-foreground hover:bg-secondary rounded-xl transition-colors min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold shrink-0"
          >
           <Users className="h-3.5 w-3.5 shrink-0" />
           <span>Profile</span>
          </button>
          <button
           type="button"
           onClick={() => handleToggleActive(customer)}
           className={`px-3 py-2 border rounded-xl transition-colors min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 ${customer.isActive === false ? 'border-green-500/30 text-green-700 bg-green-500/10 hover:bg-green-500/20' : 'border-orange-500/30 text-orange-700 bg-orange-500/10 hover:bg-orange-500/20'}`}
           title={customer.isActive === false ? 'Activate' : 'Deactivate'}
          >
           {customer.isActive === false ? <UserCheck className="h-3.5 w-3.5 shrink-0" /> : <UserX className="h-3.5 w-3.5 shrink-0" />}
           <span>{customer.isActive === false ? 'Activate' : 'Deactivate'}</span>
          </button>
          <button
           type="button"
           onClick={() => handleDelete(customer.id)}
           className="px-3 py-2 border border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/20 rounded-xl transition-colors min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold shrink-0"
          >
           <Trash2 className="h-3.5 w-3.5 shrink-0" />
           <span>Delete</span>
          </button>
         </div>
        </div>
       ))}
      </div>

      {/* Desktop Table (>= 1024px) */}
      <div className="hidden lg:block overflow-x-auto">
       <table className="w-full min-w-[860px] text-sm text-left">
        <thead className="text-xs text-muted-foreground uppercase bg-muted border-b border-border">
         <tr>
          <th className="px-6 py-4 font-medium min-w-[190px]">Name</th>
          <th className="px-6 py-4 font-medium min-w-[210px]">Email</th>
          <th className="px-6 py-4 font-medium whitespace-nowrap">Phone</th>
          <th className="px-6 py-4 font-medium text-right whitespace-nowrap">Actions</th>
         </tr>
        </thead>
        <tbody className="divide-y divide-border/30">
         {filteredCustomers.map((customer) => (
          <tr key={customer.id} className="hover:bg-muted transition-colors group">
           <td className="px-6 py-4 font-medium text-foreground min-w-[190px]"><div className="flex items-center gap-2 flex-wrap"><span className="break-words">{customer.name}</span>{customer.isActive === false && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-500/10 text-red-600 border border-red-500/20 shrink-0">Inactive</span>}</div></td>
           <td className="px-6 py-4 text-muted-foreground break-all">{customer.email}</td>
           <td className="px-6 py-4 text-muted-foreground whitespace-nowrap">{customer.phone || "-"}</td>
           <td className="px-6 py-4 text-right whitespace-nowrap">
            <div className="flex justify-end items-center gap-2 whitespace-nowrap">
             <button
              type="button"
              onClick={() => setSmsTarget(customer)}
              className="p-2 border border-blue-500/30 text-primary hover:bg-blue-50 rounded-lg transition-colors inline-flex items-center gap-1 font-bold bg-blue-50/50 shrink-0 whitespace-nowrap"
             >
              <MessageSquare className="h-4 w-4 shrink-0" />
              <span className="text-xs">Text</span>
             </button>
             <button
              type="button"
              onClick={() => handleOpenModal(customer)}
              className="p-2 border border-primary/30 text-primary hover:bg-primary/20 hover:text-primary rounded-lg transition-colors inline-flex items-center gap-1 font-medium bg-primary/10 shrink-0 whitespace-nowrap"
             >
              <Edit className="h-4 w-4 shrink-0" />
              <span className="text-xs">Edit</span>
             </button>
             <button
              type="button"
              onClick={() => navigate(`/customers/${customer.id}`)}
              className="p-2 border border-secondary/30 text-secondary-foreground hover:bg-secondary/20 hover:text-foreground rounded-lg transition-colors inline-flex items-center gap-1 font-medium bg-secondary/10 shrink-0 whitespace-nowrap"
             >
              <Users className="h-4 w-4 shrink-0" />
              <span className="text-xs">Profile</span>
             </button>
             <button
              type="button"
              onClick={() => handleToggleActive(customer)}
              className={`p-2 border rounded-lg transition-colors inline-flex items-center gap-1 font-medium shrink-0 whitespace-nowrap ${customer.isActive === false ? 'border-green-500/30 text-green-600 hover:bg-green-500/20 bg-green-500/10' : 'border-orange-500/30 text-orange-600 hover:bg-orange-500/20 bg-orange-500/10'}` }
              title={customer.isActive === false ? 'Activate Customer' : 'Deactivate Customer'}
             >
              {customer.isActive === false ? <UserCheck className="h-4 w-4 shrink-0" /> : <UserX className="h-4 w-4 shrink-0" />}
              <span className="text-xs">{customer.isActive === false ? 'Activate' : 'Deactivate'}</span>
             </button>
             <button
              type="button"
              onClick={() => handleDelete(customer.id)}
              className="p-2 border border-destructive/30 text-destructive hover:bg-destructive/20 hover:text-destructive rounded-lg transition-colors inline-flex items-center gap-1 font-medium bg-destructive/10 shrink-0 whitespace-nowrap"
             >
              <Trash2 className="h-4 w-4 shrink-0" />
              <span className="text-xs">Delete</span>
             </button>
            </div>
           </td>
          </tr>
         ))}
        </tbody>
       </table>
      </div>
     </>
    )}
   </div>

  </div>

   {/* Add/Edit Modal — Full screen on mobile, centered dialog on desktop */}
   {isModalOpen && (
    <ModalPortal>
    <div className="fixed inset-0 z-[200] flex flex-col md:items-center md:justify-center bg-background md:bg-black/60 md:backdrop-blur-sm animate-in fade-in duration-200">

     {/* Mobile: full bg-background page-style overlay */}
     <div className="flex-1 flex flex-col bg-background md:hidden overflow-hidden">
      {/* Mobile top bar */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card shrink-0 shadow-sm">
       <button
        type="button"
        onClick={() => setIsModalOpen(false)}
        className="text-sm font-medium text-muted-foreground p-2 -ml-2"
       >
        Cancel
       </button>
       <h2 className="font-bold text-base text-foreground truncate px-2">{editingCustomer ? "Edit Customer" : "Add Customer"}</h2>
       <button
        type="button"
        onClick={handleSubmit}
        disabled={formLoading}
        className="text-sm font-bold text-primary p-2 -mr-2 disabled:opacity-50 flex items-center gap-1"
       >
        {formLoading && <Loader2 className="h-3 w-3 animate-spin" />}
        Save
       </button>
      </div>
      {/* Mobile scrollable form */}
      <div className="flex-1 overflow-y-auto p-5">
       <form onSubmit={handleSubmit} className="space-y-4 pb-20">
        {[
         { label: "Full Name *", field: "name", type: "text", required: true },
         { label: "Email *", field: "email", type: "email", required: true },
         { label: "Phone", field: "phone", type: "tel", required: false },
         { label: "Alt Phone", field: "altPhone", type: "tel", required: false },
         { label: "Address", field: "address", type: "text", required: false },
        ].map(({ label, field, type, required }) => (
         <div key={field}>
          <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">{label}</label>
          <input
           type={type}
           required={required}
           value={(formData as any)[field]}
           onChange={e => setFormData({ ...formData, [field]: e.target.value })}
           className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 min-h-[52px] text-base"
          />
         </div>
        ))}
       </form>
      </div>
     </div>

     {/* Desktop: centered dialog */}
     <div className="hidden md:flex bg-card border border-border w-full max-w-md rounded-2xl shadow-2xl overflow-hidden relative flex-col max-h-[90vh] animate-in zoom-in-95 duration-200">
      <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-primary to-accent" />
      <div className="p-6 overflow-y-auto flex-1 custom-scrollbar">
       <h2 className="text-xl font-bold mb-5">{editingCustomer ? "Edit Customer" : "Add New Customer"}</h2>
       <form onSubmit={handleSubmit} className="space-y-4">
        {[
         { label: "Name *", field: "name", type: "text", required: true },
         { label: "Email *", field: "email", type: "email", required: true },
         { label: "Phone", field: "phone", type: "tel", required: false },
         { label: "Alt Phone", field: "altPhone", type: "tel", required: false },
         { label: "Address", field: "address", type: "text", required: false },
        ].map(({ label, field, type, required }) => (
         <div key={field}>
          <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">{label}</label>
          <input
           type={type}
           required={required}
           value={(formData as any)[field]}
           onChange={e => setFormData({ ...formData, [field]: e.target.value })}
           className="w-full bg-background border border-border rounded-xl px-3 py-3 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 min-h-[48px]"
          />
         </div>
        ))}
        <div className="flex gap-3 pt-4 border-t border-border mt-4">
         <button
          type="button"
          onClick={() => setIsModalOpen(false)}
          className="flex-1 px-4 py-3 text-sm font-medium border border-border hover:bg-muted rounded-xl transition-colors min-h-[48px]"
         >
          Cancel
         </button>
         <button
          type="submit"
          disabled={formLoading}
          className="flex-1 px-4 py-3 text-sm font-semibold bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 active:scale-95 transition-all flex items-center justify-center gap-2 min-h-[48px]"
         >
          {formLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          <span>Save Customer</span>
         </button>
        </div>
       </form>
      </div>
     </div>
    </div>
    </ModalPortal>
   )}

   {isImportModalOpen && (
    <ModalPortal>
     <div className="fixed inset-0 z-[200] flex flex-col md:items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in duration-200 p-4">
      <div className="bg-card border border-border w-full md:max-w-lg rounded-2xl shadow-2xl overflow-hidden relative">
       <div className="p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2 mb-3">
         <h2 className="text-lg sm:text-xl font-bold flex items-center gap-2">
          <Upload className="h-5 w-5 text-primary shrink-0" />
          <span>Import Customers (CSV / Excel)</span>
         </h2>
         <button
          type="button"
          onClick={() => { setIsImportModalOpen(false); setImportFile(null); }}
          className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
          aria-label="Close customer import modal"
         >
          <X className="h-5 w-5" />
         </button>
        </div>

        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50/80 p-3.5 space-y-2.5">
         <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-primary">
           Excel-Ready Sample Customer CSV
          </p>
          <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">
           Download our sample Customer CSV template (opens directly in Excel or Google Sheets) or load it in 1 click to test duplicate-safe customer importing.
          </p>
          <p className="text-[11px] font-mono text-slate-600 bg-white/90 border border-blue-100 rounded-lg px-2.5 py-1.5 mt-2 break-words">
           Customer Name, Email, Phone, Street Address, City, State, Tax Number
          </p>
         </div>
         <div className="flex flex-wrap items-center gap-2">
          <button
           type="button"
           onClick={() => {
            downloadSampleCustomersCsv();
            toast.success("Downloaded sample-fieldzenpro-customers.csv");
           }}
           className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-bold min-h-[38px] transition-colors"
          >
           <Download className="h-3.5 w-3.5 text-primary" />
           <span>Download Sample CSV</span>
          </button>
          <button
           type="button"
           onClick={() => {
            const sample = createSampleCustomersFile();
            setImportFile(sample);
            toast.success("Loaded 6-customer sample CSV — click Upload & Import below!");
           }}
           className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold min-h-[38px] transition-colors"
          >
           <Zap className="h-3.5 w-3.5" />
           <span>1-Click Load Sample</span>
          </button>
         </div>
        </div>

        <form onSubmit={handleCustomerImportSubmit} className="space-y-4">
         <div>
          <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">
           Select CSV or Excel File (.csv, .xlsx, .xls)
          </label>
          <input
           type="file"
           accept=".csv,.xlsx,.xls"
           onChange={(e) => setImportFile(e.target.files?.[0] || null)}
           className="w-full text-sm text-muted-foreground file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-semibold file:bg-primary file:text-primary-foreground hover:file:bg-primary/90"
          />
          {importFile && (
           <div className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>Ready to import: {importFile.name}</span>
           </div>
          )}
         </div>
         <div className="flex gap-3 pt-2">
          <button
           type="button"
           onClick={() => { setIsImportModalOpen(false); setImportFile(null); }}
           className="flex-1 border border-border px-4 py-3 rounded-xl text-sm font-medium hover:bg-muted min-h-[48px]"
          >
           Cancel
          </button>
          <button
           type="submit"
           disabled={importLoading || !importFile}
           className="flex-1 bg-primary text-primary-foreground px-4 py-3 rounded-xl text-sm font-semibold min-h-[48px] flex items-center justify-center gap-2 disabled:opacity-50"
          >
           {importLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
           <span>Upload &amp; Import</span>
          </button>
         </div>
        </form>

        <div className="mt-4 pt-3 border-t border-border flex items-center justify-between gap-2 text-xs text-muted-foreground">
         <span>Importing scheduled jobs + customers together?</span>
         <button
          type="button"
          onClick={() => { setIsImportModalOpen(false); navigate("/import"); }}
          className="font-bold text-primary hover:underline"
         >
          Open Jobs CSV Importer &rarr;
         </button>
        </div>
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
    confirmText="Delete"
    onConfirm={confirmModal.onConfirm}
    onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
   />
   <CustomerSmsDrawer
    isOpen={Boolean(smsTarget)}
    onClose={() => setSmsTarget(null)}
    customerId={smsTarget?.id}
    customerName={smsTarget?.name || ""}
    customerPhone={smsTarget?.phone}
   />
  </>
 );
};






