import { formatMoney, sumMoney } from '../lib/money';
import { financialSummary } from '../lib/financialSummary';
import { useFinancialRefresh } from '../lib/useFinancialRefresh';
import { readCachedJson } from '../lib/queryCache';
import { useCallback, useEffect, useMemo, useState, lazy, Suspense } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  LayoutGrid,
  TrendingUp,
  Receipt,
  Percent,
  Wallet,
  Download,
  Loader2,
  Building2,
  Users,
  Trophy,
} from "lucide-react";
import { API_URL as BASE_API_URL, authHeaders, apiFetch } from "../lib/api";
import {
  buildTrendData,
  topByClient,
  topByVendor,
  categoryBreakdown,
  categorizeBooking,
  paymentMethodBreakdown,
  monthlyComparison,
} from "../lib/analytics";
import {
  cumulativeOutstandingTrend,
  categoryProfitBreakdown,
  categoryExpenseBreakdown,
  monthlyCollectionsTrend,
  collectionRateDelta,
  buildInsights,
  upcomingPayments,
  gstCenterData,
} from "../lib/reportInsights";
import { exportMonthlyWorkbook } from "../lib/reportExports";
import PageHeader from "./ui/PageHeader";
import Button from "./ui/Button";
import DataTable from "./ui/DataTable";
import BookingsLoader from "./BookingsLoader";
import EmptyState from "./ui/EmptyState";
import { useAuth } from "../context/AuthContext";
import KpiCard from "./reports/KpiCard";
import MonthlyTimeline from "./reports/MonthlyTimeline";
import CashFlowDiagram from "./reports/CashFlowDiagram";
import TopList from "./reports/TopList";
import GstCenter from "./reports/GstCenter";
import UpcomingPayments from "./reports/UpcomingPayments";
import InsightsPanel from "./reports/InsightsPanel";
import ReportFilterBar from "./reports/ReportFilterBar";

const API_URL = `${BASE_API_URL}/api`;

import { loadReportCharts, loadedReportChart } from '../lib/reportChartModules';
function chartSection(name) {
  const Pending = lazy(() => loadReportCharts().then((module) => ({ default: module[name] })));
  return function ChartSection(props) {
    const Component = loadedReportChart(name) || Pending;
    return <Component {...props} />;
  };
}
const RevenueCharts = chartSection('RevenueCharts');
const ExpenseCharts = chartSection('ExpenseCharts');
const PaymentMethodChart = chartSection('PaymentMethodChart');

const TABS = [
  { key: "overview", label: "Overview", icon: LayoutGrid },
  { key: "revenue", label: "Revenue", icon: TrendingUp },
  { key: "expenses", label: "Expenses", icon: Receipt },
  { key: "gst", label: "GST", icon: Percent },
  { key: "payments", label: "Payments", icon: Wallet },
];



