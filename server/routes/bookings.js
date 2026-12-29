const router = require("express").Router();
const Booking = require("../models/Booking");
// 1. Correct Import: Must match the names in authMiddleware.js
const finance = require("../services/bookingFinance");
const { bookingOverview } = require('../services/bookingOverview');
const { bookingList } = require('../services/bookingList');
const { verifyToken, adminOnly } = require("../middleware/authMiddleware"); 

// ==========================================
// 1. GET ALL BOOKINGS
// ==========================================
router.get("/", verifyToken, async (req, res) => {
  try {
    if (Object.keys(req.query).length) return res.json(await bookingList(req.query));
    const bookings = await Booking.find().sort({ date: -1 }).lean();
    res.json(bookings);
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message });
  }
});

// ==========================================
// 2. CREATE BOOKING
// ==========================================
router.post("/", verifyToken, async (req, res) => {
  try {
    res.status(201).json(await finance.saveBooking(null, req.body));
  } catch (err) { finance.sendFinanceError(res, err); }
});

// ==========================================
// 3. GET SINGLE BOOKING
// ==========================================
router.get('/overview', verifyToken, async (req, res) => {
  const timeZone = req.query.timeZone || 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone }); }
  catch { return res.status(400).json({ message: 'A valid time zone is required.' }); }
  try { res.json(await bookingOverview({ timeZone })); }
  catch { res.status(500).json({ message: 'The overview could not be loaded. Please try again.' }); }
});

router.get("/:id", verifyToken, async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id).lean();
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    res.json(booking);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ==========================================
// 4. UPDATE BOOKING
// ==========================================
router.put("/:id", verifyToken, async (req, res) => {
  try { res.json(await finance.saveBooking(req.params.id, req.body)); }
  catch (err) { finance.sendFinanceError(res, err); }
});

router.post("/:id/issue-invoice", verifyToken, async (req, res) => {
  try { res.json(await finance.markInvoiceIssued(req.params.id)); }
  catch (err) { finance.sendFinanceError(res, err); }
});

router.get("/:id/deletion-impact", verifyToken, adminOnly, async (req, res) => {
  try { res.json(await finance.deletionImpact(req.params.id)); }
  catch (err) { finance.sendFinanceError(res, err); }
});

router.delete("/:id", verifyToken, adminOnly, async (req, res) => {
  try { res.json(await finance.deleteBooking(req.params.id, req.body?.confirmationToken, req.user)); }
  catch (err) { finance.sendFinanceError(res, err); }
});

// ==========================================
// 6. DANGER: RESET DATABASE (Used in Settings)
// ==========================================
router.delete("/database/reset", verifyToken, adminOnly, async (req, res) => {
  res.status(409).json({ code: 'RECONCILIATION_REQUIRED', message: 'Bulk financial deletion is disabled. Review each booking and use an approved reconciliation for historical records.' });
});

module.exports = router;
