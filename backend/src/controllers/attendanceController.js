const prisma = require('../prismaClient');
const { calculateLateness, resolveStatus, parsePenaltySettings, getJakartaTimeParts, getShiftEndForDate, isRestDay, evaluateAttendance } = require('../utils/lateCalculator');
const { parseOvertimeSettings, computeOvertimeHours } = require('../utils/overtimeCalculator');
const { toUTCMidnight, parseUTCDate, getUTCToday, getUTCYesterday, getUTCStartOfWeek, getUTCStartOfMonth, getUTCEndOfDay, VALID_STATUSES, MANGKIR_PENALTY_MINUTES, toJakartaDateString, getJakartaTodayString, getJakartaParts, startOfMonthJakarta, endOfMonthJakarta, eachDateInRange, parseJakartaDate } = require('../utils/dateHelper');
const { determineStatusCategory, STATUS_CATEGORY, calculateAttendanceRate } = require('../utils/attendanceStatus');
const { nonBhlWhere, BHL_TOKENS, isProtected: isProtectedAttendance } = require('../utils/deviceSync');
const { getDistance } = require('../utils/geo');
const { validateGeofence, checkImpossibleTravel, DEFAULT_MAX_GPS_ACCURACY, DEFAULT_GPS_ACCURACY_TOLERANCE } = require('../utils/geofence');
const { verifyFaceVerificationToken } = require('../middleware/auth');
const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
const { recordAuditLog } = require('./auditLogController');
const { uploadBase64ToMinio } = require('../utils/minioHelper');

const { handleControllerError } = require('../middleware/validate');

/**
 * Simpan foto selfie absensi (base64 data URI) ke disk lokal public/uploads/attendance
 * agar tidak membengkakkan ukuran tabel PostgreSQL.
 */
