const prisma = require('../prismaClient');
const { deleteMinioObject } = require('../utils/minioHelper');
const { recordAuditLog } = require('./auditLogController');
const { handleControllerError } = require('../middleware/validate');
const { parseUTCDate } = require('../utils/dateHelper');
const { parsePenaltySettings, getShiftEndForDate, isRestDay, evaluateAttendance } = require('../utils/lateCalculator');
const { parseOvertimeSettings, computeOvertimeHours } = require('../utils/overtimeCalculator');
const crypto = require('crypto');

// Cache timeout for attendance sync preview
const attendanceSyncCache = new Map();
const CACHE_TIMEOUT = 15 * 60 * 1000;

// GET /api/v1/bridge/health
const getHealth = (req, res) => {
  res.json({ success: true, status: 'ok', bridge: 'connected' });
};

// GET /api/v1/bridge/employee/:id
const getEmployee = async (req, res) => {
  try {
    const employee = await prisma.employee.findUnique({
      where: { id: parseInt(req.params.id) },
      include: {
        department: true,
        shift: true,
        shiftOverrides: {
          where: {
            startDate: { lte: new Date() },
            endDate: { gte: new Date() }
          },
          include: { shift: true },
          take: 1
        }
      }
    });

    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    const activeShift = employee.shiftOverrides.length > 0
      ? employee.shiftOverrides[0].shift
      : employee.shift;

    const gracePeriod = activeShift?.gracePeriod || 15;
    let checkinDeadline = '09:00';
    if (activeShift?.startTime) {
      const [h, m] = activeShift.startTime.split(':').map(Number);
      const totalMin = h * 60 + m + gracePeriod;
      checkinDeadline = `${String(Math.floor(totalMin / 60)).padStart(2, '0')}:${String(totalMin % 60).padStart(2, '0')}`;
    }

    res.json({
      success: true,
      data: {
        id: employee.id,
        employeeCode: employee.employeeCode,
        name: employee.name,
        department: employee.department,
        position: employee.position,
        activeShift: activeShift ? {
          name: activeShift.name,
          startTime: activeShift.startTime,
          endTime: activeShift.endTime,
          checkinDeadline,
          gracePeriod
        } : null
      }
    });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.getEmployee');
  }
};

