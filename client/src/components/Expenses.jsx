import { formatMoney } from '../lib/money';
import { useFinancialRefresh } from '../lib/useFinancialRefresh';
import { useNotice } from "./ui/NoticeProvider";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useForm, useWatch, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Receipt, Download, Plus, Building2, Wallet, Clock } from "lucide-react";
import { API_URL as BASE_API_URL, authHeaders, apiFetch } from "../lib/api";
import { deriveStatus } from "../lib/status";
import { exportLedger } from "../lib/excelExport";
import { PAYMENT_MODE_OPTIONS } from "../lib/paymentModes";
import { EXPENSE_CATEGORY_OPTIONS } from "../lib/expenseCategories";
import PageHeader from "./ui/PageHeader";
import Button from "./ui/Button";
import Select from "./ui/Select";
import Dialog from "./ui/Dialog";
import DataTable from "./ui/DataTable";
import StatWidget from "./ui/StatWidget";
import FilterBar from "./ui/FilterBar";
import SearchField from "./ui/SearchField";
import { TextInput, TextAreaField } from "./ui/Field";
import { StatusBadge } from "./ui/Badge";
import BookingsLoader from "./BookingsLoader";

const API_URL = `${BASE_API_URL}/api`;



const today = () => new Date().toISOString().split("T")[0];

// Total GST and Total Expense are always derived from Base Amount + the GST
// fields — never entered directly — so the ledger can never drift out of
// arithmetic sync the way a free-typed total could.
const expenseSchema = z.object({
  bookingId: z.string().min(1, "Pick a booking"),
  date: z.string().min(1, "Expense date is required"),
  vendorName: z.string().min(1, "Vendor name is required"),
  category: z.string().optional(),
  description: z.string().optional(),
  billNumber: z.string().optional(),
  billDate: z.string().optional(),
  baseAmount: z.coerce.number().positive("Enter a valid base amount"),
  inputCgst: z.coerce.number().min(0).optional(),
  inputSgst: z.coerce.number().min(0).optional(),
  inputIgst: z.coerce.number().min(0).optional(),
  paidAmount: z.coerce.number().min(0).optional(),
  paymentMode: z.string().optional(),
  bankName: z.string().optional(),
  paymentDate: z.string().optional(),
  transactionRef: z.string().optional(),
  notes: z.string().optional(),
});

