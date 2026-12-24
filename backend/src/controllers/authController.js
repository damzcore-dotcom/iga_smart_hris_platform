const prisma = require('../prismaClient');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { generateAccessToken, generateRefreshToken, generateFaceVerificationToken } = require('../middleware/auth');
const { recordAuditLog } = require('./auditLogController');
const { handleControllerError } = require('../middleware/validate');

// Dummy bcrypt hash untuk mencegah user-enumeration lewat perbedaan waktu respons (timing attack)
const DUMMY_BCRYPT_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8dY1e7y8mN5gH8tQ5K8nZ4nJ3W4e5K';

// Proteksi lockout per akun + IP: 5 gagal berturut-turut -> jeda 5 menit
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000;
const failedLoginAttempts = new Map();

const getAttemptKey = (username, ip) => `${String(username || '').trim().toLowerCase()}::${ip || 'unknown'}`;

const checkLoginLockout = (key) => {
  const rec = failedLoginAttempts.get(key);
  if (!rec) return { locked: false };
  const now = Date.now();
  if (rec.lockedUntil && rec.lockedUntil > now) {
    return { locked: true, remainingSec: Math.ceil((rec.lockedUntil - now) / 1000) };
  }
  if (rec.lockedUntil && rec.lockedUntil <= now) {
    failedLoginAttempts.delete(key);
  }
  return { locked: false };
};

const recordFailedAttempt = (key) => {
  const now = Date.now();
  if (failedLoginAttempts.size > 5000) {
    for (const [k, v] of failedLoginAttempts.entries()) {
      if ((v.lockedUntil && v.lockedUntil <= now) || (now - (v.lastAt || 0) > LOCKOUT_MS * 3)) {
        failedLoginAttempts.delete(k);
      }
    }
  }
  const prev = failedLoginAttempts.get(key) || { count: 0, lastAt: now };
  const count = prev.count + 1;
  const next = {
    count,
    lastAt: now,
    lockedUntil: count >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : null,
  };
  failedLoginAttempts.set(key, next);
  return next;
};

const clearFailedAttempts = (key) => {
  failedLoginAttempts.delete(key);
};

const PRIVILEGED_AUDIT_ROLES = ['SUPER_ADMIN', 'ADMIN', 'DIREKTUR', 'MANAGER', 'ACCOUNTING'];

const isEmployeeTerminated = (emp) => {
  if (!emp) return false;
  const st = String(emp.status || '').toUpperCase();
  const empSt = String(emp.employmentStatus || '').toUpperCase();
  if (st === 'TERMINATED' || empSt.includes('KELUAR') || empSt === 'OUT') return true;
  if (emp.terminationDate && new Date(emp.terminationDate) <= new Date()) return true;
  return false;
};

/**
 * POST /api/auth/login
 */
