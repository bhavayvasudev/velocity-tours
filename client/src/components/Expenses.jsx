import ExpenseEditor from './ExpenseEditor';
import { applySavedExpense } from '../lib/expenseForm';
import { formatMoney, sumMoney, subtractMoney } from '../lib/money';
import { useFinancialRefresh } from '../lib/useFinancialRefresh';
import { readCachedJson } from '../lib/queryCache';
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Receipt, Download, Plus, Building2, Wallet, Clock } from "lucide-react";
import { API_URL as BASE_API_URL, authHeaders, apiFetch } from "../lib/api";
import { deriveStatus } from "../lib/status";
import { exportLedger } from "../lib/excelExport";
import PageHeader from "./ui/PageHeader";
import Button from "./ui/Button";
import Select from "./ui/Select";
import DataTable from "./ui/DataTable";
import StatWidget from "./ui/StatWidget";
import FilterBar from "./ui/FilterBar";
import SearchField from "./ui/SearchField";
import { StatusBadge } from "./ui/Badge";
import BookingsLoader from "./BookingsLoader";

const API_URL = `${BASE_API_URL}/api`;



export default function Expenses() {
  const refreshRevision = useFinancialRefresh({ ignoreSource: 'expenses' });
  const navigate = useNavigate();
  const location = useLocation();

  const [expenses, setExpenses] = useState(() => readCachedJson('/api/expenses') || []);
  const [bookings, setBookings] = useState(() => readCachedJson('/api/bookings') || []);
  const [loading, setLoading] = useState(() => !readCachedJson('/api/expenses') || !readCachedJson('/api/bookings'));
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showForm, setShowForm] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);

  const fetchAll = async () => {
    try {
      const [expensesRes, bookingsRes] = await Promise.all([
        apiFetch(`${API_URL}/expenses`, { headers: authHeaders(), revalidate: true }),
        apiFetch(`${API_URL}/bookings`, { headers: authHeaders(), revalidate: true }),
      ]);
      if (expensesRes.ok) setExpenses(readCachedJson(`${API_URL}/expenses`) ?? await expensesRes.json());
      if (bookingsRes.ok) setBookings(readCachedJson(`${API_URL}/bookings`) ?? await bookingsRes.json());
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
      setEditingExpense(null); setShowForm(true);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.state, location.pathname, navigate]);

  const bookingById = useMemo(() => new Map(bookings.map((b) => [b._id, b])), [bookings]);

  const rows = useMemo(
    () =>
      expenses.map((e) => ({
        ...e,
        pending: subtractMoney(e.amount, e.paidAmount),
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
    rows.forEach((e) => { billed = sumMoney(billed, e.amount); paid = sumMoney(paid, e.paidAmount); gst = sumMoney(gst, e.inputGst); });
    return { billed, paid, pending: subtractMoney(billed, paid), gst };
  }, [rows]);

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
        { key: "tdsAmount", header: "TDS Amount", align: "right", currency: true, value: (e) => e.tdsAmount || 0 },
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
      totalsColumns: ["baseAmount", "inputCgst", "inputSgst", "inputIgst", "tdsAmount", "inputGst", "amount", "paidAmount", "pending"],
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
            <Button icon={Plus} onPress={() => { setEditingExpense(null); setShowForm(true); }}>Add Expense</Button>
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
        emptyIcon={Receipt}
        emptyTitle="No expenses yet"
        emptyDescription="Add an expense to start tracking what's owed."
        pageSize={10}
        onRowClick={(expense) => { setEditingExpense(expense); setShowForm(true); }}
      />

      {showForm && <ExpenseEditor
        expense={editingExpense}
        bookings={bookings}
        refreshSource="expenses"
        onClose={() => setShowForm(false)}
        onSaved={(saved) => {
          setExpenses((current) => applySavedExpense(current, saved));
          setEditingExpense(null);
          setShowForm(false);
        }}
      />}

    </div>
  );
}
