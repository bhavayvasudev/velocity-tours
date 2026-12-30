import { bookingToFormValues } from '../lib/bookingFormValues';
import { formatMoney, sumMoney, validMoney } from '../lib/money';
import { serviceTaxReportRows } from '../lib/serviceTaxReport';
import { useVendorHistory } from '../lib/useVendorHistory';
import { bookingListParams } from '../lib/bookingListParams';
import { useFinancialRefresh } from '../lib/useFinancialRefresh';
import { readCachedJson, seedQueryCache } from '../lib/queryCache';
import BookingDeletionDialog from "./BookingDeletionDialog";
import { useAuth } from '../context/AuthContext';
import { useNotice } from "./ui/NoticeProvider";
import { useState, useEffect, useMemo, Suspense, lazy } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
  Plus,
  Briefcase,
  Download,
  ChevronDown,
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
import { API_URL as BASE_API_URL, authHeaders, apiFetch } from "../lib/api";
import { openInvoice } from "../lib/invoice";
import { deriveStatus } from "../lib/status";
import { exportLedger, exportServiceTaxReport } from "../lib/excelExport";
import PageHeader from "./ui/PageHeader";
import Button from "./ui/Button";
import Select from "./ui/Select";
import Dropdown from "./ui/Dropdown";
import Dialog from "./ui/Dialog";
import FilterBar from "./ui/FilterBar";
import SearchField from "./ui/SearchField";
import DataTable from "./ui/DataTable";
import { StatusBadge } from "./ui/Badge";
import { TextInput } from "./ui/Field";
import { bookingAmountError } from '../lib/bookingAmount';

const BookingEditor = lazy(() => import('./BookingEditor'));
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