const login = async (req, res) => {
  try {
    const rawUsername = req.body?.username;
    const rawPassword = req.body?.password;

    if (typeof rawUsername !== 'string' || typeof rawPassword !== 'string') {
      return res.status(400).json({ success: false, message: 'Username and password are required' });
    }

    const username = rawUsername.trim();
    const password = rawPassword;

    if (!username || !password || username.length > 128 || password.length > 256) {
      return res.status(400).json({ success: false, message: 'Username and password are required' });
    }

    const attemptKey = getAttemptKey(username, req.ip);
    const lockState = checkLoginLockout(attemptKey);
    if (lockState.locked) {
      const mins = Math.max(1, Math.ceil(lockState.remainingSec / 60));
      return res.status(429).json({
        success: false,
        message: `Akun sementara dikunci karena terlalu banyak percobaan login gagal. Coba lagi dalam ${mins} menit.`
      });
    }

    const user = await prisma.user.findUnique({
      where: { username },
      include: { 
        employee: { include: { department: true } },
        permissions: true
      },
    });

    if (!user) {
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
      const state = recordFailedAttempt(attemptKey);
      recordAuditLog({
        userId: null,
        username,
        role: 'UNKNOWN',
        action: 'LOGIN_FAILED',
        entity: 'User',
        entityId: null,
        details: { reason: 'User not found', failedCount: state.count },
        ipAddress: req.ip
      }).catch(() => {});
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const isValid = await bcrypt.compare(password, user.password);
    if (!isValid) {
      const state = recordFailedAttempt(attemptKey);
      recordAuditLog({
        userId: user.id,
        username: user.username,
        role: user.role,
        action: 'LOGIN_FAILED',
        entity: 'User',
        entityId: user.id,
        details: { reason: 'Wrong password', failedCount: state.count, locked: Boolean(state.lockedUntil) },
        ipAddress: req.ip
      }).catch(() => {});
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    clearFailedAttempts(attemptKey);

    if (user.employee && isEmployeeTerminated(user.employee)) {
      return res.status(403).json({
        success: false,
        message: 'Akun karyawan ini sudah tidak aktif (keluar/nonaktif).'
      });
    }

    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user);

    // Store refresh token in DB
    await prisma.user.update({
      where: { id: user.id },
      data: { refreshToken },
    });

    if (PRIVILEGED_AUDIT_ROLES.includes(user.role)) {
      recordAuditLog({
        userId: user.id,
        username: user.username,
        role: user.role,
        action: 'LOGIN',
        entity: 'User',
        entityId: user.id,
        details: { method: 'password' },
        ipAddress: req.ip
      }).catch(() => {});
    }

    res.json({
      success: true,
      accessToken,
      refreshToken,
      mustChangePassword: user.mustChangePassword || false,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        permissions: user.role === 'SUPER_ADMIN' ? 'ALL' : user.permissions,
        employee: user.employee ? {
          id: user.employee.id,
          name: user.employee.name,
          employeeCode: user.employee.employeeCode,
          department: user.employee.department.name,
          position: user.employee.position,
          leaveQuota: user.employee.leaveQuota,
          remainingLeave: user.employee.remainingLeave,
          locationId: user.employee.locationId,
          avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.employee.name}`,
        } : null,
      },
    });
  } catch (err) {
    handleControllerError(res, err, 'authController.login');
  }
};

/**
 * POST /api/auth/refresh
 */
const refresh = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({ success: false, message: 'Refresh token required' });
    }

    // Verify refresh token
    let decoded;
    try {
      decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    } catch (err) {
      return res.status(403).json({ success: false, message: 'Invalid or expired refresh token' });
    }

    // Check if token matches stored token
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      include: { employee: true }
    });
    if (!user || user.refreshToken !== refreshToken) {
      return res.status(403).json({ success: false, message: 'Refresh token revoked' });
    }
    if (user.employee && isEmployeeTerminated(user.employee)) {
      await prisma.user.update({ where: { id: user.id }, data: { refreshToken: null } });
      return res.status(403).json({ success: false, message: 'Akun karyawan sudah tidak aktif.' });
    }

    const newAccessToken = generateAccessToken(user);
    const newRefreshToken = generateRefreshToken(user);

    await prisma.user.update({
      where: { id: user.id },
      data: { refreshToken: newRefreshToken },
    });

    res.json({ success: true, accessToken: newAccessToken, refreshToken: newRefreshToken });
  } catch (err) {
    handleControllerError(res, err, 'authController.refresh');
  }
};

/**
 * Euclidean distance for face descriptors
 */
const getDistance = (arr1, arr2) => {
  return Math.sqrt(arr1.reduce((acc, val, i) => acc + Math.pow(val - arr2[i], 2), 0));
};

/**
 * POST /api/auth/verify-face
 */
const verifyFace = async (req, res) => {
  try {
    let { descriptor } = req.body; 
    
    // If sent as string, parse it
    if (typeof descriptor === 'string') {
      try {
        descriptor = JSON.parse(descriptor);
      } catch (e) {
        return res.status(400).json({ success: false, message: 'Invalid descriptor format' });
      }
    }
    
    if (
      !descriptor ||
      !Array.isArray(descriptor) ||
      descriptor.length !== 128 ||
      !descriptor.every((v) => typeof v === 'number' && Number.isFinite(v))
    ) {
      console.error('Verify-face failed: invalid 128-d numeric descriptor');
      return res.status(400).json({ success: false, message: 'Biometric descriptor must be a valid 128-length numeric array' });
    }

    // Load settings for auto enrollment and threshold
    const settings = await prisma.settings.findMany({
      where: { key: { in: ['faceMatchThreshold', 'autoEnrollment'] } }
    });
    const settingsMap = {};
    settings.forEach(s => settingsMap[s.key] = s.value);

    const { getFaceCache } = require('../utils/faceCache');
    const faceCache = getFaceCache();

    if (faceCache.size === 0) {
      return res.status(404).json({ success: false, message: 'No registered face accounts found' });
    }

    // Match the closest face
    let bestMatch = null;
    const uiThreshold = parseInt(settingsMap['faceMatchThreshold']) || 85;
    // Map UI slider (50-100%) to Euclidean distance threshold (0.7 - 0.35)
    // Standard face-api.js threshold is ~0.4-0.6. Old formula was too strict (85% = 0.15).
    const clampedThreshold = Math.max(50, Math.min(100, uiThreshold));
    const THRESHOLD = 0.7 - ((clampedThreshold - 50) / 50) * 0.35; // 50%→0.7, 75%→0.525, 85%→0.455, 100%→0.35
    let minDistance = 1.0;

    for (const [empId, cached] of faceCache.entries()) {
      const { descriptors, employee } = cached;
      for (const storedDesc of descriptors) {
        const distance = getDistance(descriptor, storedDesc);
        if (distance < minDistance) {
          minDistance = distance;
          bestMatch = employee;
        }
      }
    }

    if (!bestMatch || minDistance > THRESHOLD) {
      if (bestMatch && minDistance <= 1.2) {
        // Log near-miss attempts
        recordAuditLog({
          userId: bestMatch.user.id,
          username: bestMatch.user.username,
          role: bestMatch.user.role,
          action: 'LOGIN_FAILED',
          entity: 'Biometric',
          entityId: bestMatch.id,
          details: { reason: 'Face distance exceeded threshold', distance: minDistance, threshold: THRESHOLD },
          ipAddress: req.ip
        }).catch(() => {});
      }
      return res.status(401).json({ success: false, message: 'Face not recognized' });
    }

    if (isEmployeeTerminated(bestMatch)) {
      return res.status(403).json({
        success: false,
        message: 'Akun karyawan ini sudah tidak aktif (keluar/nonaktif).'
      });
    }

    const accessToken = generateAccessToken(bestMatch.user);
    const refreshToken = generateRefreshToken(bestMatch.user);

    // Log successful face match
    recordAuditLog({
      userId: bestMatch.user.id,
      username: bestMatch.user.username,
      role: bestMatch.user.role,
      action: 'LOGIN',
      entity: 'Biometric',
      entityId: bestMatch.id,
      details: { distance: minDistance, threshold: THRESHOLD },
      ipAddress: req.ip
    }).catch(() => {});

    await prisma.user.update({
      where: { id: bestMatch.user.id },
      data: { refreshToken },
    });

    // Auto-Enrollment (Add new descriptor to the pool, max 5)
    if (settingsMap['autoEnrollment'] === 'true') {
      try {
        // Get existing descriptors
        let existingDesc = Array.isArray(bestMatch.faceDescriptor) 
          ? bestMatch.faceDescriptor 
          : JSON.parse(bestMatch.faceDescriptor);
        
        // Convert to array of arrays if it's the old single flat array format
        if (existingDesc.length > 0 && !Array.isArray(existingDesc[0])) {
          existingDesc = [existingDesc];
        }

        // Add the new high-quality descriptor
        existingDesc.push(descriptor);

        // Keep only the most recent 5 descriptors to avoid database bloat and drift
        if (existingDesc.length > 5) {
          existingDesc = existingDesc.slice(-5);
        }

        const updatedEmp = await prisma.employee.update({
          where: { id: bestMatch.id },
          data: { faceDescriptor: JSON.stringify(existingDesc) }
        });
        const { updateCachedFace } = require('../utils/faceCache');
        updateCachedFace(bestMatch.id, existingDesc, { ...bestMatch, faceDescriptor: updatedEmp.faceDescriptor });
      } catch (e) {
        console.error('Auto-enrollment update failed:', e.message);
      }
    }

    // Calculate confidence score: 100% = perfect match (distance 0), 0% = at threshold boundary
    const confidence = Math.max(0, Math.round((1 - minDistance / 0.7) * 100));
    const faceVerificationToken = generateFaceVerificationToken(bestMatch.id, {
      confidence,
      distance: minDistance,
      livenessVerified: !!req.body.livenessVerified,
    });

    res.json({
      success: true,
      accessToken,
      refreshToken,
      faceVerificationToken,
      match: {
        distance: parseFloat(minDistance.toFixed(4)),
        threshold: parseFloat(THRESHOLD.toFixed(4)),
        confidence,          // 0-100%: how confident the match is
      },
      user: {
        id: bestMatch.user.id,
        username: bestMatch.user.username,
        role: bestMatch.user.role,
        permissions: bestMatch.user.role === 'SUPER_ADMIN' ? 'ALL' : bestMatch.user.permissions,
        employee: {
          id: bestMatch.id,
          name: bestMatch.name,
          employeeCode: bestMatch.employeeCode,
          department: bestMatch.department.name,
          avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${bestMatch.name}`,
        },
      },
    });
  } catch (err) {
    handleControllerError(res, err, 'authController.verifyFace');
  }
};

