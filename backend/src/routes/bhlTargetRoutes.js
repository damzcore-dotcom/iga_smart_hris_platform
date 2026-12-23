const express = require('express');
const router = express.Router();
const { verifyToken, requireAdmin } = require('../middleware/auth');
const {
  getJobRates,
  upsertJobRate,
  deleteJobRate,
  getDailyTargets,
  bulkSaveDailyTargets,
  getTargetLedger,
} = require('../controllers/bhlTargetController');

router.use(verifyToken);

// Katalog Pekerjaan & Tarif
router.get('/rates', getJobRates);
router.post('/rates', requireAdmin, upsertJobRate);
router.delete('/rates/:id', requireAdmin, deleteJobRate);

// Capaian Harian & Ledger Akumulasi
router.get('/daily', getDailyTargets);
router.post('/daily/bulk', requireAdmin, bulkSaveDailyTargets);
router.get('/ledger', getTargetLedger);

module.exports = router;
