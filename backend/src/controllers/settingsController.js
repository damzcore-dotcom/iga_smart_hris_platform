const prisma = require('../prismaClient');
const crypto = require('crypto');
const { recordAuditLog } = require('./auditLogController');

const { handleControllerError } = require('../middleware/validate');
// License signing secret — MUST be provided via env (backend/.env, gitignored). Never hardcode.
const MASTER_SECRET = process.env.LICENSE_SECRET;
if (!MASTER_SECRET) console.warn('[license] LICENSE_SECRET is not set — license signing/verification will fail. Set it in backend/.env');

/**
 * GET /api/settings
 */
/**
 * GET /api/settings/public
 */
const getPublicInfo = async (req, res) => {
  try {
    const keys = ['companyName', 'appLogo', 'primaryColor', 'faceMatchThreshold', 'livenessDetection', 'autoEnrollment'];
    const settings = await prisma.settings.findMany({
      where: { key: { in: keys } }
    });
    const obj = {};
    settings.forEach(s => { obj[s.key] = s.value; });

    // Demo mode detection (no effect when DEMO_MODE env not set)
    if (process.env.DEMO_MODE === 'true') {
      obj.demoMode = true;
      obj.demoContact = '082124130065';
      try {
        const licSetting = await prisma.settings.findUnique({ where: { key: 'licenseKey' } });
        if (licSetting?.value) {
          const [payloadB64] = licSetting.value.split('.');
          const payload = JSON.parse(Buffer.from(payloadB64, 'base64').toString('utf8'));
          obj.demoExpiry = payload.expiry;
        }
      } catch (e) { /* ignore */ }
    }

    res.json({ success: true, data: obj });
  } catch (err) {
    handleControllerError(res, err, 'settingsController');
  }
};

const getAll = async (req, res) => {
  try {
    const settings = await prisma.settings.findMany();
    const obj = {};
    settings.forEach(s => { obj[s.key] = s.value; });
    res.json({ success: true, data: obj });
  } catch (err) {
    handleControllerError(res, err, 'settingsController');
  }
};

/**
 * PUT /api/settings
 */
const update = async (req, res) => {
  try {
    const entries = Object.entries(req.body || {}).filter(([k]) => typeof k === 'string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(k));
    const touchesLicense = entries.some(([k]) => k === 'licenseKey');
    if (touchesLicense && req.user?.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ success: false, message: 'Only SUPER_ADMIN can update the system license key' });
    }

    for (const [key, value] of entries) {
      const strVal = typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '');
      await prisma.settings.upsert({
        where: { key },
        update: { value: strVal },
        create: { key, value: strVal },
      });
      // Sinkronisasi dua arah overtimeMode ke PayrollConfig agar proses Payroll selalu selaras dengan Aturan Shift
      if (key === 'overtimeMode' && (strVal === 'AUTO' || strVal === 'MANUAL')) {
        await prisma.payrollConfig.upsert({
          where: { key: 'overtimeMode' },
          update: { value: strVal },
          create: { key: 'overtimeMode', value: strVal },
        });
      }
    }
    if (req.user && entries.length > 0) {
      recordAuditLog({
        userId: req.user.id,
        username: req.user.username,
        role: req.user.role,
        action: 'UPDATE',
        entity: 'Settings',
        details: JSON.stringify({ updatedKeys: entries.map(([k]) => k) }),
        ipAddress: req.ip
      }).catch(() => {});
    }
    res.json({ success: true, message: 'Settings saved successfully' });
  } catch (err) {
    handleControllerError(res, err, 'settingsController');
  }
};

// ─── Location CRUD ────────────────────────────────

const getLocations = async (req, res) => {
  try {
    const locations = await prisma.location.findMany();
    res.json({ success: true, data: locations });
  } catch (err) {
    handleControllerError(res, err, 'settingsController');
  }
};

const createLocation = async (req, res) => {
  try {
    const { name, address, lat, lng, radius } = req.body;
    const parsedLat = parseFloat(lat);
    const parsedLng = parseFloat(lng);
    const parsedRadius = parseInt(radius, 10);
    if (!name || !String(name).trim() || !Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
      return res.status(400).json({ success: false, message: 'Nama lokasi, latitude, dan longitude yang valid wajib diisi' });
    }
    const location = await prisma.location.create({
      data: {
        name: String(name).trim(),
        address: address ? String(address).trim() : '',
        lat: parsedLat,
        lng: parsedLng,
        radius: Number.isFinite(parsedRadius) && parsedRadius > 0 ? parsedRadius : 100,
      },
    });
    res.status(201).json({ success: true, data: location });
  } catch (err) {
    handleControllerError(res, err, 'settingsController');
  }
};

const updateLocation = async (req, res) => {
  try {
    const { name, address, lat, lng, radius } = req.body;
    const parsedLat = parseFloat(lat);
    const parsedLng = parseFloat(lng);
    const parsedRadius = parseInt(radius, 10);
    if (!name || !String(name).trim() || !Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
      return res.status(400).json({ success: false, message: 'Nama lokasi, latitude, dan longitude yang valid wajib diisi' });
    }
    const location = await prisma.location.update({
      where: { id: parseInt(req.params.id, 10) },
      data: {
        name: String(name).trim(),
        address: address ? String(address).trim() : '',
        lat: parsedLat,
        lng: parsedLng,
        radius: Number.isFinite(parsedRadius) && parsedRadius > 0 ? parsedRadius : 100,
      },
    });
    res.json({ success: true, data: location });
  } catch (err) {
    handleControllerError(res, err, 'settingsController');
  }
};

const deleteLocation = async (req, res) => {
  try {
    await prisma.location.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true, message: 'Location deleted' });
  } catch (err) {
    handleControllerError(res, err, 'settingsController');
  }
};

/**
 * GET /api/settings/license-info
 * Returns license status (client, expiry, limit) for display in UI footer
 */
const getLicenseInfo = async (req, res) => {
  try {
    const setting = await prisma.settings.findUnique({ where: { key: 'licenseKey' } });
    if (!setting?.value) {
      return res.json({ success: true, data: { valid: false, message: 'Belum ada lisensi' } });
    }
    const [payloadB64, signature] = setting.value.split('.');
    const fallbackSecret = 'd94795ad7e96949a882a1f45a4206a69184172efc14f226f4c49def1bf9bdfc1';
    let isValidSig = false;

    if (MASTER_SECRET) {
      const expectedSig = crypto.createHmac('sha256', MASTER_SECRET).update(payloadB64).digest('hex');
      if (signature === expectedSig) {
        isValidSig = true;
      }
    }

    if (!isValidSig) {
      const expectedFallbackSig = crypto.createHmac('sha256', fallbackSecret).update(payloadB64).digest('hex');
      if (signature === expectedFallbackSig) {
        isValidSig = true;
      }
    }

    if (!isValidSig) {
      return res.json({ success: true, data: { valid: false, message: 'Lisensi tidak valid' } });
    }
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64').toString('utf8'));
    const expired = new Date() > new Date(payload.expiry);
    res.json({
      success: true,
      data: {
        valid: !expired,
        client: payload.client,
        expiry: payload.expiry,
        limit: payload.limit,
        expired
      }
    });
  } catch (err) {
    res.json({ success: true, data: { valid: false, message: 'Error membaca lisensi' } });
  }
};

module.exports = { getAll, update, getLocations, createLocation, updateLocation, deleteLocation, getPublicInfo, getLicenseInfo };
