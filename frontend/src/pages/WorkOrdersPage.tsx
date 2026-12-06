import { ModalPortal } from "../components/common/ModalPortal";
import { NoShowReceiptModal } from "../components/NoShowReceiptModal";
import { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { Loader2, Search, BriefcaseBusiness, CheckCircle, XCircle, Receipt, Trash2, Edit, Briefcase, PlusCircle, X, Wrench, FileDown, CalendarRange, RotateCcw, FileText } from "lucide-react";
import { StatCard } from "../components/dashboard/StatCard";
import { ConfirmModal } from "../components/common/ConfirmModal";
import { workOrderService } from "../services/workOrderService";
import { invoiceService } from "../services/invoiceService";
import { customerService } from "../services/customerService";
import { WorkOrderDto, UpdateWorkOrderDto, CreateWorkOrderDto } from "../types/field";
import { CustomerDto } from "../types/customer";
import { toast } from "react-hot-toast";
import { authService } from "../services/authService";
import { CreateInvoiceModal } from "../components/CreateInvoiceModal";
import { ReviewJobModal } from "../components/ReviewJobModal";
import { SchedulingBoard } from "../components/workorders/SchedulingBoard";
import { StopSelectorModal } from "../components/StopSelectorModal";
import { getNYDate } from "../utils/dateUtils";

const extractApiError = (error: any, fallback: string) => {
 if (!error || !error.response || !error.response.data) return error?.message || fallback;
 const d = error.response.data;
 if (typeof d === 'string') return d;
 return d.error || d.Error || d.message || d.Message || d.detail || d.title || fallback;
};

const statusLabel = (status: string): string => {
 const labels: Record<string, string> = {
  Created: 'Created', Assigned: 'Assigned', Initialized: 'Initialized',
  InProgress: 'In Progress', Completed: 'Completed', PendingApproval: 'Pending Approval',
  Approved: 'Approved', Rejected: 'Rejected', Cancelled: 'Cancelled',
  WaitingForParts: 'Waiting for Parts', Unscheduled: 'Unscheduled',
  PendingQuote: 'Pending Quote', NoShow: 'No Show', NotDone: 'Not Done ⚡',
  CompletedAdditionalWork: 'Additional Work Required',
 };
 return labels[status] || status;
};

const statusStyle = (status: string) => {
 if (status === 'Completed') return 'bg-green-500/10 text-green-600 border-green-500/20';
 if (status === 'InProgress') return 'bg-blue-500/10 text-blue-600 border-blue-500/20';
 if (status === 'PendingApproval') return 'bg-yellow-500/10 text-yellow-700 border-yellow-500/20';
 if (status === 'Approved') return 'bg-purple-500/10 text-purple-600 border-purple-500/20';
 if (status === 'Initialized') return 'bg-teal-500/10 text-teal-600 border-teal-500/20';
 if (status === 'Assigned') return 'bg-indigo-500/10 text-indigo-600 border-indigo-500/20';
 if (status === 'Rejected') return 'bg-red-500/10 text-red-600 border-red-500/20';
 if (status === 'NoShow') return 'bg-orange-500/10 text-orange-600 border-orange-500/20';
  if (status === 'NotDone') return 'bg-yellow-500/10 text-yellow-700 border-yellow-500/20';
 if (status === 'CompletedAdditionalWork') return 'bg-cyan-500/10 text-cyan-600 border-cyan-500/20';
 return 'bg-muted/30 text-muted-foreground border-border';
};

export const WorkOrdersPage = () => {
 const location = useLocation();
 const params = new URLSearchParams(location.search);
 const urlStatus = params.get('status') || '';

 const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
 const [invoiceModalProps, setInvoiceModalProps] = useState<{workOrderId?: number, customerId?: number, laborCost?: number}>({});
 const [reviewModalOpen, setReviewModalOpen] = useState(false);
 const [reviewWorkOrder, setReviewWorkOrder] = useState<WorkOrderDto | null>(null);
 const [viewMode, setViewMode] = useState<'list' | 'board'>(urlStatus ? 'list' : 'board');
 const [statusFilter, setStatusFilter] = useState(urlStatus);
 const [confirmModal, setConfirmModal] = useState<{isOpen: boolean, title: string, message: string, type: 'info' | 'warning' | 'danger', onConfirm: () => void}>({
  isOpen: false, title: '', message: '', type: 'info', onConfirm: () => {}
 });

 const confirmAction = (title: string, message: string, type: 'info' | 'warning' | 'danger', action: () => Promise<void>) => {
  setConfirmModal({ isOpen: true, title, message, type, onConfirm: async () => { setConfirmModal(prev => ({ ...prev, isOpen: false })); await action(); } });
 };

  const [additionalWorkQueue, setAdditionalWorkQueue] = useState<WorkOrderDto[]>([])
  const [queueDismissing, setQueueDismissing] = useState<number | null>(null)

  const fetchAdditionalWorkQueue = async () => {
    try {
      const all = await workOrderService.getAll()
      setAdditionalWorkQueue((all as any[]).filter((w: any) => w.status === 'CompletedAdditionalWork'))
    } catch { /* silent */ }
  }

  const dismissFromQueueWO = async (id: number) => {
    setQueueDismissing(id)
    try {
      await workOrderService.update(id, { id, status: 'Completed' } as any)
      setAdditionalWorkQueue(prev => prev.filter(w => w.id !== id))
    } catch { /* silent */ } finally { setQueueDismissing(null) }
  }

 const [workOrders, setWorkOrders] = useState<WorkOrderDto[]>([]);
 const [loading, setLoading] = useState(true);
 const [searchQuery, setSearchQuery] = useState("");
 const [processingId, setProcessingId] = useState<number | null>(null);
  const [noShowReceiptWo, setNoShowReceiptWo] = useState<{id: number; name: string} | null>(null);
  const [notDoneId, setNotDoneId] = useState<number | null>(null);

 const activeWorkOrders = workOrders.filter(w => ['InProgress', 'Assigned', 'Initialized', 'PendingApproval'].includes(w.status)).length;
 const now = getNYDate();
 const completedThisMonth = workOrders.filter(w => {
  if (w.status !== 'Completed' || !w.completedDate) return false;
  const d = new Date(w.completedDate);
  return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
 }).length;

 const [technicians, setTechnicians] = useState<any[]>([]);
 const [customers, setCustomers] = useState<CustomerDto[]>([]);

 // Create modal state
 const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
 const [isStopModalOpen, setIsStopModalOpen] = useState(false);

 const exportForRouting = () => {
  const now = getNYDate();
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay());
  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 6);
  const weekly = workOrders.filter(wo => {
   if (!wo.scheduledDate) return false;
   const d = new Date(wo.scheduledDate);
   return d >= startOfWeek && d <= endOfWeek;
  });
  const rows = weekly.map(wo => [
   wo.customerName || '',
   wo.customerAddress || '',
   wo.customerPhone || '',
   wo.description || '',
   'WO-' + String(wo.id).padStart(4, '0')
  ]);
  const esc = (v: string) => '"' + String(v || '').replace(/"/g, '""') + '"';
  const lines = [['Name','Address','Phone','Notes','Order ID'].map(esc).join(','), ...rows.map(r => r.map(esc).join(','))];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'route-this-week.csv'; a.click();
  URL.revokeObjectURL(url);
 };
 const [createForm, setCreateForm] = useState<CreateWorkOrderDto>({
  description: "", customerId: 0, contractId: 0, scheduledDate: "", technicianId: null, assetId: undefined
 });
 const [createCustomerSearch, setCreateCustomerSearch] = useState("");
 const [createTechSearch, setCreateTechSearch] = useState("");
 const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
 const [showTechDropdown, setShowTechDropdown] = useState(false);

 // Quick-create customer sub-modal (inside Create WO modal)
 const [showQuickCreateCustomer, setShowQuickCreateCustomer] = useState(false);
 const [quickCustomerForm, setQuickCustomerForm] = useState({ name: '', email: '', phone: '', altPhone: '', address: '' });
 const [quickCustomerLoading, setQuickCustomerLoading] = useState(false);

 // Delete modal state
 const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
 const [jobToDelete, setJobToDelete] = useState<WorkOrderDto | null>(null);

 // Edit modal state
 const [isEditModalOpen, setIsEditModalOpen] = useState(false);
 const [editingJob, setEditingJob] = useState<WorkOrderDto | null>(null);
 const [formData, setFormData] = useState<UpdateWorkOrderDto>({ id: 0, description: "", status: "", scheduledDate: "", technicianId: "", assetId: null });

 const fetchData = async () => {
  try {
   setLoading(true);
   const [woData, usersData, custData] = await Promise.all([
    workOrderService.getAll(),
    authService.getUsers().catch(() => []),
    customerService.getAll().catch(() => [])
   ]);
   setWorkOrders(woData);
   setTechnicians(usersData.filter((u: any) => u.roles && (u.roles.includes("Tech") || u.roles.includes("Worker") || u.roles.includes("Technician"))));
   setCustomers(Array.isArray(custData) ? custData : []);
  } catch (error) {
   toast.error("Failed to load work orders.");
  } finally {
   setLoading(false);
  }
 };

 useEffect(() => { fetchData(); fetchAdditionalWorkQueue(); }, []);

 const filteredWorkOrders = workOrders
  .filter(wo => {
   const matchesSearch = wo.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
    wo.customerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    wo.status.toLowerCase().includes(searchQuery.toLowerCase());
   const matchesStatus = !statusFilter || wo.status === statusFilter;
   return matchesSearch && matchesStatus;
  })
  // Priority (Not Done pushback) always floats to top
  // isPriority flag OR NotDone status both qualify as priority
  .sort((a, b) => {
   const aIsPriority = a.isPriority === true || a.status === 'NotDone';
   const bIsPriority = b.isPriority === true || b.status === 'NotDone';
   if (aIsPriority && !bIsPriority) return -1;
   if (!aIsPriority && bIsPriority) return 1;
   return 0;
  });

 const handleDeleteWO = async (id: number) => {
  const wo = workOrders.find(w => w.id === id);
  if (wo) { setJobToDelete(wo); setIsDeleteModalOpen(true); }
 };

 const confirmDeleteJob = async () => {
  if (!jobToDelete) return;
  try {
   await workOrderService.delete(jobToDelete.id);
   toast.success("Work Order deleted.");
   setIsDeleteModalOpen(false);
   setJobToDelete(null);
   fetchData();
  } catch (error: any) {
   toast.error(extractApiError(error, "Failed to delete item."));
   setIsDeleteModalOpen(false);
   setJobToDelete(null);
  }
 };

 const handleApproveReject = async (id: number, isApproved: boolean) => {
  confirmAction(
   isApproved ? "Approve Job" : "Reject Job",
   `Are you sure you want to ${isApproved ? 'approve' : 'reject'} this job?`,
   isApproved ? "info" : "warning",
   async () => {
    try {
     setProcessingId(id);
     await workOrderService.approveJob(id, isApproved);
     toast.success(`Job ${isApproved ? 'approved' : 'rejected'} successfully.`);
     fetchData();
    } catch (error: any) {
     toast.error(extractApiError(error, "Failed to process job."));
    } finally { setProcessingId(null); }
   }
  );
 };

 const handleMarkNotDone = (id: number) => {
    confirmAction(
      'Return to Priority Queue',
      'This job will be returned to the top of the queue with Priority flag set. The technician and scheduled date will be cleared.',
      'warning',
      async () => {
        setNotDoneId(id);
        try {
          await workOrderService.markNotDone(id, 'End-of-day pushback — not completed today.');
          toast.success('Job returned to priority queue.');
          await fetchData();
          await fetchAdditionalWorkQueue();
        } catch {
          toast.error('Failed to return job to queue.');
        } finally {
          setNotDoneId(null);
        }
      }
    );
  };

  const handleGenerateInvoice = async (id: number) => {
  try {
   setProcessingId(id);
   const preview = await invoiceService.getPreviewFromJob(id);
   setInvoiceModalProps({ workOrderId: id, customerId: preview.customerId, laborCost: preview.laborCost });
   setInvoiceModalOpen(true);
  } catch (error: any) {
   toast.error(extractApiError(error, "Failed to prepare invoice."));
  } finally { setProcessingId(null); }
 };

 const handleCreateSubmit = async (e: React.FormEvent) => {
  e.preventDefault();
  if (!createForm.customerId) { toast.error("Please select a Customer."); return; }
  try {
   setProcessingId(-10);
   await workOrderService.create({
    description: createForm.description,
    customerId: createForm.customerId,
    contractId: createForm.contractId || undefined,
    scheduledDate: createForm.scheduledDate ? createForm.scheduledDate + "T00:00:00" : null,
    technicianId: createForm.technicianId || null,
    assetId: createForm.assetId || undefined
   });
   toast.success("Work Order created successfully!");
   setIsCreateModalOpen(false);
   setCreateForm({ description: "", customerId: 0, contractId: 0, scheduledDate: "", technicianId: null, assetId: undefined });
   setCreateCustomerSearch(""); setCreateTechSearch(""); setShowQuickCreateCustomer(false);
   fetchData();
  } catch (error: any) {
   toast.error(extractApiError(error, "Failed to create work order."));
  } finally { setProcessingId(null); }
 };

 const handleOpenEdit = (wo: WorkOrderDto) => {
  setEditingJob(wo);
  setFormData({ id: wo.id, description: wo.description, status: wo.status, scheduledDate: wo.scheduledDate ? wo.scheduledDate.split('T')[0] : "", technicianId: wo.technicianId || "", assetId: (wo as any).assetId || null });
  setIsEditModalOpen(true);
 };

 const handleQuickCreateCustomer = async () => {
  if (!quickCustomerForm.name.trim()) { toast.error("Customer name is required."); return; }
  try {
   setQuickCustomerLoading(true);
   const result = await customerService.create({ ...quickCustomerForm, taxNumber: '' });
   // Refresh customer list and auto-select
   const updated = await customerService.getAll();
   setCustomers(updated);
   const created = updated.find(c => c.id === result.id) || { id: result.id, name: quickCustomerForm.name, companyName: quickCustomerForm.name } as any;
   setCreateForm(prev => ({ ...prev, customerId: result.id }));
   setCreateCustomerSearch(created.companyName || created.name || quickCustomerForm.name);
   setShowQuickCreateCustomer(false);
   setQuickCustomerForm({ name: '', email: '', phone: '', altPhone: '', address: '' });
   toast.success(`Customer "${quickCustomerForm.name}" created and selected!`);
  } catch (err: any) {
   toast.error(extractApiError(err, "Failed to create customer."));
  } finally {
   setQuickCustomerLoading(false);
  }
 };

 const handleSaveEdit = async (e: React.FormEvent) => {
  e.preventDefault();
  try {
   if (formData.technicianId !== undefined && formData.technicianId !== editingJob?.technicianId) {
    if (formData.technicianId === "" || formData.technicianId === null) {
     await workOrderService.unassignTechnician(formData.id);
    } else {
     await workOrderService.assignTechnician(formData.id, formData.technicianId as string);
    }
   }
   const updatePayload: any = {
    id: formData.id,
    description: formData.description,
    status: formData.status,
    technicianId: formData.technicianId === "" ? null : formData.technicianId,
    assetId: formData.assetId === 0 ? null : formData.assetId
   };
   if (formData.scheduledDate && formData.scheduledDate.trim() !== "") {
    updatePayload.scheduledDate = formData.scheduledDate + "T00:00:00";
   }
   await workOrderService.update(editingJob!.id, updatePayload);
   toast.success("Work Order updated successfully.");
   setIsEditModalOpen(false);
   fetchData();
  } catch (error: any) {
   console.error("Update error:", error.response?.data || error.message);
   toast.error(extractApiError(error, "Failed to update job."));
  }
 };

 return (
  <>
   <div className="animate-in fade-in duration-500">

    {/* Header */}
   <div className="flex justify-between items-center mb-6">
    <div>
     <h1 className="text-2xl md:text-3xl font-bold text-foreground flex items-center gap-2">
      <BriefcaseBusiness className="h-6 w-6 md:h-8 md:w-8 text-primary" />
      Work Orders
     </h1>
     <p className="text-muted-foreground mt-0.5 text-sm">Dispatch overview and job status tracking.</p>
    </div>
   <div className="flex items-center gap-2">
     <button
      onClick={exportForRouting}
      className="border border-border bg-card text-foreground px-3 py-2 md:px-4 md:py-2.5 rounded-xl flex items-center gap-2 font-medium text-sm hover:bg-muted active:scale-95 transition-all min-h-[44px]"
      title="Export this week's scheduled WOs to Circuit/Spoke CSV"
     >
      <FileDown className="h-4 w-4" />
      <span className="hidden md:inline">Export Route</span>
     </button>
     <button
      onClick={() => setIsStopModalOpen(true)}
      className="border border-primary/40 bg-primary/5 text-primary px-3 py-2 md:px-4 md:py-2.5 rounded-xl flex items-center gap-2 font-medium text-sm hover:bg-primary/10 active:scale-95 transition-all min-h-[44px]"
      title="Build this week's route with stop selector"
     >
      <CalendarRange className="h-4 w-4" />
      <span className="hidden md:inline">Build Week</span>
     </button>
     <button
      onClick={() => setIsCreateModalOpen(true)}
      className="bg-primary text-primary-foreground px-3 py-2 md:px-5 md:py-2.5 rounded-xl flex items-center gap-2 font-semibold hover:bg-primary/90 active:scale-95 transition-all shadow-sm min-h-[44px]"
     >
      <PlusCircle className="h-5 w-5" />
      <span className="hidden sm:inline">New Work Order</span>
     </button>
   </div>
   </div>

   {/* Stats */}
   <div className="mb-6 grid gap-4 grid-cols-1 sm:grid-cols-2 md:grid-cols-4">
    <StatCard title="Active Jobs" value={activeWorkOrders} subtitle="In progress or assigned" icon={Briefcase} href="#" accentColor="blue" />
    <StatCard title="Completed MTD" value={completedThisMonth} subtitle="This month" icon={CheckCircle} href="#" accentColor="cyan" trend={completedThisMonth > 0 ? 'up' : 'neutral'} trendLabel="This month" />
   </div>


   {/* Additional Work Required Queue */}
   {additionalWorkQueue.length > 0 && (
     <div className="bg-card border border-cyan-500/30 rounded-2xl shadow-sm overflow-hidden mb-2">
       <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-cyan-500/5">
         <div className="flex items-center gap-3">
           <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-600"><Wrench className="h-4 w-4" /></div>
           <div>
             <p className="font-bold text-foreground text-sm">Additional Work Required</p>
             <p className="text-xs text-muted-foreground">These jobs need a follow-up work order. Dismiss after creating it.</p>
           </div>
         </div>
         <span className="text-xs font-bold bg-cyan-500/15 text-cyan-600 border border-cyan-500/20 px-2.5 py-1 rounded-full">{additionalWorkQueue.length} pending</span>
       </div>
       <div className="divide-y divide-border/30">
         {additionalWorkQueue.map(wo => (
           <div key={wo.id} className="flex items-center gap-4 px-5 py-3 hover:bg-muted/30 transition-colors">
             <div className="flex-1 min-w-0">
               <div className="flex items-center gap-2 flex-wrap">
                 <span className="font-semibold text-sm text-foreground">WO-{String(wo.id).padStart(4, '0')}</span>
                 <span className="text-xs text-muted-foreground">|</span>
                 <span className="text-sm text-foreground truncate">{wo.customerName}</span>
               </div>
               <p className="text-xs text-muted-foreground truncate mt-0.5">{wo.description}</p>
               {(wo as any).technicianNotes && <p className="text-xs text-cyan-600 mt-0.5 italic">Tech note: {(wo as any).technicianNotes}</p>}
             </div>
             <div className="flex items-center gap-2 shrink-0">
               <button
                 onClick={() => { setViewMode('list'); setStatusFilter(''); }}
                 className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-colors border border-primary/20"
               >
                 <PlusCircle className="h-3 w-3" /> View WO
               </button>
               <button
                 onClick={() => dismissFromQueueWO(wo.id)}
                 disabled={queueDismissing === wo.id}
                 title="Dismiss"
                 className="p-1.5 rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors border border-border disabled:opacity-50"
               >
                 {queueDismissing === wo.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
               </button>
             </div>
           </div>
         ))}
       </div>
     </div>
   )}
   {/* Main Panel */}
   <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">

    {/* Toolbar */}
    <div className="p-3 border-b border-border flex flex-col sm:flex-row sm:items-center gap-3">
     <div className="flex bg-muted p-1 rounded-xl">
      <button onClick={() => setViewMode('board')} className={`flex-1 sm:flex-none px-4 py-2 text-sm font-medium rounded-lg transition-all ${viewMode === 'board' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
       Schedule Board
      </button>
      <button onClick={() => setViewMode('list')} className={`flex-1 sm:flex-none px-4 py-2 text-sm font-medium rounded-lg transition-all ${viewMode === 'list' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
       All Jobs
      </button>
     </div>
     {viewMode === 'list' && (
      <div className="relative flex-1">
       <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
       <input type="text" placeholder="Search jobs or customers..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="bg-background/50 border border-border text-sm rounded-xl pl-9 pr-4 py-2.5 w-full focus:outline-none focus:ring-2 focus:ring-primary/40 min-h-[44px]" />
      </div>
     )}
     {statusFilter && (
      <div className="flex items-center gap-2 shrink-0">
       <span className={`text-xs font-bold px-3 py-1.5 rounded-full border ${statusFilter === 'WaitingForParts' ? 'bg-orange-500/10 text-orange-500 border-orange-500/30' : 'bg-purple-500/10 text-purple-500 border-purple-500/30'}`}>
        {statusFilter === 'WaitingForParts' ? 'ðŸ“¦ Waiting for Parts' : 'ðŸ“ Waiting for Quote'}
       </span>
       <button onClick={() => setStatusFilter('')} className="text-xs text-muted-foreground hover:text-foreground underline font-medium">
        Clear filter
       </button>
      </div>
     )}
    </div>

    {/* Content */}
    {viewMode === 'board' ? (
     <div className="p-2 bg-background">
      <SchedulingBoard
       workOrders={workOrders}
       technicians={technicians.map((t: any) => ({ id: t.id, fullName: t.fullName }))}
       onUpdateJob={async (id, updates) => {
         const { technicianId, status: _statusStripped, ...rest } = updates as any;
         if (technicianId === null || technicianId === '') {
           await workOrderService.unassignTechnician(id);
           if (Object.keys(rest).length > 0) await workOrderService.update(id, rest as any);
         } else if (technicianId) {
           await workOrderService.assignTechnician(id, technicianId);
           if (Object.keys(rest).length > 0) await workOrderService.update(id, rest as any);
         } else {
           await workOrderService.update(id, updates as any);
         }
         fetchData();
       }}
       onEditJob={(job) => { handleOpenEdit(job); }}
      />
     </div>
    ) : loading ? (
     <div className="divide-y divide-border/30">
      {[1,2,3,4,5].map(i => (
       <div key={i} className="p-4 space-y-2 animate-pulse">
        <div className="flex gap-2"><div className="skeleton h-5 w-24 rounded-lg" /><div className="skeleton h-5 w-20 rounded-full" /></div>
        <div className="skeleton h-4 w-64 rounded" />
        <div className="skeleton h-4 w-36 rounded" />
       </div>
      ))}
     </div>
    ) : filteredWorkOrders.length === 0 ? (
     <div className="p-12 text-center text-muted-foreground">
      <Briefcase className="h-12 w-12 mx-auto mb-3 opacity-20" />
      <p className="font-medium">No work orders found</p>
      <p className="text-sm mt-1">Create one using the button above.</p>
     </div>
    ) : (
     <>
      {/* -- Mobile Card List -- */}
      <div className="block md:hidden divide-y divide-border/30">
       {filteredWorkOrders.map(wo => (
        <div key={wo.id} className="p-4">
         <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex-1 min-w-0">
           <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="font-bold text-foreground text-sm">WO-{wo.id.toString().padStart(4, '0')}</span>
            <span className={`text-xs font-semibold border px-2 py-0.5 rounded-full ${statusStyle(wo.status)}`}>{statusLabel(wo.status)}</span>
           {wo.isPriority && <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-red-500/10 text-red-600 border border-red-500/30">⚡ Priority</span>}
           </div>
           <p className="text-sm font-medium text-foreground line-clamp-2 leading-snug">{wo.description}</p>
           <p className="text-xs text-muted-foreground mt-1">{wo.customerName}{wo.siteName ? `  -  ${wo.siteName}` : ''}</p>
           <p className="text-xs text-primary mt-0.5 font-medium">Tech: {wo.technicianName || 'Unassigned'}</p>
          </div>
          <div className="flex gap-1.5 shrink-0">
           <button onClick={() => handleOpenEdit(wo)} className="p-2.5 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-xl transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center">
            <Edit className="h-4 w-4" />
           </button>
           <button onClick={() => handleDeleteWO(wo.id)} className="p-2.5 text-destructive hover:bg-destructive/10 rounded-xl transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center">
            <Trash2 className="h-4 w-4" />
           </button>
          </div>
         </div>
         <div className="flex gap-2 overflow-x-auto pb-0.5">
          {wo.status === 'PendingApproval' && (<>
           <button onClick={() => { setReviewWorkOrder(wo); setReviewModalOpen(true); }} className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-600 text-xs font-semibold min-h-[40px] active:scale-95 transition-all"><BriefcaseBusiness className="h-4 w-4" /> Review</button>
           <button onClick={() => handleApproveReject(wo.id, true)} disabled={processingId === wo.id} className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border border-green-500/30 bg-green-500/10 text-green-600 text-xs font-semibold min-h-[40px] active:scale-95 transition-all disabled:opacity-50">{processingId === wo.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />} Approve</button>
           <button onClick={() => handleApproveReject(wo.id, false)} disabled={processingId === wo.id} className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs font-semibold min-h-[40px] active:scale-95 transition-all disabled:opacity-50"><XCircle className="h-4 w-4" /> Reject</button>
          </>)}
          {wo.status === 'Approved' && (
           <button onClick={() => handleGenerateInvoice(wo.id)} disabled={processingId === wo.id} className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-600 text-xs font-semibold min-h-[40px] active:scale-95 transition-all disabled:opacity-50">{processingId === wo.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />} Generate Invoice</button>
          )}
          {(wo.status === 'Completed') && (
           <button onClick={() => { setReviewWorkOrder(wo); setReviewModalOpen(true); }} className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-muted/20 text-muted-foreground text-xs font-semibold min-h-[40px] active:scale-95 transition-all"><BriefcaseBusiness className="h-4 w-4" /> Review Work</button>
          )}
          {(wo.status === 'NoShow' || wo.status === 'CompletedAdditionalWork') && (
           <button onClick={() => handleGenerateInvoice(wo.id)} disabled={processingId === wo.id} className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-600 text-xs font-semibold min-h-[40px] active:scale-95 transition-all disabled:opacity-50">{processingId === wo.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />} Invoice</button>
          )}
          {wo.status === 'NoShow' && (
           <button onClick={() => setNoShowReceiptWo({id: wo.id, name: wo.customerName})} className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border border-orange-500/30 bg-orange-500/10 text-orange-500 text-xs font-semibold min-h-[40px] active:scale-95 transition-all"><FileText className="h-4 w-4" /> Receipt</button>
          )}
          {!['Completed','NoShow','CompletedAdditionalWork','NotDone'].includes(wo.status) && (
           <button onClick={() => handleMarkNotDone(wo.id)} disabled={notDoneId === wo.id} className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border border-yellow-500/30 bg-yellow-500/10 text-yellow-600 text-xs font-semibold min-h-[40px] active:scale-95 transition-all disabled:opacity-50">{notDoneId === wo.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Not Done</button>
          )}
         </div>
        </div>
       ))}
      </div>

      {/* -- Desktop Table -- */}
      <div className="hidden md:block overflow-x-auto">
       <table className="w-full text-sm text-left">
        <thead className="text-xs text-muted-foreground uppercase bg-muted border-b border-border">
         <tr>
          <th className="px-6 py-4 font-medium">Job Details</th>
          <th className="px-6 py-4 font-medium">Customer & Site</th>
          <th className="px-6 py-4 font-medium">Status</th>
          <th className="px-6 py-4 font-medium">Result</th>
          <th className="px-6 py-4 font-medium text-right">Actions</th>
         </tr>
        </thead>
        <tbody className="divide-y divide-border/30">
         {filteredWorkOrders.map(wo => (
          <tr key={wo.id} className="hover:bg-muted transition-colors">
           <td className="px-6 py-4">
            <div className="font-medium text-foreground">WO-{wo.id.toString().padStart(4, '0')}</div>
            <div className="text-xs text-muted-foreground truncate max-w-[200px]" title={wo.description}>{wo.description}</div>
            <div className="text-xs text-primary mt-1">Tech: {wo.technicianName || 'Unassigned'}</div>
           </td>
           <td className="px-6 py-4">
            <div className="font-medium">{wo.customerName}</div>
            <div className="text-xs text-muted-foreground">{wo.siteName}</div>
           </td>
           <td className="px-6 py-4">
            <span className={`inline-flex items-center px-2 py-1 rounded-md text-xs font-medium border ${statusStyle(wo.status)}`}>{statusLabel(wo.status)}</span>
           </td>
           <td className="px-6 py-4">
            <div className="font-medium">{wo.result || '-'}</div>
            {wo.completedDate && <div className="text-xs text-muted-foreground">{new Date(wo.completedDate).toLocaleDateString()}</div>}
           </td>
           <td className="px-6 py-4 text-right">
            <div className="flex justify-end items-center space-x-2">
             {wo.status === 'PendingApproval' && (<>
              <button onClick={() => { setReviewWorkOrder(wo); setReviewModalOpen(true); }} className="p-2 border border-blue-500/30 text-blue-500 hover:bg-blue-500/20 rounded-lg bg-blue-500/10" title="Review"><BriefcaseBusiness className="h-4 w-4" /></button>
              <button onClick={() => handleApproveReject(wo.id, true)} disabled={processingId === wo.id} className="p-2 border border-green-500/30 text-green-500 hover:bg-green-500/20 rounded-lg bg-green-500/10 disabled:opacity-50">{processingId === wo.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}</button>
              <button onClick={() => handleApproveReject(wo.id, false)} disabled={processingId === wo.id} className="p-2 border border-destructive/30 text-destructive hover:bg-destructive/20 rounded-lg bg-destructive/10 disabled:opacity-50"><XCircle className="h-4 w-4" /></button>
             </>)}
             {wo.status === 'Approved' && (<>
              <button onClick={() => { setReviewWorkOrder(wo); setReviewModalOpen(true); }} className="p-2 border border-border text-muted-foreground hover:bg-muted/20 rounded-lg bg-muted/10"><BriefcaseBusiness className="h-4 w-4" /></button>
              <button onClick={() => handleGenerateInvoice(wo.id)} disabled={processingId === wo.id} className="p-2 border border-blue-500/30 text-blue-500 hover:bg-blue-500/20 rounded-lg bg-blue-500/10 disabled:opacity-50">{processingId === wo.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />}</button>
             </>)}
             {wo.status === 'Completed' && (
              <button onClick={() => { setReviewWorkOrder(wo); setReviewModalOpen(true); }} className="p-2 border border-border text-muted-foreground hover:bg-muted/20 rounded-lg bg-muted/10"><BriefcaseBusiness className="h-4 w-4" /></button>
             )}
             {wo.status === 'InProgress' && <div className="flex text-[11px] text-blue-500 italic items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> In Progress</div>}
              {(wo.status === 'NoShow' || wo.status === 'CompletedAdditionalWork') && (
               <>
               <button onClick={() => handleGenerateInvoice(wo.id)} disabled={processingId === wo.id} className="p-2 border border-blue-500/30 text-blue-500 hover:bg-blue-500/20 rounded-lg bg-blue-500/10 disabled:opacity-50" title="Generate Invoice">{processingId === wo.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />}</button>
               {wo.status === 'NoShow' && (
                 <button onClick={() => setNoShowReceiptWo({id: wo.id, name: wo.customerName})} className="p-2 border border-orange-500/30 text-orange-500 hover:bg-orange-500/20 rounded-lg bg-orange-500/10" title="No Show Receipt"><FileText className="h-4 w-4" /></button>
               )}
               </>
              )}
              {!['Completed','NoShow','CompletedAdditionalWork','NotDone'].includes(wo.status) && (
                <button onClick={() => handleMarkNotDone(wo.id)} disabled={notDoneId === wo.id} className="p-2 border border-yellow-500/30 text-yellow-600 hover:bg-yellow-500/20 rounded-lg bg-yellow-500/10 disabled:opacity-50" title="Not Done — Return to Priority Queue">{notDoneId === wo.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}</button>
              )}
             <button onClick={() => handleOpenEdit(wo)} className="p-2 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-lg transition-colors"><Edit className="h-4 w-4" /></button>
             <button onClick={() => handleDeleteWO(wo.id)} className="p-2 text-destructive hover:bg-destructive/10 rounded-lg transition-colors"><Trash2 className="h-4 w-4" /></button>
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

   {/* -- Edit Modal -- */}
   {isEditModalOpen && editingJob && (
    <ModalPortal>
    <div className="fixed inset-0 z-[200] flex flex-col md:items-center md:justify-center bg-background md:bg-black/60 md:backdrop-blur-sm animate-in fade-in">
     <div className="flex flex-col flex-1 w-full md:max-w-lg md:bg-card md:border md:border-border md:rounded-2xl md:shadow-2xl md:max-h-[90vh] md:flex-none overflow-hidden relative">
      <div className="hidden md:block absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-primary to-accent" />
      
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 md:px-6 md:pt-6 md:pb-5 border-b border-border md:border-none bg-card shrink-0 shadow-sm md:shadow-none">
       {/* Mobile Cancel */}
       <button type="button" onClick={() => setIsEditModalOpen(false)} className="md:hidden text-sm font-medium text-muted-foreground p-2 -ml-2">Cancel</button>
       
       <h2 className="font-bold text-base md:text-xl flex items-center gap-2 text-foreground truncate px-2">
        <BriefcaseBusiness className="hidden md:block h-5 w-5 text-primary shrink-0" />
        Edit WO-{editingJob.id.toString().padStart(4, '0')}
       </h2>
       
       {/* Mobile Save */}
       <button type="button" onClick={handleSaveEdit} className="md:hidden text-sm font-bold text-primary p-2 -mr-2">Save</button>
      </div>
      
      {/* Form */}
      <div className="flex-1 overflow-y-auto p-5 md:p-6">
       <form onSubmit={handleSaveEdit} className="space-y-3 pb-20 md:pb-0">
        <div>
         <label className="text-xs font-semibold text-muted-foreground mb-1 block">Description / Notes</label>
         <textarea value={formData.description} onChange={e => setFormData({ ...formData, description: e.target.value })} className="w-full bg-background border border-border rounded-xl px-4 py-2 text-sm focus:outline-none focus:border-primary text-base min-h-[64px]" rows={2} />
        </div>
        <div>
         <label className="text-xs font-semibold text-muted-foreground mb-1 block">Status</label>
         <select value={formData.status} onChange={e => setFormData({ ...formData, status: e.target.value })} className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary min-h-[52px] text-base">
          <option value="Created">Created</option>
          <option value="Assigned">Assigned</option>
          <option value="Initialized">Initialized</option>
          <option value="InProgress">InProgress</option>
          <option value="Completed">Completed</option>
          <option value="Cancelled">Cancelled</option>
          <option value="WaitingForParts">Waiting for Parts</option>
          <option value="Unscheduled">Unscheduled</option>
          <option value="PendingQuote">Pending Quote</option>
           <option value="NoShow">No Show</option>
           <option value="CompletedAdditionalWork">Completed - Additional Work Required</option>
         </select>
        </div>
        <div>
         <label className="text-xs font-semibold text-muted-foreground mb-1 block">Scheduled Date</label>
         <input type="date" value={formData.scheduledDate || ""} onChange={e => setFormData({ ...formData, scheduledDate: e.target.value })} className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary min-h-[44px] py-2 text-base" />
        </div>
        <div>
         <label className="text-xs font-semibold text-muted-foreground mb-1 block">Assign Technician</label>
         <select value={formData.technicianId || ""} onChange={e => {
           const newTechId = e.target.value;
           setFormData(prev => {
             const autoAssign = newTechId && (prev.status === 'Created' || prev.status === 'Unscheduled');
             const autoUnassign = !newTechId && prev.status === 'Assigned';
             return {
               ...prev,
               technicianId: newTechId,
               ...(autoAssign ? { status: 'Assigned' } : {}),
               ...(autoUnassign ? { status: 'Unscheduled' } : {}),
             };
           });
         }} className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary min-h-[52px] text-base">
          <option value="">-- Unassigned --</option>
          {technicians.map(t => (<option key={t.id} value={t.id}>{t.fullName}</option>))}
          {technicians.length === 0 && <option value="" disabled>No technicians found.</option>}
         </select>
        </div>
       </form>
      </div>
      {/* Sticky Save/Cancel footer - always visible, no scroll needed */}
      <div className="hidden md:flex gap-3 px-6 py-4 border-t border-border bg-card shrink-0">
       <button type="button" onClick={() => setIsEditModalOpen(false)} className="flex-1 px-4 py-2.5 text-sm font-medium border border-border hover:bg-muted rounded-xl transition-colors">Cancel</button>
       <button type="button" onClick={handleSaveEdit as any} className="flex-1 px-4 py-2.5 text-sm font-semibold bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 active:scale-95 transition-all">Save Changes</button>
      </div>
     </div>
    </div>
    </ModalPortal>
   )}

   {/* -- Create Modal -- */}
   {isCreateModalOpen && (
    <ModalPortal>
    <div className="fixed inset-0 z-[200] flex flex-col md:items-center md:justify-center bg-background md:bg-black/60 md:backdrop-blur-sm animate-in fade-in">
     <div className="flex flex-col flex-1 w-full md:max-w-lg md:bg-card md:border md:border-border md:rounded-2xl md:shadow-2xl md:max-h-[92vh] md:flex-none overflow-hidden relative">
      <div className="hidden md:block absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-primary to-accent" />
      
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 md:px-6 md:pt-6 md:pb-4 border-b border-border md:border-none bg-card shrink-0 shadow-sm md:shadow-none">
       {/* Mobile Cancel */}
       <button type="button" onClick={() => { setIsCreateModalOpen(false); setCreateCustomerSearch(""); setCreateTechSearch(""); setShowQuickCreateCustomer(false); }} className="md:hidden text-sm font-medium text-muted-foreground p-2 -ml-2">Cancel</button>
       
       <h2 className="font-bold text-base md:text-xl flex items-center gap-2 text-foreground truncate px-2">
        <PlusCircle className="hidden md:block h-5 w-5 text-primary shrink-0" />
        Create Work Order
       </h2>
       
       {/* Mobile Save */}
       <button type="button" onClick={handleCreateSubmit as any} disabled={processingId === -10 || !createForm.customerId} className="md:hidden text-sm font-bold text-primary p-2 -mr-2 disabled:opacity-50 flex items-center gap-1">
        {processingId === -10 && <Loader2 className="h-3 w-3 animate-spin" />}
        Create
       </button>
       
       {/* Desktop Close */}
       <button onClick={() => { setIsCreateModalOpen(false); setCreateCustomerSearch(""); setCreateTechSearch(""); setShowQuickCreateCustomer(false); }} className="hidden md:block p-2 hover:bg-muted rounded-xl text-muted-foreground transition-colors">
        <X className="h-5 w-5" />
       </button>
      </div>
      
      {/* Form */}
      <div className="flex-1 overflow-y-auto p-5 md:p-6 space-y-4 md:space-y-5 pb-20 md:pb-6">
       {/* Customer search */}
       <div>
        <div className="flex items-center justify-between mb-1.5">
         <label className="text-xs font-semibold text-muted-foreground">Customer *</label>
         <button type="button" onClick={() => { setShowQuickCreateCustomer(v => !v); setQuickCustomerForm({ name: createCustomerSearch, email: '', phone: '', altPhone: '', address: '' }); }} className="text-xs font-semibold text-primary flex items-center gap-1 hover:text-primary/80 transition-colors">
          {showQuickCreateCustomer ? 'x Cancel' : '+ New Customer'}
         </button>
        </div>
        {showQuickCreateCustomer ? (
         <div className="bg-muted/40 border border-border rounded-xl p-4 space-y-3">
          <p className="text-xs font-semibold text-muted-foreground">Quick Add Customer</p>
          <input type="text" placeholder="Full Name *" value={quickCustomerForm.name} onChange={e => setQuickCustomerForm(f => ({ ...f, name: e.target.value }))} className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary text-base min-h-[52px]" />
          <input type="text" placeholder="Email (optional)" value={quickCustomerForm.email} onChange={e => setQuickCustomerForm(f => ({ ...f, email: e.target.value }))} className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary text-base min-h-[52px]" />
          <input type="tel" placeholder="Phone" value={quickCustomerForm.phone} onChange={e => setQuickCustomerForm(f => ({ ...f, phone: e.target.value }))} className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary text-base min-h-[52px]" />
          <input type="tel" placeholder="Alt Phone" value={quickCustomerForm.altPhone} onChange={e => setQuickCustomerForm(f => ({ ...f, altPhone: e.target.value }))} className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary text-base min-h-[52px]" />
          <input type="text" placeholder="Address" value={quickCustomerForm.address} onChange={e => setQuickCustomerForm(f => ({ ...f, address: e.target.value }))} className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary text-base min-h-[52px]" />
          <button type="button" onClick={handleQuickCreateCustomer} disabled={quickCustomerLoading || !quickCustomerForm.name.trim()} className="w-full px-4 py-3 text-sm font-semibold bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 disabled:opacity-50 flex items-center justify-center gap-2 min-h-[48px]">
           {quickCustomerLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
           {quickCustomerLoading ? 'Creating...' : 'Create & Select Customer'}
          </button>
         </div>
        ) : (
         <div className="relative">
          <input type="text" required placeholder="Search customer..." value={createCustomerSearch}
           onChange={e => { setCreateCustomerSearch(e.target.value); setShowCustomerDropdown(true); if (!e.target.value) setCreateForm({ ...createForm, customerId: 0 }); }}
           onFocus={() => setShowCustomerDropdown(true)} onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 150)}
           className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary text-base min-h-[52px]" />
          {showCustomerDropdown && (
           <div className="absolute z-50 w-full mt-1 bg-card border border-border rounded-xl shadow-lg max-h-48 overflow-y-auto">
            {customers.filter(c => c.isActive !== false && (c.companyName || c.name).toLowerCase().includes(createCustomerSearch.toLowerCase())).length === 0
             ? <div className="px-3 py-2 text-sm text-muted-foreground">No customers found  -  use "+ New Customer" above</div>
             : customers.filter(c => c.isActive !== false && (c.companyName || c.name).toLowerCase().includes(createCustomerSearch.toLowerCase())).map(c => (
              <button key={c.id} type="button" onMouseDown={() => { setCreateForm({ ...createForm, customerId: c.id }); setCreateCustomerSearch(c.companyName || c.name); setShowCustomerDropdown(false); }} className="w-full text-left px-3 py-3 text-sm hover:bg-muted transition-colors">{c.companyName || c.name}</button>
             ))}
           </div>
          )}
         </div>
        )}
        {createForm.customerId > 0 && <p className="text-xs text-green-600 mt-1 font-medium">✓ Customer selected</p>}
       </div>

       {/* Description */}
       <div>
        <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Description *</label>
        <textarea required value={createForm.description} onChange={e => setCreateForm({ ...createForm, description: e.target.value })} className="w-full bg-background border border-border rounded-xl px-4 py-2 text-sm focus:outline-none focus:border-primary text-base min-h-[64px]" rows={2} placeholder="Describe the work to be done..." />
       </div>

       {/* Scheduled Date */}
       <div>
        <label className="text-xs font-semibold text-muted-foreground mb-1 block">Scheduled Date</label>
        <input type="date" value={createForm.scheduledDate || ""} onChange={e => setCreateForm({ ...createForm, scheduledDate: e.target.value })} className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary text-base min-h-[52px]" />
       </div>

       {/* Technician search */}
       <div>
        <label className="text-xs font-semibold text-muted-foreground mb-1 block">Assign Technician</label>
        <div className="relative">
         <input type="text" placeholder="Search technician..." value={createTechSearch}
          onChange={e => { setCreateTechSearch(e.target.value); setShowTechDropdown(true); if (!e.target.value) setCreateForm({ ...createForm, technicianId: null }); }}
          onFocus={() => setShowTechDropdown(true)} onBlur={() => setTimeout(() => setShowTechDropdown(false), 150)}
          className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary text-base min-h-[52px]" />
         {showTechDropdown && (
          <div className="absolute z-50 w-full mt-1 bg-card border border-border rounded-xl shadow-lg max-h-48 overflow-y-auto">
           <button type="button" onMouseDown={() => { setCreateForm({ ...createForm, technicianId: null }); setCreateTechSearch(""); setShowTechDropdown(false); }} className="w-full text-left px-3 py-3 text-sm text-muted-foreground hover:bg-muted transition-colors italic">-- Unassigned --</button>
           {technicians.filter(t => t.fullName.toLowerCase().includes(createTechSearch.toLowerCase())).map(t => (
            <button key={t.id} type="button" onMouseDown={() => { setCreateForm({ ...createForm, technicianId: t.id }); setCreateTechSearch(t.fullName); setShowTechDropdown(false); }} className="w-full text-left px-3 py-3 text-sm hover:bg-muted transition-colors">{t.fullName}</button>
           ))}
           {technicians.length === 0 && <div className="px-3 py-2 text-sm text-muted-foreground">No technicians found</div>}
          </div>
         )}
        </div>
       </div>

       {/* Desktop Save/Cancel (hidden on mobile) */}
       <div className="hidden md:flex gap-3 pt-4 border-t border-border mt-6">
        <button type="button" onClick={() => { setIsCreateModalOpen(false); setCreateCustomerSearch(""); setCreateTechSearch(""); setShowQuickCreateCustomer(false); }} className="flex-1 px-4 py-3 text-sm font-medium border border-border hover:bg-muted rounded-xl transition-colors min-h-[48px] text-muted-foreground">Cancel</button>
        <button type="button" onClick={handleCreateSubmit as any} disabled={processingId === -10 || !createForm.customerId} className="flex-1 px-4 py-3 text-sm font-semibold bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2 min-h-[48px]">
         {processingId === -10 ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlusCircle className="h-4 w-4" />}
         Create Work Order
        </button>
       </div>
      </div>
     </div>
    </div>
    </ModalPortal>
   )}

   {/* Delete Confirm */}
   <ConfirmModal isOpen={isDeleteModalOpen} onCancel={() => { setIsDeleteModalOpen(false); setJobToDelete(null); }} onConfirm={confirmDeleteJob} title="Delete Work Order" message={`Are you sure you want to delete WO-${jobToDelete?.id.toString().padStart(4, '0')}? This action cannot be undone.`} confirmText="Delete Job" type="danger" />
   <ConfirmModal isOpen={confirmModal.isOpen} title={confirmModal.title} message={confirmModal.message} type={confirmModal.type} onConfirm={confirmModal.onConfirm} onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))} confirmText="Confirm" />

   <CreateInvoiceModal isOpen={invoiceModalOpen} onClose={() => setInvoiceModalOpen(false)} onSuccess={() => { setInvoiceModalOpen(false); fetchData(); }} initialCustomerId={invoiceModalProps.customerId} initialLaborCost={invoiceModalProps.laborCost} workOrderId={invoiceModalProps.workOrderId} />
   <ReviewJobModal isOpen={reviewModalOpen} onClose={() => setReviewModalOpen(false)} workOrder={reviewWorkOrder} />
   {noShowReceiptWo && (
        <NoShowReceiptModal
          workOrderId={noShowReceiptWo.id}
          customerName={noShowReceiptWo.name}
          onClose={() => setNoShowReceiptWo(null)}
        />
      )}
      <StopSelectorModal isOpen={isStopModalOpen} onClose={() => setIsStopModalOpen(false)} />
   </>
  );
 };



