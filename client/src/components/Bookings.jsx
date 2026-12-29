import { useNotice } from "./ui/NoticeProvider";
import { useState, useEffect, useMemo } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Plus,
  Briefcase,
  Download,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  CreditCard,
  Loader2,
  Plane,
  Building2,
  Globe,
  Calendar,
  Edit2,
  ArrowDownLeft,
  MoreHorizontal,
  Trash2,
  Eye
} from "lucide-react";
import BookingsLoader from "./BookingsLoader";
import { API_URL as BASE_API_URL, authHeaders, apiFetch } from "../lib/api";
import { openInvoice } from "../lib/invoice";
import { deriveStatus } from "../lib/status";
import { exportLedger, exportServiceTaxReport } from "../lib/excelExport";
import { PAYMENT_MODE_OPTIONS } from "../lib/paymentModes";
import PageHeader from "./ui/PageHeader";
import Button from "./ui/Button";
import Select from "./ui/Select";
import Dropdown from "./ui/Dropdown";
import Dialog from "./ui/Dialog";
import EmptyState from "./ui/EmptyState";
import FilterBar from "./ui/FilterBar";
import SearchField from "./ui/SearchField";
import DataTable from "./ui/DataTable";
import { StatusBadge } from "./ui/Badge";
import { TextInput } from "./ui/Field";

const API_URL = `${BASE_API_URL}/api`;

// Soft pastel icon-chip tones per trip type — echoes the reference app's
// per-merchant icon color instead of every row wearing the same blue chip.
const TRIP_ICON_TONES = {
  flight: { icon: Plane, tone: "bg-blue-100 text-blue-600 dark:bg-[var(--color-surface-muted)] dark:text-blue-300" },
  stay: { icon: Building2, tone: "bg-violet-100 text-violet-600 dark:bg-violet-900/30 dark:text-violet-300" },
  visa: { icon: Globe, tone: "bg-teal-100 text-teal-600 dark:bg-teal-900/30 dark:text-teal-300" },
  default: { icon: Calendar, tone: "bg-slate-100 text-slate-500 dark:bg-slate-700/60 dark:text-slate-300" },
};

// Payment-status pill tones for the booking card feed — a colored dot +
// tinted background instead of the flat admin-dashboard badge, so status
// reads at a glance the way a banking app's transaction state does.
const formatMoney = (amount) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount || 0);

const formatDate = (dateString) =>
  new Date(dateString).toLocaleDateString("en-IN", { month: "short", day: "numeric", year: "numeric" });

// Dynamic per-trip-type icon + soft pastel chip tone
const getTripIconMeta = (name) => {
  const lower = (name || "").toLowerCase();
  if (lower.includes("air") || lower.includes("flight") || lower.includes("ticket")) return TRIP_ICON_TONES.flight;
  if (lower.includes("hotel") || lower.includes("room") || lower.includes("stay")) return TRIP_ICON_TONES.stay;
  if (lower.includes("visa") || lower.includes("earth") || lower.includes("global") || lower.includes("world")) return TRIP_ICON_TONES.visa;
  return TRIP_ICON_TONES.default;
};

const defaultFormValues = () => ({
  name: "",
  clientName: "",
  totalClientPayment: "",
  clientPaidAmount: "",
  date: new Date().toISOString().split("T")[0],
  invoiceNumber: "",
  paymentStatus: "pending",
  paymentMode: "",
  paymentDate: "",
  bankName: "",
  paymentReference: "",
  remarks: "",
});

const bookingToFormValues = (booking) => ({
  name: booking.name || "",
  clientName: booking.clientName || "",
  totalClientPayment: booking.totalClientPayment ?? "",
  clientPaidAmount: booking.clientPaidAmount ?? "",
  date: booking.date ? new Date(booking.date).toISOString().split("T")[0] : "",
  invoiceNumber: booking.invoiceNumber || "",
  paymentStatus: booking.paymentStatus || "pending",
  paymentMode: booking.paymentMode || "",
  paymentDate: booking.paymentDate ? new Date(booking.paymentDate).toISOString().split("T")[0] : "",
  bankName: booking.bankName || "",
  paymentReference: booking.paymentReference || "",
  remarks: booking.remarks || "",
});

const bookingSchema = z.object({
  name: z.string().min(1, "Trip name is required"),
  clientName: z.string().min(1, "Customer name is required"),
  totalClientPayment: z.coerce.number().positive("Enter a valid amount"),
  clientPaidAmount: z.coerce.number().min(0, "Cannot be negative").optional(),
  date: z.string().min(1, "Date is required"),
  invoiceNumber: z.string().optional(),
  paymentStatus: z.enum(["paid", "partial", "pending"]).default("pending"),
  paymentMode: z.string().optional(),
  paymentDate: z.string().optional(),
  bankName: z.string().optional(),
  paymentReference: z.string().optional(),
  remarks: z.string().optional(),
});

