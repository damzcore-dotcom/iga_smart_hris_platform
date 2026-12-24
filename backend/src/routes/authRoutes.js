const router = require('express').Router();
const { login, refresh, verifyFace, verifySelfFace, logout, getMe, getMeStats, changePassword } = require('../controllers/authController');
const { verifyToken } = require('../middleware/auth');

const rateLimit = require('express-rate-limit');

// Proteksi anti brute-force pada endpoint login (maks 20 percobaan gagal / 15 menit per IP)
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Terlalu banyak percobaan login gagal dari perangkat ini. Silakan tunggu 15 menit sebelum mencoba lagi.'
  }
});

// Pembatasan refresh token untuk mencegah abuse
const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Terlalu banyak permintaan refresh sesi. Coba lagi sebentar.' }
});

// Pembatasan ubah password
const changePasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Terlalu banyak percobaan ubah kata sandi. Silakan tunggu beberapa menit.' }
});

const faceVerifyLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 15, // Limit each IP to 15 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many verification attempts, please try again later' }
});

router.post('/login', loginLimiter, login);
router.post('/refresh', refreshLimiter, refresh);
router.post('/verify-face', faceVerifyLimiter, verifyFace);
router.post('/verify-self-face', verifyToken, faceVerifyLimiter, verifySelfFace);
router.post('/logout', verifyToken, logout);
router.get('/me', verifyToken, getMe);
router.get('/me/stats', verifyToken, getMeStats);
router.post('/change-password', verifyToken, changePasswordLimiter, changePassword);

module.exports = router;
