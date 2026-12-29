const router = require('express').Router();
const { verifyToken, adminOnly } = require('../middleware/authMiddleware');
const Settings = require('../models/GstSettings');
const Filing = require('../models/GstFiling');
const { DEFAULT_SETTINGS, STATE_NAMES, validateSettings, buildFilings } = require('../services/gstFiling');
const workspace = 'velocity-tours';
const getSettings = async () => await Settings.findById(workspace).lean() || { ...DEFAULT_SETTINGS };
router.get('/filings', verifyToken, async (req, res) => {
  try {
    const [settings, filed] = await Promise.all([getSettings(), Filing.find({ workspace }).lean()]);
    const filings = buildFilings(settings, filed);
    res.json({ settings, states: STATE_NAMES, filings });
  } catch { res.status(500).json({ message: 'GST filing information could not be loaded.' }); }
});
router.put('/settings', verifyToken, adminOnly, async (req, res) => {
  try {
    const settings = validateSettings(req.body);
    await Settings.findOneAndUpdate({ _id: workspace }, { $set: settings }, { upsert: true, runValidators: true });
    res.json(settings);
  } catch (error) { res.status(400).json({ message: error.message }); }
});
router.put('/filings/:returnType/:period', verifyToken, async (req, res) => {
  try {
    if (typeof req.body.filed !== 'boolean') return res.status(400).json({ message: 'Choose filed or pending.' });
    const { returnType, period } = req.params;
    if (!buildFilings(await getSettings()).some((row) => row.returnType === returnType && row.period === period)) return res.status(400).json({ message: 'Invalid return or untracked reporting period.' });
    const filter = { workspace, returnType, period };
    if (req.body.filed) await Filing.findOneAndUpdate(filter, { $setOnInsert: { filedAt: new Date(), filedBy: req.user._id } }, { upsert: true, runValidators: true });
    else await Filing.deleteOne(filter);
    res.json({ message: req.body.filed ? 'Return marked as filed.' : 'Return marked as pending.' });
  } catch { res.status(500).json({ message: 'Filing status could not be saved.' }); }
});
module.exports = router;
