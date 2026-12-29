import { formatMoney, sumMoney, subtractMoney } from '../lib/money';
import GstFilings from './GstFilings';
import { useFinancialRefresh } from '../lib/useFinancialRefresh';
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, TrendingUp, TrendingDown, Scale, Info } from "lucide-react";
import { API_URL as BASE_API_URL, authHeaders, apiFetch } from "../lib/api";
import { taxComponents } from "../lib/gst";
import { exportWorkbook } from "../lib/excelExport";
import PageHeader from "./ui/PageHeader";
import Button from "./ui/Button";
import Select from "./ui/Select";
import StatWidget from "./ui/StatWidget";
import FilterBar from "./ui/FilterBar";
import BookingsLoader from "./BookingsLoader";
import DataTable from "./ui/DataTable";

const API_URL = `${BASE_API_URL}/api`;



// The GST page is a summary/dashboard only — Output GST is still the
// 18%-inclusive estimate derived from client invoice amounts (unchanged
// from the original implementation). Input GST is no longer estimated the
// same way: it's whatever was recorded on each vendor bill's own Input
// GST/CGST/SGST fields, summed as-is. No manual entry happens on this page.
export default function GST() {
  const refreshRevision = useFinancialRefresh();
  const [bookings, setBookings] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeLedger, setActiveLedger] = useState("output");

  const [filterType, setFilterType] = useState("monthly");
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
  const [selectedQuarter, setSelectedQuarter] = useState("Q1");

  useEffect(() => {
    const load = async () => {
      try {
        const [bookingsRes, expensesRes] = await Promise.all([
          apiFetch(`${API_URL}/bookings`, { headers: authHeaders() }),
          apiFetch(`${API_URL}/expenses`, { headers: authHeaders() }),
        ]);
        if (bookingsRes.ok) setBookings(await bookingsRes.json());
        if (expensesRes.ok) setExpenses(await expensesRes.json());
      } catch (err) {
        console.error("Error loading GST data:", err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [refreshRevision]);

  const inPeriod = useCallback((dateStr) => {
    if (filterType === "all") return true;
    const d = new Date(dateStr);
    const m = d.getMonth(), y = d.getFullYear();
    if (filterType === "monthly") return m === Number(selectedMonth) && y === Number(selectedYear);
    if (filterType === "yearly") {
      const fyStart = new Date(selectedYear, 3, 1);
      const fyEnd = new Date(Number(selectedYear) + 1, 3, 1);
      return d >= fyStart && d < fyEnd;
    }
    if (filterType === "quarterly") {
      const ranges = { Q1: [3, 5], Q2: [6, 8], Q3: [9, 11], Q4: [0, 2] };
      const [start, end] = ranges[selectedQuarter];
      const fy = selectedQuarter === "Q4" ? Number(selectedYear) + 1 : Number(selectedYear);
      return m >= start && m <= end && y === fy;
    }
    return true;
  }, [filterType, selectedYear, selectedMonth, selectedQuarter]);

  // --- OUTPUT GST — collected on client invoices/bookings. Unchanged from
  // the original implementation. ---
  const filteredBookings = useMemo(() => bookings.filter((b) => inPeriod(b.date)), [bookings, inPeriod]);

  const invoiceRows = useMemo(
    () => filteredBookings.map((b) => ({ ...b, tax: taxComponents(b.totalClientPayment) })),
    [filteredBookings]
  );

  const outputGst = sumMoney(...invoiceRows.map((r) => r.tax.totalTax));
  const outputCgst = sumMoney(...invoiceRows.map((r) => r.tax.cgst));
  const outputSgst = sumMoney(...invoiceRows.map((r) => r.tax.sgst));

  // --- INPUT GST — recorded directly on each vendor bill, not derived. ---
  const filteredExpenses = useMemo(
    () => expenses.filter((e) => inPeriod(e.billDate || e.date)),
    [expenses, inPeriod]
  );

  const inputGst = sumMoney(...filteredExpenses.map((e) => e.inputGst));
  const inputCgst = sumMoney(...filteredExpenses.map((e) => e.inputCgst));
  const inputSgst = sumMoney(...filteredExpenses.map((e) => e.inputSgst));
  const inputIgst = sumMoney(...filteredExpenses.map((e) => e.inputIgst));

  // --- NET POSITION ---
  const netGst = subtractMoney(outputGst, inputGst);
  const gstPayable = Math.max(netGst, 0);
  const gstCredit = Math.max(-netGst, 0);

  const yearOptions = [];
  const currentYear = new Date().getFullYear();
  for (let i = currentYear - 2; i <= currentYear + 2; i++) yearOptions.push(i);

  const handleExport = () => {
    exportWorkbook("GST_Summary.xlsx", [
      {
        sheetName: "Output GST",
        title: "Velocity Tours — Output GST",
        columns: [
          { key: "invoiceNumber", header: "Invoice No", value: (r) => r.invoiceNumber || "" },
          { key: "clientName", header: "Client" },
          { key: "name", header: "Trip" },
          { key: "date", header: "Date", value: (r) => new Date(r.date).toLocaleDateString("en-IN") },
          { key: "base", header: "Taxable Value", align: "right", currency: true, value: (r) => r.tax.base },
          { key: "cgst", header: "Output CGST (9%)", align: "right", currency: true, value: (r) => r.tax.cgst },
          { key: "sgst", header: "Output SGST (9%)", align: "right", currency: true, value: (r) => r.tax.sgst },
          { key: "total", header: "Total", align: "right", currency: true, value: (r) => r.totalClientPayment },
        ],
        rows: invoiceRows,
        totalsColumns: ["base", "cgst", "sgst", "total"],
      },
      {
        sheetName: "Input GST",
        title: "Velocity Tours — Input GST",
        columns: [
          { key: "billNumber", header: "Bill No", value: (r) => r.billNumber || "" },
          { key: "vendorName", header: "Vendor" },
          { key: "date", header: "Date", value: (r) => new Date(r.billDate || r.date).toLocaleDateString("en-IN") },
          { key: "baseAmount", header: "Base Amount", align: "right", currency: true, value: (r) => r.baseAmount || 0 },
          { key: "amount", header: "Vendor Amount", align: "right", currency: true },
          { key: "inputCgst", header: "Input CGST", align: "right", currency: true, value: (r) => r.inputCgst || 0 },
          { key: "inputSgst", header: "Input SGST", align: "right", currency: true, value: (r) => r.inputSgst || 0 },
          { key: "inputIgst", header: "Input IGST", align: "right", currency: true, value: (r) => r.inputIgst || 0 },
          { key: "inputGst", header: "Input GST", align: "right", currency: true, value: (r) => r.inputGst || 0 },
        ],
        rows: filteredExpenses,
        totalsColumns: ["baseAmount", "amount", "inputGst", "inputCgst", "inputSgst", "inputIgst"],
      },
      {
        sheetName: "Summary",
        title: "Velocity Tours — GST Summary",
        columns: [
          { key: "metric", header: "Metric" },
          { key: "value", header: "Amount", align: "right", currency: true },
        ],
        rows: [
          { metric: "Output GST", value: outputGst },
          { metric: "Output CGST", value: outputCgst },
          { metric: "Output SGST", value: outputSgst },
          { metric: "Input GST", value: inputGst },
          { metric: "Input CGST", value: inputCgst },
          { metric: "Input SGST", value: inputSgst },
          { metric: "Input IGST", value: inputIgst },
          { metric: "Net GST (Output − Input)", value: netGst },
          { metric: "GST Payable", value: gstPayable },
        ],
      },
    ]);
  };

  if (loading) return <BookingsLoader message="Calculating GST..." />;

  const currencyCell = ({ getValue }) => <span className="font-medium">{formatMoney(getValue())}</span>;
  const numeric = { align: "right" };
  const outputColumns = [
    { accessorKey: "clientName", header: "Customer", cell: ({row}) => <div><p className="font-semibold">{row.original.clientName}</p><p className="text-xs text-[var(--color-text-muted)]">{row.original.name}</p></div> },
    { accessorKey: "invoiceNumber", header: "Invoice", cell: ({getValue}) => getValue() || "—" },
    { id: "base", header: "Taxable value", accessorFn: (r) => r.tax.base, meta: numeric, cell: currencyCell },
    { id: "cgst", header: "CGST", accessorFn: (r) => r.tax.cgst, meta: numeric, cell: currencyCell },
    { id: "sgst", header: "SGST", accessorFn: (r) => r.tax.sgst, meta: numeric, cell: currencyCell },
    { accessorKey: "totalClientPayment", header: "Invoice total", meta: numeric, cell: currencyCell },
  ];
  const inputColumns = [
    { accessorKey: "vendorName", header: "Vendor" },
    { accessorKey: "billNumber", header: "Bill", cell: ({getValue}) => getValue() || "—" },
    { accessorKey: "baseAmount", header: "Taxable value", meta: numeric, cell: currencyCell },
    { accessorKey: "inputCgst", header: "CGST", meta: numeric, cell: currencyCell },
    { accessorKey: "inputSgst", header: "SGST", meta: numeric, cell: currencyCell },
    { accessorKey: "inputIgst", header: "IGST", meta: numeric, cell: currencyCell },
    { accessorKey: "inputGst", header: "Total GST", meta: numeric, cell: currencyCell },
  ];
  return (
    <div className="app-page">
      <PageHeader title="GST" subtitle="Output tax, input credit and the records behind them."
        actions={<Button variant="outline" icon={Download} requiresData onPress={handleExport}>Export GST Summary</Button>} />
      <GstFilings />
      <FilterBar label="Period:">
        <Select
          ariaLabel="Reporting period" value={filterType}
          onChange={setFilterType}
          options={[
            { value: "all", label: "Lifetime" },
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
              options={yearOptions.map((y) => ({ value: String(y), label: filterType === "monthly" ? String(y) : `FY ${y}-${y + 1}` }))}
            />
            {filterType === "quarterly" && (
              <Select
                ariaLabel="Quarter" value={selectedQuarter}
                onChange={setSelectedQuarter}
                options={[
                  { value: "Q1", label: "Q1 (Apr-Jun)" },
                  { value: "Q2", label: "Q2 (Jul-Sep)" },
                  { value: "Q3", label: "Q3 (Oct-Dec)" },
                  { value: "Q4", label: "Q4 (Jan-Mar)" },
                ]}
              />
            )}
            {filterType === "monthly" && (
              <Select
                ariaLabel="Month" value={String(selectedMonth)}
                onChange={(v) => setSelectedMonth(Number(v))}
                options={Array.from({ length: 12 }, (_, i) => ({ value: String(i), label: new Date(0, i).toLocaleString("default", { month: "long" }) }))}
              />
            )}
          </>
        )}
      </FilterBar>
      <section className="financial-summary summary-three" aria-label="GST summary">
        <StatWidget title="Output GST" value={formatMoney(outputGst)} subtext="On customer invoices" />
        <StatWidget title="Input GST" value={formatMoney(inputGst)} subtext="Recorded on vendor bills" />
        <StatWidget title="Net GST payable" value={formatMoney(gstPayable)}
          subtext={gstCredit > 0 ? `${formatMoney(gstCredit)} input credit carried forward` : "Output GST less input GST"} tone={gstPayable > 0 ? "orange" : "slate"} />
      </section>
      <section>
        <div className="app-section-header">
          <div role="group" aria-label="GST ledger" className="report-tabs">
            <button id="gst-output-tab" aria-controls="gst-ledger" aria-pressed={activeLedger === "output"} onClick={() => setActiveLedger("output")}>Output GST</button>
            <button id="gst-input-tab" aria-controls="gst-ledger" aria-pressed={activeLedger === "input"} onClick={() => setActiveLedger("input")}>Input GST</button>
          </div>
        </div>
        <div id="gst-ledger" role="region" aria-labelledby={`gst-${activeLedger}-tab`}>
          <DataTable key={activeLedger} label={activeLedger === "output" ? "Output GST invoices" : "Input GST bills"}
            columns={activeLedger === "output" ? outputColumns : inputColumns} data={activeLedger === "output" ? invoiceRows : filteredExpenses}
            emptyTitle="No GST records in this period" emptyDescription="Select another period to review your invoices and bills." />
        </div>
      </section>
      <details className="report-disclosure">
        <summary>Tax breakdown & calculation notes</summary>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-5">
          <StatWidget title="Output CGST" value={formatMoney(outputCgst)} />
          <StatWidget title="Output SGST" value={formatMoney(outputSgst)} />
          <StatWidget title="Input CGST" value={formatMoney(inputCgst)} />
          <StatWidget title="Input SGST" value={formatMoney(inputSgst)} />
          <StatWidget title="Input IGST" value={formatMoney(inputIgst)} />
        </div>
        <p className="mt-5 text-xs text-[var(--color-text-muted)] flex items-start gap-2"><Info size={15} className="shrink-0" />Output GST uses the existing 18% inclusive estimate (9% CGST + 9% SGST). Input credit uses the GST recorded on vendor bills. Confirm with your CA before filing.</p>
      </details>
    </div>
  );
}