export default function Bookings() {
  const notify = useNotice();
  const navigate = useNavigate();
  const location = useLocation();

  /* ================= STATE ================= */
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingBooking, setEditingBooking] = useState(null);
  const [receivingBooking, setReceivingBooking] = useState(null);
  const [receiveAmount, setReceiveAmount] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [isExporting, setIsExporting] = useState(false);

  // Filters
  const [filterType, setFilterType] = useState("all");
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
  const [selectedQuarter, setSelectedQuarter] = useState("Q1");

  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(bookingSchema),
    defaultValues: defaultFormValues(),
  });

  const watchedTotal = watch("totalClientPayment");
  const watchedPaid = watch("clientPaidAmount");
  const pendingAmount = Math.max((Number(watchedTotal) || 0) - (Number(watchedPaid) || 0), 0);

  /* ================= HELPERS ================= */
  // Tax Calculation (Inclusive 18%)
  const calculateTaxComponents = (amount) => {
    const base = Math.round(amount / 1.18);
    const totalTax = amount - base;
    return {
      base,
      tax: totalTax,
      cgst: totalTax / 2,
      sgst: totalTax / 2
    };
  };

  const yearOptions = [];
  const currentYear = new Date().getFullYear();
  for (let i = currentYear - 2; i <= currentYear + 5; i++) {
    yearOptions.push(i);
  }

  /* ================= EFFECTS ================= */
  useEffect(() => {
    const fetchBookings = async () => {
      try {
        setLoading(true);
        const res = await apiFetch(`${API_URL}/bookings`, {
          headers: authHeaders(),
        });

        if (!res.ok) throw new Error("Failed to fetch");

        const data = await res.json();
        setBookings(Array.isArray(data) ? data : []);
      } catch {
        setLoadError(true);
      } finally {
        setLoading(false);
      }
    };

    fetchBookings();
  }, []);

  // The floating nav's "New Booking" pill lands here with a state flag so
  // the create dialog opens immediately instead of requiring an extra click
  // once the list loads.
  useEffect(() => {
    if (location.state?.openCreate) {
      setShowForm(true);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.state, location.pathname, navigate]);

  /* ================= FILTER LOGIC (unchanged) ================= */
  const filteredBookings = useMemo(() => bookings.filter((b) => {
    const matchesSearch =
      b.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      b.clientName.toLowerCase().includes(searchQuery.toLowerCase());

    if (!matchesSearch) return false;

    if (filterType === "all") return true;

    const d = new Date(b.date);
    const m = d.getMonth();
    const y = d.getFullYear();

    if (filterType === "monthly") {
      return m === selectedMonth && y === selectedYear;
    }

    if (filterType === "yearly") {
      const fyStart = new Date(selectedYear, 3, 1);
      const fyEnd = new Date(selectedYear + 1, 2, 31);
      return d >= fyStart && d <= fyEnd;
    }

    if (filterType === "quarterly") {
      const ranges = {
        Q1: [3, 5],
        Q2: [6, 8],
        Q3: [9, 11],
        Q4: [0, 2],
      };
      const [start, end] = ranges[selectedQuarter];
      const fy = selectedQuarter === "Q4" && m <= 2 ? selectedYear + 1 : selectedYear;

      if (selectedQuarter === "Q4") {
         return (m >= 0 && m <= 2 && y === selectedYear + 1);
      }
      return m >= start && m <= end && y === fy;
    }

    return true;
  }), [bookings, searchQuery, filterType, selectedYear, selectedMonth, selectedQuarter]);

  /* ================= EXPORT LOGIC (unchanged calculations) ================= */

  // 1. PAYMENT REPORT — columns extended to mirror the company's historical
  // ledger layout (invoice no / date / amount / name / bank received /
  // amount received / pending / remarks).
  const handleExportPayment = () => {
    exportLedger("Payment_Report.xlsx", {
      sheetName: "Payment Report",
      title: "Velocity Tours — Payment Report",
      columns: [
        { key: "invoiceNumber", header: "Invoice No", value: (b) => b.invoiceNumber || "—" },
        { key: "date", header: "Date", value: (b) => new Date(b.date).toLocaleDateString("en-IN") },
        { key: "totalClientPayment", header: "Amount", align: "right", currency: true },
        { key: "clientName", header: "Name" },
        { key: "paymentMode", header: "Received (Bank/Mode)", value: (b) => b.paymentMode || "" },
        { key: "clientPaidAmount", header: "Amount Received", align: "right", currency: true },
        { key: "pending", header: "Pending", align: "right", currency: true, pendingHighlight: true, value: (b) => b.totalClientPayment - (b.clientPaidAmount || 0) },
        { key: "remarks", header: "Remarks", value: (b) => b.remarks || "" },
      ],
      rows: filteredBookings,
      totalsColumns: ["totalClientPayment", "clientPaidAmount", "pending"],
    });
  };

  // 2. SERVICE TAX REPORT (unchanged)
  const handleExportServiceTax = async () => {
    setIsExporting(true);

    try {
      const enrichedBookings = await Promise.all(
        filteredBookings.map(async (b) => {
          let totalVendorCost = 0;
          try {
            const res = await apiFetch(`${API_URL}/expenses/booking/${b._id}`, {
              headers: authHeaders(),
            });
            if (res.ok) {
              const expenses = await res.json();
              totalVendorCost = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            }
          } catch (e) {
            console.error("Failed to fetch expenses for export", e);
          }

          const netProfit = b.totalClientPayment - totalVendorCost;
          const clientTax = calculateTaxComponents(b.totalClientPayment);
          const vendorTax = calculateTaxComponents(totalVendorCost);

          return {
            income: b.totalClientPayment,
            profit: netProfit,
            clientSGST: clientTax.sgst,
            clientCGST: clientTax.cgst,
            vendorCGST: vendorTax.cgst,
            vendorSGST: vendorTax.sgst,
            vendorIGST: 0
          };
        })
      );

      await exportServiceTaxReport("Service_Tax_Report.xlsx", enrichedBookings);
    } catch (error) {
      console.error("Export failed:", error);
      notify("Failed to generate report. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  /* ================= CREATE BOOKING ================= */
  const onSubmit = async (values) => {
    try {
      const payload = {
        ...values,
        totalClientPayment: Number(values.totalClientPayment),
        clientPaidAmount: Number(values.clientPaidAmount || 0),
      };

      if (editingBooking) {
        const res = await apiFetch(`${API_URL}/bookings/${editingBooking._id}`, {
          method: "PUT",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
        });
        if (!res.ok) { notify("This action could not be completed. Check your connection and try again."); return; }
        const updated = await res.json();
        setBookings((prev) => prev.map((b) => (b._id === updated._id ? updated : b)));
      } else {
        const res = await apiFetch(`${API_URL}/bookings`, {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
        });
        if (!res.ok) { notify("This action could not be completed. Check your connection and try again."); return; }
        const newBooking = await res.json();
        setBookings((prev) => [newBooking, ...prev]);
      }

      setShowForm(false);
      setEditingBooking(null);
      reset(defaultFormValues());
    } catch (error) {
      console.error("Error saving booking:", error);
      notify("This action could not be completed. Check your connection and try again.");
    }
  };

  const handleNewBooking = () => {
    setEditingBooking(null);
    reset(defaultFormValues());
    setShowForm(true);
  };

  const handleEditBooking = (booking) => {
    setEditingBooking(booking);
    reset(bookingToFormValues(booking));
    setShowForm(true);
  };

  const openReceivePayment = (booking) => {
    setReceivingBooking(booking);
    setReceiveAmount("");
  };

  const submitReceivePayment = async () => {
    if (!receivingBooking) return;
    const amount = Number(receiveAmount);
    if (!amount || amount <= 0) return;

    const newPaid = Math.min((receivingBooking.clientPaidAmount || 0) + amount, receivingBooking.totalClientPayment);
    try {
      const res = await apiFetch(`${API_URL}/bookings/${receivingBooking._id}`, {
        method: "PUT",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          clientPaidAmount: newPaid,
          paymentStatus: deriveStatus(receivingBooking.totalClientPayment, newPaid),
        }),
      });
      if (!res.ok) { notify("This action could not be completed. Check your connection and try again."); return; }
      const updated = await res.json();
      setBookings((prev) => prev.map((b) => (b._id === updated._id ? updated : b)));
      setReceivingBooking(null);
      setReceiveAmount("");
    } catch (error) {
      console.error("Error recording payment:", error);
      notify("This action could not be completed. Check your connection and try again.");
    }
  };

  const handleDeleteBooking = async (booking) => {
    if (!window.confirm(`Delete "${booking.name}"? This cannot be undone.`)) return;
    try {
      const res = await apiFetch(`${API_URL}/bookings/${booking._id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!res.ok) { notify("This action could not be completed. Check your connection and try again."); return; }
      setBookings((prev) => prev.filter((b) => b._id !== booking._id));
    } catch (error) {
      console.error("Error deleting booking:", error);
      notify("This action could not be completed. Check your connection and try again.");
    }
  };

  /* ================= RENDER ================= */
  return (
    <div className="app-page">

      <PageHeader
        title="Bookings"
        actions={
          <>
            <Dropdown
              trigger={
                <Button variant="outline" requiresData icon={isExporting ? Loader2 : Download} disabled={isExporting}>
                  Export <ChevronDown size={16} />
                </Button>
              }
              items={[
                {
                  key: "service-tax",
                  label: "Service Tax Report",
                  description: "Profit & GST Data",
                  icon: FileText,
                  onSelect: handleExportServiceTax,
                },
                {
                  key: "payment",
                  label: "Payment Report",
                  description: "Client Payments",
                  icon: CreditCard,
                  onSelect: handleExportPayment,
                },
              ]}
            />
            <Button icon={Plus} onPress={handleNewBooking}>New Booking</Button>
          </>
        }
      />

      {/* CONTROLS BAR (Filters + Search) */}
      <div className="workspace-toolbar">
        <FilterBar label="Filter:">
          <Select
            ariaLabel="Reporting period" value={filterType}
            onChange={setFilterType}
            options={[
              { value: "all", label: "All Time" },
              { value: "monthly", label: "Monthly" },
              { value: "quarterly", label: "Quarterly" },
              { value: "yearly", label: "Financial Year" },
            ]}
          />

          {filterType !== "all" && (
            <>
              <Select
                ariaLabel="Year" value={String(selectedYear)}
                onChange={(v) => setSelectedYear(Number(v))}
                options={yearOptions.map((y) => ({
                  value: String(y),
                  label: filterType === "monthly" ? String(y) : `FY ${y}-${y + 1}`,
                }))}
              />

              {filterType === "quarterly" && (
                <Select
                  ariaLabel="Quarter" value={selectedQuarter}
                  onChange={setSelectedQuarter}
                  options={[
                    { value: "Q1", label: "Q1 (Apr–Jun)" },
                    { value: "Q2", label: "Q2 (Jul–Sep)" },
                    { value: "Q3", label: "Q3 (Oct–Dec)" },
                    { value: "Q4", label: "Q4 (Jan–Mar)" },
                  ]}
                />
              )}

              {filterType === "monthly" && (
                <Select
                  ariaLabel="Month" value={String(selectedMonth)}
                  onChange={(v) => setSelectedMonth(Number(v))}
                  options={Array.from({ length: 12 }, (_, i) => ({
                    value: String(i),
                    label: new Date(0, i).toLocaleString("default", { month: "long" }),
                  }))}
                />
              )}
            </>
          )}
        </FilterBar>

        <SearchField
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search bookings or customers..."
          className="w-full xl:w-72"
        />
      </div>

      <DataTable
        label="Bookings"
        loading={loading}
        columns={[
          {
            accessorKey: "name", header: "Booking / Customer",
            cell: ({ row }) => {
              const { icon: TripIcon } = getTripIconMeta(row.original.name);
              return <button className="booking-name" onClick={() => navigate(`/app/bookings/${row.original._id}`)}>
                <span className="record-icon"><TripIcon size={16} /></span>
                <span><strong>{row.original.name}</strong><small>{row.original.clientName}</small></span>
              </button>;
            },
          },
          { accessorKey: "date", header: "Date", cell: ({getValue}) => <span className="text-xs whitespace-nowrap text-[var(--color-text-muted)]">{formatDate(getValue())}</span> },
          { accessorKey: "totalClientPayment", header: "Amount", meta: {align:"right"}, cell: ({getValue}) => <span className="font-semibold">{formatMoney(getValue())}</span> },
          { id: "pending", header: "Outstanding", accessorFn: (b) => b.totalClientPayment - (b.clientPaidAmount || 0), meta: {align:"right"}, cell: ({getValue}) => <span className={getValue() > 0 ? "summary-tone-warning" : "text-[var(--color-text-muted)]"}>{formatMoney(getValue())}</span> },
          { accessorKey: "paymentStatus", header: "Status", cell: ({getValue}) => <StatusBadge status={getValue()} /> },
          { id: "actions", header: "", enableSorting: false, meta: {align:"right"}, cell: ({row}) => <Dropdown trigger={<Button variant="ghost" size="sm" icon={MoreHorizontal} aria-label={`Actions for ${row.original.name}`} />} items={[
            { key: "payment", label: "Receive payment", icon: ArrowDownLeft, onSelect: () => openReceivePayment(row.original) },
            { key: "invoice", label: "View invoice", icon: FileText, onSelect: () => openInvoice(row.original) },
            { key: "edit", label: "Edit booking", icon: Edit2, onSelect: () => handleEditBooking(row.original) },
            { key: "details", label: "View details", icon: Eye, onSelect: () => navigate(`/app/bookings/${row.original._id}`) },
            { key: "delete", label: "Delete booking", icon: Trash2, danger: true, onSelect: () => handleDeleteBooking(row.original) },
          ]} /> },
        ]}
        data={filteredBookings}
        onRowClick={(b) => navigate(`/app/bookings/${b._id}`)}
        emptyIcon={Briefcase}
        emptyTitle={loadError ? "Bookings unavailable" : searchQuery || filterType !== "all" ? "No matching bookings" : "No bookings yet"}
        emptyDescription={loadError ? "Check the connection and try again." : "Create a booking or adjust your search and filters."}
      />

      {/* NEW / EDIT BOOKING DIALOG */}
      <Dialog
        open={showForm}
        onOpenChange={(open) => {
          setShowForm(open);
          if (!open) setEditingBooking(null);
        }}
        title={editingBooking ? "Edit Booking" : "New Booking"}
        size="lg"
        footer={
          <Button fullWidth loading={isSubmitting} onPress={handleSubmit(onSubmit)}>
            {editingBooking ? "Save Changes" : "Create Booking"}
          </Button>
        }
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextInput label="Trip Name" placeholder="e.g. Dubai Family Trip" error={errors.name?.message} {...register("name")} />
            <TextInput label="Customer Name" placeholder="Customer's full name" error={errors.clientName?.message} {...register("clientName")} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextInput label="Invoice Number" placeholder="Optional" {...register("invoiceNumber")} />
            <TextInput label="Booking Date" type="date" error={errors.date?.message} {...register("date")} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <TextInput label="Invoice Amount" type="number" placeholder="0.00" error={errors.totalClientPayment?.message} {...register("totalClientPayment")} />
            <TextInput label="Amount Received" type="number" placeholder="0.00" error={errors.clientPaidAmount?.message} {...register("clientPaidAmount")} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <TextInput label="Pending Amount" value={formatMoney(pendingAmount)} disabled readOnly />
            <Controller control={control} name="paymentStatus" render={({field}) => <Select label="Payment Status" value={field.value} onChange={field.onChange}
              options={[{value:"pending",label:"Pending"},{value:"partial",label:"Partial"},{value:"paid",label:"Paid"}]} />} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Controller control={control} name="paymentMode" render={({field}) => <Select label="Payment Mode" value={field.value} onChange={field.onChange} options={PAYMENT_MODE_OPTIONS} placeholder="Select mode" />} />
            <TextInput label="Payment Date" type="date" {...register("paymentDate")} />
          </div>
          <details className="form-section">
            <summary>Bank details & notes</summary>
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <TextInput label="Bank Name" placeholder="Optional" {...register("bankName")} />
                <TextInput label="Payment Reference" placeholder="Cheque no. / UTR (optional)" {...register("paymentReference")} />
              </div>
              <TextInput label="Remarks / Notes" placeholder="Optional notes" {...register("remarks")} />
            </div>
          </details>
        </form>
      </Dialog>

      {/* RECEIVE PAYMENT DIALOG */}
      <Dialog
        open={!!receivingBooking}
        onOpenChange={(open) => { if (!open) setReceivingBooking(null); }}
        title="Receive Payment"
        description={receivingBooking ? `Log an amount received for "${receivingBooking.name}".` : undefined}
        footer={
          <Button fullWidth onPress={submitReceivePayment} disabled={!receiveAmount || Number(receiveAmount) <= 0}>
            Record Payment
          </Button>
        }
      >
        {receivingBooking && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl bg-[var(--color-surface-muted)] px-4 py-3 text-sm">
              <span className="text-[var(--color-text-muted)]">Pending amount</span>
              <span className="font-bold text-slate-800 dark:text-white">
                {formatMoney(receivingBooking.totalClientPayment - (receivingBooking.clientPaidAmount || 0))}
              </span>
            </div>
            <TextInput
              label="Amount Received"
              type="number"
              placeholder="0.00"
              value={receiveAmount}
              onChange={(e) => setReceiveAmount(e.target.value)}
            />
          </div>
        )}
      </Dialog>
    </div>
  );
}
