import { formatMoney as money } from '../lib/money';
import { useFinancialRefresh } from '../lib/useFinancialRefresh';
import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Receipt, Users, Building2, Wallet, Percent, CalendarDays, CircleAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { API_URL as BASE_API_URL, authHeaders, apiFetch } from "../lib/api";
import { monthlyComparison } from "../lib/analytics";
import GstFilingReminders from './GstFilingReminders';
import GstSummary from './GstSummary';
import { deriveStatus } from "../lib/status";
import PageHeader from "./ui/PageHeader";
import CreateMenu from "./ui/CreateMenu";
import DataTable from "./ui/OverviewTable";
import { StatusBadge } from "./ui/Badge";
import BookingsLoader from "./BookingsLoader";
import { overviewUrl } from '../lib/dashboardData';
import { readCachedJson } from '../lib/queryCache';


const API_URL = `${BASE_API_URL}/api`;
export default function DashboardHome() {
  const refreshRevision = useFinancialRefresh();
  const navigate = useNavigate();
  const { sessionError } = useAuth();
  const [overview, setOverview] = useState(() => readCachedJson(overviewUrl()) || null);
  const [cash, setCash] = useState(() => readCachedJson('/api/cash/summary') || null);
  const [loading, setLoading] = useState(() => !readCachedJson(overviewUrl()));
  const [loadError, setLoadError] = useState("");
  const [now] = useState(() => new Date());
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoadError('');
      try {
        const options = { headers: authHeaders(), signal: controller.signal, revalidate: true };
        // Cash is independent; a slow cash ledger must not hold the balances.
        void apiFetch(`${API_URL}/cash/summary`, options).then(async (response) => {
          if (response.ok) {
            const data = readCachedJson(`${API_URL}/cash/summary`) ?? await response.json();
            if (!controller.signal.aborted) setCash(data);
          }
        }).catch(() => { /* Cash remains visibly unavailable; overview can load. */ });
        const overviewRes = await apiFetch(overviewUrl(), options);
        if (!overviewRes.ok) throw new Error("Business records could not be loaded. Check the connection and try again.");
        const data = readCachedJson(overviewUrl()) ?? await overviewRes.json();
        if (controller.signal.aborted) return;
        setOverview(data);
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    load();
    return () => controller.abort();
  }, [retry, refreshRevision]);

  const unavailable = !!sessionError || !!loadError;
  const trend = overview?.trend || [];
  const { thisMonth, revenueDeltaPct } = monthlyComparison(trend, now);
  const monthGst = overview?.gstTrend?.find((row) => row.key === `${now.getFullYear()}-${now.getMonth()}`) || {};
  const pendingCustomers = overview?.customers.top || [];
  const pendingVendors = overview?.vendors.top || [];
  const customerCount = overview?.customers.count || 0;
  const vendorCount = overview?.vendors.count || 0;
  const customerTotal = overview?.customers.total || 0;
  const vendorTotal = overview?.vendors.total || 0;
  const recent = overview?.recent || [];
  const needsInvoice = overview?.needsInvoice || 0;
  const departuresToday = overview?.departuresToday || 0;
  const upcoming = overview?.upcoming || 0;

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
      {!unavailable && <GstFilingReminders />}
      {loadError && !sessionError && <div role="alert" className="connection-notice local-connection-notice"><CircleAlert size={17} /><span>{loadError}</span><button onClick={() => setRetry((value) => value + 1)}>Retry</button></div>}
      <section aria-label="Financial overview" className="overview-finances">
        <article className="balance-surface customer-balance">
          <Link to="/app/customers" className="balance-main">
            <div className="balance-heading"><span className="balance-symbol"><ArrowDownLeft size={22} /></span><h2>Customer outstanding</h2><ChevronRight size={17} className="balance-chevron" /></div>
            <p className="balance-value">{unavailable ? "—" : money(customerTotal)}</p>
            <p className="balance-caption">{unavailable ? "Balance unavailable" : `${customerCount} booking${customerCount === 1 ? "" : "s"} to collect`}</p>
          </Link>
          <div className="balance-bottom">
            {!unavailable && pendingCustomers.length > 0 ? <Link to={`/app/bookings/${pendingCustomers[0]._id}`}><Users size={15} /><span>{pendingCustomers[0].clientName}<small>{money(pendingCustomers[0].pending)} due</small></span><ChevronRight size={14} /></Link> : <Link to="/app/customers"><Users size={15} /><span>Customer ledger</span><ArrowUpRight size={15} /></Link>}
          </div>
        </article>
        <article className="balance-surface vendor-balance">
          <Link to="/app/expenses" className="balance-main">
            <div className="balance-heading"><span className="balance-symbol"><ArrowUpRight size={22} /></span><h2>Vendor outstanding</h2><ChevronRight size={17} className="balance-chevron" /></div>
            <p className="balance-value">{unavailable ? "—" : money(vendorTotal)}</p>
            <p className="balance-caption">{unavailable ? "Balance unavailable" : `${vendorCount} bill${vendorCount === 1 ? "" : "s"} to pay`}</p>
          </Link>
          <div className="balance-bottom">
            {!unavailable && pendingVendors.length > 0 ? <Link to="/app/expenses"><Building2 size={15} /><span>{pendingVendors[0].vendorName}<small>{money(pendingVendors[0].pending)} due</small></span><ChevronRight size={14} /></Link> : <Link to="/app/vendors"><Building2 size={15} /><span>Vendor accounts</span><ArrowUpRight size={15} /></Link>}
          </div>
        </article>
        <div className="month-statement">
          <div className="month-heading"><CalendarDays size={15} /><h2>{now.toLocaleDateString("en-IN",{month:"long"})}</h2><span>{now.getFullYear()}</span></div>
          <Link to="/app/reports?tab=revenue" className="month-metric"><span>Monthly revenue<ChevronRight size={13} /></span><strong>{unavailable ? "—" : money(thisMonth.revenue)}</strong>{!unavailable && revenueDeltaPct !== null && <small>{revenueDeltaPct >= 0 ? "+" : ""}{revenueDeltaPct.toFixed(1)}% vs. last month</small>}</Link>
          <Link to="/app/reports" className="month-metric"><span>Whole amount margin<ChevronRight size={13} /></span><strong className={thisMonth.profit < 0 ? "text-red-500" : ""}>{unavailable ? "—" : money(thisMonth.profit)}</strong><small>Booking value less vendor whole amounts</small></Link>
        </div>
      </section>
      {!unavailable && <GstSummary gst={monthGst} />}
      <section className="recent-bookings-section" aria-labelledby="recent-bookings-heading">
        <div className="app-section-header">
          <div className="bookings-section-title"><h2 id="recent-bookings-heading">Recent bookings</h2>{!unavailable && <span>{upcoming} upcoming{departuresToday > 0 ? ` · ${departuresToday} departing today` : ""}</span>}</div>
          <div className="bookings-section-actions">{!unavailable && needsInvoice > 0 && <Link to="/app/bookings" className="invoice-reminder"><Receipt size={14} />{needsInvoice} awaiting invoice</Link>}<Link className="text-link" to="/app/bookings">All bookings <ChevronRight size={14} /></Link></div>
        </div>
        <DataTable columns={columns} data={recent} onRowClick={(b) => navigate(`/app/bookings/${b._id}`)}
          label="Recent bookings" pageSize={6} emptyIcon={CalendarDays} emptyTitle={unavailable ? "Bookings unavailable" : "Your next journey starts here"}
          emptyDescription={unavailable ? "Reconnect to view recent bookings." : "Create a booking to bring its trip details, payments and expenses together."} />
      </section>
      <footer className="overview-footer">
        <Link to="/app/cash"><Wallet size={15} /><span>Cash in hand</span><strong>{unavailable || !cash ? "—" : money(cash.netCashInHand)}</strong><ChevronRight size={13} /></Link>
        <Link to="/app/gst"><Percent size={15} /><span>GST & input credit</span><ChevronRight size={13} /></Link>
      </footer>
    </div>
  );
}
