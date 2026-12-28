import { useEffect, useMemo, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Receipt, Users, Building2, Wallet, Percent, CalendarDays, CircleAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { API_URL as BASE_API_URL, authHeaders, apiFetch } from "../lib/api";
import { buildTrendData, monthlyComparison } from "../lib/analytics";
import { daysUntilGstDue } from "../lib/gst";
import { deriveStatus } from "../lib/status";
import PageHeader from "./ui/PageHeader";
import CreateMenu from "./ui/CreateMenu";
import DataTable from "./ui/DataTable";
import { StatusBadge } from "./ui/Badge";
import BookingsLoader from "./BookingsLoader";

const money = (value) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value || 0);
const API_URL = `${BASE_API_URL}/api`;
export default function DashboardHome() {
  const navigate = useNavigate();
  const { sessionError } = useAuth();
  const [bookings, setBookings] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [cash, setCash] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [now] = useState(() => new Date());

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const options = { headers: authHeaders(), signal: controller.signal };
        const [bookingsRes, expensesRes, cashRes] = await Promise.all([
          apiFetch(`${API_URL}/bookings`, options), apiFetch(`${API_URL}/expenses`, options), apiFetch(`${API_URL}/cash/summary`, options),
        ]);
        if (!bookingsRes.ok || !expensesRes.ok) throw new Error("Business records could not be loaded. Check the connection and try again.");
        const [bookingData, expenseData] = await Promise.all([bookingsRes.json(), expensesRes.json()]);
        if (!Array.isArray(bookingData) || !Array.isArray(expenseData)) throw new Error("The server returned an unexpected response. Try again.");
        setBookings(bookingData); setExpenses(expenseData);
        if (cashRes.ok) setCash(await cashRes.json());
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    load();
    return () => controller.abort();
  }, []);

  const unavailable = !!sessionError || !!loadError;
  const trend = useMemo(() => buildTrendData(bookings, expenses, { monthsBack: 6 }), [bookings, expenses]);
  const { thisMonth, revenueDeltaPct } = monthlyComparison(trend, now);
  const pendingCustomers = useMemo(() => bookings.map((b) => ({ ...b, pending: Math.max((b.totalClientPayment || 0) - (b.clientPaidAmount || 0), 0) })).filter((b) => b.pending > 0).sort((a,b) => b.pending-a.pending), [bookings]);
  const pendingVendors = useMemo(() => expenses.map((e) => ({ ...e, pending: Math.max((e.amount || 0) - (e.paidAmount || 0), 0) })).filter((e) => e.pending > 0).sort((a,b) => b.pending-a.pending), [expenses]);
  const customerTotal = pendingCustomers.reduce((sum,b) => sum+b.pending,0);
  const vendorTotal = pendingVendors.reduce((sum,e) => sum+e.pending,0);
  const recent = useMemo(() => [...bookings].sort((a,b) => new Date(b.date)-new Date(a.date)).slice(0,6), [bookings]);
  const gstDays = daysUntilGstDue(now);
  const needsInvoice = bookings.filter((b) => !b.invoiceNumber && (b.clientPaidAmount || 0) > 0 && (now - new Date(b.date)) <= 30 * 86400000);
  const departuresToday = bookings.filter((b) => new Date(b.date).setHours(0,0,0,0) === new Date(now).setHours(0,0,0,0));
  const upcoming = bookings.filter((b) => new Date(b.date).setHours(0,0,0,0) >= new Date(now).setHours(0,0,0,0)).length;

  const columns = [
    { accessorKey: "name", header: "Booking / Customer", cell: ({row}) => <div className="booking-name"><span className="record-icon"><CalendarDays size={17} /></span><span><strong>{row.original.name}</strong><small>{row.original.clientName}</small></span></div> },
    { accessorKey: "date", header: "Travel date", meta: {className: "overview-travel-date"}, cell: ({getValue}) => <span className="whitespace-nowrap text-[var(--color-text-muted)]">{new Date(getValue()).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"})}</span> },
    { accessorKey: "totalClientPayment", header: "Amount", meta: {align:"right"}, cell: ({getValue}) => <span className="font-medium">{money(getValue())}</span> },
    { id: "status", header: "Payment", enableSorting: false, meta: {align:"right"}, cell: ({row}) => <StatusBadge status={row.original.paymentStatus || deriveStatus(row.original.totalClientPayment,row.original.clientPaidAmount)} /> },
  ];
  if (loading) return <BookingsLoader message="Loading your overview..." />;
  return (
    <div className="app-page overview-page">
      <PageHeader title="Overview" subtitle={now.toLocaleDateString("en-IN",{weekday:"long",day:"numeric",month:"long",year:"numeric"})} actions={<CreateMenu />} />
      {loadError && !sessionError && <div role="alert" className="connection-notice local-connection-notice"><CircleAlert size={17} /><span>{loadError}</span><button onClick={() => window.location.reload()}>Retry</button></div>}
      <section aria-label="Financial overview" className="overview-finances">
        <article className="balance-surface customer-balance">
          <Link to="/app/customers" className="balance-main">
            <div className="balance-heading"><span className="balance-symbol"><ArrowDownLeft size={22} /></span><h2>Customer outstanding</h2><ChevronRight size={17} className="balance-chevron" /></div>
            <p className="balance-value">{unavailable ? "—" : money(customerTotal)}</p>
            <p className="balance-caption">{unavailable ? "Balance unavailable" : `${pendingCustomers.length} booking${pendingCustomers.length === 1 ? "" : "s"} to collect`}</p>
          </Link>
          <div className="balance-bottom">
            {!unavailable && pendingCustomers.length > 0 ? <Link to={`/app/bookings/${pendingCustomers[0]._id}`}><Users size={15} /><span>{pendingCustomers[0].clientName}<small>{money(pendingCustomers[0].pending)} due</small></span><ChevronRight size={14} /></Link> : <Link to="/app/customers"><Users size={15} /><span>Customer ledger</span><ArrowUpRight size={15} /></Link>}
          </div>
        </article>
        <article className="balance-surface vendor-balance">
          <Link to="/app/expenses" className="balance-main">
            <div className="balance-heading"><span className="balance-symbol"><ArrowUpRight size={22} /></span><h2>Vendor outstanding</h2><ChevronRight size={17} className="balance-chevron" /></div>
            <p className="balance-value">{unavailable ? "—" : money(vendorTotal)}</p>
            <p className="balance-caption">{unavailable ? "Balance unavailable" : `${pendingVendors.length} bill${pendingVendors.length === 1 ? "" : "s"} to pay`}</p>
          </Link>
          <div className="balance-bottom">
            {!unavailable && pendingVendors.length > 0 ? <Link to="/app/expenses"><Building2 size={15} /><span>{pendingVendors[0].vendorName}<small>{money(pendingVendors[0].pending)} due</small></span><ChevronRight size={14} /></Link> : <Link to="/app/vendors"><Building2 size={15} /><span>Vendor accounts</span><ArrowUpRight size={15} /></Link>}
          </div>
        </article>
        <div className="month-statement">
          <div className="month-heading"><CalendarDays size={15} /><h2>{now.toLocaleDateString("en-IN",{month:"long"})}</h2><span>{now.getFullYear()}</span></div>
          <Link to="/app/reports?tab=revenue" className="month-metric"><span>Monthly revenue<ChevronRight size={13} /></span><strong>{unavailable ? "—" : money(thisMonth.revenue)}</strong>{!unavailable && revenueDeltaPct !== null && <small>{revenueDeltaPct >= 0 ? "+" : ""}{revenueDeltaPct.toFixed(1)}% vs. last month</small>}</Link>
          <Link to="/app/reports" className="month-metric"><span>Monthly profit<ChevronRight size={13} /></span><strong className={thisMonth.profit < 0 ? "text-red-500" : ""}>{unavailable ? "—" : money(thisMonth.profit)}</strong><small>Revenue less vendor cost</small></Link>
        </div>
      </section>
      <section className="recent-bookings-section" aria-labelledby="recent-bookings-heading">
        <div className="app-section-header">
          <div className="bookings-section-title"><h2 id="recent-bookings-heading">Recent bookings</h2>{!unavailable && <span>{upcoming} upcoming{departuresToday.length > 0 ? ` · ${departuresToday.length} departing today` : ""}</span>}</div>
          <div className="bookings-section-actions">{!unavailable && needsInvoice.length > 0 && <Link to="/app/bookings" className="invoice-reminder"><Receipt size={14} />{needsInvoice.length} awaiting invoice</Link>}<Link className="text-link" to="/app/bookings">All bookings <ChevronRight size={14} /></Link></div>
        </div>
        <DataTable columns={columns} data={recent} onRowClick={(b) => navigate(`/app/bookings/${b._id}`)}
          label="Recent bookings" pageSize={6} emptyIcon={CalendarDays} emptyTitle={unavailable ? "Bookings unavailable" : "Your next journey starts here"}
          emptyDescription={unavailable ? "Reconnect to view recent bookings." : "Create a booking to bring its trip details, payments and expenses together."} />
      </section>
      <footer className="overview-footer">
        <Link to="/app/cash"><Wallet size={15} /><span>Cash in hand</span><strong>{unavailable || !cash ? "—" : money(cash.netCashInHand)}</strong><ChevronRight size={13} /></Link>
        <Link to="/app/gst" className={gstDays <= 10 ? "gst-reminder" : ""}><Percent size={15} /><span>{gstDays <= 0 ? "Review GST filing" : gstDays <= 10 ? `GST filing due in ${gstDays} days` : "GST & input credit"}</span><ChevronRight size={13} /></Link>
      </footer>
    </div>
  );
}