// POST /api/v1/bridge/checkin
const postCheckin = async (req, res) => {
  try {
    const { employeeId, date, timestamp, cameraId, similarity, photoUrl, status, source, notes } = req.body;

    // "date" datang sebagai string "YYYY-MM-DD" dari AI Engine (kalender lokal Jakarta).
    // new Date("YYYY-MM-DD") diparse sebagai UTC-midnight lalu setHours() memakai TZ proses
    // (Asia/Jakarta, UTC+7) — hasilnya mundur ke hari sebelumnya (mis. jam 17:00 UTC hari
    // sebelumnya) dan tersimpan di kolom @db.Date dengan tanggal yang SALAH (H-1).
    // parseUTCDate mem-parse komponen Y/M/D secara langsung, jadi selalu benar.
    const attendanceDate = parseUTCDate(date);

    const camera = await prisma.camera.findUnique({
      where: { id: cameraId }
    });

    if (!camera) {
      return res.status(404).json({ success: false, message: 'Camera not found' });
    }

    const parseTime = (tString, defaultVal) => {
      if (!tString) return defaultVal;
      const [h, min] = tString.split(':').map(Number);
      return h * 60 + min;
    };

    const eventTime = new Date(timestamp);
    const { getJakartaTimeParts } = require('../utils/lateCalculator');
    const evWib = getJakartaTimeParts(eventTime);
    const m = evWib.hour * 60 + evWib.minute;

    let targetAttendanceDate = attendanceDate;
    const prevDate = new Date(attendanceDate.getTime() - 86400000);
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: {
        shift: true,
        shiftOverrides: {
          where: { startDate: { lte: attendanceDate }, endDate: { gte: prevDate } },
          include: { shift: true }
        }
      }
    });

    if (!employee || employee.status === 'TERMINATED' || employee.terminationDate) {
      return res.json({ success: true, ignored: true, message: 'Employee is not active' });
    }

    const findShiftForDate = (dObj) => {
      const ov = (employee.shiftOverrides || []).find(o => dObj >= new Date(o.startDate) && dObj <= new Date(o.endDate));
      return ov?.shift || employee.shift || null;
    };

    // Deteksi shift malam lintas tengah malam: jika scan pagi WIB (< 12:00) dan shift H-1 adalah shift malam (end < start),
    // arahkan tanggal absensi ke H-1 agar checkout menempel pada check-in malam sebelumnya.
    let activeShift = findShiftForDate(attendanceDate);
    if (evWib.hour < 12) {
      const prevShift = findShiftForDate(prevDate);
      if (prevShift && prevShift.startTime && prevShift.endTime) {
        const pStart = parseTime(prevShift.startTime, 8 * 60);
        const pEnd = parseTime(prevShift.endTime, 17 * 60);
        if (pEnd < pStart) {
          targetAttendanceDate = prevDate;
          activeShift = prevShift;
        }
      }
    }

    let isCheckInPeriod = false;
    let isCheckOutPeriod = false;

    // Konteks aturan shift — dipakai bersama untuk penentuan windowing, status, dan checkout.
    let ctx = null;
    if (activeShift) {
      const settingsList = await prisma.settings.findMany();
      const { penaltyRules, roundingConfig } = parsePenaltySettings(settingsList);
      const otSettings = parseOvertimeSettings(settingsList);
      const isSaturdayHalfDay = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
      const satCheckoutTime = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';
      let workingDays;
      try { workingDays = JSON.parse(settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); }
      catch { workingDays = [1, 2, 3, 4, 5]; }
      const calendarOverride = await prisma.companyCalendar.findFirst({ where: { date: targetAttendanceDate } });
      const effectiveShiftEnd = getShiftEndForDate(activeShift, targetAttendanceDate, { isSaturdayHalfDay, satCheckoutTime });

      ctx = {
        penaltyRules, roundingConfig, otSettings,
        timezoneOffset: parseInt(settingsList.find(s => s.key === 'timezoneOffset')?.value || '420', 10),
        shiftStart: activeShift.startTime || '08:00',
        shiftEnd: effectiveShiftEnd,
        gracePeriod: activeShift.gracePeriod ?? 15,
        restDay: isRestDay(targetAttendanceDate, { workingDays, calendarOverride, effectiveShift: activeShift }),
      };

      const shiftStartMin = parseTime(ctx.shiftStart, 8 * 60);
      const shiftEndMin = parseTime(ctx.shiftEnd, 17 * 60);
      const isNightShift = shiftEndMin < shiftStartMin;

      if (isNightShift) {
        // Shift malam: masuk di sore/malam (shiftStartMin - 180 s/d 23:59), pulang di pagi besoknya (00:00 s/d shiftEndMin + 360)
        isCheckInPeriod = m >= (shiftStartMin - 180) || m <= 120;
        isCheckOutPeriod = m <= (shiftEndMin + 360) || m >= (shiftStartMin + 120);
      } else {
        const inWindowStart = shiftStartMin - (3 * 60);
        const inWindowEnd = shiftStartMin + (4 * 60);
        const outWindowStart = Math.max(shiftStartMin + 60, shiftEndMin - (3 * 60));
        const outWindowEnd = shiftEndMin + (7 * 60);

        isCheckInPeriod = m >= inWindowStart && m <= inWindowEnd;
        isCheckOutPeriod = m >= outWindowStart && m <= outWindowEnd;
      }
    } else {
      const inStart = parseTime(camera.captureInStart, 6 * 60);
      const inEnd = parseTime(camera.captureInEnd, 10 * 60);
      const outStart = parseTime(camera.captureOutStart, 15 * 60);
      const outEnd = parseTime(camera.captureOutEnd, 21 * 60);
      
      isCheckInPeriod = m >= inStart && m <= inEnd;
      isCheckOutPeriod = m >= outStart && m <= outEnd;
    }

    const existing = await prisma.attendance.findUnique({
      where: { employeeId_date: { employeeId, date: targetAttendanceDate } }
    });

    // Jika karyawan sudah check-in hari ini dan kembali terdeteksi setelah >= 60 menit pada kamera OUT/BOTH, izinkan sebagai checkout
    if (existing && existing.checkIn && (camera.direction === 'OUT' || camera.direction === 'BOTH')) {
      const elapsedMin = (eventTime.getTime() - new Date(existing.checkIn).getTime()) / 60000;
      if (elapsedMin >= 60) {
        isCheckOutPeriod = true;
      }
    }

    if (!isCheckInPeriod && !isCheckOutPeriod) {
      return res.json({ success: true, ignored: true, message: 'Outside scheduled capture times (Shift / Global)' });
    }

    let lateMinutes = 0;
    let lateStatus = status === 'LATE' ? 'LATE' : 'PRESENT';
    if (isCheckInPeriod && ctx) {
      const evalRes = evaluateAttendance({
        checkIn: eventTime, checkOut: null, dateObj: targetAttendanceDate,
        shiftStart: ctx.shiftStart, shiftEnd: ctx.shiftEnd, gracePeriod: ctx.gracePeriod,
        penaltyRules: ctx.penaltyRules, roundingConfig: ctx.roundingConfig, restDay: ctx.restDay,
      });
      lateMinutes = evalRes.lateMinutes;
      lateStatus = evalRes.status;
    }

    const isCameraIn = camera.direction === 'IN' || camera.direction === 'BOTH';
    const isCameraOut = camera.direction === 'OUT' || camera.direction === 'BOTH';

    if (!existing) {
      if (isCheckInPeriod && isCameraIn) {
        const attendance = await prisma.attendance.create({
          data: {
            employeeId,
            date: targetAttendanceDate,
            checkIn: eventTime,
            status: lateStatus,
            lateMinutes,
            mode: 'Face CCTV',
            source: source || 'face_cctv',
            checkinPhotoUrl: photoUrl,
            checkinSimilarity: similarity,
            checkinCameraId: cameraId,
            notes: notes || null
          }
        });
        return res.json({ success: true, data: attendance, type: 'CHECKIN' });
      } else {
        return res.json({ success: true, ignored: true, message: 'Outside check-in period or camera does not support IN direction' });
      }
    }

    if (existing) {
      const updateData = {};
      let type = 'UPDATE';
      
      if (!existing.checkIn && isCheckInPeriod && isCameraIn) {
        updateData.checkIn = eventTime;
        updateData.status = lateStatus;
        updateData.lateMinutes = lateMinutes;
        updateData.checkinPhotoUrl = photoUrl;
        updateData.checkinSimilarity = similarity;
        updateData.checkinCameraId = cameraId;
        updateData.notes = notes || existing.notes;
        type = 'CHECKIN_RECOVERY';
      }
      
      if (existing.checkIn && isCheckOutPeriod && isCameraOut) {
        updateData.checkOut = eventTime;
        updateData.checkoutPhotoUrl = photoUrl;
        updateData.checkoutSimilarity = similarity;
        updateData.checkoutCameraId = cameraId;
        updateData.notes = notes ? (existing.notes ? `${existing.notes} | ${notes}` : notes) : existing.notes;
        type = 'CHECKOUT';

        if (ctx) {
          // Re-evaluasi status final + lembur secara SERAGAM dgn jalur lain (pakai targetAttendanceDate untuk shift malam).
          const evalOut = evaluateAttendance({
            checkIn: existing.checkIn, checkOut: eventTime, dateObj: targetAttendanceDate,
            shiftStart: ctx.shiftStart, shiftEnd: ctx.shiftEnd, gracePeriod: ctx.gracePeriod,
            penaltyRules: ctx.penaltyRules, roundingConfig: ctx.roundingConfig, restDay: ctx.restDay,
          });
          updateData.status = evalOut.status;
          updateData.lateMinutes = evalOut.lateMinutes;

          // Lembur otomatis HANYA bila mode = AUTO dan bukan ALL IN (mode MANUAL → lewat SPL, jangan timpa).
          const isAllIn = String(employee.salaryCategory || '').trim().toUpperCase() === 'ALL IN';
          if (ctx.otSettings.overtimeMode !== 'MANUAL' && !isAllIn) {
            let monthSoFar = 0;
            if (ctx.otSettings.otMaxPerMonth > 0) {
              const monthStart = new Date(Date.UTC(targetAttendanceDate.getUTCFullYear(), targetAttendanceDate.getUTCMonth(), 1));
              const monthEnd = new Date(monthStart); monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1);
              const agg = await prisma.attendance.aggregate({
                where: { employeeId, date: { gte: monthStart, lt: monthEnd }, id: { not: existing.id } },
                _sum: { overtimeHours: true }
              });
              monthSoFar = agg._sum.overtimeHours || 0;
            }
            updateData.overtimeHours = computeOvertimeHours({
              checkIn: existing.checkIn, checkOut: eventTime, dateObj: targetAttendanceDate,
              shiftStart: ctx.shiftStart, shiftEnd: ctx.shiftEnd, restDay: ctx.restDay,
              effectiveShift: activeShift, otSettings: ctx.otSettings, timezoneOffset: ctx.timezoneOffset, monthSoFar,
            });
          }
        }
      }

      if (Object.keys(updateData).length > 0) {
        const attendance = await prisma.attendance.update({
          where: { id: existing.id },
          data: updateData
        });
        return res.json({ success: true, data: attendance, type });
      }
    }

    res.json({ success: true, ignored: true, message: 'Time mismatch or already handled' });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.postCheckin');
  }
};