export default function Bookings() {
  const { user } = useAuth();
  const vendorHistory = useVendorHistory();
  const refreshRevision = useFinancialRefresh({ ignoreSource: 'bookings' });
  const notify = useNotice();
  const navigate = useNavigate();
  const location = useLocation();

  /* ================= STATE ================= */
  const [bookings, setBookings] = useState(() => readCachedJson('/api/bookings?page=1&limit=10')?.items || []);
  const [totalBookings, setTotalBookings] = useState(() => readCachedJson('/api/bookings?page=1&limit=10')?.total || 0);
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });
  const [sorting, setSorting] = useState([]);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [deletingBookingId, setDeletingBookingId] = useState(null);
  const [loading, setLoading] = useState(() => !readCachedJson('/api/bookings?page=1&limit=10'));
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

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);
  const filterQuery = useMemo(() => bookingListParams({ search: debouncedSearch, filterType, year: selectedYear,
    month: selectedMonth, quarter: selectedQuarter, sorting }).toString(),
    [debouncedSearch, filterType, selectedYear, selectedMonth, selectedQuarter, sorting]);
  const listUrl = `${API_URL}/bookings?${filterQuery}${filterQuery ? '&' : ''}page=${pagination.pageIndex + 1}&limit=${pagination.pageSize}`;
  const resetPage = () => setPagination((value) => ({ ...value, pageIndex: 0 }));
  const applyConfirmedRows = (items, total, { revalidate = false } = {}) => {
    setBookings(items);
    setTotalBookings(total);
    if (revalidate) setReloadVersion((value) => value + 1);
    else if (items.length || pagination.pageIndex === 0) seedQueryCache(listUrl,
      { items, total, page: pagination.pageIndex + 1, limit: pagination.pageSize }, user?.id);
  };
  const exportBookings = async () => {
    const response = await apiFetch(`${API_URL}/bookings${filterQuery ? '?' + filterQuery : ''}`, { fresh: true });
    if (!response.ok) throw new Error('Bookings could not be loaded for export.');
    return response.json();
  };

  /* ================= HELPERS ================= */
  // Tax Calculation (Inclusive 18%)

  const yearOptions = [];
  const currentYear = new Date().getFullYear();
  for (let i = currentYear - 2; i <= currentYear + 5; i++) {
    yearOptions.push(i);
  }

  /* ================= EFFECTS ================= */
  useEffect(() => {
    const controller = new AbortController();
    const fetchBookings = async () => {
      try {
        const res = await apiFetch(listUrl, { headers: authHeaders(), signal: controller.signal, revalidate: true });

        if (!res.ok) throw new Error("Failed to fetch");

        const data = readCachedJson(listUrl) ?? await res.json();
        if (controller.signal.aborted) return;
        setBookings(data.items);
        setTotalBookings(data.total);
        if (data.items.length === 0 && data.total > 0) setPagination((value) => ({ ...value, pageIndex: Math.max(0, Math.ceil(data.total / value.pageSize) - 1) }));
        setLoadError(false);
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    fetchBookings();
    return () => controller.abort();
  }, [refreshRevision, reloadVersion, listUrl]);

  // The floating nav's "New Booking" pill lands here with a state flag so
  // the create dialog opens immediately instead of requiring an extra click
  // once the list loads.
  useEffect(() => {
    if (location.state?.openCreate) {
      setShowForm(true);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.state, location.pathname, navigate]);

  /* ================= EXPORT LOGIC (unchanged calculations) ================= */

  // 1. PAYMENT REPORT — columns extended to mirror the company's historical
  // ledger layout (invoice no / date / amount / name / bank received /
  // amount received / pending / remarks).
  const handleExportPayment = async () => {
    setIsExporting(true);
    try {
    const rows = await exportBookings();
    await exportLedger("Payment_Report.xlsx", {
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
      rows,
      totalsColumns: ["totalClientPayment", "clientPaidAmount", "pending"],
    });
    } catch (error) { notify(error.message || 'Payment report could not be exported.'); }
    finally { setIsExporting(false); }
  };

  // 2. SERVICE TAX REPORT
  const handleExportServiceTax = async () => {
    setIsExporting(true);

    try {
      const [rows, costResponse] = await Promise.all([exportBookings(), apiFetch(`${API_URL}/expenses?groupBy=booking`, { fresh: true })]);
      if (!costResponse.ok) throw new Error('Vendor costs could not be loaded. Export was cancelled.');
      const costs = new Map((await costResponse.json()).map((row) => [row._id, row]));
      const enrichedBookings = serviceTaxReportRows(rows, costs);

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
        const error = bookingAmountError(values.totalClientPayment, editingBooking.clientPaidAmount);
        if (error) { notify(error); return; }
        // Date inputs show only the day. Omit unchanged fields so a value edit
        // cannot truncate existing travel/payment timestamps or reset metadata.
        const initial = bookingToFormValues(editingBooking);
        const changes = Object.fromEntries(Object.entries(payload).filter(([field, value]) => String(value ?? '') !== String(initial[field] ?? '')));
        const res = await apiFetch(`${API_URL}/bookings/${editingBooking._id}`, {
          method: "PUT",
          refreshSource: 'bookings',
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ ...changes, financeRevision: editingBooking.financeRevision || 0 }),
        });
        if (!res.ok) { const data = await res.json(); notify(data.message || "Booking could not be saved."); return; }
        const updated = await res.json();
        applyConfirmedRows(bookings.map((b) => b._id === updated._id ? updated : b), totalBookings,
          { revalidate: Boolean(filterQuery || pagination.pageIndex > 0 || changes.date) });
      } else {
        const res = await apiFetch(`${API_URL}/bookings`, {
          method: "POST",
          refreshSource: 'bookings',
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
        });
        if (!res.ok) { notify("This action could not be completed. Check your connection and try again."); return; }
        const newBooking = await res.json();
        const backdated = bookings.some((b) => new Date(b.date) > new Date(newBooking.date));
        applyConfirmedRows([newBooking, ...bookings].slice(0, pagination.pageSize), totalBookings + 1,
          { revalidate: Boolean(filterQuery || pagination.pageIndex > 0 || backdated) });
      }

      vendorHistory.remember(values.vendorName);
      setShowForm(false);
      setEditingBooking(null);
      notify(editingBooking ? 'Booking updated successfully.' : 'Booking created successfully.', 'success');
    } catch (error) {
      console.error("Error saving booking:", error);
      notify("This action could not be completed. Check your connection and try again.");
    }
  };

  const handleNewBooking = () => {
    setEditingBooking(null);
    setShowForm(true);
  };

  const handleEditBooking = (booking) => {
    setEditingBooking(booking);
    setShowForm(true);
  };

  const openReceivePayment = (booking) => {
    setReceivingBooking(booking);
    setReceiveAmount("");
  };

  const submitReceivePayment = async () => {
    if (!receivingBooking) return;
    const amount = Number(receiveAmount);
    if (!validMoney(receiveAmount) || amount <= 0) { notify('Enter a positive amount with at most 2 decimal places.'); return; }

    const newPaid = Math.min(sumMoney(receivingBooking.clientPaidAmount, amount), receivingBooking.totalClientPayment);
    try {
      const res = await apiFetch(`${API_URL}/bookings/${receivingBooking._id}`, {
        method: "PUT",
        refreshSource: 'bookings',
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          clientPaidAmount: newPaid,
          paymentStatus: deriveStatus(receivingBooking.totalClientPayment, newPaid),
        }),
      });
      if (!res.ok) { notify("This action could not be completed. Check your connection and try again."); return; }
      const updated = await res.json();
      applyConfirmedRows(bookings.map((b) => b._id === updated._id ? updated : b), totalBookings, { revalidate: Boolean(filterQuery) });
      setReceivingBooking(null);
      setReceiveAmount("");
    } catch (error) {
      console.error("Error recording payment:", error);
      notify("This action could not be completed. Check your connection and try again.");
    }
  };

  const handleDeleteBooking = (booking) => setDeletingBookingId(booking._id);

  /* ================= RENDER ================= */
  return (
    <div className="app-page">
      <BookingDeletionDialog key={deletingBookingId || 'closed'} bookingId={deletingBookingId} refreshSource="bookings" onClose={() => setDeletingBookingId(null)}
        onDeleted={(id) => {
          const previousPage = bookings.length === 1 && pagination.pageIndex > 0;
          applyConfirmedRows(bookings.filter((b) => b._id !== id), Math.max(0, totalBookings - 1),
            { revalidate: !previousPage && totalBookings > (pagination.pageIndex + 1) * pagination.pageSize });
          setDeletingBookingId(null);
          // Fill a page gap only when another page has rows, or move back if
          // the last row on a later page was removed. No refetch on short lists.
          if (previousPage) setPagination((value) => ({ ...value, pageIndex: value.pageIndex - 1 }));
        }} />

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
                  description: "Margin & GST Data",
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
            onChange={(value) => { setFilterType(value); resetPage(); }}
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
                onChange={(v) => { setSelectedYear(Number(v)); resetPage(); }}
                options={yearOptions.map((y) => ({
                  value: String(y),
                  label: filterType === "monthly" ? String(y) : `FY ${y}-${y + 1}`,
                }))}
              />

              {filterType === "quarterly" && (
                <Select
                  ariaLabel="Quarter" value={selectedQuarter}
                  onChange={(value) => { setSelectedQuarter(value); resetPage(); }}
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
                  onChange={(v) => { setSelectedMonth(Number(v)); resetPage(); }}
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
          onChange={(value) => { setSearchQuery(value); resetPage(); }}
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
            ...(user?.role === 'admin' ? [{ key: "delete", label: "Delete booking", icon: Trash2, danger: true, onSelect: () => handleDeleteBooking(row.original) }] : []),
          ]} /> },
        ]}
        data={bookings}
        serverPagination={{ state: pagination, total: totalBookings, onChange: setPagination }}
        serverSorting={{ state: sorting, onChange: (update) => { setSorting(update); resetPage(); } }}
        onRowClick={(b) => navigate(`/app/bookings/${b._id}`)}
        emptyIcon={Briefcase}
        emptyTitle={loadError ? "Bookings unavailable" : searchQuery || filterType !== "all" ? "No matching bookings" : "No bookings yet"}
        emptyDescription={loadError ? "Check the connection and try again." : "Create a booking or adjust your search and filters."}
      />

      {showForm && <Suspense fallback={<Dialog open title={editingBooking ? 'Edit Booking' : 'New Booking'} onOpenChange={(open) => { if (!open) setShowForm(false); }}><p role="status">Loading booking form...</p></Dialog>}>
        <BookingEditor booking={editingBooking} onSave={onSubmit} onClose={() => { setShowForm(false); setEditingBooking(null); }} />
      </Suspense>}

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
