import { formatMoney } from '../lib/money';
import { useFinancialRefresh } from '../lib/useFinancialRefresh';
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Users, Download, FileText, Calendar } from "lucide-react";
import { API_URL as BASE_API_URL, authHeaders, apiFetch } from "../lib/api";
import { exportLedger } from "../lib/excelExport";
import Button from "./ui/Button";
import { StatusBadge } from "./ui/Badge";
import { deriveStatus } from "../lib/status";
import EmptyState from "./ui/EmptyState";
import LoadError from "./ui/LoadError";
import StatWidget from "./ui/StatWidget";
import DataTable from "./ui/DataTable";
import BookingsLoader from "./BookingsLoader";

const API_URL = `${BASE_API_URL}/api`;

export default function CustomerDetails() {
  const refreshRevision = useFinancialRefresh();
  const navigate = useNavigate();
  const { name: encodedName } = useParams();
  const customerName = decodeURIComponent(encodedName);
  const [customer, setCustomer] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [bookings, setBookings] = useState([]);



  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const res = await apiFetch(`${API_URL}/customers/${encodedName}`, { headers: authHeaders(), signal: controller.signal });
        if (!res.ok) throw new Error("Customer could not be loaded");
        const data = await res.json();
        setCustomer(data.customer); setBookings(data.bookings);
        setLoadError(false);
      } catch { if (!controller.signal.aborted) setLoadError(true); }
    };
    load();
    return () => controller.abort();
  }, [encodedName, refreshRevision]);

  // Bookings arrive date-ascending (see server route); running balance is
  // the cumulative outstanding amount (billed minus received) through each
  // booking — same "running total of pending" shape used on the Vendor
  // Ledger, just walked in date order for the client's own booking history.
  const bookingsWithBalance = useMemo(() => {
    const result = [];
    let balance = 0;
    for (const b of bookings) {
      balance += (b.totalClientPayment || 0) - (b.clientPaidAmount || 0);
      result.push({ ...b, runningBalance: balance });
    }
    return result;
  }, [bookings]);

  const handleExport = () => {
    exportLedger(`${customerName.replace(/\s+/g, "_")}_Ledger.xlsx`, {
      sheetName: "Customer Ledger",
      title: `Velocity Tours — ${customerName} Ledger`,
      columns: [
        { key: "date", header: "Date", value: (b) => new Date(b.date).toLocaleDateString("en-IN") },
        { key: "name", header: "Trip / Booking" },
        { key: "invoiceNumber", header: "Invoice No", value: (b) => b.invoiceNumber || "" },
        { key: "totalClientPayment", header: "Invoice Amount", align: "right", currency: true },
        { key: "clientPaidAmount", header: "Payment Received", align: "right", currency: true },
        { key: "pending", header: "Pending", align: "right", currency: true, pendingHighlight: true, value: (b) => b.totalClientPayment - b.clientPaidAmount },
        { key: "runningBalance", header: "Running Balance", align: "right", currency: true },
        { key: "remarks", header: "Remarks", value: (b) => b.remarks || "" },
      ],
      rows: bookingsWithBalance,
      totalsColumns: ["totalClientPayment", "clientPaidAmount"],
    });
  };

  if (loadError && !customer) return <LoadError backTo="/app/customers" title="Customer ledger unavailable" />;
  if (!customer) return <BookingsLoader />;

  return (
    <div className="app-page">
      <div className="flex flex-wrap justify-between items-center gap-4">
        <div className="flex items-center gap-4 min-w-0 flex-1">
          <button aria-label="Back to customers" onClick={() => navigate("/app/customers")} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition shrink-0">
            <ArrowLeft size={24} className="text-slate-600 dark:text-slate-300" />
          </button>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
              <Users size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex flex-wrap items-center gap-2">
                {customer.name}
                <StatusBadge status={deriveStatus(customer.totalBilled, customer.totalPaid)} />
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">{customer.bookingCount} booking{customer.bookingCount !== 1 && "s"}</p>
            </div>
          </div>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button variant="outline" icon={Download} requiresData onPress={handleExport}>Export</Button>
        </div>
      </div>

      <section className="financial-summary summary-three" aria-label="Customer balance">
        <StatWidget title="Total billed" value={formatMoney(customer.totalBilled)} />
        <StatWidget title="Received" value={formatMoney(customer.totalPaid)} />
        <StatWidget title="Outstanding" value={formatMoney(customer.totalPending)} tone={customer.totalPending > 0 ? "orange" : "slate"} />
      </section>

      <section>
        <h2 className="text-sm font-semibold mb-3">Booking history</h2>
        <DataTable label="Customer booking ledger" data={bookingsWithBalance} pageSize={15}
          onRowClick={(booking) => navigate(`/app/bookings/${booking._id}`)}
          columns={[
            {accessorKey:"date",header:"Date",cell:({getValue}) => new Date(getValue()).toLocaleDateString("en-IN")},
            {accessorKey:"name",header:"Booking",cell:({row}) => <div><p className="font-semibold">{row.original.name}</p><p className="text-xs text-[var(--color-text-muted)]">{row.original.invoiceNumber || "—"}</p></div>},
            {accessorKey:"totalClientPayment",header:"Billed",meta:{align:"right"},cell:({getValue})=>formatMoney(getValue())},
            {accessorKey:"clientPaidAmount",header:"Received",meta:{align:"right"},cell:({getValue})=>formatMoney(getValue())},
            {id:"pending",header:"Outstanding",accessorFn:(b)=>b.totalClientPayment - b.clientPaidAmount,meta:{align:"right"},cell:({getValue})=><span className="summary-tone-warning">{formatMoney(getValue())}</span>},
            {accessorKey:"runningBalance",header:"Running balance",meta:{align:"right"},cell:({getValue})=><span className="font-semibold summary-tone-warning">{formatMoney(getValue())}</span>},
          ]}
          emptyTitle="No bookings yet" emptyDescription="Bookings for this customer will appear here." />
      </section>
    </div>
  );
}