/**
 * POST /api/auth/verify-self-face
 * Verifikasi wajah 1:1 khusus karyawan yang sudah login (untuk check-in / check-out).
 * Tidak mencari 1:N ke seluruh karyawan, tidak menimpa refreshToken, tidak membocorkan nama lain,
 * dan menerbitkan faceVerificationToken (JWT 90 detik) yang wajib dikirim ke /attendance/check-in|out.
 */
const verifySelfFace = async (req, res) => {
  try {
    let { descriptor, livenessVerified } = req.body;

    if (typeof descriptor === 'string') {
      try {
        descriptor = JSON.parse(descriptor);
      } catch (e) {
        return res.status(400).json({ success: false, message: 'Format descriptor wajah tidak valid.' });
      }
    }

    if (
      !descriptor ||
      !Array.isArray(descriptor) ||
      descriptor.length !== 128 ||
      !descriptor.every((v) => typeof v === 'number' && Number.isFinite(v))
    ) {
      return res.status(400).json({ success: false, message: 'Data biometrik wajah tidak valid (harus 128 dimensi angka).' });
    }

    let employeeId = req.user?.employeeId;
    if (!employeeId) {
      const dbUser = await prisma.user.findUnique({ where: { id: req.user.id }, select: { employeeId: true } });
      employeeId = dbUser?.employeeId;
    }

    if (!employeeId) {
      return res.status(403).json({ success: false, message: 'Akun ini tidak terhubung dengan data karyawan.' });
    }

    const settings = await prisma.settings.findMany({
      where: { key: { in: ['faceMatchThreshold', 'autoEnrollment', 'livenessDetection'] } }
    });
    const settingsMap = {};
    settings.forEach(s => { settingsMap[s.key] = s.value; });

    const { getFaceCache, updateCachedFace } = require('../utils/faceCache');
    const faceCache = getFaceCache();
    let cachedEntry = faceCache.get(employeeId);
    let employee = cachedEntry?.employee || null;
    let storedDescriptors = cachedEntry?.descriptors || null;

    if (!employee || !storedDescriptors || storedDescriptors.length === 0) {
      employee = await prisma.employee.findUnique({
        where: { id: employeeId },
        include: { department: true, shift: true, user: true }
      });
      if (!employee) {
        return res.status(404).json({ success: false, message: 'Data karyawan tidak ditemukan.' });
      }
      if (!employee.faceDescriptor) {
        return res.status(404).json({
          success: false,
          code: 'FACE_NOT_ENROLLED',
          message: 'Wajah Anda belum terdaftar di sistem. Silakan hubungi HRD untuk pendaftaran wajah.'
        });
      }
      let parsed = typeof employee.faceDescriptor === 'string'
        ? JSON.parse(employee.faceDescriptor)
        : employee.faceDescriptor;
      if (Array.isArray(parsed) && parsed.length > 0 && !Array.isArray(parsed[0])) {
        parsed = [parsed];
      }
      storedDescriptors = Array.isArray(parsed) ? parsed : [];
    }

    if (isEmployeeTerminated(employee)) {
      return res.status(403).json({
        success: false,
        message: 'Akun karyawan ini sudah tidak aktif (keluar/nonaktif).'
      });
    }

    if (storedDescriptors.length === 0) {
      return res.status(404).json({
        success: false,
        code: 'FACE_NOT_ENROLLED',
        message: 'Wajah Anda belum terdaftar di sistem. Silakan hubungi HRD untuk pendaftaran wajah.'
      });
    }

    const uiThreshold = parseInt(settingsMap['faceMatchThreshold'], 10) || 85;
    const clampedThreshold = Math.max(50, Math.min(100, uiThreshold));
    const THRESHOLD = 0.7 - ((clampedThreshold - 50) / 50) * 0.35;

    let minDistance = Infinity;
    for (const storedDesc of storedDescriptors) {
      if (Array.isArray(storedDesc) && storedDesc.length === descriptor.length) {
        const distance = getDistance(descriptor, storedDesc);
        if (distance < minDistance) minDistance = distance;
      }
    }

    if (!Number.isFinite(minDistance) || minDistance > THRESHOLD) {
      recordAuditLog({
        userId: req.user.id,
        username: req.user.username,
        role: req.user.role,
        action: 'FACE_VERIFY_FAILED',
        entity: 'Biometric',
        entityId: employee.id,
        details: {
          mode: '1:1',
          distance: Number.isFinite(minDistance) ? parseFloat(minDistance.toFixed(4)) : null,
          threshold: parseFloat(THRESHOLD.toFixed(4))
        },
        ipAddress: req.ip
      }).catch(() => {});

      return res.status(401).json({
        success: false,
        code: 'FACE_MISMATCH',
        message: 'Wajah tidak cocok dengan data akun Anda. Pastikan pencahayaan cukup dan hadap lurus ke kamera.'
      });
    }

    const confidence = Math.max(0, Math.min(100, Math.round((1 - minDistance / 0.7) * 100)));

    // Auto-enrollment hanya untuk match berkualitas tinggi (distance <= 85% threshold) agar tidak drift
    if (settingsMap['autoEnrollment'] === 'true' && minDistance <= THRESHOLD * 0.85) {
      try {
        let existingDesc = storedDescriptors.slice();
        existingDesc.push(descriptor);
        if (existingDesc.length > 5) existingDesc = existingDesc.slice(-5);
        const updatedEmp = await prisma.employee.update({
          where: { id: employee.id },
          data: { faceDescriptor: JSON.stringify(existingDesc) }
        });
        if (employee.user) {
          updateCachedFace(employee.id, existingDesc, { ...employee, faceDescriptor: updatedEmp.faceDescriptor });
        }
      } catch (e) {
        console.error('Self auto-enrollment update failed:', e.message);
      }
    }

    const faceVerificationToken = generateFaceVerificationToken(employee.id, {
      confidence,
      distance: minDistance,
      livenessVerified: !!livenessVerified,
    });

    res.json({
      success: true,
      faceVerificationToken,
      match: {
        distance: parseFloat(minDistance.toFixed(4)),
        threshold: parseFloat(THRESHOLD.toFixed(4)),
        confidence,
      },
      employee: {
        id: employee.id,
        name: employee.name,
        employeeCode: employee.employeeCode,
      },
    });
  } catch (err) {
    handleControllerError(res, err, 'authController.verifySelfFace');
  }
};

