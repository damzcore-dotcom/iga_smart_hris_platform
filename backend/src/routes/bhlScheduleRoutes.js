const express = require('express');
const router = express.Router();
const { verifyToken, requireAdmin } = require('../middleware/auth');
const {
  getScheduleRules,
  upsertScheduleRule,
  deleteScheduleRule,
} = require('../controllers/bhlScheduleController');

router.use(verifyToken);

router.get('/rules', getScheduleRules);
router.post('/rules', requireAdmin, upsertScheduleRule);
router.delete('/rules/:id', requireAdmin, deleteScheduleRule);

module.exports = router;