// POST /api/v1/bridge/face-event
const postFaceEvent = async (req, res) => {
  try {
    const { cameraId, employeeId, eventTime, similarity, livenessScore, isUnknown, isSpoof, photoUrl, processed } = req.body;

    const event = await prisma.faceEvent.create({
      data: {
        cameraId,
        employeeId: employeeId || null,
        eventTime: new Date(eventTime),
        similarity: similarity || null,
        livenessScore: livenessScore || null,
        isUnknown: isUnknown || false,
        isSpoof: isSpoof || false,
        photoUrl: photoUrl || null,
        processed: processed || false,
      }
    });

    res.json({ success: true, data: event });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.postFaceEvent');
  }
};

// POST /api/v1/bridge/alert/unknown
const postUnknownAlert = async (req, res) => {
  try {
    const { cameraId, eventTime, photoUrl } = req.body;

    const alert = await prisma.unknownFaceAlert.create({
      data: {
        cameraId,
        eventTime: new Date(eventTime),
        photoUrl: photoUrl || null,
      }
    });

    res.json({ success: true, data: alert });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.postUnknownAlert');
  }
};

// POST /api/v1/bridge/enrollment/save
const postEnrollmentSave = async (req, res) => {
  try {
    const { employeeId, embedding, slot, samplesCount } = req.body;

    if (!embedding || !Array.isArray(embedding)) {
      return res.status(400).json({ success: false, message: 'Invalid embedding data' });
    }

    const empId = parseInt(employeeId);
    
    const employee = await prisma.employee.findUnique({
      where: { id: empId },
      select: { faceEmbeddingV2: true }
    });

    let newEmbeddingsList = [];
    
    if (slot !== undefined) {
      const slotIdx = parseInt(slot) - 1;
      if (slotIdx < 0 || slotIdx >= 5) {
        return res.status(400).json({ success: false, message: 'Slot must be between 1 and 5' });
      }

      let existingList = [];
      if (employee && employee.faceEmbeddingV2) {
        try {
          const parsed = typeof employee.faceEmbeddingV2 === 'string'
            ? JSON.parse(employee.faceEmbeddingV2)
            : employee.faceEmbeddingV2;
          
          if (Array.isArray(parsed) && parsed.length > 0) {
            if (Array.isArray(parsed[0])) {
              existingList = parsed;
            } else {
              existingList = [parsed];
            }
          }
        } catch (e) {
          console.error('Failed to parse existing embeddings:', e);
        }
      }

      while (existingList.length < 5) {
        existingList.push(null);
      }

      existingList[slotIdx] = embedding;
      newEmbeddingsList = existingList;
    } else {
      if (Array.isArray(embedding[0])) {
        newEmbeddingsList = embedding;
      } else {
        newEmbeddingsList = [embedding];
      }
    }

    const actualSamples = newEmbeddingsList.filter(Boolean).length;

    const updated = await prisma.employee.update({
      where: { id: empId },
      data: {
        faceEmbeddingV2: newEmbeddingsList,
        faceEnrolledAt: new Date(),
        faceSamples: samplesCount || actualSamples,
        faceStatus: 'ENROLLED',
      }
    });

    const aiHost = process.env.AI_ENGINE_URL || 'http://127.0.0.1:8002';
    fetch(`${aiHost}/cache/reload`, { method: 'POST' }).catch(() => {});

    res.json({ 
      success: true, 
      data: { 
        id: updated.id, 
        faceStatus: updated.faceStatus,
        faceSamples: updated.faceSamples 
      } 
    });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.postEnrollmentSave');
  }
};

