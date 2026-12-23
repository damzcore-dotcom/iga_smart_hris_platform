const router = require('express').Router();
const {
  preview,
  exportAttendance,
  getJobStatus,
  downloadJob,
  getPresets,
  savePreset,
  deletePreset
} = require('../controllers/exportController');
const { verifyToken } = require('../middleware/auth');

router.use(verifyToken);

router.post('/preview', preview);
router.post('/attendance', exportAttendance);
router.get('/jobs/:jobId', getJobStatus);
router.get('/jobs/:jobId/download', downloadJob);
router.get('/presets', getPresets);
router.post('/presets', savePreset);
router.delete('/presets/:id', deletePreset);

module.exports = router;
