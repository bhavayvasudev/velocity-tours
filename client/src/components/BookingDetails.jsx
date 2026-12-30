import { formatMoney, sumMoney, subtractMoney } from '../lib/money';
import { bookingTaxRows } from '../lib/gst';
import { financialSummary } from '../lib/financialSummary';
import { useVendorHistory } from '../lib/useVendorHistory';
import { expenseToForm, expenseTotals } from '../lib/expenseAmounts';
import VendorAutocomplete from './VendorAutocomplete';
import ExpenseAmountFields from './ExpenseAmountFields';
import { useFinancialRefresh } from '../lib/useFinancialRefresh';
import BookingDeletionDialog from "./BookingDeletionDialog";
import { useAuth } from '../context/AuthContext';
import { useNotice } from "./ui/NoticeProvider";
import { useState, useEffect, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Building2,
  Plus,
  Edit2,
  Save,
  X,
  Trash2,
  Wallet,
  TrendingUp,
  Banknote,
  Calendar,
  Plane,
  FileText,
  CreditCard,
  Receipt
} from "lucide-react";

import LoadError from "./ui/LoadError";
import Dropdown from "./ui/Dropdown";
import StatWidget from "./ui/StatWidget";
import BookingsLoader from './BookingsLoader';
import { API_URL as BASE_API_URL, authHeaders, apiFetch } from "../lib/api";
import { PAYMENT_MODE_OPTIONS } from "../lib/paymentModes";
import Button from "./ui/Button";
import Dialog from "./ui/Dialog";
import Select from "./ui/Select";
import { TextInput } from "./ui/Field";
import { StatusBadge } from "./ui/Badge";
import { bookingAmountError } from '../lib/bookingAmount';

const API_URL = `${BASE_API_URL}/api`;

