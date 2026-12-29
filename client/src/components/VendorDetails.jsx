import { formatMoney, sumMoney, subtractMoney } from '../lib/money';
import { useFinancialRefresh } from '../lib/useFinancialRefresh';
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Building2, Edit2, Save, Download, Trash2 } from "lucide-react";
import { API_URL as BASE_API_URL, authHeaders, apiFetch } from "../lib/api";
import { exportLedger } from "../lib/excelExport";
import Button from "./ui/Button";
import { TextAreaField } from "./ui/Field";
import { StatusBadge } from "./ui/Badge";
import { deriveStatus } from "../lib/status";
import EmptyState from "./ui/EmptyState";
import LoadError from "./ui/LoadError";
import StatWidget from "./ui/StatWidget";
import DataTable from "./ui/DataTable";
import BookingsLoader from "./BookingsLoader";

const API_URL = `${BASE_API_URL}/api`;

export default function VendorDetails() {
  const refreshRevision = useFinancialRefresh();
  const navigate = useNavigate();
  const { id: vendorId } = useParams();
  const [vendor, setVendor] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [bills, setBills] = useState([]);
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [notesDraft, setNotesDraft] = useState("");



  const fetchData = useCallback(async (signal) => {
    try {
      const res = await apiFetch(`${API_URL}/vendors/${vendorId}`, { headers: authHeaders(), signal });
      if (!res.ok) throw new Error("Vendor could not be loaded");
      const data = await res.json();
      setVendor(data.vendor); setBills(data.bills);
      setLoadError(false);
    } catch {
      if (!signal?.aborted) setLoadError(true);
    }
  }, [vendorId]);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => { await fetchData(controller.signal); };
    load();
    return () => controller.abort();
  }, [fetchData, refreshRevision]);

  const handleSaveNotes = async () => {
    await apiFetch(`${API_URL}/vendors/${vendorId}`, {
      method: "PUT",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ name: vendor.name, notes: notesDraft }),
    });
    setIsEditingNotes(false);
    fetchData();
  };

  const handleDeleteVendor = async () => {
    if (!window.confirm(`Delete vendor "${vendor.name}"? Existing bills will keep their vendor name text.`)) return;
    await apiFetch(`${API_URL}/vendors/${vendorId}`, { method: "DELETE", headers: authHeaders() });
    navigate("/app/vendors");
  };

  // Bills load newest-first (see server route); running balance reads
  // naturally date-ascending, so compute it over a sorted copy and map the
  // result back onto the display order instead of re-sorting the page.
  const billsWithBalance = useMemo(() => {
    const ascending = [...bills].sort((a, b) => new Date(a.date) - new Date(b.date));
    const balanceById = new Map();
    let balance = 0;
    for (const bill of ascending) {
      balance = sumMoney(balance, bill.amount, -(bill.paidAmount || 0));
      balanceById.set(bill._id, balance);
    }
    return bills.map((bill) => ({ ...bill, runningBalance: balanceById.get(bill._id) }));
  }, [bills]);

  const handleExport = () => {
    const ascending = [...billsWithBalance].sort((a, b) => new Date(a.date) - new Date(b.date));
    exportLedger(`${vendor.name.replace(/\s+/g, "_")}_Bills.xlsx`, {
      sheetName: "Vendor Bills",
      title: `Velocity Tours — ${vendor.name} Bill History`,
      columns: [
        { key: "date", header: "Date", value: (b) => new Date(b.date).toLocaleDateString("en-IN") },
        { key: "booking", header: "Booking", value: (b) => b.booking?.name || "—" },
        { key: "billNumber", header: "Bill Number", value: (b) => b.billNumber || "" },
        { key: "amount", header: "Invoice Amount", align: "right", currency: true },
        { key: "paymentMode", header: "Payment Mode", value: (b) => b.paymentMode || "" },
        { key: "bankName", header: "Bank Used", value: (b) => b.bankName || "" },
        { key: "tdsAmount", header: "TDS Amount", align: "right", currency: true, value: (b) => b.tdsAmount || 0 },
        { key: "inputGst", header: "Input GST", align: "right", currency: true, value: (b) => b.inputGst || 0 },
        { key: "inputCgst", header: "Input CGST", align: "right", currency: true, value: (b) => b.inputCgst || 0 },
        { key: "inputSgst", header: "Input SGST", align: "right", currency: true, value: (b) => b.inputSgst || 0 },
        { key: "paidAmount", header: "Payment Made", align: "right", currency: true },
        { key: "pending", header: "Pending", align: "right", currency: true, pendingHighlight: true, value: (b) => b.amount - b.paidAmount },
        { key: "runningBalance", header: "Running Balance", align: "right", currency: true },
        { key: "notes", header: "Remarks", value: (b) => b.notes || "" },
      ],
      rows: ascending,
      totalsColumns: ["amount", "inputGst", "inputCgst", "inputSgst", "paidAmount"],
    });
  };

  if (loadError && !vendor) return <LoadError backTo="/app/vendors" title="Vendor ledger unavailable" />;
  if (!vendor) return <BookingsLoader />;

  const totalBilled = sumMoney(...bills.map((b) => b.amount));
  const totalPaid = sumMoney(...bills.map((b) => b.paidAmount));
  const totalPending = subtractMoney(totalBilled, totalPaid);

  return (
    <div className="app-page">
      <div className="flex flex-wrap justify-between items-center gap-4">
        <div className="flex items-center gap-4 min-w-0 flex-1">
          <button aria-label="Back to vendors" onClick={() => navigate("/app/vendors")} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition shrink-0">
            <ArrowLeft size={24} className="text-slate-600 dark:text-slate-300" />
          </button>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-blue-100 dark:bg-[var(--color-surface-muted)] flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
              <Building2 size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex flex-wrap items-center gap-2">
                {vendor.name}
                <StatusBadge status={deriveStatus(totalBilled, totalPaid)} />
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">{bills.length} bill{bills.length !== 1 && "s"} across all bookings</p>
            </div>
          </div>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button variant="outline" icon={Download} requiresData onPress={handleExport}>Export</Button>
          <Button variant="ghost" icon={Trash2} aria-label="Delete vendor" onPress={handleDeleteVendor} />
        </div>
      </div>

      <section className="financial-summary summary-three" aria-label="Vendor balance">
        <StatWidget title="Total billed" value={formatMoney(totalBilled)} />
        <StatWidget title="Paid" value={formatMoney(totalPaid)} />
        <StatWidget title="Outstanding" value={formatMoney(totalPending)} tone={totalPending > 0 ? "orange" : "slate"} />
      </section>

      <div className="bg-[var(--color-surface)] p-6 rounded-2xl border border-[var(--color-border-subtle)] shadow-[var(--shadow-soft)]">
        <div className="flex justify-between items-center mb-3">
          <h3 className="font-bold text-slate-800 dark:text-white">Notes</h3>
          {isEditingNotes ? (
            <Button size="sm" icon={Save} onPress={handleSaveNotes}>Save</Button>
          ) : (
            <button aria-label="Edit vendor notes" onClick={() => { setNotesDraft(vendor.notes || ''); setIsEditingNotes(true); }} className="text-slate-400 hover:text-blue-600">
              <Edit2 size={16} />
            </button>
          )}
        </div>
        {isEditingNotes ? (
          <TextAreaField label="Vendor notes" value={notesDraft} onChange={(e) => setNotesDraft(e.target.value)} />
        ) : (
          <p className="text-sm text-slate-500 dark:text-slate-400">{vendor.notes || "No notes yet."}</p>
        )}
      </div>

      <section>
        <h2 className="text-sm font-semibold mb-3">Bill history</h2>
        <DataTable label="Vendor bill ledger" data={billsWithBalance} pageSize={15}
          onRowClick={(bill) => bill.bookingId && navigate(`/app/bookings/${bill.bookingId}`)}
          columns={[
            {accessorKey:"date",header:"Date",cell:({getValue}) => new Date(getValue()).toLocaleDateString("en-IN")},
            {id:"booking",header:"Booking / Bill",accessorFn:(b)=>b.booking?.name || "Unlinked booking",cell:({row})=><div><p className="font-semibold">{row.original.booking?.name || "Unlinked booking"}</p><p className="text-xs text-[var(--color-text-muted)]">{row.original.billNumber || "—"}</p></div>},
            {accessorKey:"amount",header:"Billed",meta:{align:"right"},cell:({getValue})=>formatMoney(getValue())},
            {accessorKey:"paidAmount",header:"Paid",meta:{align:"right"},cell:({getValue})=>formatMoney(getValue())},
            {id:"pending",header:"Outstanding",accessorFn:(b)=>b.amount - b.paidAmount,meta:{align:"right"},cell:({getValue})=><span className="summary-tone-warning">{formatMoney(getValue())}</span>},
            {accessorKey:"runningBalance",header:"Running balance",meta:{align:"right"},cell:({getValue})=><span className="font-semibold summary-tone-warning">{formatMoney(getValue())}</span>},
          ]}
          emptyTitle="No bills yet" emptyDescription="Bills appear here as expenses are added to bookings." />
      </section>
    </div>
  );
}
