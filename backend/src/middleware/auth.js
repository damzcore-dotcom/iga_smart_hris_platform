const jwt = require('jsonwebtoken');
const { verifyLicense } = require('./license');

/**
 * Verify JWT access token
 */
const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Access token required' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    
    // Call verifyLicense before proceeding
    return verifyLicense(req, res, next);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Token expired', code: 'TOKEN_EXPIRED' });
    }
    return res.status(403).json({ success: false, message: 'Invalid token' });
  }
};

/**
 * Require ADMIN or SUPER_ADMIN role (also allows ACCOUNTING for HR/Payroll modules)
 */
const requireAdmin = (req, res, next) => {
  const allowed = ['ADMIN', 'SUPER_ADMIN', 'ACCOUNTING'];
  if (!allowed.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'Admin access required' });
  }
  next();
};

/**
 * Require strictly ADMIN or SUPER_ADMIN role (for IT/System modules: Users, Backup, Devices, Settings)
 */
const requireSystemAdmin = (req, res, next) => {
  const allowed = ['ADMIN', 'SUPER_ADMIN'];
  if (!allowed.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'System Admin access required' });
  }
  next();
};

/**
 * Require SUPER_ADMIN role
 */
const requireSuperAdmin = (req, res, next) => {
  if (req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ success: false, message: 'Super Admin access required' });
  }
  next();
};

/**
 * Generate access token (15 minutes)
 */
const generateAccessToken = (user) => {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role, employeeId: user.employeeId },
    process.env.JWT_SECRET,
    { expiresIn: '15m' }
  );
};

/**
 * Generate refresh token (7 days)
 */
const generateRefreshToken = (user) => {
  return jwt.sign(
    { id: user.id, username: user.username },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: '7d' }
  );
};

/**
 * Generate short-lived face verification proof token (90 seconds)
 * Issued ONLY after backend confirms 1:1 or 1:N biometric descriptor match
 */
const generateFaceVerificationToken = (employeeId, meta = {}) => {
  return jwt.sign(
    {
      type: 'FACE_VERIFIED',
      employeeId: Number(employeeId),
      confidence: Number.isFinite(Number(meta.confidence)) ? Number(meta.confidence) : null,
      distance: Number.isFinite(Number(meta.distance)) ? Number(meta.distance) : null,
      livenessVerified: !!meta.livenessVerified,
    },
    process.env.JWT_SECRET,
    { expiresIn: '90s' }
  );
};

/**
 * Verify face verification proof token belongs to expectedEmployeeId and is not expired
 */
const verifyFaceVerificationToken = (token, expectedEmployeeId) => {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'Bukti verifikasi wajah tidak ditemukan. Silakan pindai wajah terlebih dahulu.' };
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.type !== 'FACE_VERIFIED') {
      return { valid: false, reason: 'Token verifikasi wajah tidak valid.' };
    }
    if (Number(decoded.employeeId) !== Number(expectedEmployeeId)) {
      return { valid: false, reason: 'Bukti verifikasi wajah tidak sesuai dengan akun karyawan.' };
    }
    return { valid: true, payload: decoded };
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return { valid: false, reason: 'Sesi verifikasi wajah telah kadaluarsa. Silakan pindai wajah ulang.' };
    }
    return { valid: false, reason: 'Token verifikasi wajah tidak valid.' };
  }
};

/**
 * Require MANAGER role (also allows ADMIN, SUPER_ADMIN)
 */
const requireManager = (req, res, next) => {
  if (req.user.role !== 'MANAGER' && req.user.role !== 'ADMIN' && req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ success: false, message: 'Manager access required' });
  }
  next();
};

/**
 * Require DIREKTUR role (read-only access to attendance & leave)
 * Also allows ADMIN and SUPER_ADMIN
 */
const requireDirektur = (req, res, next) => {
  const allowed = ['DIREKTUR', 'ADMIN', 'SUPER_ADMIN'];
  if (!allowed.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'Direktur access required' });
  }
  next();
};

/**
 * Require ADMIN, SUPER_ADMIN, or MANAGER role
 */
const requireAdminOrManager = (req, res, next) => {
  const allowed = ['ADMIN', 'SUPER_ADMIN', 'MANAGER', 'ACCOUNTING'];
  if (!allowed.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'Access denied' });
  }
  next();
};

/**
 * Require ADMIN, SUPER_ADMIN, ACCOUNTING, or DIREKTUR role (for Payroll review/approval/reporting)
 */
const requireAdminOrDirektur = (req, res, next) => {
  const allowed = ['ADMIN', 'SUPER_ADMIN', 'ACCOUNTING', 'DIREKTUR'];
  if (!allowed.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'Admin or Director access required' });
  }
  next();
};

/**
 * Require ADMIN, SUPER_ADMIN, ACCOUNTING, DIREKTUR, or MANAGER role (read-only management views)
 */
const requireManagement = (req, res, next) => {
  const allowed = ['ADMIN', 'SUPER_ADMIN', 'ACCOUNTING', 'DIREKTUR', 'MANAGER'];
  if (!allowed.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'Management access required' });
  }
  next();
};

module.exports = { 
  verifyToken, 
  requireAdmin, 
  requireSystemAdmin,
  requireSuperAdmin, 
  requireManager, 
  requireDirektur, 
  requireAdminOrManager,
  requireAdminOrDirektur,
  requireManagement,
  generateAccessToken, 
  generateRefreshToken,
  generateFaceVerificationToken,
  verifyFaceVerificationToken
};