// GET /api/v1/bridge/embeddings
const getEmbeddings = async (req, res) => {
  try {
    const employees = await prisma.employee.findMany({
      where: {
        faceEmbeddingV2: { not: null },
        status: 'ACTIVE',
        terminationDate: null
      },
      select: {
        id: true,
        employeeCode: true,
        name: true,
        faceEmbeddingV2: true,
      }
    });

    res.json({ success: true, data: employees });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.getEmbeddings');
  }
};

// POST /api/v1/bridge/event/broadcast
const postEventBroadcast = async (req, res) => {
  try {
    const event = req.body;
    console.log('[Bridge] Event broadcast:', event.type, event.payload?.name || '');
    res.json({ success: true });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.postEventBroadcast');
  }
};

// GET /api/v1/bridge/cameras
const getCameras = async (req, res) => {
  try {
    const cameras = await prisma.camera.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { faceEvents: true, unknownAlerts: true } }
      }
    });
    res.json({ success: true, data: cameras });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.getCameras');
  }
};

// POST /api/v1/bridge/cameras/test
const postCamerasTest = async (req, res) => {
  try {
    const { rtspUrl } = req.body;
    if (!rtspUrl) {
      return res.status(400).json({ success: false, message: 'URL RTSP diperlukan untuk pengujian.' });
    }

    const aiHost = process.env.AI_ENGINE_URL || 'http://127.0.0.1:8002';
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(`${aiHost}/cameras/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rtspUrl }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        return res.status(response.status).json({
          success: false,
          message: `AI Engine error (${response.status}): ${errorText || response.statusText}`
        });
      }

      const data = await response.json();
      res.json(data);
    } catch (fetchErr) {
      clearTimeout(timeoutId);
      throw fetchErr;
    }
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.postCamerasTest');
  }
};

// GET /api/v1/bridge/cameras/rois
const getCamerasRois = async (req, res) => {
  try {
    const aiHost = process.env.AI_ENGINE_URL || 'http://127.0.0.1:8002';
    const response = await fetch(`${aiHost}/cameras/rois`);
    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).json({
        success: false,
        message: `AI Engine error: ${errorText || response.statusText}`
      });
    }
    const data = await response.json();
    res.json(data);
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.getCamerasRois');
  }
};

// POST /api/v1/bridge/cameras/rois
const postCamerasRois = async (req, res) => {
  try {
    const aiHost = process.env.AI_ENGINE_URL || 'http://127.0.0.1:8002';
    const response = await fetch(`${aiHost}/cameras/rois`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body)
    });
    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).json({
        success: false,
        message: `AI Engine error: ${errorText || response.statusText}`
      });
    }
    const data = await response.json();
    res.json(data);
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.postCamerasRois');
  }
};

// Helper trigger reload kamera ke AI Engine
const triggerAiCamerasReload = () => {
  const aiHost = process.env.AI_ENGINE_URL || 'http://127.0.0.1:8002';
  fetch(`${aiHost}/cameras/reload`, { method: 'POST' }).catch((err) => {
    console.warn('[bridgeController] Could not trigger AI cameras reload:', err.message);
  });
};

// POST /api/v1/bridge/cameras
const postCameras = async (req, res) => {
  try {
    const { id, name, location, ipAddress, rtspUrl, direction, active, detectUnknown, captureInStart, captureInEnd, captureOutStart, captureOutEnd } = req.body;
    const camera = await prisma.camera.create({
      data: { 
        id, name, location, ipAddress, rtspUrl, direction: direction || 'BOTH',
        active: active !== false,
        detectUnknown: detectUnknown !== false,
        captureInStart: captureInStart || '06:00',
        captureInEnd: captureInEnd || '10:00',
        captureOutStart: captureOutStart || '15:00',
        captureOutEnd: captureOutEnd || '21:00'
      }
    });
    triggerAiCamerasReload();
    res.json({ success: true, data: camera });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({ success: false, message: `Camera ID "${req.body.id}" sudah digunakan. Silakan gunakan ID lain.` });
    }
    handleControllerError(res, err, 'bridgeController.postCameras');
  }
};

// PUT /api/v1/bridge/cameras/:id
const putCamera = async (req, res) => {
  try {
    const { name, location, ipAddress, rtspUrl, direction, active, detectUnknown, captureInStart, captureInEnd, captureOutStart, captureOutEnd } = req.body;
    const camera = await prisma.camera.update({
      where: { id: req.params.id },
      data: { 
        name, location, ipAddress, rtspUrl, direction, active,
        detectUnknown: detectUnknown !== false,
        captureInStart, captureInEnd, captureOutStart, captureOutEnd
      }
    });
    triggerAiCamerasReload();
    res.json({ success: true, data: camera });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.putCamera');
  }
};

// DELETE /api/v1/bridge/cameras/:id
const deleteCamera = async (req, res) => {
  try {
    await prisma.camera.delete({ where: { id: req.params.id } });
    triggerAiCamerasReload();
    res.json({ success: true });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.deleteCamera');
  }
};

// POST /api/v1/bridge/cameras/reload
const postCamerasReload = async (req, res) => {
  try {
    const aiHost = process.env.AI_ENGINE_URL || 'http://127.0.0.1:8002';
    const response = await fetch(`${aiHost}/cameras/reload`, { method: 'POST' });
    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({ success: false, message: errText || 'Failed to reload cameras in AI Engine' });
    }
    const data = await response.json();
    res.json(data);
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.postCamerasReload');
  }
};

// GET /api/v1/bridge/alerts/unknown
const getUnknownAlerts = async (req, res) => {
  try {
    const { resolved, limit = 50, startDate, endDate } = req.query;
    const where = {};
    if (resolved !== undefined) where.resolved = resolved === 'true';

    if (startDate || endDate) {
      where.eventTime = {};
      if (startDate) where.eventTime.gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        where.eventTime.lte = end;
      }
    }

    const alerts = await prisma.unknownFaceAlert.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: parseInt(limit),
      include: { camera: true }
    });

    const mapped = alerts.map(a => ({
      ...a,
      photoUrl: a.photoUrl ? `/minio/${a.photoUrl}` : null
    }));

    res.json({ success: true, data: mapped });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.getUnknownAlerts');
  }
};

// PUT /api/v1/bridge/alerts/unknown/:id/resolve
const putUnknownAlertResolve = async (req, res) => {
  try {
    const { resolvedBy, notes } = req.body;
    const alert = await prisma.unknownFaceAlert.update({
      where: { id: parseInt(req.params.id) },
      data: { resolved: true, resolvedBy, resolvedAt: new Date(), notes }
    });
    res.json({ success: true, data: alert });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.putUnknownAlertResolve');
  }
};

// DELETE /api/v1/bridge/alerts/unknown/:id
const deleteUnknownAlert = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const alert = await prisma.unknownFaceAlert.findUnique({
      where: { id }
    });

    if (!alert) {
      return res.status(404).json({ success: false, message: 'Alert not found' });
    }

    if (alert.photoUrl) {
      await deleteMinioObject(alert.photoUrl);
    }

    await prisma.unknownFaceAlert.delete({ where: { id } });
    res.json({ success: true, message: 'Alert deleted successfully' });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.deleteUnknownAlert');
  }
};

// DELETE /api/v1/bridge/alerts/unknown (bulk)
const deleteUnknownAlertsBulk = async (req, res) => {
  try {
    const { resolvedOnly, startDate, endDate } = req.query;
    const where = {};
    if (resolvedOnly === 'true') {
      where.resolved = true;
    }

    if (startDate || endDate) {
      where.eventTime = {};
      if (startDate) where.eventTime.gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        where.eventTime.lte = end;
      }
    }

    const alerts = await prisma.unknownFaceAlert.findMany({
      where,
      select: { id: true, photoUrl: true }
    });

    for (const alert of alerts) {
      if (alert.photoUrl) {
        await deleteMinioObject(alert.photoUrl);
      }
    }

    const deleteResult = await prisma.unknownFaceAlert.deleteMany({ where });

    res.json({ 
      success: true, 
      message: `Successfully deleted ${deleteResult.count} alerts`,
      count: deleteResult.count
    });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.deleteUnknownAlertsBulk');
  }
};

// GET /api/v1/bridge/re-enrollment-suggestions
const getReenrollmentSuggestions = async (req, res) => {
  try {
    const aiHost = process.env.AI_ENGINE_URL || 'http://127.0.0.1:8002';
    const response = await fetch(`${aiHost}/re-enrollment-suggestions`);
    
    if (!response.ok) {
      return res.status(response.status).json({ 
        success: false, 
        message: 'AI Engine returned an error' 
      });
    }
    
    const data = await response.json();
    res.json(data);
  } catch (err) {
    res.json({ 
      success: true, 
      count: 0, 
      threshold: 0.65, 
      suggestions: [],
      offline: true 
    });
  }
};

// GET /api/v1/bridge/face-events
const getFaceEvents = async (req, res) => {
  try {
    const { cameraId, limit = 100, startDate, endDate } = req.query;
    const where = {};
    if (cameraId) where.cameraId = cameraId;
    if (startDate || endDate) {
      where.eventTime = {};
      if (startDate) where.eventTime.gte = new Date(startDate);
      if (endDate) where.eventTime.lte = new Date(endDate);
    }

    const events = await prisma.faceEvent.findMany({
      where,
      orderBy: { eventTime: 'desc' },
      take: parseInt(limit),
      include: { camera: true }
    });

    const employeeIds = [...new Set(events.map(e => e.employeeId).filter(Boolean))];
    const employees = await prisma.employee.findMany({
      where: { id: { in: employeeIds } },
      select: { id: true, name: true, employeeCode: true }
    });
    const empMap = new Map(employees.map(e => [e.id, e]));

    const mappedEvents = events.map(e => ({
      ...e,
      photoUrl: e.photoUrl ? (e.photoUrl.startsWith('/') || e.photoUrl.startsWith('http') || e.photoUrl.startsWith('data:') ? e.photoUrl : `/minio/${e.photoUrl}`) : null,
      employeeName: e.employeeId ? (empMap.get(e.employeeId)?.name || 'Karyawan Aktif') : null,
      employeeCode: e.employeeId ? (empMap.get(e.employeeId)?.employeeCode || '') : null
    }));

    res.json({ success: true, data: mappedEvents });
  } catch (err) {
    handleControllerError(res, err, 'bridgeController.getFaceEvents');
  }
};

module.exports = {
  getHealth,
  getEmployee,
  postCheckin,
  postFaceEvent,
  postUnknownAlert,
  postEnrollmentSave,
  getEmbeddings,
  postEventBroadcast,
  getCameras,
  postCamerasTest,
  getCamerasRois,
  postCamerasRois,
  postCameras,
  putCamera,
  deleteCamera,
  postCamerasReload,
  getUnknownAlerts,
  putUnknownAlertResolve,
  deleteUnknownAlert,
  deleteUnknownAlertsBulk,
  getReenrollmentSuggestions,
  getFaceEvents
};