export default function BookingDetails() {
  const { user } = useAuth();
  const vendorHistory = useVendorHistory();
  const refreshRevision = useFinancialRefresh();
  const navigate = useNavigate();
  const notify = useNotice();
  const [deleting, setDeleting] = useState(false);
  const { id: bookingId } = useParams();

  const [booking, setBooking] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [expenses, setExpenses] = useState([]);

  const [isEditingBooking, setIsEditingBooking] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState(null);
  const [showExpenseForm, setShowExpenseForm] = useState(false);

  // Forms
  const [editBookingData, setEditBookingData] = useState({});
  const [savingBooking, setSavingBooking] = useState(false);
  const [bookingEditError, setBookingEditError] = useState('');
  const [newExpenseData, setNewExpenseData] = useState(() => expenseToForm());
  const [savingExpense, setSavingExpense] = useState(false);
  const [editExpenseData, setEditExpenseData] = useState({});

  /* ================= HELPERS ================= */


  // 🎨 SMART ICON LOGIC
  const getCategoryIcon = (name) => {
    const lower = name.toLowerCase();
    if (lower.includes("air") || lower.includes("flight") || lower.includes("ticket") || lower.includes("indigo") || lower.includes("vistara")) {
      return <Plane size={18} className="text-blue-600" />;
    }
    if (lower.includes("hotel") || lower.includes("room") || lower.includes("stay") || lower.includes("resort") || lower.includes("bnb")) {
      return <Building2 size={18} className="text-orange-600" />;
    }
    if (lower.includes("visa") || lower.includes("insurance") || lower.includes("tax") || lower.includes("fee")) {
      return <FileText size={18} className="text-blue-600" />;
    }
    return <Wallet size={18} className="text-slate-500" />;
  };

  const getCategoryColor = (name) => {
    const lower = name.toLowerCase();
    if (lower.includes("air") || lower.includes("flight")) return "bg-blue-100 dark:bg-[var(--color-surface-muted)]";
    if (lower.includes("hotel") || lower.includes("resort")) return "bg-orange-100 dark:bg-orange-900/30";
    if (lower.includes("visa") || lower.includes("tax")) return "bg-blue-50 dark:bg-[var(--color-surface-muted)]";
    return "bg-slate-100 dark:bg-slate-800";
  };

  /* ================= FETCH DATA ================= */
  const fetchData = useCallback(async (signal) => {
    try {
      if (!bookingId) return;

      const headers = authHeaders();

      const [resBooking, resExpenses] = await Promise.all([
        apiFetch(`${API_URL}/bookings/${bookingId}`, { headers, signal }),
        apiFetch(`${API_URL}/expenses/booking/${bookingId}`, { headers, signal })
      ]);

      if (!resBooking.ok || !resExpenses.ok) throw new Error("Booking could not be loaded");

      const bookingData = await resBooking.json();
      setLoadError(false);
      setBooking(bookingData);
      setExpenses(await resExpenses.json());
    } catch {
      if (!signal?.aborted) setLoadError(true);
    }
  }, [bookingId]);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => { await fetchData(controller.signal); };
    load();
    return () => controller.abort();
  }, [fetchData, refreshRevision]);

  /* ================= HANDLERS ================= */
  const handleUpdateBooking = async () => {
    if (savingBooking) return;
    const paid = Number(editBookingData.clientPaidAmount || 0);
    if (!Number.isFinite(paid) || paid < (booking.clientPaidAmount || 0) || !/^\d+(?:\.\d{1,2})?$/.test(String(paid))) {
      setBookingEditError('Receipts must use at most 2 decimal places and cannot be reduced through editing.'); return;
    }
    const validation = bookingAmountError(editBookingData.totalClientPayment, Math.max(paid, booking.clientPaidAmount || 0));
    if (validation) { setBookingEditError(validation); return; }
    if (!editBookingData.name?.trim() || !editBookingData.clientName?.trim() || !editBookingData.date) {
      setBookingEditError('Trip name, customer name and date are required.'); return;
    }
    setBookingEditError('');
    setSavingBooking(true);
    const fields = ['name', 'clientName', 'date', 'invoiceNumber', 'paymentMode', 'paymentDate', 'bankName', 'paymentReference', 'remarks', 'vendorName', 'vendorId'];
    const changes = Object.fromEntries(fields.filter((field) => editBookingData[field] !== undefined).map((field) => [field, editBookingData[field]]));
    try {
      const res = await apiFetch(`${API_URL}/bookings/${bookingId}`, {
        method: "PUT",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ ...changes, totalClientPayment: Number(editBookingData.totalClientPayment),
          clientPaidAmount: paid,
          financeRevision: editBookingData.financeRevision || 0 })
      });

      if (!res.ok) {
        const data = await res.json();
        notify(data.message || "Booking could not be updated.");
        return;
      }
      const updated = await res.json();
      vendorHistory.remember(updated.vendorName);
      setBooking(updated);
      setEditBookingData(updated);
      setIsEditingBooking(false);
      notify('Booking updated successfully.', 'success');
    } catch {
      notify('Booking could not be updated. Check your connection and try again.');
    } finally { setSavingBooking(false); }
  };

  const saveExpense = async (expenseId, values) => {
    if (savingExpense) return;
    setSavingExpense(true);
    try {
      const payload = { ...values, amountBasis: 'base-gst', ...expenseTotals(values), paidAmount: Number(values.paidAmount || 0) };
      for (const field of ['inputCgst', 'inputSgst', 'inputIgst', 'tdsAmount']) payload[field] = Number(values[field] || 0);
      for (const key of ['_id', '__v', 'legacyUnallocatedGst']) delete payload[key];
      const res = await apiFetch(expenseId ? `${API_URL}/expenses/${expenseId}` : `${API_URL}/expenses/booking/${bookingId}`, {
        method: expenseId ? 'PUT' : 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      if (!res.ok) { const data = await res.json(); notify(data.message || 'Cost could not be saved.'); return; }
      vendorHistory.remember(values.vendorName);
      setEditingExpenseId(null);
      setShowExpenseForm(false);
      setNewExpenseData(expenseToForm());
      fetchData();
    } catch { notify('Cost could not be saved. Check your connection and try again.'); }
    finally { setSavingExpense(false); }
  };
  const handleUpdateExpense = (expenseId) => saveExpense(expenseId, editExpenseData);
  const handleAddExpense = (event) => { event.preventDefault(); return saveExpense(null, newExpenseData); };

  const handleDeleteExpense = async (expenseId) => {
    if (!window.confirm("Delete this expense?")) return;
    const res = await apiFetch(`${API_URL}/expenses/${expenseId}`, {
      method: "DELETE",
      headers: authHeaders()
    });
    if (!res.ok) { const data = await res.json(); notify(data.message || "Cost could not be deleted."); return; }
    fetchData();
  };

  const handleDeleteBooking = () => setDeleting(true);

  /* ================= CALCULATIONS (unchanged) ================= */
  if (loadError && !booking) return <LoadError backTo="/app/bookings" title="Booking unavailable" />;
  if (!booking) return <BookingsLoader />;

  // 1. Client Stats
  const clientPending = subtractMoney(booking.totalClientPayment, booking.clientPaidAmount);
  const clientProgress = booking.totalClientPayment > 0
    ? ((booking.clientPaidAmount || 0) / booking.totalClientPayment) * 100
    : 0;

  // 2. Vendor Stats
  const totalVendorCost = sumMoney(...expenses.map((e) => e.amount));
  const totalVendorPaid = sumMoney(...expenses.map((e) => e.paidAmount));
  const totalVendorPending = subtractMoney(totalVendorCost, totalVendorPaid);
  const vendorProgress = totalVendorCost > 0
    ? (totalVendorPaid / totalVendorCost) * 100
    : 0;

  // 3. Output GST on the 18%-inclusive whole amount margin.
  const netProfit = subtractMoney(booking.totalClientPayment, totalVendorCost);
  const summary = financialSummary([booking], expenses);
  const profitAfterTax = summary.accountingProfit;
  const outputTax = bookingTaxRows([booking], expenses)[0].tax;
  const totalTax = subtractMoney(outputTax.totalTax, summary.inputGst);

  /* ================= RENDER ================= */
  return (
    <div className="app-page booking-detail-page">
      <BookingDeletionDialog bookingId={deleting ? bookingId : null} onClose={() => setDeleting(false)}
        onDeleted={() => navigate("/app/bookings")} />

      {/* 1. HEADER */}
      <div className="booking-detail-header flex flex-wrap justify-between items-center gap-4">
        <div className="flex items-center gap-4 min-w-0 flex-1">
          <button aria-label="Back to bookings" onClick={() => navigate("/app/bookings")} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition shrink-0">
            <ArrowLeft size={24} className="text-slate-600 dark:text-slate-300" />
          </button>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-slate-800 dark:text-white flex flex-wrap items-center gap-3">
              {isEditingBooking ? (
                <input
                  aria-label="Trip name" className="bg-transparent border-b-2 border-blue-500 focus:outline-none"
                  value={editBookingData.name}
                  onChange={(e) => setEditBookingData({...editBookingData, name: e.target.value})}
                />
              ) : booking.name}

              {!isEditingBooking && <StatusBadge status={booking.paymentStatus || "pending"} />}

              {!isEditingBooking && (
                <button aria-label="Edit booking" onClick={() => { setEditBookingData(booking); setBookingEditError(''); setIsEditingBooking(true); }} className="text-slate-400 hover:text-blue-600">
                  <Edit2 size={18} />
                </button>
              )}
            </h1>

            {isEditingBooking ? (
              <div className="flex flex-wrap items-center gap-3 mt-2">
                <TextInput label="Booking value (INR)" type="number" inputMode="decimal" required min="0.01" max="999999999999.99" step="0.01"
                  value={editBookingData.totalClientPayment ?? ''} error={bookingEditError}
                  hint={`Received: ${formatMoney(booking.clientPaidAmount)}. Existing receipts and vendor costs are preserved.`}
                  onChange={(e) => { setEditBookingData({ ...editBookingData, totalClientPayment: e.target.value }); setBookingEditError(''); }} />
                <TextInput label="Booking Date"
                  type="date"
                  className="bg-transparent border-b border-slate-300 dark:border-slate-600 focus:border-blue-500 outline-none text-sm text-slate-600 dark:text-slate-300"
                  value={editBookingData.date ? new Date(editBookingData.date).toISOString().split('T')[0] : ''}
                  onChange={(e) => setEditBookingData({...editBookingData, date: e.target.value})}
                />
                <span className="text-slate-300">•</span>
                <TextInput label="Customer Name"
                  type="text"
                  value={editBookingData.clientName}
                  onChange={(e) => setEditBookingData({...editBookingData, clientName: e.target.value})}
                  aria-label="Customer name" placeholder="Passenger Name"
                />
              </div>
            ) : (
              <p className="booking-metadata text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 mt-1">
                <Calendar size={14} />
                <span>{new Date(booking.date).toLocaleDateString('en-IN', { dateStyle: 'long' })}</span>
                <span className="mx-1">•</span>
                <span>{booking.clientName}</span>
                {booking.invoiceNumber && (
                  <>
                    <span className="mx-1">•</span>
                    <span>Invoice #{booking.invoiceNumber}</span>
                  </>
                )}
              </p>
            )}
          </div>
        </div>

        <div className="flex gap-2 shrink-0">
          {isEditingBooking ? (
            <><Button variant="ghost" disabled={savingBooking} onPress={() => { setIsEditingBooking(false); setEditBookingData(booking); }}>Cancel</Button>
            <Button icon={Save} loading={savingBooking} onPress={handleUpdateBooking}>Save</Button></>
          ) : (
            user?.role === 'admin' && <Dropdown trigger={<Button variant="outline">More actions</Button>} items={[{key:"delete", label:"Delete booking", icon:Trash2, danger:true, onSelect:handleDeleteBooking}]} />
          )}
        </div>
      </div>

      {/* 2. MAIN GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* LEFT COLUMN: FINANCIALS */}
        <div className="space-y-6 lg:col-span-2">

          <section className="financial-summary summary-three" aria-label="Customer payment summary">
            <StatWidget title="Booking value" value={formatMoney(booking.totalClientPayment)} />
            <div>
              <p className="summary-label">Received</p>
              {isEditingBooking ? <TextInput label="Amount received" type="number" step="0.01" min={booking.clientPaidAmount || 0} value={editBookingData.clientPaidAmount ?? 0}
                onChange={(e) => setEditBookingData({...editBookingData, clientPaidAmount:Number(e.target.value)})} />
                : <p className="summary-value">{formatMoney(booking.clientPaidAmount)}</p>}
              <p className="summary-note">{Math.round(clientProgress)}% received</p>
            </div>
            <StatWidget title="Outstanding" value={formatMoney(clientPending)} tone={clientPending > 0 ? "orange" : "slate"} />
          </section>

          {/* A2. PAYMENT DETAILS CARD (Phase 4 fields) */}
          <div className="bg-[var(--color-surface)] p-6 rounded-2xl border border-[var(--color-border-subtle)] shadow-[var(--shadow-soft)]">
            <h3 className="text-slate-500 font-medium mb-4 flex items-center gap-2">
              <Receipt size={18} /> Payment Details
            </h3>
            {isEditingBooking ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <VendorAutocomplete label="Vendor (optional)" value={editBookingData.vendorName || ''}
                  onChange={(vendorName) => setEditBookingData((current) => ({ ...current, vendorName, vendorId: '' }))}
                  onSelect={(entry) => setEditBookingData((current) => ({ ...current, vendorId: entry?.id || '' }))} />
                <TextInput
                  label="Invoice Number"
                  value={editBookingData.invoiceNumber || ""}
                  onChange={(e) => setEditBookingData({ ...editBookingData, invoiceNumber: e.target.value })}
                />
                <Select
                  label="Payment Mode / Received In"
                  value={editBookingData.paymentMode || ""}
                  onChange={(v) => setEditBookingData({ ...editBookingData, paymentMode: v })}
                  options={PAYMENT_MODE_OPTIONS}
                  placeholder="Select mode"
                />
                <TextInput
                  label="Payment Date"
                  type="date"
                  value={editBookingData.paymentDate ? new Date(editBookingData.paymentDate).toISOString().split("T")[0] : ""}
                  onChange={(e) => setEditBookingData({ ...editBookingData, paymentDate: e.target.value })}
                />
                <TextInput
                  label="Bank Name"
                  value={editBookingData.bankName || ""}
                  onChange={(e) => setEditBookingData({ ...editBookingData, bankName: e.target.value })}
                />
                <TextInput
                  label="Payment Reference"
                  value={editBookingData.paymentReference || ""}
                  onChange={(e) => setEditBookingData({ ...editBookingData, paymentReference: e.target.value })}
                />
                <TextInput
                  className="sm:col-span-2"
                  label="Remarks"
                  value={editBookingData.remarks || ""}
                  onChange={(e) => setEditBookingData({ ...editBookingData, remarks: e.target.value })}
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">Mode</p>
                  <p className="text-slate-700 dark:text-slate-200 mt-1">{booking.paymentMode || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">Payment Date</p>
                  <p className="text-slate-700 dark:text-slate-200 mt-1">{booking.paymentDate ? new Date(booking.paymentDate).toLocaleDateString("en-IN") : "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">Bank</p>
                  <p className="text-slate-700 dark:text-slate-200 mt-1">{booking.bankName || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">Reference</p>
                  <p className="text-slate-700 dark:text-slate-200 mt-1">{booking.paymentReference || "—"}</p>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <p className="text-xs text-slate-400 uppercase font-bold">Remarks</p>
                  <p className="text-slate-700 dark:text-slate-200 mt-1 truncate" title={booking.remarks}>{booking.remarks || "—"}</p>
                </div>
              </div>
            )}
          </div>

          {/* B. PROFITABILITY CARD (WITH GST BREAKDOWN) */}
          <div className="bg-[var(--color-surface)] p-6 rounded-2xl border border-[var(--color-border-subtle)] shadow-[var(--shadow-soft)]">
            <h3 className="text-slate-500 font-medium mb-4 flex items-center gap-2">
              <TrendingUp size={18} /> Profitability & Tax Breakdown
            </h3>

            <div className="profit-tax-layout grid grid-cols-2 gap-6 items-center">
              <div>
                <p className="text-slate-400 text-sm">Whole amount margin</p>
                <p className={`text-2xl font-semibold tabular-nums mt-2 ${netProfit >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                  {formatMoney(netProfit)}
                </p>
                <p className="text-xs text-slate-400 mt-1">Booking value less vendor whole amounts</p>
              </div>

              <div className="tax-breakdown space-y-3 border-l border-[var(--color-border-subtle)] pl-5">
                 <div className="flex justify-between items-center pb-2 border-b border-slate-200 dark:border-slate-700">
                    <span className="text-sm text-slate-500">Profit excluding GST & TDS</span>
                    <span className="font-bold text-blue-600 dark:text-blue-400 text-lg">{formatMoney(profitAfterTax)}</span>
                 </div>
                 <div className="space-y-1 pt-1">
                   <div className="flex justify-between items-center text-xs text-slate-400">
                      <span>Output CGST</span>
                      <span>{formatMoney(outputTax.cgst)}</span>
                   </div>
                   <div className="flex justify-between items-center text-xs text-slate-400">
                      <span>Output SGST</span>
                      <span>{formatMoney(outputTax.sgst)}</span>
                   </div>
                    <div className="flex justify-between items-center text-xs text-slate-400">
                      <span>Total Output GST</span>
                      <span>{formatMoney(outputTax.totalTax)}</span>
                    </div>
                    <div className="flex justify-between items-center text-xs text-slate-400">
                      <span>Input GST</span>
                      <span>{formatMoney(summary.inputGst)}</span>
                    </div>
                   <div className="flex justify-between items-center text-xs font-bold text-slate-500 pt-1 border-t border-slate-200 dark:border-slate-700 mt-1">
                      <span>Net GST position</span>
                      <span>{formatMoney(totalTax)}</span>
                   </div>
                 </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: EXPENSES */}
        <div className="lg:col-span-1">
          <div className="bg-[var(--color-surface)] rounded-2xl border border-[var(--color-border-subtle)] shadow-[var(--shadow-soft)] flex flex-col h-full">

            <div className="p-5 border-b border-[var(--color-border-subtle)]">
               <div className="flex justify-between items-center mb-3">
                 <div>
                    <h3 className="font-bold text-slate-800 dark:text-white flex items-center gap-2">
                      <CreditCard size={18} /> Expenses
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">Total Cost: {formatMoney(totalVendorCost)}</p>
                 </div>
                 <button
                   aria-label="Add expense"
                   onClick={() => setShowExpenseForm(true)}
                   className="bg-blue-50 hover:bg-blue-100 text-blue-600 p-2 rounded-lg transition"
                 >
                   <Plus size={18} />
                 </button>
               </div>

               <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-orange-400 rounded-full"
                    style={{ width: `${Math.min(vendorProgress, 100)}%` }}
                  ></div>
               </div>
               <div className="flex justify-between text-[10px] text-slate-400 mt-1 uppercase font-bold">
                 <span>Paid: {formatMoney(totalVendorPaid)}</span>
                 <span className="text-orange-500">Due: {formatMoney(totalVendorPending)}</span>
               </div>
            </div>

            <div className="px-5 divide-y divide-[var(--color-border-subtle)] flex-1 overflow-y-auto max-h-[600px]">
              {expenses.length === 0 ? (
                <div className="text-center py-10 text-slate-400 text-sm">No expenses added yet.</div>
              ) : (
                expenses.map((expense) => (
                  <div key={expense._id} className="group relative flex items-center gap-3 py-4 hover:bg-[var(--color-surface-muted)] transition-colors">

                    <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${getCategoryColor(expense.vendorName)}`}>
                      {getCategoryIcon(expense.vendorName)}
                    </div>

                    <div className="flex-1 min-w-0">
                      {editingExpenseId === expense._id ? (
                         <div className="space-y-2">
                            <VendorAutocomplete label="Vendor Name" value={editExpenseData.vendorName}
                              onChange={(vendorName) => setEditExpenseData((current) => ({ ...current, vendorName, vendorId: '' }))}
                              onSelect={(entry) => setEditExpenseData((current) => ({ ...current, vendorId: entry?.id || '' }))} />
                            <ExpenseAmountFields values={editExpenseData} onChange={setEditExpenseData} />
                            <div className="flex gap-2">
                              <button disabled={savingExpense} aria-label="Save expense" onClick={() => handleUpdateExpense(expense._id)} className="bg-emerald-100 text-emerald-700 p-2 rounded-lg transition-colors hover:bg-emerald-200"><Save size={14}/></button>
                              <button aria-label="Cancel expense edit" onClick={() => setEditingExpenseId(null)} className="bg-red-100 text-red-700 p-2 rounded-lg transition-colors hover:bg-red-200"><X size={14}/></button>
                            </div>
                         </div>
                      ) : (
                        <div className="flex justify-between items-center">
                          <div className="min-w-0">
                            <p className="font-bold text-slate-700 dark:text-slate-200 text-sm truncate">{expense.vendorName}</p>
                            <p className="text-xs text-slate-400">Paid: {formatMoney(expense.paidAmount)}</p>
                          </div>
                          <p className="font-bold text-slate-800 dark:text-white text-sm whitespace-nowrap">{formatMoney(expense.amount)}</p>
                        </div>
                      )}
                    </div>

                    {!editingExpenseId && (
                      <div className="flex flex-col gap-1 shrink-0">
                         <button aria-label="Edit expense" onClick={() => { setEditingExpenseId(expense._id); setEditExpenseData(expenseToForm(expense)); }} className="p-1 rounded-md text-slate-400 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-slate-700 transition-colors">
                           <Edit2 size={12} />
                         </button>
                         <button aria-label="Delete expense" onClick={() => handleDeleteExpense(expense._id)} className="p-1 rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-slate-700 transition-colors">
                           <Trash2 size={12} />
                         </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. ADD EXPENSE DIALOG */}
      <Dialog
        open={showExpenseForm}
        onOpenChange={setShowExpenseForm}
        title="Add booking cost"
        description="Unpaid costs added here belong to this booking and are removed with it. Recorded payments require cancellation or reversal."
      >
        <form onSubmit={handleAddExpense} className="space-y-3">
          <VendorAutocomplete label="Vendor / Type" required placeholder="e.g. RIYA, TBO, Taj Hotel"
            value={newExpenseData.vendorName}
            onChange={(vendorName) => setNewExpenseData((current) => ({ ...current, vendorName, vendorId: '' }))}
            onSelect={(entry) => setNewExpenseData((current) => ({ ...current, vendorId: entry?.id || '' }))} />
          <ExpenseAmountFields values={newExpenseData} onChange={setNewExpenseData} />
          <TextInput label="Paid So Far" type="number" step="0.01" min="0" value={newExpenseData.paidAmount}
            onChange={(event) => setNewExpenseData({ ...newExpenseData, paidAmount: event.target.value })} />

          <Button fullWidth loading={savingExpense} type="submit">Add Expense</Button>
        </form>
      </Dialog>
    </div>
  );
}