const saveAttendanceSelfie = (photoData, employeeCode, type = 'in') => {
  if (!photoData || typeof photoData !== 'string') return null;
  if (photoData.startsWith('/') || photoData.startsWith('http://') || photoData.startsWith('https://')) {
    return photoData;
  }
  const match = photoData.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i);
  if (!match) return null;

  const rawExt = match[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const buffer = Buffer.from(match[2], 'base64');
  // Batas wajar selfie terkompresi: maks 2 MB
  if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
    return null;
  }

  const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'attendance');
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
  const safeCode = String(employeeCode || 'emp').replace(/[^a-zA-Z0-9_-]/g, '');
  const dateTag = toJakartaDateString(new Date()).replace(/-/g, '');
  const filename = `${type}_${safeCode}_${dateTag}_${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(uploadDir, filename), buffer);
  return `/uploads/attendance/${filename}`;
};

// ─── Overtime helpers ─────────────────────────────────────────────
// isRestDay & getShiftEndForDate → utils/lateCalculator.
// roundOvertime, breakDurationMinutes, computeOvertimeHours → utils/overtimeCalculator.
// Semua bersumber tunggal agar konsisten dengan jalur Fingerprint & CCTV.

/**
 * GET /api/attendance
 */
const getAll = async (req, res) => {
  try {
    const { search, dept, section, position, status, date, period, startDate, endDate, sortBy, order, locationId } = req.query;

    // Fetch Global Settings (Working Days & Penalties)
    const settingsList = await prisma.settings.findMany();
    const workingDaysSetting = settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]';
    const workingDays = JSON.parse(workingDaysSetting);
    const { penaltyRules, roundingConfig } = parsePenaltySettings(settingsList);
    const mangkirPenalty = penaltyRules.rule1Minutes; // Fallback / default

    const where = {};

    // Multi-select parser helper
    const parseMulti = (val) => {
      if (!val || val === 'All') return [];
      if (Array.isArray(val)) return val.map(s => String(s).trim()).filter(Boolean);
      return String(val).split(',').map(s => s.trim()).filter(Boolean);
    };

    const locationList = parseMulti(locationId);
    if (locationList.length > 0) {
      const locConditions = locationList.flatMap(loc => [
        { locationId: { equals: loc } },
        { locationId: { startsWith: `${loc},` } },
        { locationId: { endsWith: `,${loc}` } },
        { locationId: { contains: `,${loc},` } }
      ]);
      where.employee = {
        ...where.employee,
        AND: [
          ...(where.employee?.AND || []),
          { OR: locConditions }
        ]
      };
    }

    // Date filtering
    const now = new Date();
    if (period === 'Today' || (!period && !date && !startDate)) {
      const today = getUTCToday();
      const tomorrow = new Date(today);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      where.date = { gte: today, lt: tomorrow };
    } else if (period === 'This Week') {
      const startOfWeek = getUTCStartOfWeek(now);
      where.date = { gte: startOfWeek, lte: getUTCEndOfDay(toUTCMidnight(now)) };
    } else if (period === '7 days' || period === 'Last 7 Days' || period === '7Days') {
      const today = getUTCToday();
      const sevenDaysAgo = new Date(today);
      sevenDaysAgo.setUTCDate(sevenDaysAgo.getUTCDate() - 6);
      where.date = { gte: sevenDaysAgo, lte: getUTCEndOfDay(today) };
    } else if (period === 'This Month') {
      const startOfMonth = getUTCStartOfMonth(now);
      where.date = { gte: startOfMonth, lte: getUTCEndOfDay(toUTCMidnight(now)) };
    } else if (period === 'Last Month' || period === 'LastMonth') {
      const nowJakarta = getJakartaParts(now);
      let lmYear = nowJakarta.year;
      let lmMonth = nowJakarta.month - 1;
      if (lmMonth === 0) {
        lmMonth = 12;
        lmYear -= 1;
      }
      const lmStartStr = startOfMonthJakarta(lmYear, lmMonth);
      const lmEndStr = endOfMonthJakarta(lmYear, lmMonth);
      const startOfLastMonth = parseJakartaDate(lmStartStr);
      const endOfLastMonth = parseJakartaDate(lmEndStr);
      where.date = { gte: startOfLastMonth, lte: getUTCEndOfDay(endOfLastMonth) };
    } else if (period === 'Custom' && startDate && endDate) {
      const start = parseJakartaDate(startDate) || toUTCMidnight(new Date(startDate));
      const endBase = parseJakartaDate(endDate) || toUTCMidnight(new Date(endDate));
      const end = getUTCEndOfDay(endBase);
      where.date = { gte: start, lte: end };
    } else if (date) {
      const d = new Date(date);
      const start = toUTCMidnight(d);
      const next = new Date(start);
      next.setUTCDate(next.getUTCDate() + 1);
      where.date = { gte: start, lt: next };
    }

    // Organizational filters (supports multi-select with case-insensitive matching)
    const deptList = parseMulti(dept);
    if (deptList.length === 1) {
      where.employee = { ...where.employee, department: { name: { equals: deptList[0], mode: 'insensitive' } } };
    } else if (deptList.length > 1) {
      where.employee = { ...where.employee, department: { name: { in: deptList, mode: 'insensitive' } } };
    }

    const sectionList = parseMulti(section);
    if (sectionList.length === 1) {
      where.employee = { ...where.employee, section: { equals: sectionList[0], mode: 'insensitive' } };
    } else if (sectionList.length > 1) {
      where.employee = { ...where.employee, section: { in: sectionList, mode: 'insensitive' } };
    }

    const positionList = parseMulti(position);
    if (positionList.length === 1) {
      where.employee = { ...where.employee, position: { equals: positionList[0], mode: 'insensitive' } };
    } else if (positionList.length > 1) {
      where.employee = { ...where.employee, position: { in: positionList, mode: 'insensitive' } };
    }

    // Employee status filter (ACTIVE, ON_LEAVE, TERMINATED)
    const empStatusList = parseMulti(req.query.employeeStatus);
    if (empStatusList.length > 0) {
      const uppercaseStatuses = empStatusList.map(s => s.toUpperCase());
      where.employee = {
        ...where.employee,
        status: uppercaseStatuses.length === 1 ? uppercaseStatuses[0] : { in: uppercaseStatuses }
      };
    }

    // Search: cocokkan nama (contains) ATAU NIK/employeeCode (persis) — agar klik nama
    // memakai NIK unik (tidak salah-cocok nama yang jadi sub-string nama lain, mis. "ADAM" ⊂ "MADAMIN").
    // Di-nest dalam AND supaya tidak menimpa OR locationId di atas.
    if (search) {
      const searchCond = {
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { employeeCode: { equals: String(search).trim() } },
        ],
      };
      where.employee = {
        ...where.employee,
        AND: [...(where.employee?.AND || []), searchCond],
      };
    }
    if (status && status !== 'All') {
      const statusValues = status.split(',').map(s => s.trim());
      if (statusValues.length === 1) {
        where.status = statusValues[0];
      } else {
        where.status = { in: statusValues };
      }
    }

    // BHL Isolation Filters (pakai nonBhlWhere agar karyawan dengan employmentStatus/salaryCategory NULL tidak ikut hilang di SQL NOT IN)
    if (req.query.excludeBhl === 'true') {
      where.employee = {
        ...where.employee,
        AND: [
          ...(where.employee?.AND || []),
          nonBhlWhere()
        ]
      };
    }

    if (req.query.onlyBhl === 'true') {
      // Dibungkus AND agar tidak bentrok dengan OR locationId di atas.
      where.employee = {
        ...where.employee,
        AND: [
          ...(where.employee?.AND || []),
          {
            OR: [
              { employmentStatus: { in: BHL_TOKENS } },
              { salaryCategory: { in: BHL_TOKENS } }
            ]
          }
        ]
      };
    }

    // Sorting Logic
    let orderBy = { date: 'desc' };
    if (sortBy) {
      const sortDir = order === 'asc' ? 'asc' : 'desc';
      if (sortBy === 'name') {
        orderBy = { employee: { name: sortDir } };
      } else if (sortBy === 'dept') {
        orderBy = { employee: { department: { name: sortDir } } };
      } else {
        orderBy = { [sortBy]: sortDir };
      }
    }

    // Pagination
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 50;
    const skip = (page - 1) * limit;

    const includeAbsent = req.query.includeAbsent === 'true';

    if (includeAbsent) {
      // 1. Resolve date list (max 31 days) in Jakarta calendar
      const todayStr = getJakartaTodayString();
      const today = parseJakartaDate(todayStr);
      let startD = where.date?.gte ? new Date(where.date.gte) : (where.date?.equals ? new Date(where.date.equals) : today);
      let endD = where.date?.lte ? new Date(where.date.lte) : (where.date?.lt ? new Date(new Date(where.date.lt).getTime() - 86400000) : new Date(startD));

      const maxRangeDays = (search || dept) ? 366 : 92;
      const diffMs = endD.getTime() - startD.getTime();
      if (diffMs > maxRangeDays * 86400000) {
        endD = new Date(startD.getTime() + maxRangeDays * 86400000);
      }
      if (endD < startD) endD = new Date(startD);

      const dateList = [];
      for (let curr = new Date(startD); curr <= endD; curr.setUTCDate(curr.getUTCDate() + 1)) {
        dateList.push(new Date(curr));
      }

      // 2. Fetch active and period-relevant employees matching organizational filters
      const empWhere = {
        ...(where.employee || {})
      };
      const explicitEmpStatus = parseMulti(req.query.employeeStatus);
      if (explicitEmpStatus.length > 0) {
        const uppercaseStatuses = explicitEmpStatus.map(s => s.toUpperCase());
        empWhere.status = uppercaseStatuses.length === 1 ? uppercaseStatuses[0] : { in: uppercaseStatuses };
      } else if (!empWhere.status) {
        empWhere.OR = [
          { status: { in: ['ACTIVE', 'ON_LEAVE'] } },
          {
            AND: [
              { status: 'TERMINATED' },
              {
                OR: [
                  { terminationDate: null },
                  { terminationDate: { gte: startD } }
                ]
              }
            ]
          }
        ];
      }
      if (req.query.onlyBhl !== 'true') {
        empWhere.AND = [
          ...(empWhere.AND || []),
          nonBhlWhere()
        ];
      }

      // CRITICAL FIX: JANGAN pasang filter `status` ke dbWhere saat includeAbsent=true!
      // Jika dipasang di sini, baris PRESENT/LATE tidak ikut ditarik dari DB sehingga loop di bawah
      // mengira karyawan yang hadir tidak punya absensi lalu membuat baris virtual ALPA palsu!
      const dbWhere = { ...where };
      delete dbWhere.status;
      if (req.query.onlyBhl !== 'true') {
        dbWhere.employee = {
          ...(dbWhere.employee || {}),
          AND: [
            ...(dbWhere.employee?.AND || []),
            nonBhlWhere()
          ]
        };
      }

      const isSaturdayHalfDay = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
      const satCheckoutTime = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';

      const [activeEmployees, existingAttendanceList, calendarOverrides, rosterOverrides, approvedLeaves] = await Promise.all([
        prisma.employee.findMany({
          where: empWhere,
          include: { department: true, shift: true }
        }),
        prisma.attendance.findMany({
          where: {
            ...dbWhere,
            date: { gte: startD, lte: getUTCEndOfDay(endD) }
          },
          include: { employee: { include: { department: true, shift: true } } }
        }),
        prisma.companyCalendar.findMany({
          where: { date: { gte: startD, lte: getUTCEndOfDay(endD) } }
        }),
        prisma.employeeShiftOverride.findMany({
          where: {
            startDate: { lte: getUTCEndOfDay(endD) },
            endDate: { gte: startD }
          },
          include: { shift: true }
        }),
        prisma.leaveRequest.findMany({
          where: {
            status: 'APPROVED',
            startDate: { lte: getUTCEndOfDay(endD) },
            endDate: { gte: startD }
          }
        })
      ]);

      const overrideMap = {};
      calendarOverrides.forEach(c => {
        overrideMap[toJakartaDateString(c.date)] = c;
      });

      const rosterMap = new Map();
      for (const ov of rosterOverrides) {
        let d = new Date(ov.startDate);
        const endOv = new Date(ov.endDate);
        while (d <= endOv) {
          const dStr = toJakartaDateString(d);
          rosterMap.set(`${ov.employeeId}_${dStr}`, ov.shift);
          d.setUTCDate(d.getUTCDate() + 1);
        }
      }

      const leaveMap = new Map();
      approvedLeaves.forEach(l => {
        let cur = new Date(Math.max(new Date(l.startDate).getTime(), startD.getTime()));
        const endL = new Date(Math.min(new Date(l.endDate).getTime(), endD.getTime()));
        while (cur <= endL) {
          const dStr = toJakartaDateString(cur);
          leaveMap.set(`${l.employeeId}_${dStr}`, l.type || 'CUTI');
          cur.setUTCDate(cur.getUTCDate() + 1);
        }
      });

      // Quick lookup for existing attendance
      const attendanceMap = new Map();
      existingAttendanceList.forEach(r => {
        const dStr = toJakartaDateString(r.date);
        attendanceMap.set(`${r.employeeId}_${dStr}`, r);
      });

      // Assemble all rows
      const allRows = [];
      const activeEmpMap = new Map();
      activeEmployees.forEach(e => activeEmpMap.set(e.id, e));

      // For every date & every active employee
      for (const dObj of dateList) {
        const dStr = toJakartaDateString(dObj);
        const recordDay = dObj.getUTCDay();
        const calOverride = overrideMap[dStr];

        for (const emp of activeEmployees) {
          const existing = attendanceMap.get(`${emp.id}_${dStr}`);
          const rosterShift = rosterMap.get(`${emp.id}_${dStr}`);
          const effectiveShift = rosterShift || emp.shift || null;
          const approvedLeaveType = leaveMap.get(`${emp.id}_${dStr}`);

          let isLibur = false;
          if (calOverride) {
            if (calOverride.type === 'HOLIDAY') isLibur = true;
            if (calOverride.type === 'WORKDAY') isLibur = false;
          } else {
            if (recordDay === 6 && effectiveShift) {
              isLibur = effectiveShift.saturdayType === 'OFF';
            } else {
              isLibur = !workingDays.includes(recordDay);
            }
          }

          if (existing) {
            // Already clocked in / has DB record
            let resolved = existing.status;
            if (resolved === 'MANGKIR' || resolved === 'ABSENT' || resolved === 'HOLIDAY') {
              if (isLibur) {
                resolved = 'HOLIDAY';
                existing.lateMinutes = 0;
              }
            }

            const statusCategory = determineStatusCategory({
              dateStr: dStr,
              joinDate: emp.joinDate,
              terminationDate: emp.terminationDate,
              isTerminated: (emp.status || '').toUpperCase() === 'TERMINATED',
              approvedLeaveType,
              isHoliday: isLibur,
              checkIn: existing.checkIn,
              checkOut: existing.checkOut,
              lateMinutes: existing.lateMinutes || 0,
              rawStatus: resolved,
              shiftStartTime: effectiveShift?.startTime || '08:00',
              shiftEndTime: effectiveShift?.endTime || '17:00',
              todayStrOverride: todayStr
            });

            allRows.push({
              id: existing.id,
              name: emp.name,
              employeeCode: emp.employeeCode,
              employeeId: emp.id,
              dept: emp.department?.name || 'UMUM',
              section: emp.section,
              position: emp.position,
              date: existing.date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }),
              rawDate: existing.date,
              checkIn: existing.checkIn ? existing.checkIn.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta', hour12: false }) : '-- : --',
              checkOut: existing.checkOut ? existing.checkOut.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta', hour12: false }) : '-- : --',
              status: resolved,
              statusCategory,
              lateMinutes: existing.lateMinutes || 0,
              overtimeHours: existing.overtimeHours || 0,
              mode: existing.mode || '-',
              source: existing.source || 'DEVICE',
              checkinPhotoUrl: existing.checkinPhotoUrl ? (existing.checkinPhotoUrl.startsWith('/') || existing.checkinPhotoUrl.startsWith('http') || existing.checkinPhotoUrl.startsWith('data:') ? existing.checkinPhotoUrl : `/minio/${existing.checkinPhotoUrl}`) : null,
              checkoutPhotoUrl: existing.checkoutPhotoUrl ? (existing.checkoutPhotoUrl.startsWith('/') || existing.checkoutPhotoUrl.startsWith('http') || existing.checkoutPhotoUrl.startsWith('data:') ? existing.checkoutPhotoUrl : `/minio/${existing.checkoutPhotoUrl}`) : null,
              overtimeAttachment: existing.overtimeAttachment ? (existing.overtimeAttachment.startsWith('/') || existing.overtimeAttachment.startsWith('http') || existing.overtimeAttachment.startsWith('data:') ? existing.overtimeAttachment : `/minio/${existing.overtimeAttachment}`) : null,
              checkinSimilarity: existing.checkinSimilarity,
              checkoutSimilarity: existing.checkoutSimilarity,
              checkinCameraId: existing.checkinCameraId,
              checkoutCameraId: existing.checkoutCameraId,
              checkInLat: existing.checkInLat ?? null,
              checkInLng: existing.checkInLng ?? null,
              checkInAccuracy: existing.checkInAccuracy ?? null,
              checkOutLat: existing.checkOutLat ?? null,
              checkOutLng: existing.checkOutLng ?? null,
              checkOutAccuracy: existing.checkOutAccuracy ?? null,
              gpsFlag: existing.gpsFlag ?? null,
              shiftName: effectiveShift?.name || 'Default Shift',
              shiftTime: effectiveShift ? `${effectiveShift.startTime} - ${effectiveShift.endTime}` : '08:00 - 17:00',
              isVirtual: false
            });
          } else {
            // Virtual row
            const effShiftEnd = getShiftEndForDate(effectiveShift, dObj, { isSaturdayHalfDay, satCheckoutTime });
            const statusCategory = determineStatusCategory({
              dateStr: dStr,
              joinDate: emp.joinDate,
              terminationDate: emp.terminationDate,
              isTerminated: (emp.status || '').toUpperCase() === 'TERMINATED',
              approvedLeaveType,
              isHoliday: isLibur,
              checkIn: null,
              checkOut: null,
              lateMinutes: 0,
              shiftStartTime: effectiveShift?.startTime || '08:00',
              shiftEndTime: effShiftEnd,
              todayStrOverride: todayStr
            });

            let virtualStatus = 'BELUM_ABSEN';
            if (statusCategory === STATUS_CATEGORY.BELUM_JOIN || statusCategory === STATUS_CATEGORY.SUDAH_KELUAR) {
              virtualStatus = '-';
            } else if (statusCategory === STATUS_CATEGORY.LIBUR) {
              virtualStatus = 'HOLIDAY';
            } else if (statusCategory === STATUS_CATEGORY.ALPA) {
              virtualStatus = 'TIDAK_HADIR';
            } else if (statusCategory === STATUS_CATEGORY.BELUM_ABSEN) {
              virtualStatus = 'BELUM_ABSEN';
            } else {
              virtualStatus = statusCategory;
            }

            allRows.push({
              id: `virtual_${emp.id}_${dStr}`,
              name: emp.name,
              employeeCode: emp.employeeCode,
              employeeId: emp.id,
              dept: emp.department?.name || 'UMUM',
              section: emp.section,
              position: emp.position,
              date: dObj.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }),
              rawDate: dObj,
              checkIn: '-- : --',
              checkOut: '-- : --',
              status: virtualStatus,
              statusCategory,
              lateMinutes: 0,
              overtimeHours: 0,
              mode: '-',
              source: 'SYSTEM',
              checkinPhotoUrl: null,
              checkoutPhotoUrl: null,
              overtimeAttachment: null,
              checkinSimilarity: null,
              checkoutSimilarity: null,
              checkinCameraId: null,
              checkoutCameraId: null,
              shiftName: effectiveShift?.name || 'Default Shift',
              shiftTime: effectiveShift ? `${effectiveShift.startTime} - ${effectiveShift.endTime}` : '08:00 - 17:00',
              isVirtual: true
            });
          }
        }
      }

      // Also include any attendance of employees outside activeEmployees
      existingAttendanceList.forEach(existing => {
        if (!activeEmpMap.has(existing.employeeId)) {
          const dStr = toJakartaDateString(existing.date);
          const statusCategory = determineStatusCategory({
            dateStr: dStr,
            joinDate: existing.employee?.joinDate,
            terminationDate: existing.employee?.terminationDate,
            isTerminated: (existing.employee?.status || '').toUpperCase() === 'TERMINATED',
            checkIn: existing.checkIn,
            checkOut: existing.checkOut,
            lateMinutes: existing.lateMinutes || 0,
            rawStatus: existing.status,
            shiftStartTime: existing.employee?.shift?.startTime || '08:00',
            shiftEndTime: existing.employee?.shift?.endTime || '17:00',
            todayStrOverride: todayStr
          });

          allRows.push({
            id: existing.id,
            name: existing.employee?.name || 'Unknown',
            employeeCode: existing.employee?.employeeCode || '',
            employeeId: existing.employeeId,
            dept: existing.employee?.department?.name || 'UMUM',
            section: existing.employee?.section,
            position: existing.employee?.position,
            date: existing.date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }),
            rawDate: existing.date,
            checkIn: existing.checkIn ? existing.checkIn.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta', hour12: false }) : '-- : --',
            checkOut: existing.checkOut ? existing.checkOut.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta', hour12: false }) : '-- : --',
            status: existing.status,
            statusCategory,
            lateMinutes: existing.lateMinutes || 0,
            overtimeHours: existing.overtimeHours || 0,
            mode: existing.mode || '-',
            source: existing.source || 'DEVICE',
            checkinPhotoUrl: existing.checkinPhotoUrl,
            checkoutPhotoUrl: existing.checkoutPhotoUrl,
            overtimeAttachment: existing.overtimeAttachment,
            checkinSimilarity: existing.checkinSimilarity,
            checkoutSimilarity: existing.checkoutSimilarity,
            checkinCameraId: existing.checkinCameraId,
            checkoutCameraId: existing.checkoutCameraId,
            checkInLat: existing.checkInLat ?? null,
            checkInLng: existing.checkInLng ?? null,
            checkInAccuracy: existing.checkInAccuracy ?? null,
            checkOutLat: existing.checkOutLat ?? null,
            checkOutLng: existing.checkOutLng ?? null,
            checkOutAccuracy: existing.checkOutAccuracy ?? null,
            gpsFlag: existing.gpsFlag ?? null,
            shiftName: existing.employee?.shift?.name || 'Default Shift',
            shiftTime: existing.employee?.shift ? `${existing.employee.shift.startTime} - ${existing.employee.shift.endTime}` : '08:00 - 17:00',
            isVirtual: false
          });
        }
      });

      // Filter by status if requested
      let filteredRows = allRows;
      if (status && status !== 'All') {
        const statusValues = status.split(',').map(s => s.trim().toUpperCase());
        filteredRows = allRows.filter(r => {
          const rCat = (r.statusCategory || '').toUpperCase();
          const rStat = (r.status || '').toUpperCase();
          return statusValues.includes(rCat) || statusValues.includes(rStat) ||
            ((statusValues.includes('ABSENT') || statusValues.includes('ALPA')) && (rCat === 'ALPA' || rStat === 'TIDAK_HADIR' || rStat === 'ABSENT' || rStat === 'ALPA')) ||
            ((statusValues.includes('PRESENT') || statusValues.includes('HADIR')) && (rCat === 'HADIR' || rCat === 'TERLAMBAT' || rStat === 'PRESENT' || rStat === 'LATE'));
        });
      }

      // Compute KPI & Summary on allRows using statusCategory
      let hadirCount = 0, telatCount = 0, mangkirCount = 0, absenCount = 0, holidayCount = 0;
      let cutiCount = 0, sakitCount = 0, izinCount = 0, dinasCount = 0, earlyDepartureCount = 0, belumAbsenCount = 0, belumJoinCount = 0, sudahKeluarCount = 0, totalLate = 0;

      allRows.forEach(r => {
        const cat = r.statusCategory;
        if (cat === STATUS_CATEGORY.HADIR) hadirCount++;
        else if (cat === STATUS_CATEGORY.TERLAMBAT) { telatCount++; totalLate += (r.lateMinutes || 0); }
        else if (cat === STATUS_CATEGORY.TIDAK_LENGKAP) {
          mangkirCount++;
          const noCheckIn = !r.checkIn || r.checkIn === '-- : --' || r.checkIn === '-';
          const fallbackPenalty = noCheckIn ? penaltyRules.rule1Minutes : penaltyRules.rule3Minutes;
          totalLate += (r.lateMinutes || fallbackPenalty);
        }
        else if (cat === STATUS_CATEGORY.ALPA) absenCount++;
        else if (cat === STATUS_CATEGORY.SAKIT) sakitCount++;
        else if (cat === STATUS_CATEGORY.IZIN) izinCount++;
        else if (cat === STATUS_CATEGORY.CUTI) cutiCount++;
        else if (cat === STATUS_CATEGORY.DINAS) dinasCount++;
        else if (cat === STATUS_CATEGORY.LIBUR) holidayCount++;
        else if (cat === STATUS_CATEGORY.BELUM_ABSEN) belumAbsenCount++;
        else if (cat === STATUS_CATEGORY.BELUM_JOIN) belumJoinCount++;
        else if (cat === STATUS_CATEGORY.SUDAH_KELUAR) sudahKeluarCount++;
        else {
          const s = r.status;
          if (s === 'PRESENT') hadirCount++;
          else if (s === 'LATE') { telatCount++; totalLate += (r.lateMinutes || 0); }
          else if (s === 'MANGKIR') { mangkirCount++; totalLate += (r.lateMinutes || mangkirPenalty); }
          else if (s === 'HOLIDAY') holidayCount++;
          else if (s === 'CUTI') cutiCount++;
          else if (s === 'SAKIT') sakitCount++;
          else if (s === 'IZIN') izinCount++;
          else if (s === 'EARLY_DEPARTURE') earlyDepartureCount++;
          else if (s === 'BELUM_ABSEN') belumAbsenCount++;
          else if (s === 'TIDAK_HADIR' || s === 'ABSENT' || s === 'ALPA') absenCount++;
          else absenCount++;
        }
        if (r.status === 'EARLY_DEPARTURE') earlyDepartureCount++;
      });

      // Sort
      const sortDir = order === 'asc' ? 1 : -1;
      filteredRows.sort((a, b) => {
        if (sortBy === 'name') {
          return (a.name || '').localeCompare(b.name || '') * sortDir;
        } else if (sortBy === 'dept') {
          return (a.dept || '').localeCompare(b.dept || '') * sortDir;
        } else if (sortBy === 'status') {
          return (a.status || '').localeCompare(b.status || '') * sortDir;
        } else {
          const aTime = a.rawDate ? new Date(a.rawDate).getTime() : 0;
          const bTime = b.rawDate ? new Date(b.rawDate).getTime() : 0;
          const dateDiff = (aTime - bTime) * sortDir;
          if (dateDiff !== 0) return dateDiff;
          return (a.name || '').localeCompare(b.name || '');
        }
      });

      const total = filteredRows.length;
      const paginatedData = filteredRows.slice(skip, skip + limit);

      // Compute Department Summary (Standar Tunggal Opsi A: (Hadir + Telat + Dinas) / Hari Kerja Efektif)
      const deptMap = {};
      const uniqueEmpIdSet = new Set();
      allRows.forEach(row => {
        if (row.employeeId) uniqueEmpIdSet.add(row.employeeId);
        const rawDept = (row.dept || 'UMUM').trim();
        const normKey = rawDept.toUpperCase();
        if (!deptMap[normKey]) {
          deptMap[normKey] = {
            name: rawDept,
            total: 0,
            hadir: 0,
            telat: 0,
            dinas: 0,
            mangkir: 0,
            alpa: 0,
            sakit: 0,
            izin: 0,
            cuti: 0,
            holiday: 0,
            employees: new Set()
          };
        }
        const dm = deptMap[normKey];
        dm.total++;
        if (row.employeeId) dm.employees.add(row.employeeId);
        const cat = row.statusCategory || row.status;
        if (cat === STATUS_CATEGORY.HADIR) dm.hadir++;
        else if (cat === STATUS_CATEGORY.TERLAMBAT) dm.telat++;
        else if (cat === STATUS_CATEGORY.DINAS) dm.dinas++;
        else if (cat === STATUS_CATEGORY.TIDAK_LENGKAP) dm.mangkir++;
        else if (cat === STATUS_CATEGORY.ALPA) dm.alpa++;
        else if (cat === STATUS_CATEGORY.SAKIT) dm.sakit++;
        else if (cat === STATUS_CATEGORY.IZIN) dm.izin++;
        else if (cat === STATUS_CATEGORY.CUTI) dm.cuti++;
        else if (cat === STATUS_CATEGORY.LIBUR) dm.holiday++;
      });

      const deptSummary = Object.values(deptMap).map(dm => {
        const rateObj = calculateAttendanceRate({
          hadirCount: dm.hadir,
          telatCount: dm.telat,
          dinasCount: dm.dinas,
          tidakLengkapCount: dm.mangkir,
          alpaCount: dm.alpa,
          sakitCount: dm.sakit,
          izinCount: dm.izin,
          cutiCount: dm.cuti,
        });
        return {
          name: dm.name,
          employeeCount: dm.employees.size,
          total: dm.total,
          hadir: dm.hadir + dm.telat + dm.dinas,
          hadirTepat: dm.hadir,
          telat: dm.telat,
          dinas: dm.dinas,
          mangkir: dm.mangkir,
          alpa: dm.alpa,
          sakit: dm.sakit,
          izin: dm.izin,
          cuti: dm.cuti,
          effectiveDays: rateObj.effectiveDays,
          rate: rateObj.percentage
        };
      }).sort((a, b) => a.name.localeCompare(b.name));

      const overallRateObj = calculateAttendanceRate({
        hadirCount,
        telatCount,
        dinasCount,
        tidakLengkapCount: mangkirCount,
        alpaCount: absenCount,
        sakitCount,
        izinCount,
        cutiCount,
      });

      const summary = {
        total: allRows.length,
        hadir: hadirCount,
        telat: telatCount,
        mangkir: mangkirCount,
        absen: absenCount,
        belumAbsen: belumAbsenCount,
        holiday: holidayCount,
        cuti: cutiCount,
        sakit: sakitCount,
        izin: izinCount,
        dinas: dinasCount,
        belumJoin: belumJoinCount,
        sudahKeluar: sudahKeluarCount,
        earlyDeparture: earlyDepartureCount,
        effectiveDays: overallRateObj.effectiveDays,
        attendanceRate: overallRateObj.percentage,
        totalLate: Math.max(0, totalLate),
        uniqueEmployeeCount: uniqueEmpIdSet.size || activeEmployees.length,
        deptSummary,
        calendarOverrides,
        workingDays,
        mangkirPenalty,
        penaltyRules,
        roundingConfig
      };

      return res.json({
        success: true,
        total,
        page,
        totalPages: Math.ceil(total / limit),
        summary,
        data: paginatedData
      });
    }

    // 3. Optimized Summary Calculation (O(1) Memory footprint via DB Aggregation)
    const [total, records, groupStats, uniqueEmpRecords, absentRecords, calendarOverrides, rosterOverrides, mangkirNoInCount, mangkirNoOutCount] = await Promise.all([
      prisma.attendance.count({ where }),
      prisma.attendance.findMany({
        where,
        include: { employee: { include: { department: true, shift: true } } },
        orderBy,
        skip,
        take: limit,
      }),
      prisma.attendance.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
        _sum: { lateMinutes: true }
      }),
      prisma.attendance.findMany({
        where,
        distinct: ['employeeId'],
        select: { employeeId: true }
      }),
      prisma.attendance.findMany({
        // Kandidat reklasifikasi hari libur: ABSENT maupun MANGKIR (sebelumnya hanya ABSENT,
        // sehingga MANGKIR di hari Minggu/libur tetap terhitung Mangkir di KPI padahal tabel menampilkannya "Libur").
        where: { ...where, status: { in: ['ABSENT', 'MANGKIR'] } },
        select: {
          date: true,
          employeeId: true,
          status: true,
          checkIn: true,
          lateMinutes: true,
          employee: {
            select: {
              shift: {
                select: {
                  saturdayType: true
                }
              }
            }
          }
        }
      }),
      prisma.companyCalendar.findMany({
        where: where.date ? { date: where.date } : {}
      }),
      prisma.employeeShiftOverride.findMany({
        where: where.date ? {
          startDate: { lte: where.date.lt || where.date.lte || now },
          endDate: { gte: where.date.gte || now }
        } : {},
        select: {
          employeeId: true,
          startDate: true,
          endDate: true,
          shift: {
            select: {
              id: true,
              startTime: true,
              endTime: true,
              saturdayType: true,
              saturdayEndTime: true,
              gracePeriod: true
            }
          }
        }
      }),
      prisma.attendance.count({
        where: { ...where, status: 'MANGKIR', lateMinutes: 0, checkIn: null }
      }),
      prisma.attendance.count({
        where: { ...where, status: 'MANGKIR', lateMinutes: 0, checkIn: { not: null } }
      })
    ]);

    let hadirCount = 0, telatCount = 0, mangkirCount = 0, absenCount = 0, holidayCount = 0, cutiCount = 0, sakitCount = 0, izinCount = 0, earlyDepartureCount = 0, totalLate = 0;

    groupStats.forEach(stat => {
      const s = stat.status;
      const count = stat._count._all;
      const late = stat._sum.lateMinutes || 0;

      if (s === 'PRESENT') hadirCount += count;
      else if (s === 'LATE') telatCount += count;
      else if (s === 'MANGKIR') mangkirCount += count;
      else if (s === 'HOLIDAY') holidayCount += count;
      else if (s === 'CUTI') cutiCount += count;
      else if (s === 'SAKIT') sakitCount += count;
      else if (s === 'IZIN') izinCount += count;
      else if (s === 'EARLY_DEPARTURE') earlyDepartureCount += count;
      else absenCount += count;

      if (s === 'MANGKIR') {
        totalLate += late + (mangkirNoInCount * penaltyRules.rule1Minutes) + (mangkirNoOutCount * penaltyRules.rule3Minutes);
      } else {
        totalLate += late;
      }
    });

    const overrideMap = {};
    if (calendarOverrides) {
      calendarOverrides.forEach(c => {
        overrideMap[toJakartaDateString(c.date)] = c;
      });
    }

    const rosterMap = new Map();
    if (rosterOverrides) {
      for (const ov of rosterOverrides) {
        const startStr = toJakartaDateString(ov.startDate);
        const endStr = toJakartaDateString(ov.endDate);
        const curDate = parseJakartaDate(startStr);
        const endDateObj = parseJakartaDate(endStr);
        while (curDate <= endDateObj) {
          const dStr = toJakartaDateString(curDate);
          rosterMap.set(`${ov.employeeId}_${dStr}`, ov.shift);
          curDate.setDate(curDate.getDate() + 1);
        }
      }
    }

    // Dynamically resolve HOLIDAY for ABSENT records based on working days settings & Calendar overrides & shift Saturday OFF rules
    absentRecords.forEach(r => {
      const dateStr = toJakartaDateString(r.date);
      const override = overrideMap[dateStr];
      const recordDay = parseJakartaDate(dateStr).getUTCDay();
      
      const rosterShift = rosterMap.get(`${r.employeeId}_${dateStr}`);
      const effectiveShift = rosterShift || r.employee?.shift || null;
      
      let isLibur = false;
      if (override) {
         if (override.type === 'HOLIDAY') isLibur = true;
         if (override.type === 'WORKDAY') isLibur = false;
      } else {
         if (recordDay === 6 && effectiveShift) {
           isLibur = effectiveShift.saturdayType === 'OFF';
         } else {
           isLibur = !workingDays.includes(recordDay);
         }
      }

      if (isLibur) {
        holidayCount++;
        if (r.status === 'MANGKIR') {
          // Batalkan hitungan Mangkir + penalti yang sudah ditambahkan untuk record ini.
          mangkirCount--;
          if ((r.lateMinutes || 0) > 0) {
            totalLate -= r.lateMinutes;
          } else {
            totalLate -= (r.checkIn ? penaltyRules.rule3Minutes : penaltyRules.rule1Minutes);
          }
        } else {
          absenCount--;
        }
      }
    });

    totalLate = Math.max(0, totalLate);

    const summary = {
      total: total,
      hadir: hadirCount,
      telat: telatCount,
      mangkir: mangkirCount,
      absen: absenCount,
      holiday: holidayCount,
      cuti: cutiCount,
      sakit: sakitCount,
      izin: izinCount,
      earlyDeparture: earlyDepartureCount,
      totalLate: totalLate,
      uniqueEmployeeCount: uniqueEmpRecords.length,
      calendarOverrides: calendarOverrides, // Send to frontend
      workingDays: workingDays, // Send to frontend for accurate padding
      mangkirPenalty: mangkirPenalty, // Send penalty value to frontend
      penaltyRules: penaltyRules, // Send all penalty rules
      roundingConfig: roundingConfig, // Send rounding config
      deptSummary: [],
    };

    res.json({
      success: true,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      summary,
      data: records.map(r => {
        // Use DB status directly — don't re-resolve, as resolveStatus can
        // incorrectly change LATE→MANGKIR when checkOut is missing mid-day
        let resolved = r.status;
        let isLibur = false; // dideklarasikan di luar blok if agar tidak ReferenceError di determineStatusCategory
        
        // Only apply HOLIDAY override logic
        if (resolved === 'MANGKIR' || resolved === 'ABSENT' || resolved === 'HOLIDAY') {
          const dateStr = toJakartaDateString(r.date);
          const override = overrideMap[dateStr];
          const recordDay = r.date.getUTCDay();
          
          const rosterShift = rosterMap.get(`${r.employee.id}_${dateStr}`);
          const effectiveShift = rosterShift || r.employee?.shift || null;
          
          if (override) {
             if (override.type === 'HOLIDAY') isLibur = true;
             if (override.type === 'WORKDAY') isLibur = false;
          } else {
             if (recordDay === 6 && effectiveShift) {
               isLibur = effectiveShift.saturdayType === 'OFF';
             } else {
               isLibur = !workingDays.includes(recordDay);
             }
          }
          
          if (isLibur) {
             resolved = 'HOLIDAY';
             r.lateMinutes = 0;
          }
        }

        const dStr = toJakartaDateString(r.date);
        const rosterShiftForRow = rosterMap.get(`${r.employee?.id}_${dStr}`);
        const effShiftForRow = rosterShiftForRow || r.employee?.shift || null;
        const isSatHalf = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
        const satCo = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';
        const effEndForRow = getShiftEndForDate(effShiftForRow, r.date, { isSaturdayHalfDay: isSatHalf, satCheckoutTime: satCo });
        const statusCategory = determineStatusCategory({
          dateStr: dStr,
          joinDate: r.employee?.joinDate,
          terminationDate: r.employee?.terminationDate,
          isTerminated: (r.employee?.status || '').toUpperCase() === 'TERMINATED',
          isHoliday: isLibur,
          checkIn: r.checkIn,
          checkOut: r.checkOut,
          lateMinutes: r.lateMinutes || 0,
          rawStatus: resolved,
          shiftStartTime: effShiftForRow?.startTime || '08:00',
          shiftEndTime: effEndForRow
        });

        return {
          id: r.id,
          name: r.employee.name,
          employeeCode: r.employee.employeeCode,
          employeeId: r.employee.id,
          dept: r.employee.department.name,
          section: r.employee.section,
          position: r.employee.position,
          date: r.date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }),
          rawDate: r.date,
          checkIn: r.checkIn ? r.checkIn.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta', hour12: false }) : '-- : --',
          checkOut: r.checkOut ? r.checkOut.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta', hour12: false }) : '-- : --',
          status: resolved,
          statusCategory,
          lateMinutes: r.lateMinutes,
          overtimeHours: r.overtimeHours,
          mode: r.mode,
          source: r.source,
          checkinPhotoUrl: r.checkinPhotoUrl ? (r.checkinPhotoUrl.startsWith('/') || r.checkinPhotoUrl.startsWith('http') || r.checkinPhotoUrl.startsWith('data:') ? r.checkinPhotoUrl : `/minio/${r.checkinPhotoUrl}`) : null,
          checkoutPhotoUrl: r.checkoutPhotoUrl ? (r.checkoutPhotoUrl.startsWith('/') || r.checkoutPhotoUrl.startsWith('http') || r.checkoutPhotoUrl.startsWith('data:') ? r.checkoutPhotoUrl : `/minio/${r.checkoutPhotoUrl}`) : null,
          overtimeAttachment: r.overtimeAttachment ? (r.overtimeAttachment.startsWith('/') || r.overtimeAttachment.startsWith('http') || r.overtimeAttachment.startsWith('data:') ? r.overtimeAttachment : `/minio/${r.overtimeAttachment}`) : null,
          checkinSimilarity: r.checkinSimilarity,
          checkoutSimilarity: r.checkoutSimilarity,
          checkinCameraId: r.checkinCameraId,
          checkoutCameraId: r.checkoutCameraId,
          checkInLat: r.checkInLat ?? null,
          checkInLng: r.checkInLng ?? null,
          checkInAccuracy: r.checkInAccuracy ?? null,
          checkOutLat: r.checkOutLat ?? null,
          checkOutLng: r.checkOutLng ?? null,
          checkOutAccuracy: r.checkOutAccuracy ?? null,
          gpsFlag: r.gpsFlag ?? null,
          shiftName: r.employee.shift?.name || 'Default Shift',
          shiftTime: r.employee.shift ? `${r.employee.shift.startTime} - ${r.employee.shift.endTime}` : '08:00 - 17:00',
        };
      }),
    });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

/**
 * POST /api/attendance/check-in
 */
const checkIn = async (req, res) => {
  try {
    const { mode, lat, lng, accuracy, timestamp, isOfflineSync, photoData, faceVerificationToken } = req.body;
    let employeeId = req.body.employeeId;
    const isAdminActor = req.user.role === 'ADMIN' || req.user.role === 'SUPER_ADMIN';

    // Security: Validate employeeId from JWT token for non-admin users to prevent IDOR
    if (!isAdminActor) {
      employeeId = req.user.employeeId;
      if (!employeeId) {
        // Fallback for stale JWT token without employeeId
        const dbUser = await prisma.user.findUnique({ where: { id: req.user.id } });
        if (dbUser && dbUser.employeeId) employeeId = dbUser.employeeId;
      }
    }

    if (!employeeId) {
      return res.status(403).json({ success: false, message: 'No employee linked to this account' });
    }

    if (mode !== 'Face ID') {
      return res.status(403).json({ 
        success: false, 
        message: 'Manual check-in is disabled. Please use Face ID verification.' 
      });
    }

    // Security F1: Wajib ada bukti verifikasi wajah bertanda tangan JWT (kecuali aksi admin manual)
    let checkinSimilarity = null;
    if (!isAdminActor || faceVerificationToken) {
      const faceCheck = verifyFaceVerificationToken(faceVerificationToken, employeeId);
      if (!faceCheck.valid) {
        return res.status(403).json({
          success: false,
          code: 'FACE_PROOF_INVALID',
          message: faceCheck.reason
        });
      }
      if (Number.isFinite(Number(faceCheck.payload?.confidence))) {
        checkinSimilarity = parseFloat((Number(faceCheck.payload.confidence) / 100).toFixed(4));
      }
    }

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { shift: true },
    });

    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    // Geofencing Check (Single Source of Truth: validateGeofence)
    const settings = await prisma.settings.findMany();
    const isStrict = settings.find(s => s.key === 'strictGeofencing')?.value === 'true';
    const maxGpsAccuracy = parseInt(settings.find(s => s.key === 'maxGpsAccuracy')?.value || String(DEFAULT_MAX_GPS_ACCURACY), 10);
    const gpsAccuracyTolerance = parseInt(settings.find(s => s.key === 'gpsAccuracyTolerance')?.value || String(DEFAULT_GPS_ACCURACY_TOLERANCE), 10);

    let gpsFlag = null;
    const parsedLat = lat !== undefined && lat !== null && lat !== '' && Number.isFinite(Number(lat)) ? Number(lat) : null;
    const parsedLng = lng !== undefined && lng !== null && lng !== '' && Number.isFinite(Number(lng)) ? Number(lng) : null;
    const parsedAcc = accuracy !== undefined && accuracy !== null && accuracy !== '' && Number.isFinite(Number(accuracy)) ? Number(accuracy) : null;

    if (isStrict) {
      const assignedIds = (employee.locationId || '').split(',').map(s => s.trim()).filter(Boolean);
      let targetLocations = [];
      if (assignedIds.length > 0) {
        targetLocations = await prisma.location.findMany({
          where: { id: { in: assignedIds.map(Number).filter(Number.isFinite) } }
        });
      }
      if (targetLocations.length === 0) {
        targetLocations = await prisma.location.findMany();
      }

      const geoResult = validateGeofence({
        lat,
        lng,
        accuracy,
        timestamp,
        isOfflineSync: !!isOfflineSync,
        locations: targetLocations,
        maxAccuracy: maxGpsAccuracy,
        accuracyTolerance: gpsAccuracyTolerance,
      });

      if (!geoResult.valid) {
        return res.status(geoResult.status || 403).json({
          success: false,
          code: geoResult.code,
          message: geoResult.reason,
          gps: {
            distance: geoResult.distance ?? null,
            effectiveRadius: geoResult.effectiveRadius ?? null,
            accuracy: geoResult.accuracy ?? null,
          }
        });
      }
      gpsFlag = geoResult.flag || null;
    } else if (parsedLat === null || parsedLng === null) {
      gpsFlag = 'NO_GPS';
    }

    const now = new Date();
    const today = getUTCToday();

    // Check if already checked in today
    const existing = await prisma.attendance.findUnique({
      where: { employeeId_date: { employeeId, date: today } },
    });

    if (existing && existing.checkIn) {
      return res.status(400).json({ success: false, message: 'Already checked in today' });
    }

    // Fetch global grace period setting
    const globalGracePeriod = parseInt(settings.find(s => s.key === 'gracePeriod')?.value || '15', 10);
    const isSaturdayHalfDay = settings.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
    const satCheckoutTime = settings.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';

    // Fetch shift overrides for today (gunakan UTC-midnight tanggal Jakarta agar tidak tarik override kemarin yang kadaluarsa)
    const override = await prisma.employeeShiftOverride.findFirst({
      where: {
        employeeId,
        startDate: { lte: today },
        endDate: { gte: today }
      },
      include: { shift: true }
    });
    const effectiveShift = override?.shift || employee.shift || null;

    // Calculate lateness
    const shiftStart = effectiveShift?.startTime || '08:00';
    // Jam pulang efektif (aturan Sabtu shift) — sumber tunggal di lateCalculator.
    const shiftEnd = getShiftEndForDate(effectiveShift, today, { isSaturdayHalfDay, satCheckoutTime });
    const gracePeriod = effectiveShift ? effectiveShift.gracePeriod : globalGracePeriod;
    const timezoneOffset = parseInt(settings.find(s => s.key === 'timezoneOffset')?.value || '420', 10);

    // Hari libur (Sabtu OFF / di luar hari kerja / override kalender) → tanpa penalti keterlambatan.
    const workingDays = (() => {
      try { return JSON.parse(settings.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); }
      catch { return [1, 2, 3, 4, 5]; }
    })();
    const calendarOverride = await prisma.companyCalendar.findFirst({ where: { date: today } });
    const restDay = isRestDay(today, { workingDays, calendarOverride, effectiveShift });

    // Aturan Presensi: jendela check-in [jam masuk - checkinEarlyMinutes, jam pulang efektif] dalam Asia/Jakarta (WIB).
    // Admin/Super Admin dikecualikan agar tetap bisa melakukan koreksi/uji coba manual.
    if (!isAdminActor) {
      const checkinEarlyMinutes = parseInt(settings.find(s => s.key === 'checkinEarlyMinutes')?.value || '120', 10);
      const [sH, sM] = shiftStart.split(':').map(Number);
      const [eH, eM] = shiftEnd.split(':').map(Number);
      const startMins = sH * 60 + sM;
      let endMins = eH * 60 + eM;
      if (endMins <= startMins) endMins += 24 * 60; // shift malam

      const windowOpen = new Date(today.getTime() + (startMins - checkinEarlyMinutes - timezoneOffset) * 60000);
      const windowClose = new Date(today.getTime() + (endMins - timezoneOffset) * 60000);

      if (now < windowOpen) {
        return res.status(403).json({
          success: false,
          message: `Check-in belum dibuka. Jendela check-in dimulai pukul ${windowOpen.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta', hour12: false })} WIB.`
        });
      }
      if (now > windowClose) {
        return res.status(403).json({ success: false, message: 'Jendela check-in untuk shift ini sudah ditutup.' });
      }
    }

    const { penaltyRules, roundingConfig } = parsePenaltySettings(settings);
    // Evaluasi seragam (menekan keterlambatan bila hari libur). resolveStatus akan
    // menangani MANGKIR saat re-check pada tahap berikutnya.
    const { lateMinutes, status } = evaluateAttendance({
      checkIn: now, checkOut: existing?.checkOut || null, dateObj: today,
      shiftStart, shiftEnd, gracePeriod, penaltyRules, roundingConfig, restDay,
    });

    // Simpan foto selfie check-in sebagai file di disk (bukan base64 mentah di DB)
    const savedPhotoPath = saveAttendanceSelfie(photoData, employee.employeeCode, 'in');

    const attendance = await prisma.attendance.upsert({
      where: { employeeId_date: { employeeId, date: today } },
      update: {
        checkIn: now,
        status,
        lateMinutes,
        mode,
        photoUrl: savedPhotoPath || existing?.photoUrl || null,
        checkinPhotoUrl: savedPhotoPath || existing?.checkinPhotoUrl || null,
        checkinSimilarity: checkinSimilarity ?? existing?.checkinSimilarity ?? null,
        checkInLat: parsedLat,
        checkInLng: parsedLng,
        checkInAccuracy: parsedAcc,
        gpsFlag: gpsFlag || existing?.gpsFlag || null,
        source: 'face_web'
      },
      create: {
        employeeId,
        date: today,
        checkIn: now,
        status,
        lateMinutes,
        mode,
        photoUrl: savedPhotoPath || null,
        checkinPhotoUrl: savedPhotoPath || null,
        checkinSimilarity,
        checkInLat: parsedLat,
        checkInLng: parsedLng,
        checkInAccuracy: parsedAcc,
        gpsFlag,
        source: 'face_web'
      },
    });

    // Create notification if late
    if (status === 'LATE') {
      await prisma.notification.create({
        data: {
          employeeId,
          title: 'Late Check-in',
          message: `You were ${lateMinutes} minutes late today.`,
        },
      });
    }

    res.json({
      success: true,
      message: status === 'LATE' ? `Checked in (${lateMinutes}m late)` : 'Checked in on time!',
      data: attendance,
    });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

