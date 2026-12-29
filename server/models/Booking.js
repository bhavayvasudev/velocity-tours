const mongoose = require('mongoose');

const BookingSchema = new mongoose.Schema({
  financeRevision: { type: Number, default: 0 },
  hasFinancialActivity: { type: Boolean, default: false },
  invoiceIssuedAt: { type: Date },
  // Matches: name = db.Column(db.String(200), nullable=False)
  name: { 
    type: String, 
    required: true 
  },

  // Matches: client_id (We store the name directly for now to keep it simple)
  clientName: { 
    type: String, 
    required: true 
  },

  // Matches: total_client_payment
  totalClientPayment: { 
    type: Number, 
    required: true 
  },

  // Matches: client_paid_amount (Default 0, skipping initial payment)
  clientPaidAmount: { 
    type: Number, 
    default: 0 
  },

  // Matches: booking_date
  date: {
    type: Date,
    default: Date.now
  },

  // --- Invoice / payment fields (Phase 4) — all optional so existing
  // documents keep working unmodified. ---
  invoiceNumber: { type: String, default: "" },
  vendorName: { type: String, default: '', trim: true, maxlength: 200 },
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' },
  paymentStatus: { type: String, enum: ["paid", "partial", "pending"], default: "pending" },
  paymentMode: { type: String, default: "" }, // e.g. ICICI, PNB, Cash, ICICI Cash, PNB Cash, TBO CC, Cheque, Other
  paymentDate: { type: Date },
  bankName: { type: String, default: "" },
  paymentReference: { type: String, default: "" },
  remarks: { type: String, default: "" }
});

module.exports = mongoose.model('Booking', BookingSchema);