export default function Expenses() {
  const refreshRevision = useFinancialRefresh();
  const notify = useNotice();
  const navigate = useNavigate();
  const location = useLocation();

  const [expenses, setExpenses] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showForm, setShowForm] = useState(false);

  const { register, handleSubmit, control, reset, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(expenseSchema),
    defaultValues: {
      bookingId: "",
      date: today(),
      vendorName: "",
      category: "",
      description: "",
      billNumber: "",
      billDate: "",
      baseAmount: "",
      inputCgst: "",
      inputSgst: "",
      inputIgst: "",
      paidAmount: "",
      paymentMode: "",
      bankName: "",
      paymentDate: "",
      transactionRef: "",
      notes: "",
    },
  });

  // Live preview of Total GST / Total Expense as the user fills in the GST
  // section — purely derived, never its own form field.
  const watchedBase = useWatch({ control, name: "baseAmount" });
  const watchedCgst = useWatch({ control, name: "inputCgst" });
  const watchedSgst = useWatch({ control, name: "inputSgst" });
  const watchedIgst = useWatch({ control, name: "inputIgst" });
  const previewTotalGst = (Number(watchedCgst) || 0) + (Number(watchedSgst) || 0) + (Number(watchedIgst) || 0);
  const previewTotalExpense = (Number(watchedBase) || 0) + previewTotalGst;

  const fetchAll = async () => {
    try {
      const [expensesRes, bookingsRes] = await Promise.all([
        apiFetch(`${API_URL}/expenses`, { headers: authHeaders() }),
        apiFetch(`${API_URL}/bookings`, { headers: authHeaders() }),
      ]);
      if (expensesRes.ok) setExpenses(await expensesRes.json());
      if (bookingsRes.ok) setBookings(await bookingsRes.json());
    } catch (err) {
      console.error("Error loading expenses:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, [refreshRevision]);

  useEffect(() => {
    if (location.state?.openCreate) {
      setShowForm(true);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.state, location.pathname, navigate]);

  const bookingById = useMemo(() => new Map(bookings.map((b) => [b._id, b])), [bookings]);

  const rows = useMemo(
    () =>
      expenses.map((e) => ({
        ...e,
        pending: (e.amount || 0) - (e.paidAmount || 0),
        status: e.paymentStatus || deriveStatus(e.amount, e.paidAmount),
        tripName: bookingById.get(e.bookingId)?.name || "—",
      })),
    [expenses, bookingById]
  );

  const filteredRows = useMemo(
    () =>
      rows
        .filter((e) => e.vendorName.toLowerCase().includes(searchQuery.toLowerCase()) || e.tripName.toLowerCase().includes(searchQuery.toLowerCase()))
        .filter((e) => statusFilter === "all" || e.status === statusFilter),
    [rows, searchQuery, statusFilter]
  );

  const totals = useMemo(() => {
    let billed = 0, paid = 0, gst = 0;
    rows.forEach((e) => { billed += e.amount || 0; paid += e.paidAmount || 0; gst += e.inputGst || 0; });
    return { billed, paid, pending: billed - paid, gst };
  }, [rows]);

  const onSubmit = async (values) => {
    try {
      const inputCgst = Number(values.inputCgst || 0);
      const inputSgst = Number(values.inputSgst || 0);
      const inputIgst = Number(values.inputIgst || 0);
      const totalGst = inputCgst + inputSgst + inputIgst;
      const baseAmount = Number(values.baseAmount);

      const res = await apiFetch(`${API_URL}/expenses`, {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          ...values,
          baseAmount,
          inputCgst,
          inputSgst,
          inputIgst,
          inputGst: totalGst,
          amount: baseAmount + totalGst,
          paidAmount: Number(values.paidAmount || 0),
        }),
      });
      if (!res.ok) { notify("This action could not be completed. Check your connection and try again."); return; }
      setShowForm(false);
      reset();
      fetchAll();
    } catch (err) {
      console.error("Error creating expense:", err);
      notify("This action could not be completed. Check your connection and try again.");
    }
  };

  const handleExport = () => {
    exportLedger("Expenses.xlsx", {
      sheetName: "Expenses",
      title: "Velocity Tours — Expenses",
      columns: [
        { key: "vendorName", header: "Vendor" },
        { key: "category", header: "Category", value: (e) => e.category || "" },
        { key: "billNumber", header: "Bill No", value: (e) => e.billNumber || "" },
        { key: "tripName", header: "Trip" },
        { key: "date", header: "Expense Date", value: (e) => new Date(e.date).toLocaleDateString("en-IN") },
        { key: "description", header: "Description", value: (e) => e.description || "" },
        { key: "baseAmount", header: "Base Amount", align: "right", currency: true, value: (e) => e.baseAmount || 0 },
        { key: "inputCgst", header: "Input CGST", align: "right", currency: true, value: (e) => e.inputCgst || 0 },
        { key: "inputSgst", header: "Input SGST", align: "right", currency: true, value: (e) => e.inputSgst || 0 },
        { key: "inputIgst", header: "Input IGST", align: "right", currency: true, value: (e) => e.inputIgst || 0 },
        { key: "inputGst", header: "Total GST", align: "right", currency: true, value: (e) => e.inputGst || 0 },
        { key: "amount", header: "Total Expense", align: "right", currency: true },
        { key: "paymentMode", header: "Payment Mode", value: (e) => e.paymentMode || "" },
        { key: "bankName", header: "Bank Account", value: (e) => e.bankName || "" },
        { key: "transactionRef", header: "Transaction Ref / UTR", value: (e) => e.transactionRef || "" },
        { key: "paidAmount", header: "Paid", align: "right", currency: true },
        { key: "pending", header: "Pending", align: "right", currency: true, pendingHighlight: true },
        { key: "status", header: "Status" },
        { key: "notes", header: "Remarks", value: (e) => e.notes || "" },
      ],
      rows: filteredRows,
      totalsColumns: ["baseAmount", "inputCgst", "inputSgst", "inputIgst", "inputGst", "amount", "paidAmount", "pending"],
    });
  };

  const columns = useMemo(() => [
    {
      accessorKey: "vendorName",
      header: "Vendor",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-orange-100 dark:bg-orange-900/30 flex items-center justify-center text-orange-600 dark:text-orange-400 shrink-0">
            <Building2 size={16} />
          </div>
          <div>
            <p className="font-bold text-slate-800 dark:text-white">{row.original.vendorName}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              {row.original.tripName}
              {row.original.category && (
                <span className="rounded-full bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-300">
                  {row.original.category}
                </span>
              )}
            </p>
          </div>
        </div>
      ),
    },
    {
      accessorKey: "date",
      header: "Date",
      cell: ({ row }) => <span className="text-sm text-slate-500">{new Date(row.original.date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>,
    },
    {
      accessorKey: "amount",
      header: "Billed",
      meta: { align: "right" },
      cell: ({ getValue }) => <span className="font-semibold text-slate-800 dark:text-white">{formatMoney(getValue())}</span>,
    },
    {
      accessorKey: "inputGst",
      header: "GST",
      meta: { align: "right" },
      cell: ({ getValue }) => <span className="text-slate-500 dark:text-slate-400">{getValue() ? formatMoney(getValue()) : "—"}</span>,
    },
    {
      accessorKey: "paidAmount",
      header: "Paid",
      meta: { align: "right" },
      cell: ({ getValue }) => <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{formatMoney(getValue())}</span>,
    },
    {
      accessorKey: "pending",
      header: "Pending",
      meta: { align: "right" },
      cell: ({ getValue }) => <span className={`font-semibold ${getValue() > 0 ? "text-orange-500" : "text-slate-400"}`}>{formatMoney(getValue())}</span>,
    },
    {
      accessorKey: "status",
      header: "Status",
      meta: { align: "right" },
      cell: ({ getValue }) => <StatusBadge status={getValue()} />,
    },
  ], []);

  if (loading) return <BookingsLoader message="Loading expenses..." />;

  return (
    <div className="app-page">
      <PageHeader
        title="Expenses"
        actions={
          <>
            <Button variant="outline" icon={Download} requiresData onPress={handleExport}>Export</Button>
            <Button icon={Plus} onPress={() => setShowForm(true)}>Add Expense</Button>
          </>
        }
      />

      <div className="financial-summary">
        <StatWidget title="Total Billed" value={formatMoney(totals.billed)} subtext="Lifetime" icon={Receipt} tone="slate" />
        <StatWidget title="Total GST" value={formatMoney(totals.gst)} subtext="Input GST recorded" icon={Receipt} tone="blue" />
        <StatWidget title="Total Paid" value={formatMoney(totals.paid)} subtext="To vendors" icon={Wallet} tone="emerald" />
        <StatWidget title="Total Pending" value={formatMoney(totals.pending)} subtext="Across all vendors" icon={Clock} tone="orange" />
      </div>

      <div className="workspace-toolbar">
        <FilterBar label="Status:">
          <Select
            ariaLabel="Payment status filter" value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: "all", label: "All" },
              { value: "paid", label: "Paid" },
              { value: "partial", label: "Partial" },
              { value: "pending", label: "Pending" },
            ]}
          />
        </FilterBar>

        <SearchField
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search vendors or trips..."
          className="w-full sm:w-80"
        />
      </div>

      <DataTable
        columns={columns}
        data={filteredRows}
        onRowClick={(e) => e.bookingId && navigate(`/app/bookings/${e.bookingId}`)}
        emptyIcon={Receipt}
        emptyTitle="No expenses yet"
        emptyDescription="Add an expense to start tracking what's owed."
        pageSize={10}
      />

      <Dialog
        open={showForm}
        onOpenChange={setShowForm}
        title="Add Expense"
        description="Expenses entered here are retained independently. To add an unpaid cost that is removed with a booking, use Add booking cost on that booking."
        size="lg"
        footer={
          <Button fullWidth loading={isSubmitting} onPress={handleSubmit(onSubmit)}>
            Save Expense
          </Button>
        }
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">Expense Details</h3>

            <Controller
              control={control}
              name="bookingId"
              render={({ field }) => (
                <Select
                  label="Trip"
                  value={field.value}
                  onChange={field.onChange}
                  placeholder="Which booking is this expense for?"
                  options={[...bookings].sort((a, b) => new Date(b.date) - new Date(a.date)).map((b) => ({ value: b._id, label: `${b.clientName} — ${b.name}` }))}
                />
              )}
            />
            {errors.bookingId && <p className="text-xs font-medium text-[var(--color-danger)] -mt-2">{errors.bookingId.message}</p>}

            <div className="grid grid-cols-2 gap-3">
              <TextInput label="Expense Date" type="date" error={errors.date?.message} {...register("date")} />
              <TextInput label="Vendor / Payee" placeholder="e.g. Indigo Airlines, Taj Hotel" error={errors.vendorName?.message} {...register("vendorName")} />
            </div>

            <Controller
              control={control}
              name="category"
              render={({ field }) => (
                <Select label="Expense Category" value={field.value} onChange={field.onChange} options={EXPENSE_CATEGORY_OPTIONS} placeholder="Select category" />
              )}
            />

            <TextInput label="Base Amount (Taxable Amount)" type="number" placeholder="0.00" error={errors.baseAmount?.message} {...register("baseAmount")} />
            <TextInput label="Total Paid" type="number" placeholder="0.00" {...register("paidAmount")} />
            <details className="form-section">
              <summary>Invoice & description</summary>
              <div className="space-y-4">
            <TextAreaField label="Description" placeholder="What is this expense for?" {...register("description")} />

            <div className="grid grid-cols-2 gap-3">
              <TextInput label="Invoice / Bill Number" placeholder="Optional" {...register("billNumber")} />
              <TextInput label="Invoice Date" type="date" {...register("billDate")} />
            </div>

              </div>
            </details>
          </div>

          <details className="form-section">
            <summary>GST details</summary>
            <div className="space-y-4">

            <div className="grid grid-cols-3 gap-3">
              <TextInput label="Input CGST" type="number" placeholder="0.00" {...register("inputCgst")} />
              <TextInput label="Input SGST" type="number" placeholder="0.00" {...register("inputSgst")} />
              <TextInput label="Input IGST" type="number" placeholder="0.00" hint="Only if applicable" {...register("inputIgst")} />
            </div>

            <div className="rounded-2xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-muted)] p-4 space-y-1.5">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-500 dark:text-slate-400">Total GST</span>
                <span className="font-semibold text-slate-800 dark:text-white">{formatMoney(previewTotalGst)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-500 dark:text-slate-400">Total Expense Amount</span>
                <span className="font-bold text-slate-800 dark:text-white">{formatMoney(previewTotalExpense)}</span>
              </div>
            </div>
          </div>

          </details>
          <details className="form-section">
            <summary>Payment details & remarks</summary>
            <div className="space-y-4">

            <div className="grid grid-cols-2 gap-3">
              <Controller
                control={control}
                name="paymentMode"
                render={({ field }) => (
                  <Select label="Payment Mode" value={field.value} onChange={field.onChange} options={PAYMENT_MODE_OPTIONS} placeholder="Select mode" />
                )}
              />
              <TextInput label="Bank Account" placeholder="Optional" {...register("bankName")} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <TextInput label="Payment Date" type="date" {...register("paymentDate")} />
              <TextInput label="Transaction Ref / UTR" placeholder="Optional" {...register("transactionRef")} />
            </div>

            <TextAreaField label="Remarks" placeholder="Optional notes" {...register("notes")} />
            </div>
          </details>
        </form>
      </Dialog>
    </div>
  );
}
