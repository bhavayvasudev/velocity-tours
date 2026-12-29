const mongoose = require('mongoose');

const ExpenseSchema = new mongoose.Schema({
  // Missing provenance on legacy rows must be reviewed, never inferred from names/amounts.
  source: { type: String, enum: ['booking-generated', 'independent', 'legacy'], default: 'legacy' },
  amountBasis: { type: String, enum: ['direct', 'base-gst'] },
  hasFinancialActivity: { type: Boolean, default: false },
  bookingId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Booking',
    required: false
  },
  vendorName: { type: String, required: true }, // e.g., "Indigo Airlines"
  amount: { type: Number, required: true },     // Business whole amount: base + GST + TDS
  paidAmount: { type: Number, default: 0 },     // How much you have paid them so far
  date: { type: Date, default: Date.now },      // Expense Date

  // --- Vendor module fields (Phase 5) — all optional so existing
  // documents keep working unmodified. ---
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' },
  billDate: { type: Date },
  billNumber: { type: String, default: "" },
  paymentStatus: { type: String, enum: ["paid", "partial", "pending"], default: "pending" },
  notes: { type: String, default: "" }, // Remarks

  // --- Input GST (Phase 6) — GST as actually shown on the vendor's
  // invoice. inputGst is derived (CGST + SGST + IGST), not entered
  // directly, once a baseAmount is present — see routes/expenses.js. ---
  paymentMode: { type: String, default: "" }, // e.g. ICICI, PNB, Cash, ICICI Cash, PNB Cash, TBO CC, Cheque, Other
  bankName: { type: String, default: "" }, // Bank account used to pay this bill
  paymentDate: { type: Date },
  inputGst: { type: Number, default: 0 },   // Total GST = inputCgst + inputSgst + inputIgst
  inputCgst: { type: Number, default: 0 },
  inputSgst: { type: Number, default: 0 },
  tdsAmount: { type: Number, default: 0 }, // Added to the business whole amount; excluded from GST

  // --- Expense redesign (Phase 7) — itemized fields so reports/Excel
  // exports can match the accounting workbook without a Notes catch-all. ---
  category: { type: String, default: "" },
  description: { type: String, default: "" },
  baseAmount: { type: Number, default: 0 }, // Taxable amount before GST
  inputIgst: { type: Number, default: 0 },  // Only applicable for inter-state vendor bills
  transactionRef: { type: String, default: "" } // Transaction reference / UTR
});

module.exports = mongoose.model('Expense', ExpenseSchema);