export default function Reports() {
  const refreshRevision = useFinancialRefresh();
  const navigate = useNavigate();
  const { sessionError } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") || "overview";
  const prefetchCharts = (tab) => { if (['revenue', 'expenses', 'payments'].includes(tab)) void loadReportCharts().catch(() => {}); };
  const setActiveTab = (tab) => setSearchParams(tab === "overview" ? {} : { tab });

  const [allBookings, setAllBookings] = useState(() => readCachedJson('/api/bookings') || []);
  const [allExpenses, setAllExpenses] = useState(() => readCachedJson('/api/expenses') || []);
  const [customers, setCustomers] = useState(() => readCachedJson('/api/customers') || []);
  const [vendors, setVendors] = useState(() => readCachedJson('/api/vendors') || []);
  const [loading, setLoading] = useState(() => !readCachedJson('/api/bookings') || !readCachedJson('/api/expenses'));
  const [secondaryLoading, setSecondaryLoading] = useState(() => !readCachedJson('/api/customers') || !readCachedJson('/api/vendors'));
  const [isExportingWorkbook, setIsExportingWorkbook] = useState(false);

  const now = useMemo(() => new Date(), []);
  const [filters, setFilters] = useState({
    periodType: "all",
    year: now.getFullYear(),
    month: now.getMonth(),
    quarter: "Q1",
    bookingType: "all",
    customer: "all",
    vendor: "all",
    paymentMode: "all",
  });
  const [timelineYear, setTimelineYear] = useState(now.getFullYear());

  useEffect(() => {
    const load = async () => {
      try {
        const [bookingsRes, expensesRes] = await Promise.all([
          apiFetch(`${API_URL}/bookings`, { headers: authHeaders(), revalidate: true }),
          apiFetch(`${API_URL}/expenses`, { headers: authHeaders(), revalidate: true }),
        ]);
        if (bookingsRes.ok) setAllBookings(readCachedJson(`${API_URL}/bookings`) ?? await bookingsRes.json());
        if (expensesRes.ok) setAllExpenses(readCachedJson(`${API_URL}/expenses`) ?? await expensesRes.json());
      } catch (err) {
        console.error("Error loading report data:", err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [refreshRevision]);

  useEffect(() => {
    const load = async () => {
      try {
        const [customersRes, vendorsRes] = await Promise.all([
          apiFetch(`${API_URL}/customers`, { headers: authHeaders(), revalidate: true }),
          apiFetch(`${API_URL}/vendors`, { headers: authHeaders(), revalidate: true }),
        ]);
        if (customersRes.ok) setCustomers(readCachedJson(`${API_URL}/customers`) ?? await customersRes.json());
        if (vendorsRes.ok) setVendors(readCachedJson(`${API_URL}/vendors`) ?? await vendorsRes.json());
      } catch (err) {
        console.error("Error loading customer/vendor totals:", err);
      } finally {
        setSecondaryLoading(false);
      }
    };
    load();
  }, [refreshRevision]);

  const bookingById = useMemo(() => new Map(allBookings.map((b) => [b._id, b])), [allBookings]);

  // --- Global filter bar — booking type / customer / vendor / payment mode
  // apply everywhere; the period (date/month/year) only applies to flow
  // metrics (revenue, expenses, GST). "Outstanding" and "due" lists are
  // balances as of right now, so they deliberately ignore the period filter
  // the same way the Dashboard's pending totals always mean "right now". ---
  const nonTimeBookings = useMemo(
    () =>
      allBookings.filter((b) => {
        if (filters.bookingType !== "all" && categorizeBooking(b.name) !== filters.bookingType) return false;
        if (filters.customer !== "all" && b.clientName !== filters.customer) return false;
        if (filters.paymentMode !== "all" && ((b.paymentMode || "").trim() || "Unspecified") !== filters.paymentMode) return false;
        return true;
      }),
    [allBookings, filters.bookingType, filters.customer, filters.paymentMode]
  );

  const nonTimeExpenses = useMemo(
    () =>
      allExpenses.filter((e) => {
        const booking = bookingById.get(e.bookingId);
        if (filters.vendor !== "all" && e.vendorName !== filters.vendor) return false;
        if (filters.bookingType !== "all" && categorizeBooking(booking?.name) !== filters.bookingType) return false;
        if (filters.customer !== "all" && booking?.clientName !== filters.customer) return false;
        return true;
      }),
    [allExpenses, bookingById, filters.vendor, filters.bookingType, filters.customer]
  );

  const inPeriod = useCallback((dateStr) => {
    if (filters.periodType === "all") return true;
    const d = new Date(dateStr);
    const m = d.getMonth();
    const y = d.getFullYear();
    if (filters.periodType === "monthly") return m === Number(filters.month) && y === Number(filters.year);
    if (filters.periodType === "yearly") {
      const fyStart = new Date(filters.year, 3, 1);
      const fyEnd = new Date(Number(filters.year) + 1, 3, 1);
      return d >= fyStart && d < fyEnd;
    }
    if (filters.periodType === "quarterly") {
      const ranges = { Q1: [3, 5], Q2: [6, 8], Q3: [9, 11], Q4: [0, 2] };
      const [start, end] = ranges[filters.quarter];
      const fy = filters.quarter === "Q4" ? Number(filters.year) + 1 : Number(filters.year);
      return m >= start && m <= end && y === fy;
    }
    return true;
  }, [filters.periodType, filters.month, filters.year, filters.quarter]);

  const filteredBookings = useMemo(() => nonTimeBookings.filter((b) => inPeriod(b.date)), [nonTimeBookings, inPeriod]);
  const filteredExpenses = useMemo(
    () =>
      nonTimeExpenses.filter((e) => {
        const booking = bookingById.get(e.bookingId);
        return inPeriod(booking ? booking.date : e.billDate || e.date);
      }),
    [nonTimeExpenses, bookingById, inPeriod]
  );

  const periodLabel = useMemo(() => {
    if (filters.periodType === "monthly") return `${new Date(filters.year, filters.month).toLocaleString("default", { month: "long" })} ${filters.year}`;
    if (filters.periodType === "quarterly") return `${filters.quarter}, FY ${filters.year}-${filters.year + 1}`;
    if (filters.periodType === "yearly") return `FY ${filters.year}-${filters.year + 1}`;
    return "Lifetime";
  }, [filters.periodType, filters.year, filters.month, filters.quarter]);

  // --- Trend / comparison — anchored to the real current month by default,
  // but re-anchored to whichever month the Monthly Timeline has selected so
  // "clicking a month instantly updates every report" holds for the KPI
  // cards too. ---
  const trendData = useMemo(() => buildTrendData(nonTimeBookings, nonTimeExpenses, { monthsBack: 12 }), [nonTimeBookings, nonTimeExpenses]);
  const comparison = useMemo(() => {
    const anchor = filters.periodType === "monthly" ? new Date(filters.year, filters.month, 1) : now;
    return monthlyComparison(trendData, anchor);
  }, [trendData, filters.periodType, filters.year, filters.month, now]);

  const outstandingTrend = useMemo(() => cumulativeOutstandingTrend(nonTimeBookings, { monthsBack: 12 }), [nonTimeBookings]);
  const outstandingNow = outstandingTrend[outstandingTrend.length - 1]?.pending ?? 0;
  const outstandingPrev = outstandingTrend[outstandingTrend.length - 2]?.pending ?? null;
  const outstandingDeltaPct = outstandingPrev ? ((outstandingNow - outstandingPrev) / outstandingPrev) * 100 : null;

  const topClients = useMemo(() => topByClient(filteredBookings, 8), [filteredBookings]);
  const topVendors = useMemo(() => topByVendor(filteredExpenses, 8), [filteredExpenses]);
  const categoryData = useMemo(() => categoryBreakdown(filteredBookings), [filteredBookings]);
  const paymentMethodData = useMemo(() => paymentMethodBreakdown(filteredBookings), [filteredBookings]);
  const categoryProfit = useMemo(() => categoryProfitBreakdown(filteredBookings, filteredExpenses), [filteredBookings, filteredExpenses]);
  const categoryExpense = useMemo(() => categoryExpenseBreakdown(filteredBookings, filteredExpenses), [filteredBookings, filteredExpenses]);
  const collectionsTrend = useMemo(() => monthlyCollectionsTrend(nonTimeBookings, { monthsBack: 12 }), [nonTimeBookings]);
  const collectionRate = useMemo(() => collectionRateDelta(nonTimeBookings), [nonTimeBookings]);
  const gstExpenses = useMemo(() => nonTimeExpenses.filter((expense) => inPeriod(expense.billDate || expense.date)), [nonTimeExpenses, inPeriod]);
  const gst = useMemo(() => gstCenterData(filteredBookings, gstExpenses, allExpenses), [filteredBookings, gstExpenses, allExpenses]);
  const upcoming = useMemo(() => upcomingPayments(nonTimeBookings, nonTimeExpenses), [nonTimeBookings, nonTimeExpenses]);

  const insights = useMemo(() => {
    const list = buildInsights({ comparison, categoryProfit, categoryExpense, topClients, topVendors });
    if (collectionRate) {
      const up = collectionRate.deltaPts >= 0;
      list.splice(1, 0, {
        tone: up ? "emerald" : "amber",
        text: `Customer collections ${up ? "improved" : "slipped"} ${Math.abs(collectionRate.deltaPts).toFixed(0)} points this month.`,
      });
    }
    return list;
  }, [comparison, categoryProfit, categoryExpense, topClients, topVendors, collectionRate]);

  const moneyIn = useMemo(() => sumMoney(...filteredBookings.map((b) => b.clientPaidAmount)), [filteredBookings]);
  const moneyOut = useMemo(() => sumMoney(...filteredExpenses.map((e) => e.paidAmount)), [filteredExpenses]);

  const yearOptions = useMemo(() => {
    const y = now.getFullYear();
    return Array.from({ length: 5 }, (_, i) => y - 2 + i);
  }, [now]);
  const customerOptions = useMemo(
    () => Array.from(new Set(allBookings.map((b) => b.clientName))).sort().map((n) => ({ value: n, label: n })),
    [allBookings]
  );
  const vendorOptions = useMemo(
    () => Array.from(new Set(allExpenses.map((e) => e.vendorName))).sort().map((n) => ({ value: n, label: n })),
    [allExpenses]
  );
  const paymentModeOptions = useMemo(
    () => Array.from(new Set(allBookings.map((b) => (b.paymentMode || "").trim() || "Unspecified"))).sort().map((n) => ({ value: n, label: n })),
    [allBookings]
  );

  // --- Monthly Timeline ---
  const timelineMonths = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => {
        const revenue = nonTimeBookings
          .filter((b) => {
            const d = new Date(b.date);
            return d.getFullYear() === timelineYear && d.getMonth() === i;
          })
          .reduce((sum, b) => sum + (b.totalClientPayment || 0), 0);
        return { index: i, label: new Date(0, i).toLocaleString("default", { month: "short" }), revenue };
      }),
    [nonTimeBookings, timelineYear]
  );
  const timelineSelectedIndex = filters.periodType === "monthly" && Number(filters.year) === timelineYear ? Number(filters.month) : null;
  const handleTimelineSelect = (idx) => {
    if (idx === null) setFilters((prev) => ({ ...prev, periodType: "all" }));
    else setFilters((prev) => ({ ...prev, periodType: "monthly", year: timelineYear, month: idx }));
  };

  const periodSummary = useMemo(() => financialSummary(filteredBookings, filteredExpenses, allExpenses), [filteredBookings, filteredExpenses, allExpenses]);
  const periodRevenue = periodSummary.revenue;
  const periodExpenses = periodSummary.wholeAmount;
  const periodProfit = periodSummary.wholeAmountMargin;

  const slug = periodLabel.replace(/[^a-z0-9]+/gi, "_");

  // --- The Reports page's one export action: every sheet the business
  // uses, in a single workbook, instead of a separate download per report. ---
  const handleExportWorkbook = async () => {
    setIsExportingWorkbook(true);
    try {
      const res = await apiFetch(`${API_URL}/cash`, { headers: authHeaders() });
      const entries = res.ok ? await res.json() : [];
      let balance = 0;
      const cashRows = [...entries]
        .sort((a, b) => new Date(a.date) - new Date(b.date))
        .map((e) => {
          balance = sumMoney(balance, e.type === "received" ? e.amount : -e.amount);
          return { ...e, runningBalance: balance };
        });

      await exportMonthlyWorkbook(`Velocity_Tours_Workbook_${slug}.xlsx`, {
        periodLabel,
        revenue: periodRevenue,
        expenseTotal: periodExpenses,
        profit: periodProfit,
        financialSummary: periodSummary,
        categoryProfit,
        bookings: filteredBookings,
        expenses: filteredExpenses,
        gst,
        customers,
        vendors,
        cashRows,
      });
    } catch (err) {
      console.error("Export Monthly Workbook failed:", err);
    } finally {
      setIsExportingWorkbook(false);
    }
  };

  if (loading) return <BookingsLoader message="Building your Finance & Insights workspace..." />;

  return (
    <div className="app-page">
      <PageHeader
        title="Reports"
        actions={
          <Button icon={isExportingWorkbook ? Loader2 : Download} disabled={isExportingWorkbook} requiresData onPress={handleExportWorkbook}>
            Export Workbook
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="report-tabs" role="group" aria-label="Report sections">
          {TABS.map((t) => (
            <button
              key={t.key}
              onPointerEnter={() => prefetchCharts(t.key)} onFocus={() => prefetchCharts(t.key)}
              onClick={() => { prefetchCharts(t.key); setActiveTab(t.key); }}
              aria-pressed={activeTab === t.key}
            >
              <t.icon size={15} /> {t.label}
            </button>
          ))}
        </div>
      </div>

      <ReportFilterBar filters={filters} setFilters={setFilters} yearOptions={yearOptions} customerOptions={customerOptions} vendorOptions={vendorOptions} paymentModeOptions={paymentModeOptions} />

      {sessionError && activeTab !== "overview" && <div className="workspace-panel"><EmptyState title="Reports unavailable" description="Reconnect to view this report." /></div>}

      {activeTab === "overview" && (
        <div className="space-y-8">
          <div className="financial-summary">
            <KpiCard label="Monthly revenue" value={formatMoney(comparison.thisMonth.revenue)} deltaPct={comparison.revenueDeltaPct} sparkline={trendData.map((t) => t.revenue)} icon={TrendingUp} tone="blue" />
            <KpiCard label="Monthly expenses" value={formatMoney(comparison.thisMonth.expenses)} deltaPct={comparison.expensesDeltaPct} sparkline={trendData.map((t) => t.expenses)} icon={Receipt} tone="amber" />
            <KpiCard label="Monthly whole amount margin" value={formatMoney(comparison.thisMonth.profit)} deltaPct={comparison.profitDeltaPct} sparkline={trendData.map((t) => t.profit)} icon={Wallet} tone={comparison.thisMonth.profit >= 0 ? "emerald" : "red"} />
            <KpiCard
              label="Outstanding Amount"
              value={formatMoney(outstandingNow)}
              deltaPct={outstandingDeltaPct}
              sparkline={outstandingTrend.map((t) => t.pending)}
              icon={Users}
              tone={outstandingNow > 0 ? "amber" : "slate"}
              subtext="Owed by customers, right now"
            />
          </div>

          {sessionError ? <div className="workspace-panel"><EmptyState title="Reports unavailable" description="Reconnect to view your financial reports." /></div> : (
            <details className="report-section-disclosure">
              <summary>Business insights, cash flow & monthly history</summary>
              <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <InsightsPanel insights={insights} />
            </div>
            <div className="lg:col-span-1">
              <CashFlowDiagram moneyIn={moneyIn} moneyOut={moneyOut} />
            </div>
          </div>

          <MonthlyTimeline months={timelineMonths} year={timelineYear} selectedIndex={timelineSelectedIndex} onSelect={handleTimelineSelect} onYearChange={(d) => setTimelineYear((y) => y + d)} />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <TopList
              icon={Trophy}
              iconTone="text-amber-500"
              title="Top Customers by Revenue"
              items={topClients.map((c) => ({ name: c.name, value: c.revenue }))}
              valueTone="text-emerald-600 dark:text-emerald-400"
              emptyIcon={Users}
              emptyTitle="No bookings yet"
              onItemClick={(item) => navigate(`/app/customers/${encodeURIComponent(item.name)}`)}
              onViewAll={() => setActiveTab("revenue")}
            />
            <TopList
              icon={Building2}
              iconTone="text-blue-500"
              title="Top Vendors by Spend"
              items={topVendors.map((v) => ({ name: v.name, value: v.spend }))}
              emptyIcon={Building2}
              emptyTitle="No vendor bills yet"
              onViewAll={() => setActiveTab("expenses")}
            />
          </div>

              </div>
            </details>
          )}
        </div>
      )}

      {!sessionError && activeTab === "revenue" && (
        <div className="space-y-8">
          <Suspense fallback={<BookingsLoader showTitle={false} message="Loading charts..." />}><RevenueCharts trendData={trendData} categoryData={categoryData} collectionsTrend={collectionsTrend} /></Suspense>

          <div>
            <h3 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-slate-800 dark:text-white">
              <Trophy size={16} className="text-amber-500" /> Top Customers
              <span className="font-normal text-xs text-slate-400">— all-time totals</span>
            </h3>
            <DataTable
              loading={secondaryLoading}
              columns={customerColumns()}
              data={customersForTable(customers, filters.customer)}
              emptyIcon={Users}
              emptyTitle="No customers yet"
              pageSize={8}
              onRowClick={(row) => navigate(`/app/customers/${encodeURIComponent(row.name)}`)}
            />
          </div>
        </div>
      )}

      {!sessionError && activeTab === "expenses" && (
        <div className="space-y-8">
          <Suspense fallback={<BookingsLoader showTitle={false} message="Loading charts..." />}><ExpenseCharts trendData={trendData} topVendors={topVendors} categoryExpense={categoryExpense} /></Suspense>

          <div>
            <h3 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-slate-800 dark:text-white">
              <Building2 size={16} className="text-blue-500" /> Top Vendors
              <span className="font-normal text-xs text-slate-400">— all-time totals</span>
            </h3>
            <DataTable
              loading={secondaryLoading}
              columns={vendorColumns()}
              data={vendorsForTable(vendors, filters.vendor)}
              emptyIcon={Building2}
              emptyTitle="No vendors yet"
              pageSize={8}
              onRowClick={(row) => navigate(`/app/vendors/${row._id}`)}
            />
          </div>
        </div>
      )}

      {!sessionError && activeTab === "gst" && (
        <GstCenter gst={gst}   periodLabel={periodLabel} />
      )}

      {!sessionError && activeTab === "payments" && (
        <div className="space-y-8">
          <Suspense fallback={<BookingsLoader showTitle={false} message="Loading charts..." />}><PaymentMethodChart paymentMethodData={paymentMethodData} /></Suspense>

          <UpcomingPayments
            pendingCustomers={upcoming.pendingCustomers}
            pendingVendors={upcoming.pendingVendors}
            needsInvoice={upcoming.needsInvoice}


            onCustomerClick={(b) => navigate(`/app/bookings/${b._id}`)}
            onVendorClick={() => navigate("/app/expenses")}
            onInvoiceClick={(b) => navigate(`/app/bookings/${b._id}`)}
            onGstClick={() => setActiveTab("gst")}
          />
        </div>
      )}
    </div>
  );
}

function customersForTable(customers, customerFilter) {
  return customers
    .filter((c) => customerFilter === "all" || c.name === customerFilter)
    .slice()
    .sort((a, b) => b.totalBilled - a.totalBilled);
}

function vendorsForTable(vendors, vendorFilter) {
  return vendors
    .filter((v) => vendorFilter === "all" || v.name === vendorFilter)
    .slice()
    .sort((a, b) => b.totalBilled - a.totalBilled);
}

function customerColumns() {
  return [
    { accessorKey: "name", header: "Customer" },
    { accessorKey: "totalBilled", header: "Revenue", meta: { align: "right" }, cell: ({ getValue }) => <span className="font-semibold text-slate-800 dark:text-white">{formatMoney(getValue())}</span> },
    { accessorKey: "bookingCount", header: "Trips", meta: { align: "right" } },
    {
      accessorKey: "totalPending",
      header: "Outstanding",
      meta: { align: "right" },
      cell: ({ getValue }) => <span className={getValue() > 0 ? "font-semibold text-red-500" : "text-slate-400"}>{formatMoney(getValue())}</span>,
    },
    {
      accessorKey: "lastActivity",
      header: "Last Booking",
      cell: ({ getValue }) => (getValue() ? new Date(getValue()).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"),
    },
  ];
}

function vendorColumns() {
  return [
    { accessorKey: "name", header: "Vendor" },
    { accessorKey: "totalPaid", header: "Total Paid", meta: { align: "right" }, cell: ({ getValue }) => <span className="font-semibold text-slate-800 dark:text-white">{formatMoney(getValue())}</span> },
    { accessorKey: "billCount", header: "Bookings", meta: { align: "right" } },
    {
      accessorKey: "totalPending",
      header: "Pending Bills",
      meta: { align: "right" },
      cell: ({ getValue }) => <span className={getValue() > 0 ? "font-semibold text-red-500" : "text-slate-400"}>{formatMoney(getValue())}</span>,
    },
  ];
}