/**
 * POST /api/attendance/check-out
 */
const checkOut = async (req, res) => {
  try {
    const { photoData, lat, lng, accuracy, timestamp, isOfflineSync, faceVerificationToken, mode } = req.body;
    let employeeId = req.body.employeeId;
    const isAdminActor = req.user.role === 'ADMIN' || req.user.role === 'SUPER_ADMIN';

    // Security: Validate employeeId from JWT token for non-admin users to prevent IDOR
    if (!isAdminActor) {
      employeeId = req.user.employeeId;
      if (!employeeId) {
        // Fallback for stale JWT token without employeeId
        const dbUser = await prisma.user.findUnique({ where: { id: req.user.id } });
        if (dbUser && dbUser.employeeId) employeeId = dbUser.employeeId;
      }
    }

    if (!employeeId) {
      return res.status(403).json({ success: false, message: 'No employee linked to this account' });
    }

    // Security F1: Check-out karyawan lewat web/HP wajib menyertakan bukti verifikasi wajah JWT
    let checkoutSimilarity = null;
    if (!isAdminActor || mode === 'Face ID' || faceVerificationToken) {
      const faceCheck = verifyFaceVerificationToken(faceVerificationToken, employeeId);
      if (!faceCheck.valid) {
        return res.status(403).json({
          success: false,
          code: 'FACE_PROOF_INVALID',
          message: faceCheck.reason
        });
      }
      if (Number.isFinite(Number(faceCheck.payload?.confidence))) {
        checkoutSimilarity = parseFloat((Number(faceCheck.payload.confidence) / 100).toFixed(4));
      }
    }

    const now = new Date();
    const today = getUTCToday();

    let attendance = await prisma.attendance.findUnique({
      where: { employeeId_date: { employeeId, date: today } },
      include: { employee: { include: { shift: true } } }
    });

    // C1 FIX: Night shift — if no record today, check yesterday (for employees who checked in last night)
    if ((!attendance || !attendance.checkIn) && getJakartaTimeParts(now).hour < 12) {
      const yesterday = getUTCYesterday();
      const yesterdayRecord = await prisma.attendance.findUnique({
        where: { employeeId_date: { employeeId, date: yesterday } },
        include: { employee: { include: { shift: true } } }
      });
      if (yesterdayRecord && yesterdayRecord.checkIn && !yesterdayRecord.checkOut) {
        attendance = yesterdayRecord;
      }
    }

    if (!attendance || !attendance.checkIn) {
      return res.status(400).json({ success: false, code: 'NO_CHECKIN', message: 'Belum ada data check-in (finger masuk) hari ini. Silakan ajukan Koreksi ke HRD.' });
    }

    if (attendance.checkOut) {
      return res.status(400).json({ success: false, message: 'Already checked out today' });
    }

    // Fetch Settings
    const settingsList = await prisma.settings.findMany();
    const isStrict = settingsList.find(s => s.key === 'strictGeofencing')?.value === 'true';
    const geofenceOnCheckOut = settingsList.find(s => s.key === 'geofenceOnCheckOut')?.value !== 'false';
    const maxGpsAccuracy = parseInt(settingsList.find(s => s.key === 'maxGpsAccuracy')?.value || String(DEFAULT_MAX_GPS_ACCURACY), 10);
    const gpsAccuracyTolerance = parseInt(settingsList.find(s => s.key === 'gpsAccuracyTolerance')?.value || String(DEFAULT_GPS_ACCURACY_TOLERANCE), 10);

    const parsedLat = lat !== undefined && lat !== null && lat !== '' && Number.isFinite(Number(lat)) ? Number(lat) : null;
    const parsedLng = lng !== undefined && lng !== null && lng !== '' && Number.isFinite(Number(lng)) ? Number(lng) : null;
    const parsedAcc = accuracy !== undefined && accuracy !== null && accuracy !== '' && Number.isFinite(Number(accuracy)) ? Number(accuracy) : null;
    let gpsFlag = attendance.gpsFlag || null;

    // G3 Fix: Validasi Geofencing juga saat Check-Out (aktif bila strictGeofencing=true & geofenceOnCheckOut!=false)
    if (isStrict && geofenceOnCheckOut && !isAdminActor) {
      const assignedIds = (attendance.employee?.locationId || '').split(',').map(s => s.trim()).filter(Boolean);
      let targetLocations = [];
      if (assignedIds.length > 0) {
        targetLocations = await prisma.location.findMany({
          where: { id: { in: assignedIds.map(Number).filter(Number.isFinite) } }
        });
      }
      if (targetLocations.length === 0) {
        targetLocations = await prisma.location.findMany();
      }

      const geoResult = validateGeofence({
        lat,
        lng,
        accuracy,
        timestamp,
        isOfflineSync: !!isOfflineSync,
        locations: targetLocations,
        maxAccuracy: maxGpsAccuracy,
        accuracyTolerance: gpsAccuracyTolerance,
      });

      if (!geoResult.valid) {
        return res.status(geoResult.status || 403).json({
          success: false,
          code: geoResult.code,
          message: geoResult.reason,
          gps: {
            distance: geoResult.distance ?? null,
            effectiveRadius: geoResult.effectiveRadius ?? null,
            accuracy: geoResult.accuracy ?? null,
          }
        });
      }
      if (geoResult.flag) gpsFlag = geoResult.flag;
    } else if (parsedLat === null || parsedLng === null) {
      console.warn(`⚠️ [Security Warning] Employee ID ${employeeId} checked out WITHOUT GPS coordinates.`);
      if (!gpsFlag) gpsFlag = 'NO_GPS';
    }

    // G4 Fix: Server-side Impossible Travel detection (bandingkan lokasi check-in vs check-out)
    if (attendance.checkInLat !== null && attendance.checkInLng !== null && parsedLat !== null && parsedLng !== null) {
      const travel = checkImpossibleTravel({
        prevLat: attendance.checkInLat,
        prevLng: attendance.checkInLng,
        prevTime: attendance.checkIn,
        currLat: parsedLat,
        currLng: parsedLng,
        currTime: now,
      });
      if (travel.suspicious) {
        gpsFlag = 'IMPOSSIBLE_TRAVEL';
        recordAuditLog({
          userId: req.user.id,
          username: req.user.username,
          role: req.user.role,
          action: 'GPS_ANOMALY',
          entity: 'Attendance',
          entityId: attendance.id,
          details: {
            type: 'IMPOSSIBLE_TRAVEL',
            distanceMeters: travel.distanceMeters,
            speedKmh: travel.speedKmh,
            checkIn: { lat: attendance.checkInLat, lng: attendance.checkInLng },
            checkOut: { lat: parsedLat, lng: parsedLng }
          },
          ipAddress: req.ip
        }).catch(() => {});
      }
    }

    const isSaturdayHalfDay = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
    const satCheckoutTime = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';
    const timezoneOffset = parseInt(settingsList.find(s => s.key === 'timezoneOffset')?.value || '420', 10);

    // Guard anti salah-pencet: check-out baru boleh setelah (check-in + checkoutGuardMinutes).
    // Admin/Super Admin dikecualikan agar tetap bisa melakukan koreksi/uji coba manual.
    if (!isAdminActor) {
      const checkoutGuardMinutes = parseInt(settingsList.find(s => s.key === 'checkoutGuardMinutes')?.value || '30', 10);
      const readyAt = new Date(attendance.checkIn.getTime() + checkoutGuardMinutes * 60000);
      if (now < readyAt) {
        return res.status(403).json({
          success: false,
          message: `Terlalu cepat untuk check-out. Coba lagi setelah pukul ${readyAt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}.`
        });
      }
    }

    // Fetch shift overrides for the attendance date (pakai UTC-midnight tanggal absen agar akurat di semua TZ)
    const attendanceDate = new Date(attendance.date);
    const calDate = new Date(Date.UTC(attendanceDate.getUTCFullYear(), attendanceDate.getUTCMonth(), attendanceDate.getUTCDate()));
    const override = await prisma.employeeShiftOverride.findFirst({
      where: {
        employeeId,
        startDate: { lte: calDate },
        endDate: { gte: calDate }
      },
      include: { shift: true }
    });
    const effectiveShift = override?.shift || attendance.employee?.shift || null;

    // Working days + calendar override (untuk logika lembur hari libur)
    const workingDays = JSON.parse(settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]');
    const calendarOverride = await prisma.companyCalendar.findFirst({ where: { date: calDate } });

    // Recalculate status now that we have both checkIn and checkOut
    const shiftStart = effectiveShift?.startTime || '08:00';
    // Jam pulang efektif (aturan Sabtu shift) — sumber tunggal di lateCalculator.
    const shiftEnd = getShiftEndForDate(effectiveShift, calDate, { isSaturdayHalfDay, satCheckoutTime });
    const gracePeriod = effectiveShift ? effectiveShift.gracePeriod : (parseInt(settingsList.find(s => s.key === 'gracePeriod')?.value || '15', 10));

    // Hari libur (Sabtu OFF / di luar hari kerja / override kalender) → tanpa penalti keterlambatan
    // sekaligus dihitung sebagai lembur hari libur di blok bawah.
    const restDay = isRestDay(calDate, { workingDays, calendarOverride, effectiveShift });

    const { penaltyRules, roundingConfig } = parsePenaltySettings(settingsList);
    const { lateMinutes, status: finalStatus } = evaluateAttendance({
      checkIn: attendance.checkIn, checkOut: now, dateObj: calDate,
      shiftStart, shiftEnd, gracePeriod, penaltyRules, roundingConfig, restDay,
    });

    // ─── Hitung Lembur sesuai Pengaturan Lembur perusahaan (engine bersama) ───
    const otSettings = parseOvertimeSettings(settingsList);
    const isAllIn = String(attendance.employee?.salaryCategory || '').trim().toUpperCase() === 'ALL IN';
    let overtimeHours;

    if (otSettings.overtimeMode === 'MANUAL' || isAllIn) {
      // Mode Manual atau karyawan ALL IN: jangan auto-hitung lembur (pertahankan nilai SPL jika ada, atau 0 untuk ALL IN)
      overtimeHours = isAllIn ? 0 : (attendance.overtimeHours || 0);
    } else {
      // Mode Otomatis — batas per-bulan butuh total lembur bulan berjalan di luar record ini.
      let monthSoFar = 0;
      if (otSettings.otMaxPerMonth > 0) {
        const monthStart = new Date(Date.UTC(calDate.getUTCFullYear(), calDate.getUTCMonth(), 1));
        const monthEnd = new Date(monthStart);
        monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1);
        const monthAgg = await prisma.attendance.aggregate({
          where: { employeeId, date: { gte: monthStart, lt: monthEnd }, id: { not: attendance.id } },
          _sum: { overtimeHours: true }
        });
        monthSoFar = monthAgg._sum.overtimeHours || 0;
      }
      overtimeHours = computeOvertimeHours({
        checkIn: attendance.checkIn, checkOut: now, dateObj: calDate,
        shiftStart, shiftEnd, restDay, effectiveShift, otSettings, timezoneOffset, monthSoFar,
      });
    }

    // Simpan foto selfie check-out terpisah (tidak menimpa checkinPhotoUrl / photoUrl masuk!)
    const savedCheckoutPhoto = saveAttendanceSelfie(photoData, attendance.employee?.employeeCode || employeeId, 'out');

    const updated = await prisma.attendance.update({
      where: { id: attendance.id },
      data: {
        checkOut: now,
        status: finalStatus,
        lateMinutes,
        overtimeHours,
        checkoutPhotoUrl: savedCheckoutPhoto || attendance.checkoutPhotoUrl || null,
        checkoutSimilarity: checkoutSimilarity ?? attendance.checkoutSimilarity ?? null,
        checkOutLat: parsedLat,
        checkOutLng: parsedLng,
        checkOutAccuracy: parsedAcc,
        gpsFlag,
        source: attendance.source || 'face_web'
      },
    });

    // Notifikasi lembur (jika diaktifkan di Pengaturan Shift & Overtime)
    const otNotificationEnabled = settingsList.find(s => s.key === 'otNotification')?.value === 'true';
    if (otNotificationEnabled && overtimeHours > 0) {
      await prisma.notification.create({
        data: {
          employeeId,
          title: 'Lembur Tercatat',
          message: `Lembur ${overtimeHours} jam berhasil tercatat hari ini.`,
        },
      }).catch(() => {});
    }

    res.json({ success: true, message: 'Checked out successfully', data: updated });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

/**
 * GET /api/attendance/summary
 */
const getSummary = async (req, res) => {
  try {
    const today = getUTCToday();
    const tomorrow = new Date(today);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

    const regularActiveWhere = {
      status: 'ACTIVE',
      ...nonBhlWhere(),
    };

    const totalEmployees = await prisma.employee.count({ where: regularActiveWhere });

    const todayRecords = await prisma.attendance.findMany({
      where: {
        date: { gte: today, lt: tomorrow },
        employee: regularActiveWhere,
      },
    });

    const present = todayRecords.filter(r => ['PRESENT', 'EARLY_DEPARTURE', 'HALF_DAY'].includes(r.status)).length;
    const late = todayRecords.filter(r => r.status === 'LATE').length;
    const mangkir = todayRecords.filter(r => r.status === 'MANGKIR').length;
    const cuti = todayRecords.filter(r => r.status === 'CUTI').length;
    const sakit = todayRecords.filter(r => r.status === 'SAKIT').length;
    const izin = todayRecords.filter(r => r.status === 'IZIN').length;
    const holiday = todayRecords.filter(r => r.status === 'HOLIDAY').length;
    const absent = Math.max(0, totalEmployees - present - late - mangkir - cuti - sakit - izin - holiday);
    const avgLateMinutes = late > 0
      ? Math.round(todayRecords.filter(r => r.status === 'LATE').reduce((sum, r) => sum + (r.lateMinutes || 0), 0) / late)
      : 0;

    res.json({
      success: true,
      data: { totalEmployees, present, late, mangkir, cuti, sakit, izin, holiday, absent, avgLateMinutes },
    });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

/**
 * GET /api/attendance/history/:empId
 */
const getHistory = async (req, res) => {
  try {
    const empId = parseInt(req.params.empId);
    const { month, year, startDate, endDate } = req.query;

    // Security: Prevent IDOR on history endpoint for non-admin/manager users
    if (req.user.role !== 'ADMIN' && req.user.role !== 'SUPER_ADMIN' && req.user.role !== 'MANAGER' && req.user.role !== 'DIREKTUR') {
      let authorized = empId === req.user.employeeId;
      if (!authorized) {
        const dbUser = await prisma.user.findUnique({ where: { id: req.user.id } });
        if (dbUser && dbUser.employeeId === empId) authorized = true;
      }
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'You are not authorized to view this employee\'s history.' });
      }
    }

    const where = { employeeId: empId };

    if (startDate && endDate) {
      where.date = {
        gte: parseJakartaDate(startDate),
        lte: getUTCEndOfDay(parseJakartaDate(endDate))
      };
    } else if (month && year) {
      const startStr = startOfMonthJakarta(year, month);
      const endStr = endOfMonthJakarta(year, month);
      where.date = {
        gte: parseJakartaDate(startStr),
        lte: getUTCEndOfDay(parseJakartaDate(endStr))
      };
    }

    const [records, settings, calendarRows, shiftOverrides, approvedLeaves] = await Promise.all([
      prisma.attendance.findMany({
        where,
        include: { employee: { include: { shift: true } } },
        orderBy: { date: 'asc' },
        take: 366,
      }),
      prisma.settings.findMany(),
      prisma.companyCalendar.findMany({ where: where.date ? { date: where.date } : {} }),
      prisma.employeeShiftOverride.findMany({
        where: {
          employeeId: empId,
          ...(where.date ? { startDate: { lte: where.date.lte }, endDate: { gte: where.date.gte } } : {}),
        },
        include: { shift: true },
      }),
      prisma.leaveRequest.findMany({
        where: {
          employeeId: empId,
          status: 'APPROVED',
          ...(where.date ? { startDate: { lte: where.date.lte }, endDate: { gte: where.date.gte } } : {}),
        },
      }),
    ]);

    const { penaltyRules: histPenaltyRules } = parsePenaltySettings(settings);
    const workingDays = (() => { try { return JSON.parse(settings.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();
    const isSatHalf = settings.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
    const satCo = settings.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';
    const calMap = new Map(calendarRows.map(c => [toJakartaDateString(c.date), c]));

    res.json({
      success: true,
      data: records.map(r => {
        const dStr = toJakartaDateString(r.date);
        const ovShift = shiftOverrides.find(ov => dStr >= toJakartaDateString(ov.startDate) && dStr <= toJakartaDateString(ov.endDate))?.shift || null;
        const effectiveShift = ovShift || r.employee?.shift || null;
        const calOv = calMap.get(dStr) || null;
        const isLibur = isRestDay(r.date, { workingDays, calendarOverride: calOv, effectiveShift });
        const approvedLeave = approvedLeaves.find(lv => dStr >= toJakartaDateString(lv.startDate) && dStr <= toJakartaDateString(lv.endDate));
        const effEndTime = getShiftEndForDate(effectiveShift, r.date, { isSaturdayHalfDay: isSatHalf, satCheckoutTime: satCo });

        const statusCategory = determineStatusCategory({
          dateStr: dStr,
          joinDate: r.employee?.joinDate,
          terminationDate: r.employee?.terminationDate,
          isTerminated: (r.employee?.status || '').toUpperCase() === 'TERMINATED',
          approvedLeaveType: approvedLeave?.type || null,
          isHoliday: isLibur,
          checkIn: r.checkIn,
          checkOut: r.checkOut,
          lateMinutes: r.lateMinutes || 0,
          rawStatus: r.status,
          shiftStartTime: effectiveShift?.startTime || '08:00',
          shiftEndTime: effEndTime
        });

        const checkInFmt = r.checkIn ? r.checkIn.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta', hour12: false }) : '-- : --';
        const checkOutFmt = r.checkOut ? r.checkOut.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta', hour12: false }) : '-- : --';

        return {
          day: r.date.getUTCDate().toString().padStart(2, '0'),
          weekday: r.date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
          date: r.date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }),
          rawDate: r.date,
          checkIn: checkInFmt,
          checkOut: checkOutFmt,
          in: checkInFmt,
          out: checkOutFmt,
          status: isLibur && !r.checkIn && !r.checkOut && ['ABSENT', 'MANGKIR'].includes(r.status) ? 'HOLIDAY' : r.status,
          statusCategory,
          overtimeHours: r.overtimeHours || 0,
          lateMinutes: (r.status === 'MANGKIR' || r.status === 'MISSING')
            ? ((r.lateMinutes || 0) > 0 ? r.lateMinutes : (!r.checkIn ? histPenaltyRules.rule1Minutes : histPenaltyRules.rule3Minutes))
            : r.lateMinutes,
        };
      }),
    });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

// Global progress store for attendance import
// Database-backed progress tracking helpers (C3 Fix)
const updateImportProgress = async (jobId, progress, phase, detail) => {
  const key = `job_progress_${jobId}`;
  const value = JSON.stringify({ progress, phase, detail, updatedAt: new Date() });
  await prisma.settings.upsert({
    where: { key },
    update: { value },
    create: { key, value }
  });
};

const getImportProgressFromDb = async (jobId) => {
  const key = `job_progress_${jobId}`;
  const record = await prisma.settings.findUnique({ where: { key } });
  if (!record) return null;
  try {
    return JSON.parse(record.value);
  } catch (e) {
    return null;
  }
};

const deleteImportProgress = async (jobId) => {
  const key = `job_progress_${jobId}`;
  await prisma.settings.deleteMany({ where: { key } });
};

/**
 * GET /api/attendance/import-progress
 * Poll the progress of an attendance import job
 */
const getImportProgress = async (req, res) => {
  const { jobId } = req.query;
  if (!jobId) {
    return res.json({ success: true, progress: 0, phase: 'idle', detail: '' });
  }
  const p = await getImportProgressFromDb(jobId);
  if (!p) {
    return res.json({ success: true, progress: 0, phase: 'idle', detail: '' });
  }
  res.json({ success: true, ...p });
};

/**
 * POST /api/attendance/import
 * Import attendance from fingerprint machine Excel
 * Excel columns: Department, Name, No., Date/Time, Status(C/In|C/Out), Location ID, ID Number, VerifyCode, CardNo
 */
const importFromExcel = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }

    const jobId = req.query.jobId || `att_${Date.now()}`;
    const updateProgress = async (progress, phase, detail) => {
      await updateImportProgress(jobId, progress, phase, detail);
    };
    await updateProgress(5, 'reading', 'Membaca file Excel...');

    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });

    if (rows.length < 2) {
      return res.status(400).json({ success: false, message: 'File is empty or has no data rows' });
    }

    // Detect column mapping from header row (dukung 1 kolom Date/Time maupun 2 kolom terpisah Date + Time dari template resmi)
    const header = rows[0].map(h => (h || '').toString().trim().toLowerCase());
    const colMap = {
      department: header.findIndex(h => h.includes('department')),
      name: header.findIndex(h => h === 'name' || h === 'nama'),
      no: header.findIndex(h => h === 'no.' || h === 'no'),
      dateTime: header.findIndex(h => h.includes('date') || h.includes('tanggal') || h.includes('time')),
      time: header.findIndex((h, idx) => idx !== header.findIndex(x => x.includes('date') || x.includes('tanggal')) && (h.includes('time') || h.includes('jam') || h.includes('waktu'))),
      status: header.findIndex(h => h.includes('status')),
      locationId: header.findIndex(h => h.includes('location')),
      idNumber: header.findIndex(h => h.includes('id number') || h.includes('idnumber') || h.includes('id num') || h === 'nik'),
      verifyCode: header.findIndex(h => h.includes('verify')),
      cardNo: header.findIndex(h => h.includes('card')),
    };

    if (colMap.dateTime === -1 || colMap.status === -1) {
      return res.status(400).json({ success: false, message: 'Cannot detect Date/Time or Status column in Excel' });
    }
    if (colMap.idNumber === -1 && colMap.name === -1) {
      return res.status(400).json({ success: false, message: 'Cannot detect ID Number or Name column for employee matching' });
    }

    console.log('[Import Debug] Column Mapping:', colMap);
    console.log('[Import Debug] Total Rows found:', rows.length - 1);
    await updateProgress(10, 'parsing', `Membaca ${rows.length - 1} baris data...`);
    // Parse all data rows
    const dataRows = rows.slice(1).filter(r => r && r.length > 0);
    
    // Group by employee+date
    const grouped = {};
    const unmatchedNames = new Set();
    
    let imported = 0;
    const errors = [];

    // Pre-fetch all employees (urut pencocokan aman: NIK → PIN/fingerPrintId → Nama persis yang UNIK)
    const allEmployees = await prisma.employee.findMany({
      select: { id: true, employeeCode: true, fingerPrintId: true, idNumber: true, name: true, status: true, shift: true },
    });
    const empByCode = {};
    const empByFp = {};
    const nameGroups = new Map();
    const preferEmp = (cur, cand) => {
      if (!cur) return cand;
      const ca = cur.status === 'ACTIVE', na = cand.status === 'ACTIVE';
      if (ca !== na) return ca ? cur : cand;
      return cur.id <= cand.id ? cur : cand;
    };
    allEmployees.forEach(e => {
      if (e.employeeCode) empByCode[e.employeeCode.toString().trim()] = preferEmp(empByCode[e.employeeCode.toString().trim()], e);
      if (e.idNumber) empByCode[e.idNumber.toString().trim()] = preferEmp(empByCode[e.idNumber.toString().trim()], e);
      if (e.fingerPrintId) empByFp[e.fingerPrintId.toString().trim()] = preferEmp(empByFp[e.fingerPrintId.toString().trim()], e);
      const nk = e.name.toLowerCase().trim();
      if (!nameGroups.has(nk)) nameGroups.set(nk, []);
      nameGroups.get(nk).push(e);
    });
    // Fallback nama HANYA diizinkan bila nama benar-benar unik (tidak kembar antar karyawan aktif)
    const empByUniqueName = {};
    for (const [nk, list] of nameGroups.entries()) {
      const activeList = list.filter(e => e.status !== 'TERMINATED');
      const pool = activeList.length > 0 ? activeList : list;
      if (pool.length === 1) {
        empByUniqueName[nk] = pool[0];
      }
    }

    // Fetch global settings and overrides for Excel import
    const settingsList = await prisma.settings.findMany();
    const { penaltyRules, roundingConfig } = parsePenaltySettings(settingsList);
    const isSaturdayHalfDay = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
    const satCheckoutTime = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';
    const globalGracePeriod = parseInt(settingsList.find(s => s.key === 'gracePeriod')?.value || '15', 10);
    const workingDays = (() => { try { return JSON.parse(settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();

    const allOverrides = await prisma.employeeShiftOverride.findMany({
      include: { shift: true }
    });
    const overrideMap = new Map();
    for (const ov of allOverrides) {
      let d = new Date(ov.startDate);
      const endD = new Date(ov.endDate);
      while (d <= endD) {
        const dStr = `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
        overrideMap.set(`${ov.employeeId}_${dStr}`, ov.shift);
        d.setUTCDate(d.getUTCDate() + 1);
      }
    }

    await updateProgress(15, 'matching', `Mencocokkan baris dengan data karyawan...`);

    let minDateMs = Infinity;
    let maxDateMs = -Infinity;

    // 2. GROUP RAW EXCEL DATA DYNAMICALLY
    for (const row of dataRows) {
      if (!row || row.length < 3) continue;
      const rawStatus = (row[colMap.status] || row[3] || '').toString().trim().toLowerCase();
      const rawId = (colMap.idNumber !== -1 ? row[colMap.idNumber] : (row[4] || '')).toString().trim();
      const rawNo = (colMap.no !== -1 ? row[colMap.no] : '').toString().trim();
      const rawName = (colMap.name !== -1 ? row[colMap.name] : (row[1] || '')).toString().trim();
      
      let rawDateTime = row[colMap.dateTime] !== undefined ? row[colMap.dateTime] : row[2];
      const rawSeparateTime = colMap.time !== -1 ? row[colMap.time] : undefined;
      if (rawDateTime === undefined || rawDateTime === null) continue;

      // Mesin ZKTeco mengekspor WALL-CLOCK lokal (WIB). Bangun instan UTC secara EKSPLISIT
      // (WIB=UTC+7 tetap) agar penyimpanan & bucket tanggal tidak bergantung pada TZ proses.
      const WIB_OFFSET_H = 7;
      let eventTime;
      // Handle Excel Date Serial Number vs String (termasuk kolom Date + Time terpisah dari template)
      if (typeof rawDateTime === 'number') {
        let serial = rawDateTime;
        if (typeof rawSeparateTime === 'number' && rawSeparateTime >= 0 && rawSeparateTime < 1) {
          serial = Math.floor(rawDateTime) + rawSeparateTime;
        }
        const wibMs = Math.round((serial - 25569) * 86400 * 1000);
        const w = new Date(wibMs); // komponen UTC dari w = wall-clock WIB
        let hh = w.getUTCHours(), mm = w.getUTCMinutes(), ss = w.getUTCSeconds();
        if (typeof rawSeparateTime === 'string' && rawSeparateTime.includes(':')) {
          const tp = rawSeparateTime.trim().split(':');
          hh = parseInt(tp[0], 10) || 0;
          mm = parseInt(tp[1], 10) || 0;
          ss = parseInt(tp[2], 10) || 0;
        }
        eventTime = new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), hh - WIB_OFFSET_H, mm, ss));
      } else {
        rawDateTime = rawDateTime.toString().trim();
        if (rawSeparateTime !== undefined && rawSeparateTime !== null && String(rawSeparateTime).trim() !== '' && !rawDateTime.includes(':')) {
          if (typeof rawSeparateTime === 'number' && rawSeparateTime >= 0 && rawSeparateTime < 1) {
            const totalSec = Math.round(rawSeparateTime * 86400);
            const th = Math.floor(totalSec / 3600);
            const tm = Math.floor((totalSec % 3600) / 60);
            const ts = totalSec % 60;
            rawDateTime = `${rawDateTime} ${String(th).padStart(2, '0')}:${String(tm).padStart(2, '0')}:${String(ts).padStart(2, '0')}`;
          } else {
            rawDateTime = `${rawDateTime} ${String(rawSeparateTime).trim()}`;
          }
        }
        if (rawDateTime.includes('/')) {
           const parts = rawDateTime.split(/\s+/);
           const dateParts = parts[0].split('/');
           const m = parseInt(dateParts[0]);
           const d = parseInt(dateParts[1]);
           const y = parseInt(dateParts[2]) < 100 ? parseInt(dateParts[2]) + 2000 : parseInt(dateParts[2]);

           let hours = 0, minutes = 0, seconds = 0;
           if (parts[1]) {
             const timeParts = parts[1].split(':');
             hours = parseInt(timeParts[0]);
             minutes = parseInt(timeParts[1]);
             seconds = parseInt(timeParts[2] || 0);
             const ampm = (parts[2] || '').toUpperCase();
             if (ampm === 'PM' && hours < 12) hours += 12;
             if (ampm === 'AM' && hours === 12) hours = 0;
           }
           eventTime = new Date(Date.UTC(y, m - 1, d, hours - WIB_OFFSET_H, minutes, seconds));
        } else {
           // Parse ISO-like "YYYY-MM-DD HH:mm[:ss]" secara eksplisit sebagai WIB
           const isoMatch = rawDateTime.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
           if (isoMatch) {
             const y = parseInt(isoMatch[1], 10);
             const m = parseInt(isoMatch[2], 10);
             const d = parseInt(isoMatch[3], 10);
             const hh = parseInt(isoMatch[4] || '0', 10);
             const mm = parseInt(isoMatch[5] || '0', 10);
             const ss = parseInt(isoMatch[6] || '0', 10);
             eventTime = new Date(Date.UTC(y, m - 1, d, hh - WIB_OFFSET_H, mm, ss));
           } else {
             eventTime = new Date(rawDateTime);
           }
        }
      }

      if (isNaN(eventTime.getTime())) continue;

      // Track min/max for dynamic padding
      if (eventTime.getTime() < minDateMs) minDateMs = eventTime.getTime();
      if (eventTime.getTime() > maxDateMs) maxDateMs = eventTime.getTime();

      // Komponen wall-clock WIB (lepas dari TZ proses) untuk bucket tanggal & klasifikasi masuk/pulang.
      const wp = getJakartaTimeParts(eventTime);
      const y = wp.year;
      const m = wp.month;
      const d = wp.day;
      const hours = wp.hour;

      let emp = (rawId && empByCode[rawId])
        || (rawNo && empByFp[rawNo])
        || (rawId && empByFp[rawId])
        || (rawName && empByUniqueName[rawName.toLowerCase()]);
      if (!emp) {
        const identifier = rawId ? `${rawName} (NIK: ${rawId})` : (rawNo ? `${rawName} (PIN: ${rawNo})` : rawName);
        if (identifier.trim()) unmatchedNames.add(identifier);
        continue;
      }

      // CONSTRUCT DATE STRING (YYYY-MM-DD) + petakan checkout pagi shift malam ke H-1 (selaras deviceSync)
      let dateOnlyStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const prevD = new Date(Date.UTC(y, m - 1, d - 1));
      const prevDateStr = `${prevD.getUTCFullYear()}-${String(prevD.getUTCMonth() + 1).padStart(2, '0')}-${String(prevD.getUTCDate()).padStart(2, '0')}`;
      const candidateShift = (hours < 12 && overrideMap.get(`${emp.id}_${prevDateStr}`))
        || overrideMap.get(`${emp.id}_${dateOnlyStr}`)
        || emp.shift;
      if (candidateShift && candidateShift.startTime && candidateShift.endTime) {
        const [csH, csM] = candidateShift.startTime.split(':').map(Number);
        const [ceH, ceM] = candidateShift.endTime.split(':').map(Number);
        if ((ceH * 60 + ceM) < (csH * 60 + csM) && hours < 12) {
          dateOnlyStr = prevDateStr;
        }
      }
      const groupKey = `${emp.id}|${dateOnlyStr}`;

      if (!grouped[groupKey]) {
        grouped[groupKey] = { employeeId: emp.id, employee: emp, date: dateOnlyStr, checkIn: null, checkOut: null };
      }

      // C4 FIX: Use shift midpoint instead of fragile hours < 12 heuristic
      const rosterShift = overrideMap.get(`${emp.id}_${dateOnlyStr}`);
      const effectiveShift = rosterShift || emp.shift || null;

      const empShiftStart = effectiveShift?.startTime || '08:00';
      let empShiftEnd = effectiveShift?.endTime || '17:00';
      
      const dayOfWeek = wp.weekday; // 0 = Sunday, 6 = Saturday (WIB)
      if (dayOfWeek === 6) {
        const satType = effectiveShift?.saturdayType || (isSaturdayHalfDay ? 'HALF_DAY' : 'FULL_DAY');
        if (satType === 'HALF_DAY') {
          empShiftEnd = effectiveShift?.saturdayEndTime || satCheckoutTime;
        }
      }

      const [sH, sM] = empShiftStart.split(':').map(Number);
      const [eH, eM] = empShiftEnd.split(':').map(Number);
      const shiftStartMinutes = sH * 60 + sM;
      let shiftEndMinutes = eH * 60 + eM;

      if (shiftEndMinutes < shiftStartMinutes) {
        shiftEndMinutes += 24 * 60; // Handle night shift crossing midnight
      }

      const midpointMinutes = Math.floor((shiftStartMinutes + shiftEndMinutes) / 2);
      const scanHour = wp.hour;
      const scanMinute = wp.minute;
      let scanMinutes = scanHour * 60 + scanMinute;
      
      if (shiftEndMinutes > 1440 && scanMinutes < shiftStartMinutes - 6 * 60) {
        scanMinutes += 24 * 60; // night shift mornings scanMinutes adjust
      }

      let rawVerifyCode = 1;
      if (colMap.verifyCode !== -1 && row[colMap.verifyCode] !== undefined) {
        const val = row[colMap.verifyCode];
        const num = parseInt(val, 10);
        if (!isNaN(num)) {
          rawVerifyCode = num;
        } else {
          rawVerifyCode = String(val).trim();
        }
      }

      if (rawStatus.includes('in') || (!rawStatus.includes('out') && scanMinutes <= midpointMinutes)) {
        if (!grouped[groupKey].checkIn || eventTime < grouped[groupKey].checkIn) {
          grouped[groupKey].checkIn = eventTime;
          grouped[groupKey].checkInVerifyCode = rawVerifyCode;
        }
      } else {
        if (!grouped[groupKey].checkOut || eventTime > grouped[groupKey].checkOut) {
          grouped[groupKey].checkOut = eventTime;
          grouped[groupKey].checkOutVerifyCode = rawVerifyCode;
        }
      }
    }
    // 3. GENERATE FULL SEQUENCE (Dynamic Range from Min to Max dalam kalender Asia/Jakarta)
    if (minDateMs === Infinity || maxDateMs === -Infinity) {
      return res.status(400).json({ success: false, message: 'No valid attendance records found in the Excel file.' });
    }

    const minDateStr = toJakartaDateString(new Date(minDateMs));
    const maxDateStr = toJakartaDateString(new Date(maxDateMs));
    const minDate = parseJakartaDate(minDateStr);
    const maxDate = getUTCEndOfDay(parseJakartaDate(maxDateStr));
    const padDateList = eachDateInRange(minDateStr, maxDateStr);

    const employeesInvolved = [...new Set(Object.values(grouped).map(g => g.employeeId))];

    for (const empId of employeesInvolved) {
      const emp = allEmployees.find(e => e.id === empId);
      for (const dateStr of padDateList) {
        const key = `${empId}|${dateStr}`;
        if (!grouped[key]) {
          grouped[key] = { employeeId: empId, employee: emp, date: dateStr, checkIn: null, checkOut: null };
        }
      }
    }

    // Pre-fetch existing attendance & CompanyCalendar dalam rentang tanggal
    const [existingRecords, calendarRows] = await Promise.all([
      prisma.attendance.findMany({
        where: {
          employeeId: { in: employeesInvolved },
          date: { gte: minDate, lte: maxDate }
        }
      }),
      prisma.companyCalendar.findMany({
        where: { date: { gte: minDate, lte: maxDate } }
      })
    ]);

    const existingMap = new Map();
    for (const rec of existingRecords) {
      const dateStr = toJakartaDateString(rec.date);
      existingMap.set(`${rec.employeeId}_${dateStr}`, rec);
    }
    const importCalMap = new Map();
    for (const c of calendarRows) {
      importCalMap.set(toJakartaDateString(c.date), c);
    }

    // 4. PREPARE ALL ENTRIES TO SAVE
    const totalEntries = Object.keys(grouped).length;
    let processedEntries = 0;
    await updateProgress(30, 'saving', `Menyimpan 0/${totalEntries} data ke database...`);

    const entriesToSave = [];

    for (const [key, entry] of Object.entries(grouped)) {
      try {
        const [y, m, d] = entry.date.split('-').map(Number);
        const dateObj = new Date(Date.UTC(y, m - 1, d, 0, 0, 0)); 
        const dateStr = toJakartaDateString(dateObj);

        const emp = entry.employee;
        const rosterShift = overrideMap.get(`${emp.id}_${entry.date}`);
        const effectiveShift = rosterShift || emp.shift || null;

        const shiftStart = effectiveShift?.startTime || '08:00';
        const shiftEnd = getShiftEndForDate(effectiveShift, dateObj, { isSaturdayHalfDay, satCheckoutTime });
        const gracePeriod = effectiveShift ? effectiveShift.gracePeriod : globalGracePeriod;
        const calendarOverride = importCalMap.get(dateStr) || null;
        const restDay = isRestDay(dateObj, { workingDays, calendarOverride, effectiveShift });

        // Proteksi penuh (selaras deviceSync.isProtected): JANGAN timpa Cuti/Sakit/Izin/Holiday/Half_Day atau Koreksi HRD
        const existingRecord = existingMap.get(`${entry.employeeId}_${dateStr}`);
        if (existingRecord && isProtectedAttendance(existingRecord)) {
          processedEntries++;
          continue;
        }

        // ── Merge anti-tindih: pertahankan jam MASUK paling awal & jam PULANG paling akhir lintas sumber ──
        let mergedCheckIn = entry.checkIn || null;
        let mergedCheckOut = entry.checkOut || null;
        if (existingRecord) {
          if (existingRecord.checkIn && (!mergedCheckIn || existingRecord.checkIn < mergedCheckIn)) {
            mergedCheckIn = existingRecord.checkIn;
          }
          if (existingRecord.checkOut && (!mergedCheckOut || existingRecord.checkOut > mergedCheckOut)) {
            mergedCheckOut = existingRecord.checkOut;
          }
        }

        const { lateMinutes, status } = evaluateAttendance({
          checkIn: mergedCheckIn, checkOut: mergedCheckOut, dateObj,
          shiftStart, shiftEnd, gracePeriod, penaltyRules, roundingConfig, restDay,
        });

        // Mode: semua rekam dari mesin diseragamkan ke 'Fingered' (tidak ada Pinned/Carded/Face Machine)
        const machineHasPunch = !!(entry.checkIn || entry.checkOut);
        const finalMode = machineHasPunch ? 'Fingered' : (existingRecord?.mode || 'Fingered');

        // Tandai "orphan punch": hanya ada satu sidik (masuk saja / pulang saja) — tidak memakai kata "HRD" agar tidak memblokir merge sync berikutnya
        const isOrphanPunch = (!!mergedCheckIn) !== (!!mergedCheckOut);
        const anomalyNote = (isOrphanPunch && status !== 'PRESENT' && status !== 'LATE')
          ? `ANOMALI: hanya 1 rekam sidik (${mergedCheckIn ? 'masuk' : 'pulang'} saja) — perlu ditinjau`
          : null;

        entriesToSave.push({
          employeeId: entry.employeeId,
          dateObj,
          checkIn: mergedCheckIn,
          checkOut: mergedCheckOut,
          status,
          lateMinutes,
          mode: finalMode,
          notes: anomalyNote,
          hasExisting: !!existingRecord,
          existingId: existingRecord?.id,
          key
        });
      } catch (err) {
        errors.push(`${key}: ${err.message}`);
        processedEntries++;
      }
    }

    // 5. UPSERT ALL RECORDS IN CHUNKS
    const chunkSize = 200;
    for (let i = 0; i < entriesToSave.length; i += chunkSize) {
      const chunk = entriesToSave.slice(i, i + chunkSize);
      
      try {
        await prisma.$transaction(async (tx) => {
          for (const item of chunk) {
            if (item.hasExisting) {
              await tx.attendance.update({
                where: { id: item.existingId },
                data: {
                  checkIn: item.checkIn,
                  checkOut: item.checkOut,
                  status: item.status,
                  lateMinutes: item.lateMinutes,
                  mode: item.mode,
                  ...(item.notes ? { notes: item.notes } : {})
                }
              });
            } else {
              await tx.attendance.create({
                data: {
                  employeeId: item.employeeId,
                  date: item.dateObj,
                  checkIn: item.checkIn,
                  checkOut: item.checkOut,
                  status: item.status,
                  lateMinutes: item.lateMinutes,
                  mode: item.mode,
                  ...(item.notes ? { notes: item.notes } : {})
                }
              });
            }
            imported++;
            processedEntries++;
          }
        });

        const pct = Math.round(30 + (processedEntries / totalEntries) * 65);
        await updateProgress(pct, 'saving', `Menyimpan ${processedEntries}/${totalEntries} data ke database...`);
      } catch (err) {
        // Log transaction error and track them
        chunk.forEach(item => {
          errors.push(`${item.key}: Transaction chunk failed: ${err.message}`);
          processedEntries++;
        });
      }
    }

    await updateProgress(98, 'finalizing', 'Menyelesaikan import...');

    const unmatchedList = Array.from(unmatchedNames);
    const unmatchedCount = unmatchedList.length;

    await updateProgress(100, 'done', 'Import selesai!');

    res.json({
      success: true,
      jobId,
      message: `Import Selesai: ${imported} data berhasil diproses otomatis.${unmatchedCount > 0 ? ` ${unmatchedCount} karyawan tidak ditemukan di sistem.` : ''}${errors.length > 0 ? ` ${errors.length} error.` : ''}`,
      data: {
        totalRows: dataRows.length,
        imported,
        unmatchedCount,
        unmatched: unmatchedList,
        errorCount: errors.length,
        errors: errors.slice(0, 20),
      },
    });

    // Clean up progress after 30s from DB (C3 Fix)
    setTimeout(async () => { 
      try {
        await deleteImportProgress(jobId); 
      } catch (e) {
        console.error(`[Import] Failed to cleanup job progress: ${e.message}`);
      }
    }, 30000);
  } catch (err) {
    console.error('Import attendance error:', err);
    handleControllerError(res, err, 'attendanceController');
  }
};

/**
 * POST /api/attendance/recalculate
 * Recalculate lateness for a date range based on CURRENT shifts
 */
const recalculate = async (req, res) => {
  try {
    const { startDate, endDate } = req.body;
    const start = new Date(startDate);
    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);

    const settingsList = await prisma.settings.findMany();
    const { penaltyRules, roundingConfig } = parsePenaltySettings(settingsList);
    const isSaturdayHalfDay = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
    const satCheckoutTime = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';
    const globalGracePeriod = parseInt(settingsList.find(s => s.key === 'gracePeriod')?.value || '15', 10);
    const workingDays = (() => { try { return JSON.parse(settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();

    const overrides = await prisma.employeeShiftOverride.findMany({
      where: {
        startDate: { lte: end },
        endDate: { gte: start }
      },
      include: { shift: true }
    });

    const overrideMap = new Map();
    for (const ov of overrides) {
      let d = new Date(ov.startDate);
      const endD = new Date(ov.endDate);
      while (d <= endD) {
        const dStr = `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
        overrideMap.set(`${ov.employeeId}_${dStr}`, ov.shift);
        d.setUTCDate(d.getUTCDate() + 1);
      }
    }

    const [records, recalcCalendarRows] = await Promise.all([
      prisma.attendance.findMany({
        where: {
          date: { gte: start, lte: end },
          OR: [{ checkIn: { not: null } }, { checkOut: { not: null } }],
          status: { notIn: ['SAKIT', 'IZIN', 'CUTI', 'HOLIDAY', 'HALF_DAY'] },
          mode: { notIn: ['Koreksi HRD', 'Manual', 'Manual (SPL)', 'Manual (BHL)'] }
        },
        include: { employee: { include: { shift: true } } },
      }),
      prisma.companyCalendar.findMany({
        where: { date: { gte: start, lte: end } }
      })
    ]);
    const recalcCalMap = new Map(recalcCalendarRows.map(c => [toJakartaDateString(c.date), c]));

    let updatedCount = 0;
    for (const record of records) {
      if (isProtectedAttendance(record)) continue;
      const dateStr = toJakartaDateString(record.date);
      const rosterShift = overrideMap.get(`${record.employeeId}_${dateStr}`);
      const effectiveShift = rosterShift || record.employee.shift || null;

      const shiftStart = effectiveShift?.startTime || '08:00';
      const shiftEnd = getShiftEndForDate(effectiveShift, new Date(record.date), { isSaturdayHalfDay, satCheckoutTime });
      const gracePeriod = effectiveShift ? effectiveShift.gracePeriod : globalGracePeriod;
      const calendarOverride = recalcCalMap.get(dateStr) || null;
      const restDay = isRestDay(new Date(record.date), { workingDays, calendarOverride, effectiveShift });

      const { lateMinutes, status: finalStatus } = evaluateAttendance({
        checkIn: record.checkIn, checkOut: record.checkOut, dateObj: record.date,
        shiftStart, shiftEnd, gracePeriod, penaltyRules, roundingConfig, restDay,
      });
      
      // Update if status or lateMinutes changed
      if (record.status !== finalStatus || record.lateMinutes !== lateMinutes) {
        await prisma.attendance.update({
          where: { id: record.id },
          data: { status: finalStatus, lateMinutes }
        });
        updatedCount++;
      }
    }

    res.json({ 
      success: true, 
      message: `Recalculation complete. ${updatedCount} records updated.`,
      data: { totalChecked: records.length, updated: updatedCount }
    });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

/**
 * POST /api/attendance/swap-days
 * Swap/Move attendance data from one date to another date
 */
const swapDays = async (req, res) => {
  try {
    const { sourceDate, targetDate } = req.body;
    
    if (!sourceDate || !targetDate) {
      return res.status(400).json({ success: false, message: 'Source and Target dates are required' });
    }

    const sStart = parseUTCDate(sourceDate);
    const sEnd = new Date(sStart);
    sEnd.setUTCDate(sEnd.getUTCDate() + 1);
    
    const tStart = parseUTCDate(targetDate);
    const tEnd = new Date(tStart);
    tEnd.setUTCDate(tEnd.getUTCDate() + 1);
    const deltaMs = tStart.getTime() - sStart.getTime();
    const targetCalOverride = await prisma.companyCalendar.findFirst({ where: { date: tStart } });

    const sourceRecords = await prisma.attendance.findMany({
      where: { date: { gte: sStart, lt: sEnd } },
      include: { employee: { include: { shift: true } } }
    });

    if (sourceRecords.length === 0) {
      return res.status(404).json({ success: false, message: 'Tidak ada data absensi pada Tanggal Sumber.' });
    }

    let movedCount = 0;

    const settingsList = await prisma.settings.findMany();
    const { penaltyRules, roundingConfig } = parsePenaltySettings(settingsList);
    const isSaturdayHalfDay = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
    const satCheckoutTime = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';
    const globalGracePeriod = parseInt(settingsList.find(s => s.key === 'gracePeriod')?.value || '15', 10);
    const workingDays = (() => { try { return JSON.parse(settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();

    const overrides = await prisma.employeeShiftOverride.findMany({
      where: {
        startDate: { lte: tEnd },
        endDate: { gte: tStart }
      },
      include: { shift: true }
    });

    const overrideMap = new Map();
    for (const ov of overrides) {
      overrideMap.set(ov.employeeId, ov.shift);
    }

    await prisma.$transaction(async (tx) => {
      for (const src of sourceRecords) {
        if (!src.checkIn && !src.checkOut) {
          // If totally empty, just delete it so it stays clean
          await tx.attendance.delete({ where: { id: src.id } });
          continue;
        }

        let newCheckIn = src.checkIn ? new Date(src.checkIn.getTime() + deltaMs) : null;
        let newCheckOut = src.checkOut ? new Date(src.checkOut.getTime() + deltaMs) : null;

        const rosterShift = overrideMap.get(src.employeeId);
        const effectiveShift = rosterShift || src.employee.shift || null;

        const shiftStart = effectiveShift?.startTime || '08:00';
        const shiftEnd = getShiftEndForDate(effectiveShift, tStart, { isSaturdayHalfDay, satCheckoutTime });
        const gracePeriod = effectiveShift ? effectiveShift.gracePeriod : globalGracePeriod;
        const restDay = isRestDay(tStart, { workingDays, calendarOverride: targetCalOverride, effectiveShift });

        const { lateMinutes, status: newStatus } = evaluateAttendance({
          checkIn: newCheckIn, checkOut: newCheckOut, dateObj: tStart,
          shiftStart, shiftEnd, gracePeriod, penaltyRules, roundingConfig, restDay,
        });

        // Remove any conflicting records on target date
        await tx.attendance.deleteMany({
          where: { employeeId: src.employeeId, date: { gte: tStart, lt: tEnd } }
        });

        // Insert new moved record
        await tx.attendance.create({
          data: {
            employeeId: src.employeeId,
            date: tStart,
            checkIn: newCheckIn,
            checkOut: newCheckOut,
            status: newStatus,
            lateMinutes,
            overtimeHours: src.overtimeHours,
            mode: src.mode
          }
        });

        // Delete the original
        await tx.attendance.delete({ where: { id: src.id } });

        movedCount++;
      }
    }, {
      maxWait: 5000,
      timeout: 20000 // 20s timeout for mass moves
    });

    res.json({
      success: true,
      message: `Berhasil memindahkan ${movedCount} data absensi.`,
      data: { moved: movedCount }
    });
  } catch (err) {
    console.error('Swap Days Error:', err);
    handleControllerError(res, err, 'attendanceController');
  }
};

/**
 * GET /api/attendance/master-options
 * Get unique organizational options based on existing attendance records in a date range
 */
const getMasterOptions = async (req, res) => {
  try {
    const { period, date, startDate, endDate, dept, search } = req.query;
    const where = {};

    // 1. Logic for Date filtering (reuse from getAll)
    const now = new Date();
    if (period === 'Today' || (!period && !date && !startDate)) {
      const today = getUTCToday();
      const tomorrow = new Date(today);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      where.date = { gte: today, lt: tomorrow };
    } else if (period === 'This Week') {
      const startOfWeek = getUTCStartOfWeek(now);
      where.date = { gte: startOfWeek, lte: getUTCEndOfDay(toUTCMidnight(now)) };
    } else if (period === '7 days' || period === 'Last 7 Days' || period === '7Days') {
      const today = getUTCToday();
      const sevenDaysAgo = new Date(today);
      sevenDaysAgo.setUTCDate(sevenDaysAgo.getUTCDate() - 6);
      where.date = { gte: sevenDaysAgo, lte: getUTCEndOfDay(today) };
    } else if (period === 'This Month') {
      const startOfMonth = getUTCStartOfMonth(now);
      where.date = { gte: startOfMonth, lte: getUTCEndOfDay(toUTCMidnight(now)) };
    } else if (period === 'Last Month' || period === 'LastMonth') {
      const nowJakarta = getJakartaParts(now);
      let lmYear = nowJakarta.year;
      let lmMonth = nowJakarta.month - 1;
      if (lmMonth === 0) {
        lmMonth = 12;
        lmYear -= 1;
      }
      const lmStartStr = startOfMonthJakarta(lmYear, lmMonth);
      const lmEndStr = endOfMonthJakarta(lmYear, lmMonth);
      const startOfLastMonth = parseJakartaDate(lmStartStr);
      const endOfLastMonth = parseJakartaDate(lmEndStr);
      where.date = { gte: startOfLastMonth, lte: getUTCEndOfDay(endOfLastMonth) };
    } else if (period === 'Custom' && startDate && endDate) {
      const start = parseJakartaDate(startDate) || toUTCMidnight(new Date(startDate));
      const endBase = parseJakartaDate(endDate) || toUTCMidnight(new Date(endDate));
      const end = getUTCEndOfDay(endBase);
      where.date = { gte: start, lte: end };
    } else if (date) {
      const d = new Date(date);
      const start = toUTCMidnight(d);
      const next = new Date(start);
      next.setUTCDate(next.getUTCDate() + 1);
      where.date = { gte: start, lt: next };
    }

    // 2. Query Employees who have attendance in the range
    // Optimization: Use 'distinct' to get unique combinations directly from DB
    const employeeWhere = {
      attendance: { some: where },
      status: 'ACTIVE'
    };

    const masterDeptList = (Array.isArray(dept) ? dept : (dept && dept !== 'All' ? dept.split(',').map(s => s.trim()).filter(Boolean) : []));
    if (masterDeptList.length === 1) {
      employeeWhere.department = { name: { equals: masterDeptList[0], mode: 'insensitive' } };
    } else if (masterDeptList.length > 1) {
      employeeWhere.department = { name: { in: masterDeptList, mode: 'insensitive' } };
    }
    if (search && search.trim()) {
      employeeWhere.name = { contains: search.trim(), mode: 'insensitive' };
    }

    const employees = await prisma.employee.findMany({
      where: employeeWhere,
      select: {
        department: { select: { id: true, name: true } },
        section: true,
        position: true,
        attendance: {
          where: where,
          select: { status: true }
        }
      },
      distinct: ['departmentId', 'section', 'position']
    });

    // 3. Flatten and unique for response
    const departmentsMap = new Map();
    const sectionsSet = new Set();
    const positionsSet = new Set();
    const statusesSet = new Set();

    const attendanceRecords = await prisma.attendance.findMany({
      where: where,
      select: { status: true, checkIn: true, checkOut: true }
    });

    attendanceRecords.forEach(a => {
      if (a.status) statusesSet.add(a.status);
    });
    statusesSet.add('BELUM_ABSEN');
    statusesSet.add('TIDAK_HADIR');

    employees.forEach(e => {
      if (e.department) departmentsMap.set(e.department.id, e.department.name);
      if (e.section) sectionsSet.add(e.section);
      if (e.position) positionsSet.add(e.position);
    });

    res.json({
      success: true,
      data: {
        departments: Array.from(departmentsMap.entries()).map(([id, name]) => ({ id, name })),
        sections: Array.from(sectionsSet).filter(Boolean).sort(),
        positions: Array.from(positionsSet).filter(Boolean).sort(),
        statuses: Array.from(statusesSet).filter(Boolean).sort(),
      }
    });
  } catch (err) {
    console.error('Error fetching attendance options:', err);
    handleControllerError(res, err, 'attendanceController');
  }
};

/**
 * POST /api/attendance/manual
 */
const createManual = async (req, res) => {
  try {
    const { employeeId, date, status, notes } = req.body;

    if (!employeeId || !date || !status) {
      return res.status(400).json({ success: false, message: 'Employee, date, and status are required' });
    }

    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: `Invalid status. Must be one of: ${VALID_STATUSES.join(', ')}` });
    }

    const employee = await prisma.employee.findUnique({ where: { id: parseInt(employeeId) } });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    const [y, m, d] = date.split('-').map(Number);
    const dateObj = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));

    const record = await prisma.attendance.upsert({
      where: { employeeId_date: { employeeId: parseInt(employeeId), date: dateObj } },
      update: { status, notes, mode: 'Manual' },
      create: { employeeId: parseInt(employeeId), date: dateObj, status, notes, mode: 'Manual' },
    });

    res.json({ success: true, message: 'Attendance record created/updated manually', data: record });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

const downloadTemplate = async (req, res) => {
  try {
    const workbook = XLSX.utils.book_new();
    const worksheetData = [
      ['ID Number', 'Name', 'Date (YYYY-MM-DD)', 'Time (HH:mm)', 'Status (In/Out)'],
      ['14059', 'M. Faizal Akbar', '2026-04-01', '08:00', 'In'],
      ['14059', 'M. Faizal Akbar', '2026-04-01', '17:00', 'Out']
    ];
    const worksheet = XLSX.utils.aoa_to_sheet(worksheetData);
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Template');
    
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=attendance_template.xlsx');
    res.send(buffer);
  } catch (err) {
    console.error('Download error:', err.message);
    handleControllerError(res, err, 'attendanceController');
  }
};

const update = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, notes, overtimeHours, checkInTime, checkOutTime, lateMinutes, attachment, employeeCode, date } = req.body;
    
    const validStatuses = ['PRESENT', 'LATE', 'ABSENT', 'MANGKIR', 'SAKIT', 'IZIN', 'CUTI', 'HOLIDAY', 'HALF_DAY', 'EARLY_DEPARTURE'];
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }

    let oldRecord;
    let isCreateNew = false;
    const isPadded = id.startsWith('pad-') || id.startsWith('virtual_') || isNaN(parseInt(id));

    if (isPadded) {
      let targetEmpCode = employeeCode;
      let targetDateStr = date;
      if (id.startsWith('virtual_')) {
        const parts = id.split('_');
        if (!targetDateStr && parts[2]) targetDateStr = parts[2];
        if (!targetEmpCode && parts[1]) {
          const empFound = await prisma.employee.findUnique({ where: { id: parseInt(parts[1]) } });
          if (empFound) targetEmpCode = empFound.employeeCode;
        }
      } else if (id.startsWith('pad-')) {
        // Format dari MonthlyMatrix: pad-<nik>-<YYYY-MM-DD>
        const m = id.match(/^pad-(.+)-(\d{4}-\d{2}-\d{2})$/);
        if (m) {
          if (!targetEmpCode) targetEmpCode = m[1];
          if (!targetDateStr) targetDateStr = m[2];
        }
      }

      if (!targetEmpCode || !targetDateStr) {
        return res.status(400).json({ success: false, message: 'Employee code and date are required for padded/virtual records' });
      }
      const employee = await prisma.employee.findUnique({
        where: { employeeCode: targetEmpCode },
        include: { shift: true }
      });
      if (!employee) {
        return res.status(404).json({ success: false, message: 'Employee not found' });
      }

      const targetDate = parseJakartaDate(targetDateStr) || toUTCMidnight(new Date(targetDateStr));
      // Cek apakah record sebenarnya sudah ada di database (mencegah P2002 Unique constraint error)
      const existingInDb = await prisma.attendance.findUnique({
        where: { employeeId_date: { employeeId: employee.id, date: targetDate } },
        include: { employee: { include: { shift: true } } }
      });

      if (existingInDb) {
        oldRecord = existingInDb;
        isCreateNew = false;
      } else {
        isCreateNew = true;
        oldRecord = {
          id: null,
          date: targetDate,
          status: 'ABSENT',
          checkIn: null,
          checkOut: null,
          lateMinutes: 0,
          overtimeHours: 0,
          employee
        };
      }
    } else {
      oldRecord = await prisma.attendance.findUnique({
        where: { id: parseInt(id) },
        include: { employee: { include: { shift: true } } }
      });
      if (!oldRecord) {
         return res.status(404).json({ success: false, message: 'Record not found' });
      }
    }

    // Fetch global settings and overrides for recalculation
    const settingsList = await prisma.settings.findMany();
    const { penaltyRules: updatePenaltyRules, roundingConfig: updateRoundingConfig } = parsePenaltySettings(settingsList);
    const isSaturdayHalfDay = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
    const satCheckoutTime = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';
    const globalGracePeriod = parseInt(settingsList.find(s => s.key === 'gracePeriod')?.value || '15', 10);
    const workingDays = (() => { try { return JSON.parse(settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();
    const timezoneOffset = parseInt(settingsList.find(s => s.key === 'timezoneOffset')?.value || '420', 10);

    const recordCalDate = new Date(Date.UTC(oldRecord.date.getUTCFullYear(), oldRecord.date.getUTCMonth(), oldRecord.date.getUTCDate()));
    const [override, updateCalOverride] = await Promise.all([
      prisma.employeeShiftOverride.findFirst({
        where: {
          employeeId: oldRecord.employee.id,
          startDate: { lte: recordCalDate },
          endDate: { gte: recordCalDate }
        },
        include: { shift: true }
      }),
      prisma.companyCalendar.findFirst({ where: { date: recordCalDate } })
    ]);
    const effectiveShift = override?.shift || oldRecord.employee?.shift || null;
    
    const updateData = {};
    if (status) updateData.status = status;
    if (notes !== undefined) updateData.notes = notes || null;
    if (overtimeHours !== undefined) updateData.overtimeHours = parseFloat(overtimeHours) || 0;
    
    // Process Lateness Waiver
    if (lateMinutes !== undefined) {
      updateData.lateMinutes = parseInt(lateMinutes, 10);
    }

    // Process File Attachment (Correction Form / Doc)
    if (attachment !== undefined) {
      updateData.photoUrl = attachment || null;
    }

    const baseDate = new Date(recordCalDate);

    // Manual Time Update Parsing (Timezone-agnostic conversion from WIB to UTC)
    if (checkInTime !== undefined) {
      if (!checkInTime) {
        updateData.checkIn = null;
      } else {
        const [h, m] = checkInTime.split(':').map(Number);
        updateData.checkIn = new Date(baseDate.getTime() + (h * 60 + m - timezoneOffset) * 60000);
      }
    }
    
    if (checkOutTime !== undefined) {
      if (!checkOutTime) {
        updateData.checkOut = null;
      } else {
        const [h, m] = checkOutTime.split(':').map(Number);
        let coDate = new Date(baseDate.getTime() + (h * 60 + m - timezoneOffset) * 60000);
        const refIn = 'checkIn' in updateData ? updateData.checkIn : oldRecord.checkIn;
        if (refIn && coDate <= refIn) {
          coDate = new Date(coDate.getTime() + 86400000); // shift malam lintas tengah malam
        }
        updateData.checkOut = coDate;
      }
    }

    // Automatically recalculate status and lateness if times are changed and status is not explicitly set to SAKIT/IZIN/etc.
    const finalStatusType = status || oldRecord.status;
    if (['SAKIT', 'IZIN', 'CUTI', 'HOLIDAY'].includes(finalStatusType)) {
      updateData.status = finalStatusType;
      updateData.lateMinutes = 0;
      updateData.checkIn = null;
      updateData.checkOut = null;
      updateData.overtimeHours = 0;
      updateData.mode = 'Koreksi HRD';
    } else if (finalStatusType === 'HALF_DAY') {
      updateData.status = 'HALF_DAY';
      updateData.mode = 'Koreksi HRD';
    } else {
      const shiftStart = effectiveShift?.startTime || '08:00';
      const shiftEnd = getShiftEndForDate(effectiveShift, recordCalDate, { isSaturdayHalfDay, satCheckoutTime });
      const gracePeriod = effectiveShift ? effectiveShift.gracePeriod : globalGracePeriod;
      const restDay = isRestDay(recordCalDate, { workingDays, calendarOverride: updateCalOverride, effectiveShift });

      const finalIn = 'checkIn' in updateData ? updateData.checkIn : oldRecord.checkIn;
      const finalOut = 'checkOut' in updateData ? updateData.checkOut : oldRecord.checkOut;

      const { lateMinutes: lateMins, status: updatedStatus } = evaluateAttendance({
        checkIn: finalIn, checkOut: finalOut, dateObj: recordCalDate,
        shiftStart, shiftEnd, gracePeriod, penaltyRules: updatePenaltyRules, roundingConfig: updateRoundingConfig, restDay,
      });
      // Hormati override manual HRD bila status atau lateMinutes dikirim eksplisit tanpa mengubah jam
      const timesChanged = checkInTime !== undefined || checkOutTime !== undefined;
      if (status === 'PRESENT' && lateMinutes !== undefined && parseInt(lateMinutes, 10) === 0) {
        updateData.lateMinutes = 0;
        updateData.status = 'PRESENT';
      } else if (!timesChanged && status) {
        updateData.status = status;
        if (lateMinutes !== undefined) updateData.lateMinutes = Math.max(0, parseInt(lateMinutes, 10) || 0);
      } else {
        updateData.lateMinutes = lateMinutes !== undefined && !timesChanged ? Math.max(0, parseInt(lateMinutes, 10) || 0) : lateMins;
        updateData.status = updatedStatus;
      }
      updateData.mode = 'Koreksi HRD';
    }

    const record = await prisma.$transaction(async (tx) => {
      const oldStatus = oldRecord.status;
      const newStatus = updateData.status || oldRecord.status;

      if (newStatus === 'CUTI' && oldStatus !== 'CUTI') {
        const emp = await tx.employee.findUnique({
          where: { id: oldRecord.employee.id }
        });
        if (!emp || emp.remainingLeave <= 0) {
          throw new Error('Quota cuti karyawan habis atau 0, tidak dapat merubah status menjadi Cuti');
        }
        await tx.employee.update({
          where: { id: oldRecord.employee.id },
          data: { remainingLeave: { decrement: 1 } }
        });
      } else if (newStatus !== 'CUTI' && oldStatus === 'CUTI') {
        await tx.employee.update({
          where: { id: oldRecord.employee.id },
          data: { remainingLeave: { increment: 1 } }
        });
      }

      let rec;
      if (isCreateNew) {
        rec = await tx.attendance.upsert({
          where: { employeeId_date: { employeeId: oldRecord.employee.id, date: oldRecord.date } },
          update: updateData,
          create: {
            employeeId: oldRecord.employee.id,
            date: oldRecord.date,
            status: updateData.status || 'ABSENT',
            notes: updateData.notes || null,
            overtimeHours: updateData.overtimeHours || 0,
            lateMinutes: updateData.lateMinutes || 0,
            checkIn: updateData.checkIn || null,
            checkOut: updateData.checkOut || null,
            photoUrl: updateData.photoUrl || null,
            mode: updateData.mode || 'Koreksi HRD'
          }
        });
      } else {
        rec = await tx.attendance.update({
          where: { id: oldRecord.id },
          data: updateData
        });
      }
      return rec;
    });

    // Record detailed audit
    if (req.user) {
      try {
         await recordAuditLog({
           userId: req.user.id,
           username: req.user.username,
           role: req.user.role,
           action: 'CORRECTION',
           entity: 'Attendance',
           entityId: record.id,
           details: JSON.stringify({ 
             employee: oldRecord?.employee?.name, 
             oldStatus: oldRecord?.status, 
             newStatus: record.status, 
             lateFixed: record.lateMinutes,
             timesFixed: !!(checkInTime || checkOutTime),
             hasAttachment: !!attachment,
             notes 
           }),
           ipAddress: req.ip,
         });
      } catch(e) { } // silent on audit error
    }

    res.json({ success: true, message: 'Data absensi berhasil dikoreksi HRD', data: record });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

/**
 * PATCH /api/attendance/bulk-overtime
 */
const bulkUpdateOvertime = async (req, res) => {
  try {
    const { date, records, overtimeAttachment } = req.body;
    if (!date || !records || !Array.isArray(records)) {
      return res.status(400).json({ success: false, message: 'Invalid payload' });
    }

    const dateObj = parseUTCDate(date);

    let attachmentPath = null;
    if (overtimeAttachment) {
      try {
        const fs = require('fs');
        const path = require('path');
        
        const mimeMatch = overtimeAttachment.match(/^data:([^;]+);base64,/);
        const base64Data = overtimeAttachment.replace(/^data:[^;]+;base64,/, "");
        
        let ext = 'pdf';
        if (mimeMatch) {
          const mime = mimeMatch[1];
          if (mime.includes('png')) ext = 'png';
          else if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg';
          else if (mime.includes('gif')) ext = 'gif';
          else if (mime.includes('webp')) ext = 'webp';
        }
        
        const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'overtimes');
        if (!fs.existsSync(uploadDir)) {
          fs.mkdirSync(uploadDir, { recursive: true });
        }
        
        const filename = `spl_${date}_${Date.now()}.${ext}`;
        const filepath = path.join(uploadDir, filename);
        fs.writeFileSync(filepath, base64Data, 'base64');
        attachmentPath = `/uploads/overtimes/${filename}`;
      } catch (uploadErr) {
        console.error('[Bulk Overtime] Local upload error:', uploadErr.message);
        return res.status(400).json({ success: false, message: 'Gagal menyimpan dokumen SPL: ' + uploadErr.message });
      }
    }

    let updatedCount = 0;
    
    // Process within a database transaction for atomicity and integrity
    await prisma.$transaction(async (tx) => {
      for (const rec of records) {
        if (!rec.employeeId || isNaN(rec.employeeId)) continue;
        if (rec.overtimeHours === undefined || rec.overtimeHours === null || rec.overtimeHours === '') continue;
        
        const splNote = rec.reason ? `SPL: ${rec.reason}` : 'SPL (Lembur Manual)';
        const attendance = await tx.attendance.upsert({
          where: { employeeId_date: { employeeId: parseInt(rec.employeeId), date: dateObj } },
          update: { 
            overtimeHours: parseFloat(rec.overtimeHours),
            notes: splNote,
            ...(attachmentPath ? { overtimeAttachment: attachmentPath } : {})
          },
          create: {
            employeeId: parseInt(rec.employeeId),
            date: dateObj,
            status: 'ABSENT', // placeholder sebelum scan mesin masuk; deviceSync akan otomatis merge checkIn/checkOut dan menjaga overtimeHours SPL
            overtimeHours: parseFloat(rec.overtimeHours),
            mode: 'Manual (SPL)',
            notes: splNote,
            overtimeAttachment: attachmentPath || null
          },
          include: { employee: true }
        });
        updatedCount++;

        // Record detailed audit
        if (req.user) {
          try {
             await recordAuditLog({
               userId: req.user.id,
               username: req.user.username,
               role: req.user.role,
               action: 'UPDATE_SPL',
               entity: 'Attendance',
               entityId: attendance.id,
               details: JSON.stringify({ 
                 logMsg: `${attendance.employee.name} (NIK: ${attendance.employee.employeeCode}): Lembur (SPL) diupdate menjadi ${rec.overtimeHours} Jam (Tgl: ${date})`
               }),
               ipAddress: req.ip,
             });
          } catch(e) { }
        }
      }
    });

    res.json({ success: true, message: `Berhasil meng-update jam lembur manual untuk ${updatedCount} karyawan.`, updatedCount });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

/**
 * POST /api/attendance/bulk-daily-workers
 */
const bulkUpdateDailyWorkers = async (req, res) => {
  try {
    const { date, records } = req.body;
    if (!date || !records || !Array.isArray(records)) {
      return res.status(400).json({ success: false, message: 'Invalid payload' });
    }

    const dateObj = parseUTCDate(date);
    const tzSetting = await prisma.settings.findUnique({ where: { key: 'timezoneOffset' } });
    const timezoneOffset = parseInt(tzSetting?.value || '420', 10);

    let updatedCount = 0;
    
    // Process within a database transaction for atomicity and integrity
    await prisma.$transaction(async (tx) => {
      for (const rec of records) {
        if (rec.status === 'DELETE') {
          await tx.attendance.deleteMany({
            where: { employeeId: rec.employeeId, date: dateObj }
          });
          updatedCount++;
          
          // Record detailed audit
          if (req.user) {
            try {
               await recordAuditLog({
                 userId: req.user.id,
                 username: req.user.username,
                 role: req.user.role,
                 action: 'DELETE_BHL',
                 entity: 'Attendance',
                 details: JSON.stringify({ 
                   logMsg: `Absen Harian (BHL) dihapus untuk Employee ID: ${rec.employeeId} (Tgl: ${date})`
                 }),
                 ipAddress: req.ip,
               });
            } catch(e) { }
          }
          continue;
        }

        if (!rec.status || !VALID_STATUSES.includes(rec.status)) continue;
        
        // Simpan jam WIB sebagai instan UTC yang benar (-timezoneOffset), dan tambahkan +1 hari jika shift malam (checkOut <= checkIn)
        let checkInDate = undefined;
        if (rec.checkIn && typeof rec.checkIn === 'string' && rec.checkIn.includes(':')) {
          const [ciH, ciM] = rec.checkIn.split(':').map(Number);
          checkInDate = new Date(dateObj.getTime() + (ciH * 60 + ciM - timezoneOffset) * 60000);
        } else if (rec.checkIn === null || rec.checkIn === '') {
          checkInDate = null;
        }

        let checkOutDate = undefined;
        if (rec.checkOut && typeof rec.checkOut === 'string' && rec.checkOut.includes(':')) {
          const [coH, coM] = rec.checkOut.split(':').map(Number);
          checkOutDate = new Date(dateObj.getTime() + (coH * 60 + coM - timezoneOffset) * 60000);
          if (checkInDate && checkOutDate <= checkInDate) {
            checkOutDate = new Date(checkOutDate.getTime() + 86400000);
          }
        } else if (rec.checkOut === null || rec.checkOut === '') {
          checkOutDate = null;
        }

        const updateData = { status: rec.status, mode: 'Manual (BHL)' };
        if (checkInDate !== undefined) updateData.checkIn = checkInDate;
        if (checkOutDate !== undefined) updateData.checkOut = checkOutDate;

        const createData = {
          employeeId: rec.employeeId,
          date: dateObj,
          status: rec.status,
          mode: 'Manual (BHL)',
        };
        if (checkInDate) createData.checkIn = checkInDate;
        if (checkOutDate) createData.checkOut = checkOutDate;

        const attendance = await tx.attendance.upsert({
          where: { employeeId_date: { employeeId: rec.employeeId, date: dateObj } },
          update: updateData,
          create: createData,
          include: { employee: true }
        });
        updatedCount++;

        // Record detailed audit
        if (req.user) {
          try {
             await recordAuditLog({
               userId: req.user.id,
               username: req.user.username,
               role: req.user.role,
               action: 'UPDATE_BHL',
               entity: 'Attendance',
               entityId: attendance.id,
               details: JSON.stringify({ 
                 logMsg: `${attendance.employee.name} (NIK: ${attendance.employee.employeeCode}): Absen Manual (BHL) diinput - ${rec.status} (Tgl: ${date})`
               }),
               ipAddress: req.ip,
             });
          } catch(e) { }
        }
      }
    });

    res.json({ success: true, message: `Berhasil memproses absen Harian/BHL untuk ${updatedCount} karyawan.`, updatedCount });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

/**
 * POST /api/attendance/manual-correction
 */
const manualCorrectionHRD = async (req, res) => {
  try {
    const { type, date, records } = req.body;
    if (!type || !date || !records || !Array.isArray(records)) {
      return res.status(400).json({ success: false, message: 'Invalid payload' });
    }

    const targetDate = parseJakartaDate(date) || toUTCMidnight(new Date(date));
    
    // Fetch settings & calendar override untuk kalkulasi LUPA_FINGER yang akurat
    const [corrSettings, corrCalOverride] = await Promise.all([
      prisma.settings.findMany(),
      prisma.companyCalendar.findFirst({ where: { date: targetDate } })
    ]);
    const timezoneOffset = parseInt(corrSettings.find(s => s.key === 'timezoneOffset')?.value || '420', 10);
    const { penaltyRules: corrPenaltyRules, roundingConfig: corrRoundingConfig } = parsePenaltySettings(corrSettings);
    const corrSatHalf = corrSettings.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
    const corrSatCo = corrSettings.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';
    const corrGlobalGrace = parseInt(corrSettings.find(s => s.key === 'gracePeriod')?.value || '15', 10);
    const corrWorkingDays = (() => { try { return JSON.parse(corrSettings.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();
    
    let updatedCount = 0;

    // Use $transaction for atomicity and data consistency
    await prisma.$transaction(async (tx) => {
      for (const record of records) {
        const { employeeId, status, checkIn, checkOut, photo } = record;
        
        const emp = await tx.employee.findUnique({ 
          where: { id: employeeId },
          include: { shift: true }
        });
        if (!emp) continue;

        let photoUrl = undefined;
        
        if (photo && photo.startsWith('data:image')) {
          const base64Data = photo.replace(/^data:image\/\w+;base64,/, "");
          const extMatch = photo.split(';')[0].match(/jpeg|png|gif|webp/);
          const ext = extMatch ? extMatch[0] : 'jpg';
          const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'corrections');
          if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
          }
          const filename = `correction_${emp.employeeCode}_${Date.now()}.${ext}`;
          const filepath = path.join(uploadDir, filename);
          fs.writeFileSync(filepath, base64Data, 'base64');
          photoUrl = `/uploads/corrections/${filename}`;
        }

        const existing = await tx.attendance.findUnique({
          where: { employeeId_date: { employeeId, date: targetDate } }
        });

        if (type === 'KEHADIRAN') {
          const payload = {
            status: status,
            checkIn: null,
            checkOut: null,
            lateMinutes: 0,
            overtimeHours: 0,
            mode: 'Koreksi HRD',
            notes: 'Diupdate manual oleh HRD'
          };
          
          const oldStatus = existing ? existing.status : 'ABSENT';
          const newStatus = payload.status;

          if (newStatus === 'CUTI' && oldStatus !== 'CUTI') {
            if (emp.remainingLeave <= 0) {
              throw new Error(`Quota cuti karyawan ${emp.name} habis atau 0, tidak dapat merubah status menjadi Cuti.`);
            }
            await tx.employee.update({
              where: { id: employeeId },
              data: { remainingLeave: { decrement: 1 } }
            });
          } else if (newStatus !== 'CUTI' && oldStatus === 'CUTI') {
            await tx.employee.update({
              where: { id: employeeId },
              data: { remainingLeave: { increment: 1 } }
            });
          }

          let attendanceRecord;
          if (existing) {
            attendanceRecord = await tx.attendance.update({ where: { id: existing.id }, data: payload });
          } else {
            attendanceRecord = await tx.attendance.create({ data: { employeeId, date: targetDate, ...payload } });
          }
          updatedCount++;
          
          try {
             await recordAuditLog({
               userId: req.user.id,
               username: req.user.username,
               role: req.user.role,
               action: 'MANUAL_CORRECTION_STATUS',
               entity: 'Attendance',
               entityId: attendanceRecord.id || existing?.id || null,
               details: JSON.stringify({ 
                 emp: emp.name, 
                 employeeCode: emp.employeeCode, 
                 date, 
                 status, 
                 previousStatus: existing?.status || 'BELUM ABSEN' 
               }),
               ipAddress: req.ip
             });
          } catch(e) {}
        } else if (type === 'LUPA_FINGER') {
          let finalIn = existing?.checkIn || null;
          let finalOut = existing?.checkOut || null;
          
          if (checkIn) {
            const [h, m] = checkIn.split(':').map(Number);
            finalIn = new Date(targetDate.getTime() + (h * 60 + m - timezoneOffset) * 60000);
          }
          if (checkOut) {
            const [h, m] = checkOut.split(':').map(Number);
            finalOut = new Date(targetDate.getTime() + (h * 60 + m - timezoneOffset) * 60000);
            if (finalIn && finalOut <= finalIn) {
              finalOut = new Date(finalOut.getTime() + 86400000); // shift malam lintas tengah malam
            }
          }

          // Security & Logic Fix: Query shift override using correct schema fields (startDate and endDate)
          const shiftOverride = await tx.employeeShiftOverride.findFirst({
            where: {
              employeeId,
              startDate: { lte: targetDate },
              endDate: { gte: targetDate }
            },
            include: { shift: true }
          });

          const effectiveShift = shiftOverride?.shift || emp.shift;
          const shiftStart = effectiveShift?.startTime || '08:00';
          const shiftEnd = getShiftEndForDate(effectiveShift, targetDate, { isSaturdayHalfDay: corrSatHalf, satCheckoutTime: corrSatCo });
          const gracePeriod = effectiveShift ? effectiveShift.gracePeriod : corrGlobalGrace;
          const restDay = isRestDay(targetDate, { workingDays: corrWorkingDays, calendarOverride: corrCalOverride, effectiveShift });

          const { lateMinutes: lateMins, status: finalStatus } = evaluateAttendance({
            checkIn: finalIn,
            checkOut: finalOut,
            dateObj: targetDate,
            shiftStart,
            shiftEnd,
            gracePeriod,
            penaltyRules: corrPenaltyRules,
            roundingConfig: corrRoundingConfig,
            restDay,
          });

          const payload = {
            checkIn: finalIn,
            checkOut: finalOut,
            status: finalStatus,
            lateMinutes: lateMins,
            mode: 'Koreksi HRD',
            notes: 'Lupa Finger dikoreksi HRD',
          };
          
          if (photoUrl) {
            payload.photoUrl = photoUrl;
          }

          const oldStatus = existing ? existing.status : 'ABSENT';
          const newStatus = payload.status;

          if (newStatus === 'CUTI' && oldStatus !== 'CUTI') {
            if (emp.remainingLeave <= 0) {
              throw new Error(`Quota cuti karyawan ${emp.name} habis atau 0, tidak dapat merubah status menjadi Cuti.`);
            }
            await tx.employee.update({
              where: { id: employeeId },
              data: { remainingLeave: { decrement: 1 } }
            });
          } else if (newStatus !== 'CUTI' && oldStatus === 'CUTI') {
            await tx.employee.update({
              where: { id: employeeId },
              data: { remainingLeave: { increment: 1 } }
            });
          }

          let attendanceRecord;
          if (existing) {
            attendanceRecord = await tx.attendance.update({ where: { id: existing.id }, data: payload });
          } else {
            attendanceRecord = await tx.attendance.create({ data: { employeeId, date: targetDate, ...payload } });
          }
          updatedCount++;

          try {
             const formatTime24 = (dateObj) => {
               if (!dateObj) return '--:--';
               const d = new Date(dateObj);
               return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' });
             };
             await recordAuditLog({
               userId: req.user.id,
               username: req.user.username,
               role: req.user.role,
               action: 'MANUAL_CORRECTION_TIME',
               entity: 'Attendance',
               entityId: attendanceRecord.id || existing?.id || null,
               details: JSON.stringify({ 
                 emp: emp.name, 
                 employeeCode: emp.employeeCode, 
                 date, 
                 checkIn, 
                 checkOut,
                 previousCheckIn: existing?.checkIn ? formatTime24(existing.checkIn) : '--:--',
                 previousCheckOut: existing?.checkOut ? formatTime24(existing.checkOut) : '--:--',
                 photoUrl: photoUrl || existing?.photoUrl || null
               }),
               ipAddress: req.ip
             });
          } catch(e) {}
        }
      }
    });

    res.json({ success: true, message: `Berhasil memproses koreksi untuk ${updatedCount} karyawan.`, updatedCount });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

// GET /api/attendance/overtime-summary?month=2026-05
const getOvertimeSummary = async (req, res) => {
  try {
    const { month } = req.query; // format: YYYY-MM
    if (!month) return res.status(400).json({ success: false, message: 'Month parameter required (YYYY-MM)' });
    
    const [year, m] = month.split('-').map(Number);
    const startDate = new Date(Date.UTC(year, m - 1, 1));
    const endDate = new Date(Date.UTC(year, m, 0, 23, 59, 59));
    
    const [attendanceRecords, payrollConfigs, overtimeRules, calRows, wdSetting] = await Promise.all([
      prisma.attendance.findMany({
        where: {
          date: { gte: startDate, lte: endDate },
          overtimeHours: { gt: 0 },
          employee: nonBhlWhere()
        },
        include: {
          employee: {
            include: { department: true, salary: true, shift: true }
          }
        }
      }),
      prisma.payrollConfig.findMany(),
      prisma.overtimeRule.findMany({ where: { isActive: true }, orderBy: [{ dayType: 'asc' }, { hourStart: 'asc' }] }),
      prisma.companyCalendar.findMany({ where: { date: { gte: startDate, lte: endDate } } }),
      prisma.settings.findUnique({ where: { key: 'workingDays' } })
    ]);

    const cfgMap = {};
    payrollConfigs.forEach(c => { cfgMap[c.key] = c.value; });
    const hourlyDivisor = parseFloat(cfgMap.overtimeHourlyDivisor) || 173;
    const umkFallback = parseFloat(cfgMap.umkSalary) || 0;
    const workingDays = (() => { try { return JSON.parse(wdSetting?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();
    const calMap = new Map(calRows.map(c => [toJakartaDateString(c.date), c]));

    const calcTieredCost = (hours, hourlyRate, dayType) => {
      if (!hourlyRate || hours <= 0) return 0;
      const rules = overtimeRules.filter(r => r.dayType === dayType);
      if (rules.length === 0) {
        if (dayType === 'WORKDAY') {
          const h1 = Math.min(1, hours);
          const hRest = Math.max(0, hours - 1);
          return (h1 * 1.5 + hRest * 2.0) * hourlyRate;
        }
        const hFirst = Math.min(8, hours);
        const h9 = Math.min(1, Math.max(0, hours - 8));
        const hRest = Math.max(0, hours - 9);
        return (hFirst * 2.0 + h9 * 3.0 + hRest * 4.0) * hourlyRate;
      }
      let total = 0;
      let remaining = hours;
      for (const rule of rules) {
        if (remaining <= 0) break;
        const span = rule.hourEnd ? (rule.hourEnd - rule.hourStart + 1) : remaining;
        const hrs = Math.min(remaining, Math.max(0, span));
        total += hrs * Number(rule.multiplier || 1.5) * hourlyRate;
        remaining -= hrs;
      }
      return total;
    };

    const summaryMap = new Map();
    let totalEmployees = 0;
    let totalHours = 0;
    let estimatedCost = 0;

    for (const record of attendanceRecords) {
      const emp = record.employee;
      if (!emp) continue;
      const isAllIn = String(emp.salaryCategory || '').trim().toUpperCase() === 'ALL IN';

      if (!summaryMap.has(emp.id)) {
        summaryMap.set(emp.id, {
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          name: emp.name,
          department: emp.department?.name || '-',
          section: emp.section || '-',
          position: emp.position || '-',
          salaryCategory: emp.salaryCategory || 'UMK/UMR',
          totalOvertimeHours: 0,
          totalCost: 0,
          records: []
        });
        totalEmployees++;
      }

      const empSummary = summaryMap.get(emp.id);
      empSummary.totalOvertimeHours += record.overtimeHours;
      const dStr = toJakartaDateString(record.date);
      empSummary.records.push({
        date: dStr,
        hours: record.overtimeHours,
        notes: record.notes || '',
        overtimeAttachment: record.overtimeAttachment ? (record.overtimeAttachment.startsWith('/') || record.overtimeAttachment.startsWith('http') || record.overtimeAttachment.startsWith('data:') ? record.overtimeAttachment : `/minio/${record.overtimeAttachment}`) : null
      });

      const baseSalary = Number(emp.salary?.baseSalary || 0) || (String(emp.salaryCategory || 'UMK/UMR').toUpperCase().includes('UMK') ? umkFallback : 0);
      const hourlyRate = (!isAllIn && baseSalary > 0) ? baseSalary / hourlyDivisor : 0;
      const calOv = calMap.get(dStr) || null;
      const rest = isRestDay(record.date, { workingDays, calendarOverride: calOv, effectiveShift: emp.shift });
      const dayType = calOv?.type === 'HOLIDAY' ? 'HOLIDAY' : (rest ? 'WEEKEND' : 'WORKDAY');
      const cost = Math.round(calcTieredCost(record.overtimeHours, hourlyRate, dayType));
      
      empSummary.totalCost += cost;
      
      totalHours += record.overtimeHours;
      estimatedCost += cost;
    }

    res.json({
      success: true,
      data: Array.from(summaryMap.values()),
      totals: {
        totalEmployees,
        totalHours,
        estimatedCost
      }
    });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

// GET /api/attendance/bhl-summary?month=2026-05
const getBhlSummary = async (req, res) => {
  try {
    const { month } = req.query; // format: YYYY-MM
    if (!month) return res.status(400).json({ success: false, message: 'Month parameter required (YYYY-MM)' });
    
    const [year, m] = month.split('-').map(Number);
    const startDate = new Date(Date.UTC(year, m - 1, 1));
    const endDate = new Date(Date.UTC(year, m, 0, 23, 59, 59));
    
    // Get all BHL employees (termasuk salaryCategory HARIAN & pekerja keluar yang punya absen di bulan ini)
    const bhlEmployees = await prisma.employee.findMany({
      where: {
        AND: [
          {
            OR: [
              { employmentStatus: { in: BHL_TOKENS } },
              { salaryCategory: { in: BHL_TOKENS } },
              { salary: { employmentType: { in: BHL_TOKENS } } }
            ]
          },
          {
            OR: [
              { status: 'ACTIVE' },
              { attendance: { some: { date: { gte: startDate, lte: endDate } } } }
            ]
          }
        ]
      },
      include: {
        salary: true,
        department: true,
        attendance: {
          where: { date: { gte: startDate, lte: endDate } }
        }
      }
    });
    
    const summary = bhlEmployees.map(emp => {
      const dailyRate = emp.salary?.dailyRate || 0;
      const workingDays = emp.attendance.filter(a => ['PRESENT', 'LATE', 'EARLY_DEPARTURE'].includes(a.status)).length;
      const halfDays = emp.attendance.filter(a => a.status === 'HALF_DAY').length;
      const sickDays = emp.attendance.filter(a => a.status === 'SAKIT').length;
      const leaveDays = emp.attendance.filter(a => a.status === 'IZIN').length;
      const absentDays = emp.attendance.filter(a => ['ABSENT', 'MANGKIR'].includes(a.status)).length;
      const effectiveDays = workingDays + (halfDays * 0.5);
      const totalWage = effectiveDays * dailyRate;
      
      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        name: emp.name,
        department: emp.department?.name || '-',
        section: emp.section || '-',
        dailyRate,
        workingDays,
        halfDays,
        sickDays,
        leaveDays,
        absentDays,
        effectiveDays,
        totalWage,
        attendanceDetails: emp.attendance.map(a => {
          const dStr = toJakartaDateString(a.date);
          return {
            date: dStr,
            status: a.status
          };
        })
      };
    });
    
    res.json({
      success: true,
      data: summary,
      totals: {
        totalEmployees: summary.length,
        totalWorkingDays: summary.reduce((s, e) => s + e.workingDays, 0),
        totalWage: summary.reduce((s, e) => s + e.totalWage, 0)
      }
    });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

const getCorrectionHistory = async (req, res) => {
  try {
    const { month } = req.query;
    if (!month) return res.status(400).json({ success: false, message: 'Month parameter required (YYYY-MM)' });
    
    const [year, m] = month.split('-').map(Number);
    const startDate = new Date(Date.UTC(year, m - 1, 1, 0, 0, 0));
    const endDate = new Date(Date.UTC(year, m, 0, 23, 59, 59, 999));

    const logs = await prisma.auditLog.findMany({
      where: {
        action: { in: ['MANUAL_CORRECTION_STATUS', 'MANUAL_CORRECTION_TIME', 'CORRECTION'] },
        createdAt: { gte: startDate, lte: endDate }
      },
      orderBy: { createdAt: 'desc' }
    });

    res.json({ success: true, data: logs });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController');
  }
};

/**
 * POST /api/attendance/materialize-absences
 * Backfill baris ABSENT untuk rentang tanggal kerja. Default dryRun=true (hanya menghitung,
 * tidak menulis). Kirim { startDate, endDate, dryRun:false } untuk benar-benar menulis.
 */
const materializeAbsences = async (req, res) => {
  try {
    const { startDate, endDate, dryRun, minExisting } = req.body || {};
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'startDate dan endDate (YYYY-MM-DD) wajib diisi.' });
    }
    const { backfillAbsences } = require('../utils/attendanceMaintenance');
    const result = await backfillAbsences(String(startDate).slice(0, 10), String(endDate).slice(0, 10), {
      dryRun: dryRun !== false,
      minExisting: Number.isInteger(minExisting) ? minExisting : 1,
    });
    res.json({
      success: true,
      message: result.dryRun
        ? `Pratinjau: akan membuat ${result.totalWillCreate} baris ABSENT pada ${result.workdays} hari kerja.`
        : `Selesai: ${result.totalCreated} baris ABSENT dibuat pada ${result.workdays} hari kerja.`,
      data: result,
    });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController.materializeAbsences');
  }
};

/**
 * GET /api/attendance/dept-summary
 * Standalone endpoint returning summary aggregated by department (Fase 3.4)
 */
const getDeptSummary = async (req, res) => {
  try {
    const cloneReq = {
      ...req,
      query: {
        ...req.query,
        limit: '99999',
        page: '1',
        includeAbsent: 'true'
      }
    };

    let capturedDeptSummary = [];
    const mockRes = {
      json: (payload) => {
        capturedDeptSummary = payload?.summary?.deptSummary || [];
      },
      status: () => mockRes
    };

    await getAll(cloneReq, mockRes);
    return res.json({
      success: true,
      data: capturedDeptSummary
    });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController.getDeptSummary');
  }
};

/**
 * GET /api/attendance/monthly-matrix
 * Computes monthly matrix grid on backend for fast rendering (Fase 5.1, TC-14, TC-23)
 */
const getMonthlyMatrix = async (req, res) => {
  try {
    const { year: qYear, month: qMonth, dept, search } = req.query;
    const nowJakarta = getJakartaParts(new Date());
    const year = parseInt(qYear) || nowJakarta.year;
    const month = parseInt(qMonth) || nowJakarta.month;

    const startDateStr = startOfMonthJakarta(year, month);
    const endDateStr = endOfMonthJakarta(year, month);
    const dateList = eachDateInRange(startDateStr, endDateStr);
    const todayStr = getJakartaTodayString();

    const scope = {
      dept,
      search,
      useCurrentScreenFilter: false
    };
    const period = {
      preset: 'CUSTOM',
      startDate: startDateStr,
      endDate: endDateStr
    };

    const { fetchExportDataset } = require('../services/export/queryBuilder');
    const { MATRIX_CODES, calculateAttendanceRate } = require('../utils/attendanceStatus');
    const dataset = await fetchExportDataset({ scope, period, user: req.user });

    // Indonesian Day Names: 0 = Min, 1 = Sen, 2 = Sel, 3 = Rab, 4 = Kam, 5 = Jum, 6 = Sab
    const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

    const dates = dateList.map(dItem => {
      const dStr = typeof dItem === 'string' ? dItem : toJakartaDateString(dItem);
      const dObj = typeof dItem === 'string' ? parseJakartaDate(dItem) : dItem;
      const dayOfWeek = dObj.getUTCDay();
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
      return {
        day: dObj.getUTCDate(),
        dateStr: dStr,
        dayOfWeek,
        dayName: dayNames[dayOfWeek],
        isWeekend,
        isToday: dStr === todayStr
      };
    });

    const matrixRows = [];
    const empRowsMap = new Map();

    dataset.employees.forEach(emp => {
      const row = {
        employeeId: emp.id,
        nik: emp.employeeCode,
        name: emp.name,
        department: emp.department?.name || 'UMUM',
        section: emp.section || '-',
        position: emp.position || '-',
        days: {},
        summary: {
          hadir: 0,
          telat: 0,
          dinas: 0,
          tidakLengkap: 0,
          alpa: 0,
          cutiIzin: 0,
          sakit: 0,
          libur: 0,
          totalMenitTelat: 0,
          rate: 0
        }
      };
      empRowsMap.set(emp.id, row);
      matrixRows.push(row);
    });

    const dailyTotals = {};
    dates.forEach(d => {
      dailyTotals[d.dateStr] = {
        hadir: 0,
        telat: 0,
        dinas: 0,
        tidakLengkap: 0,
        alpa: 0,
        cutiIzin: 0,
        sakit: 0,
        libur: 0,
        total: 0
      };
    });

    dataset.allRows.forEach(r => {
      const empRow = empRowsMap.get(r.employeeId);
      if (!empRow) return;

      const code = MATRIX_CODES[r.statusCategory] || '-';
      empRow.days[r.date] = {
        recordId: r.recordId || null,
        rawStatus: r.status || null,
        code,
        statusCategory: r.statusCategory,
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        lateMinutes: r.lateMinutes,
        shift: r.shift,
        shiftName: r.shift,
        shiftTime: r.shiftTime,
        mode: r.mode,
        source: r.scanSource,
        notes: r.notes
      };

      if (r.statusCategory === STATUS_CATEGORY.HADIR) empRow.summary.hadir++;
      else if (r.statusCategory === STATUS_CATEGORY.TERLAMBAT) {
        empRow.summary.telat++;
        empRow.summary.totalMenitTelat += r.lateMinutes;
      } else if (r.statusCategory === STATUS_CATEGORY.DINAS) empRow.summary.dinas++;
      else if (r.statusCategory === STATUS_CATEGORY.TIDAK_LENGKAP) empRow.summary.tidakLengkap++;
      else if (r.statusCategory === STATUS_CATEGORY.ALPA) empRow.summary.alpa++;
      else if (r.statusCategory === STATUS_CATEGORY.SAKIT) empRow.summary.sakit++;
      else if ([STATUS_CATEGORY.CUTI, STATUS_CATEGORY.IZIN].includes(r.statusCategory)) empRow.summary.cutiIzin++;
      else if (r.statusCategory === STATUS_CATEGORY.LIBUR) empRow.summary.libur++;

      if (dailyTotals[r.date]) {
        if (r.statusCategory === STATUS_CATEGORY.HADIR) dailyTotals[r.date].hadir++;
        else if (r.statusCategory === STATUS_CATEGORY.TERLAMBAT) dailyTotals[r.date].telat++;
        else if (r.statusCategory === STATUS_CATEGORY.DINAS) dailyTotals[r.date].dinas++;
        else if (r.statusCategory === STATUS_CATEGORY.TIDAK_LENGKAP) dailyTotals[r.date].tidakLengkap++;
        else if (r.statusCategory === STATUS_CATEGORY.ALPA) dailyTotals[r.date].alpa++;
        else if (r.statusCategory === STATUS_CATEGORY.SAKIT) dailyTotals[r.date].sakit++;
        else if ([STATUS_CATEGORY.CUTI, STATUS_CATEGORY.IZIN].includes(r.statusCategory)) dailyTotals[r.date].cutiIzin++;
        else if (r.statusCategory === STATUS_CATEGORY.LIBUR) dailyTotals[r.date].libur++;
        dailyTotals[r.date].total++;
      }
    });

    matrixRows.forEach(row => {
      const rateObj = calculateAttendanceRate({
        hadirCount: row.summary.hadir,
        telatCount: row.summary.telat,
        dinasCount: row.summary.dinas,
        tidakLengkapCount: row.summary.tidakLengkap,
        alpaCount: row.summary.alpa,
        cutiIzin: row.summary.cutiIzin,
        sakitCount: row.summary.sakit
      });
      row.summary.rate = rateObj.effectiveDays > 0 ? Number(((rateObj.hadir + rateObj.terlambat + rateObj.dinas) / rateObj.effectiveDays).toFixed(2)) : 0;
      row.summary.ratePercentage = rateObj.percentage;
    });

    return res.json({
      success: true,
      data: {
        year,
        month,
        period: {
          startDate: startDateStr,
          endDate: endDateStr,
          totalDays: dateList.length
        },
        dates,
        rows: matrixRows,
        dailyTotals,
        uniqueDepartments: dataset.uniqueDepartments
      }
    });
  } catch (err) {
    handleControllerError(res, err, 'attendanceController.getMonthlyMatrix');
  }
};

module.exports = {
  getAll,
  checkIn,
  checkOut,
  getSummary,
  getDeptSummary,
  getMonthlyMatrix,
  getHistory,
  importFromExcel,
  getImportProgress,
  recalculate,
  swapDays,
  getMasterOptions,
  createManual,
  downloadTemplate,
  update,
  bulkUpdateOvertime,
  bulkUpdateDailyWorkers,
  manualCorrectionHRD,
  getOvertimeSummary,
  getBhlSummary,
  getCorrectionHistory,
  materializeAbsences
};