/**
 * POST /api/auth/logout
 */
const logout = async (req, res) => {
  try {
    const userRole = req.user?.role;
    if (PRIVILEGED_AUDIT_ROLES.includes(userRole)) {
      recordAuditLog({
        userId: req.user.id,
        username: req.user.username,
        role: req.user.role,
        action: 'LOGOUT',
        entity: 'User',
        entityId: req.user.id,
        details: { reason: 'user logout' },
        ipAddress: req.ip
      }).catch(() => {});
    }
    await prisma.user.update({
      where: { id: req.user.id },
      data: { refreshToken: null },
    });
    res.json({ success: true, message: 'Logged out successfully' });
  } catch (err) {
    handleControllerError(res, err, 'authController.logout');
  }
};

/**
 * GET /api/auth/me
 */
const getMe = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: { 
        employee: { include: { department: true, shift: true } },
        permissions: true
      },
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    // Konfigurasi presensi (jendela check-in, guard checkout, akurasi GPS, geofence & liveness)
    const cfgRows = await prisma.settings.findMany({
      where: {
        key: {
          in: [
            'checkinEarlyMinutes',
            'checkoutGuardMinutes',
            'gpsAccuracyTolerance',
            'maxGpsAccuracy',
            'strictGeofencing',
            'geofenceOnCheckOut',
            'livenessDetection'
          ]
        }
      }
    });
    const cfgMap = {};
    cfgRows.forEach(s => { cfgMap[s.key] = s.value; });
    const attendanceConfig = {
      checkinEarlyMinutes: parseInt(cfgMap.checkinEarlyMinutes || '120', 10),
      checkoutGuardMinutes: parseInt(cfgMap.checkoutGuardMinutes || '30', 10),
      gpsAccuracyTolerance: parseInt(cfgMap.gpsAccuracyTolerance || '50', 10),
      maxGpsAccuracy: parseInt(cfgMap.maxGpsAccuracy || '100', 10),
      strictGeofencing: cfgMap.strictGeofencing === 'true',
      geofenceOnCheckOut: cfgMap.geofenceOnCheckOut !== 'false',
      livenessDetection: cfgMap.livenessDetection !== 'false',
    };

    res.json({
      success: true,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        attendanceConfig,
        permissions: user.role === 'SUPER_ADMIN' ? 'ALL' : user.permissions,
        employee: user.employee ? {
          id: user.employee.id,
          name: user.employee.name,
          employeeCode: user.employee.employeeCode,
          email: user.employee.email,
          phone: user.employee.phone,
          position: user.employee.position,
          department: user.employee.department.name,
          shift: user.employee.shift,
          faceStatus: user.employee.faceStatus,
          leaveQuota: user.employee.leaveQuota,
          remainingLeave: user.employee.remainingLeave,
          locationId: user.employee.locationId,
          address: user.employee.address,
          religion: user.employee.religion,
          maritalStatus: user.employee.maritalStatus,
          numberOfChildren: user.employee.numberOfChildren,
          spouseName: user.employee.spouseName,
          emergencyContact: user.employee.emergencyContact,
          birthDate: user.employee.birthDate,
          joinDate: user.employee.joinDate,
          employmentStatus: user.employee.employmentStatus,
          avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.employee.name}`,
        } : null,
      },
    });

    // Lazy-load stats only if user has an employee record (separate from main query)
    if (res.locals && user.employee) {
      // This data will be fetched by a dedicated /api/auth/me/stats endpoint or lazy-loaded by frontend
    }
  } catch (err) {
    handleControllerError(res, err, 'authController.getMe');
  }
};

/**
 * POST /api/auth/change-password
 * Force password change on first login
 */
const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Current and new passwords are required' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters' });
    }

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const isValid = await bcrypt.compare(currentPassword, user.password);
    if (!isValid) {
      return res.status(401).json({ success: false, message: 'Current password is incorrect' });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({ success: false, message: 'New password must be different from current password' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const newAccessToken = generateAccessToken(user);
    const newRefreshToken = generateRefreshToken(user);
    await prisma.user.update({
      where: { id: user.id },
      data: { password: hashedPassword, mustChangePassword: false, refreshToken: newRefreshToken },
    });

    recordAuditLog({
      userId: user.id,
      username: user.username,
      role: user.role,
      action: 'PASSWORD_CHANGE',
      entity: 'User',
      entityId: user.id,
      details: { reason: 'password updated & refresh token rotated' },
      ipAddress: req.ip
    }).catch(() => {});

    res.json({
      success: true,
      message: 'Password changed successfully',
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    });
  } catch (err) {
    handleControllerError(res, err, 'authController.changePassword');
  }
};

/**
 * GET /api/auth/me/stats
 * Separate endpoint for employee stats to avoid N+1 on /me
 */
const getMeStats = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { employeeId: true }
    });

    if (!user || !user.employeeId) {
      return res.status(404).json({ success: false, message: 'No employee record' });
    }

    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

    const [lateCount, lateSum, recentActivity] = await Promise.all([
      prisma.attendance.count({
        where: { employeeId: user.employeeId, status: 'LATE', date: { gte: monthStart } }
      }),
      prisma.attendance.aggregate({
        _sum: { lateMinutes: true },
        where: { employeeId: user.employeeId, status: 'LATE', date: { gte: monthStart } }
      }),
      prisma.attendance.findMany({
        where: { employeeId: user.employeeId },
        orderBy: { date: 'desc' },
        take: 5
      })
    ]);

    res.json({
      success: true,
      stats: {
        lateFrequency: lateCount,
        totalLateMinutes: lateSum._sum.lateMinutes || 0,
        recentActivity
      }
    });
  } catch (err) {
    handleControllerError(res, err, 'authController.getMeStats');
  }
};

module.exports = { login, refresh, verifyFace, verifySelfFace, logout, getMe, getMeStats, changePassword };
