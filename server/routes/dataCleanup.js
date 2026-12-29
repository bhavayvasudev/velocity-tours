const router = require('express').Router();
const { verifyToken, adminOnly } = require('../middleware/authMiddleware');
const cleanup = require('../services/dataCleanup');
const { sendFinanceError } = require('../services/bookingFinance');

router.use(verifyToken, adminOnly);
router.get('/scan', async (req, res) => {
  try { res.json(await cleanup.scan()); } catch (error) { sendFinanceError(res, error); }
});
router.post('/backup', async (req, res) => {
  try {
    const result = await cleanup.backup(req.body.selection, req.user);
    res.set('Content-Disposition', 'attachment; filename="velocity-cleanup-backup.json"').json(result);
  } catch (error) { sendFinanceError(res, error); }
});
router.post('/execute', async (req, res) => {
  try { res.json(await cleanup.execute(req.body, req.user)); } catch (error) { sendFinanceError(res, error); }
});
router.post('/recalculate', async (req, res) => {
  try { res.json(await cleanup.recalculate(req.user)); } catch (error) { sendFinanceError(res, error); }
});
module.exports = router;
