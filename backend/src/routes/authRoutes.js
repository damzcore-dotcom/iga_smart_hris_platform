const router = require('express').Router();
const { login, refresh, verifyFace, verifySelfFace, logout, getMe, getMeStats, changePassword } = require('../controllers/authController');
const { verifyToken } = require('../middleware/auth');

const rateLimit = require('express-rate-limit');

const faceVerifyLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 15, // Limit each IP to 15 requests per windowMs
  message: { success: false, message: 'Too many verification attempts, please try again later' }
});

router.post('/login', login);
router.post('/refresh', refresh);
router.post('/verify-face', faceVerifyLimiter, verifyFace);
router.post('/verify-self-face', verifyToken, faceVerifyLimiter, verifySelfFace);
router.post('/logout', verifyToken, logout);
router.get('/me', verifyToken, getMe);
router.get('/me/stats', verifyToken, getMeStats);
router.post('/change-password', verifyToken, changePassword);

module.exports = router;
