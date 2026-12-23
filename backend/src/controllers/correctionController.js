const prisma = require('../prismaClient');
const { calculateLateness, resolveStatus, parsePenaltySettings, getShiftEndForDate, isRestDay, evaluateAttendance } = require('../utils/lateCalculator');
const { parseOvertimeSettings, computeOvertimeHours } = require('../utils/overtimeCalculator');
const { getUTCToday, parseUTCDate, toJakartaDateString } = require('../utils/dateHelper');

const { handleControllerError } = require('../middleware/validate');
/**
 * POST /api/corrections
 */
const create = async (req, res) => {
  try {
    const { employeeId, date, type, time, reason } = req.body;

    if (!date || !type || !time || !reason) {
      return res.status(400).json({ success: false, message: 'All fields are required' });
    }

    const empId = parseInt(employeeId, 10);
    const reqDate = parseUTCDate(date);
    const correction = await prisma.correctionRequest.create({
      data: {
        employeeId: empId,
        date: reqDate,
        type,
        time,
        reason,
      },
    });

    // Lupa finger masuk → setelah ajukan Koreksi tipe "In" untuk HARI INI, buat check-in PROVISIONAL
    // agar tombol checkout terbuka. JANGAN pernah timpa cuti/sakit/izin/libur yang sudah ada!
    let provisional = false;
    if (type === 'In') {
      const today = getUTCToday();
      if (reqDate.getTime() === today.getTime()) {
        const existing = await prisma.attendance.findUnique({
          where: { employeeId_date: { employeeId: empId, date: today } },
        });
        const isExistingLeave = existing && ['CUTI', 'SAKIT', 'IZIN', 'HOLIDAY'].includes(existing.status);
        if (!isExistingLeave && (!existing || !existing.checkIn)) {
          const [settingsList, employee, shiftOverride, calOverride] = await Promise.all([
            prisma.settings.findMany(),
            prisma.employee.findUnique({ where: { id: empId }, include: { shift: true } }),
            prisma.employeeShiftOverride.findFirst({
              where: { employeeId: empId, startDate: { lte: today }, endDate: { gte: today } },
              include: { shift: true },
            }),
            prisma.companyCalendar.findFirst({ where: { date: today } }),
          ]);
          const { penaltyRules, roundingConfig } = parsePenaltySettings(settingsList);
          const timezoneOffset = parseInt(settingsList.find(s => s.key === 'timezoneOffset')?.value || '420', 10);
          const isSaturdayHalfDay = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
          const satCheckoutTime = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';
          const globalGracePeriod = parseInt(settingsList.find(s => s.key === 'gracePeriod')?.value || '15', 10);
          const workingDays = (() => { try { return JSON.parse(settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();

          const effectiveShift = shiftOverride?.shift || employee?.shift || null;
          const shiftStart = effectiveShift?.startTime || '08:00';
          const shiftEnd = getShiftEndForDate(effectiveShift, today, { isSaturdayHalfDay, satCheckoutTime });
          const gracePeriod = effectiveShift ? effectiveShift.gracePeriod : globalGracePeriod;
          const restDay = isRestDay(today, { workingDays, calendarOverride: calOverride, effectiveShift });

          const [h, m] = time.split(':').map(Number);
          const checkInInstant = new Date(today.getTime() + (h * 60 + m - timezoneOffset) * 60000);
          const calc = evaluateAttendance({
            checkIn: checkInInstant,
            checkOut: existing?.checkOut || null,
            dateObj: today,
            shiftStart,
            shiftEnd,
            gracePeriod,
            penaltyRules,
            roundingConfig,
            restDay,
          });

          const provisionalData = {
            checkIn: checkInInstant,
            status: calc.status,
            lateMinutes: calc.lateMinutes,
            mode: 'Koreksi',
            source: 'correction',
            notes: 'Check-in via pengajuan Koreksi (menunggu peninjauan)',
          };
          await prisma.attendance.upsert({
            where: { employeeId_date: { employeeId: empId, date: today } },
            update: provisionalData,
            create: { employeeId: empId, date: today, ...provisionalData },
          });
          provisional = true;
        }
      }
    }

    res.status(201).json({ success: true, message: 'Correction request submitted', data: correction, provisional });
  } catch (err) {
    handleControllerError(res, err, 'correctionController');
  }
};

/**
 * GET /api/corrections
 */
const getAll = async (req, res) => {
  try {
    const { status } = req.query;
    const where = {};
    if (status) where.status = status;

    const corrections = await prisma.correctionRequest.findMany({
      where,
      include: { employee: { include: { department: true } } },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      success: true,
      data: corrections.map(c => ({
        id: c.id,
        employeeName: c.employee.name,
        dept: c.employee.department?.name || '-',
        date: c.date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }),
        type: c.type,
        time: c.time,
        reason: c.reason,
        status: c.status,
        createdAt: c.createdAt,
      })),
    });
  } catch (err) {
    handleControllerError(res, err, 'correctionController');
  }
};

/**
 * PUT /api/corrections/:id
 */
const review = async (req, res) => {
  try {
    const { status, reviewNote } = req.body;

    if (!['APPROVED', 'REJECTED'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Status must be APPROVED or REJECTED' });
    }

    const correctionId = parseInt(req.params.id, 10);
    const correction = await prisma.correctionRequest.findUnique({
      where: { id: correctionId },
    });

    if (!correction) {
      return res.status(404).json({ success: false, message: 'Correction request not found' });
    }
    if (correction.status !== 'PENDING') {
      return res.status(400).json({ success: false, message: 'Pengajuan koreksi ini sudah diproses sebelumnya.' });
    }

    const targetDate = parseUTCDate(toJakartaDateString(correction.date));

    const [employee, settingsList, override, calOverride] = await Promise.all([
      prisma.employee.findUnique({ where: { id: correction.employeeId }, include: { shift: true } }),
      prisma.settings.findMany(),
      prisma.employeeShiftOverride.findFirst({
        where: { employeeId: correction.employeeId, startDate: { lte: targetDate }, endDate: { gte: targetDate } },
        include: { shift: true },
      }),
      prisma.companyCalendar.findFirst({ where: { date: targetDate } }),
    ]);

    const { penaltyRules, roundingConfig } = parsePenaltySettings(settingsList);
    const otSettings = parseOvertimeSettings(settingsList);
    const timezoneOffset = parseInt(settingsList.find(s => s.key === 'timezoneOffset')?.value || '420', 10);
    const isSaturdayHalfDay = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
    const satCheckoutTime = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';
    const globalGracePeriod = parseInt(settingsList.find(s => s.key === 'gracePeriod')?.value || '15', 10);
    const workingDays = (() => { try { return JSON.parse(settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();

    const effectiveShift = override?.shift || employee?.shift || null;
    const shiftStart = effectiveShift?.startTime || '08:00';
    const shiftEnd = getShiftEndForDate(effectiveShift, targetDate, { isSaturdayHalfDay, satCheckoutTime });
    const gracePeriod = effectiveShift ? effectiveShift.gracePeriod : globalGracePeriod;
    const restDay = isRestDay(targetDate, { workingDays, calendarOverride: calOverride, effectiveShift });

    const updatedCorrection = await prisma.$transaction(async (tx) => {
      const fresh = await tx.correctionRequest.findUnique({ where: { id: correctionId } });
      if (!fresh || fresh.status !== 'PENDING') {
        throw new Error('Pengajuan koreksi ini sudah diproses sebelumnya.');
      }

      const updCorr = await tx.correctionRequest.update({
        where: { id: correctionId },
        data: { status, reviewNote },
      });

      if (status === 'APPROVED') {
        const { employeeId, type, time } = fresh;
        const existing = await tx.attendance.findUnique({
          where: { employeeId_date: { employeeId, date: targetDate } },
        });

        const [h, m] = String(time).split(':').map(Number);
        let correctionDateTime = new Date(targetDate.getTime() + (h * 60 + m - timezoneOffset) * 60000);

        const finalCheckIn = type === 'In' ? correctionDateTime : (existing?.checkIn || null);
        if (type === 'Out' && finalCheckIn && correctionDateTime <= finalCheckIn) {
          // Shift malam: jam pulang pagi hari berikutnya
          correctionDateTime = new Date(correctionDateTime.getTime() + 86400000);
        }
        const finalCheckOut = type === 'Out' ? correctionDateTime : (existing?.checkOut || null);

        const evalRes = evaluateAttendance({
          checkIn: finalCheckIn,
          checkOut: finalCheckOut,
          dateObj: targetDate,
          shiftStart,
          shiftEnd,
          gracePeriod,
          penaltyRules,
          roundingConfig,
          restDay,
        });

        const updateData = {
          mode: 'Koreksi HRD',
          status: evalRes.status,
          lateMinutes: evalRes.lateMinutes,
          notes: `Koreksi ${type} disetujui: ${fresh.reason}`,
        };
        if (type === 'In') updateData.checkIn = correctionDateTime;
        else updateData.checkOut = correctionDateTime;

        // Hitung ulang lembur bila mode AUTO & bukan ALL IN
        const isAllIn = String(employee?.salaryCategory || '').trim().toUpperCase() === 'ALL IN';
        if (otSettings.overtimeMode !== 'MANUAL' && !isAllIn && finalCheckIn && finalCheckOut) {
          let monthSoFar = 0;
          if (otSettings.otMaxPerMonth > 0) {
            const monthStart = new Date(Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth(), 1));
            const monthEnd = new Date(monthStart);
            monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1);
            const agg = await tx.attendance.aggregate({
              where: { employeeId, date: { gte: monthStart, lt: monthEnd }, ...(existing ? { id: { not: existing.id } } : {}) },
              _sum: { overtimeHours: true },
            });
            monthSoFar = agg._sum.overtimeHours || 0;
          }
          updateData.overtimeHours = computeOvertimeHours({
            checkIn: finalCheckIn,
            checkOut: finalCheckOut,
            dateObj: targetDate,
            shiftStart,
            shiftEnd,
            restDay,
            effectiveShift,
            otSettings,
            timezoneOffset,
            monthSoFar,
          });
        }

        await tx.attendance.upsert({
          where: { employeeId_date: { employeeId, date: targetDate } },
          update: updateData,
          create: {
            employeeId,
            date: targetDate,
            ...updateData,
          },
        });
      }

      // Jika DITOLAK & koreksi tipe "In": batalkan check-in provisional
      if (status === 'REJECTED' && fresh.type === 'In') {
        const att = await tx.attendance.findUnique({
          where: { employeeId_date: { employeeId: fresh.employeeId, date: targetDate } },
        });
        if (att && att.mode === 'Koreksi' && att.source === 'correction') {
          if (!att.checkOut) {
            await tx.attendance.delete({ where: { id: att.id } });
          } else {
            const finalStatus = resolveStatus(null, att.checkOut, 'ABSENT', targetDate, penaltyRules, shiftEnd, shiftStart);
            await tx.attendance.update({
              where: { id: att.id },
              data: {
                checkIn: null,
                lateMinutes: 0,
                status: finalStatus,
                mode: 'Sistem',
                source: 'system',
                notes: 'Pengajuan koreksi masuk ditolak',
              },
            });
          }
        }
      }

      return updCorr;
    });

    res.json({ success: true, message: `Correction ${status.toLowerCase()}`, data: updatedCorrection });
  } catch (err) {
    handleControllerError(res, err, 'correctionController');
  }
};

/**
 * GET /api/corrections/employee/:empId
 */
const getByEmployee = async (req, res) => {
  try {
    const empId = parseInt(req.params.empId, 10);
    const corrections = await prisma.correctionRequest.findMany({
      where: { employeeId: empId },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      success: true,
      data: corrections.map(c => ({
        id: c.id,
        date: c.date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }),
        type: c.type,
        time: c.time,
        reason: c.reason,
        status: c.status,
        reviewNote: c.reviewNote,
        createdAt: c.createdAt,
      })),
    });
  } catch (err) {
    handleControllerError(res, err, 'correctionController');
  }
};

module.exports = { create, getAll, review, getByEmployee };
