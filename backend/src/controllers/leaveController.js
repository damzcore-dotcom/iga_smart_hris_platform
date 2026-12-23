const prisma = require('../prismaClient');
const { sendWAMessage } = require('../services/whatsappService');
const { uploadBase64ToMinio } = require('../utils/minioHelper');
const { handleControllerError } = require('../middleware/validate');
const { toJakartaDateString, eachDateInRange, parseJakartaDate } = require('../utils/timezoneHelper');
const { isRestDay } = require('../utils/lateCalculator');
const { nonBhlWhere } = require('../utils/deviceSync');

const mapLeaveRequest = (r) => {
  if (!r) return r;
  let attachmentUrl = r.medicalAttachment;
  if (attachmentUrl && attachmentUrl.startsWith('leave-attachments/')) {
    attachmentUrl = `/minio/${attachmentUrl}`;
  }
  return {
    ...r,
    medicalAttachment: attachmentUrl
  };
};

/**
 * POST /api/leave
 * Employee submits a leave request
 */
const create = async (req, res) => {
  try {
    const { employeeId, startDate, endDate, type, reason } = req.body;

    if (!employeeId || !startDate || !endDate || !type || !reason) {
      return res.status(400).json({ success: false, message: 'All fields are required' });
    }
    
    if (new Date(startDate) > new Date(endDate)) {
      return res.status(400).json({ success: false, message: 'End date cannot be earlier than start date' });
    }

    let attachmentPath = null;
    if (req.body.medicalAttachment) {
      try {
        attachmentPath = await uploadBase64ToMinio('leave-attachments', req.body.medicalAttachment, `emp_${employeeId}`);
      } catch (uploadErr) {
        return res.status(400).json({ success: false, message: 'Gagal mengunggah lampiran medis: ' + uploadErr.message });
      }
    }

    const leave = await prisma.leaveRequest.create({
      data: {
        employeeId: parseInt(employeeId),
        startDate: new Date(startDate),
        endDate: new Date(endDate),
        type,
        reason,
        medicalAttachment: attachmentPath
      }
    });

    res.json({ success: true, message: 'Leave request submitted successfully', data: mapLeaveRequest(leave) });
  } catch (err) {
    handleControllerError(res, err, 'leaveController');
  }
};

/**
 * GET /api/leave
 * Admin lists all leave requests
 */
const getAll = async (req, res) => {
  try {
    const { status, search, dept } = req.query;
    const where = {};
    if (status && status !== 'All') where.status = status;
    
    const employeeFilter = {};
    if (search) employeeFilter.name = { contains: search, mode: 'insensitive' };
    if (dept && dept !== 'All') employeeFilter.department = { name: dept };
    
    if (Object.keys(employeeFilter).length > 0) {
      where.employee = employeeFilter;
    }

    const requests = await prisma.leaveRequest.findMany({
      where,
      include: { employee: { select: { name: true, employeeCode: true, department: true } } },
      orderBy: { createdAt: 'desc' }
    });

    res.json({
      success: true,
      data: requests.map(r => mapLeaveRequest({
        ...r,
        employeeName: r.employee.name,
        employeeCode: r.employee.employeeCode,
        dept: r.employee.department.name
      }))
    });
  } catch (err) {
    handleControllerError(res, err, 'leaveController');
  }
};

/**
 * GET /api/leave/employee/:empId
 * Employee lists their own requests
 */
const getByEmployee = async (req, res) => {
  try {
    const empId = parseInt(req.params.empId);
    const requests = await prisma.leaveRequest.findMany({
      where: { employeeId: empId },
      orderBy: { createdAt: 'desc' }
    });
    res.json({ success: true, data: requests.map(mapLeaveRequest) });
  } catch (err) {
    handleControllerError(res, err, 'leaveController');
  }
};

/**
 * PUT /api/leave/:id/review
 * Admin approves or rejects
 */
const review = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { status, reviewNote } = req.body;

    if (!['APPROVED', 'REJECTED'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }

    const leave = await prisma.leaveRequest.findUnique({
      where: { id },
      include: { employee: true }
    });

    if (!leave) {
      return res.status(404).json({ success: false, message: 'Request not found' });
    }

    // Use transaction to prevent race condition on quota deduction
    const updated = await prisma.$transaction(async (tx) => {
      // Re-fetch inside transaction to get latest state
      const freshLeave = await tx.leaveRequest.findUnique({ where: { id } });
      if (freshLeave.status !== 'PENDING') {
        throw new Error('This request has already been processed');
      }

      const result = await tx.leaveRequest.update({
        where: { id },
        data: { status, reviewNote }
      });

      // AUTO ATTENDANCE LOGIC & QUOTA DEDUCTION (skip hari libur/Sabtu OFF/hari non-kerja)
      if (status === 'APPROVED') {
        const startStr = toJakartaDateString(leave.startDate);
        const endStr = toJakartaDateString(leave.endDate);
        if (startStr > endStr) throw new Error('Invalid date range');

        const dateRangeList = eachDateInRange(startStr, endStr);
        if (dateRangeList.length > 60) throw new Error('Leave quota limits applied. Max duration exceeded.');

        const rangeStart = parseJakartaDate(startStr);
        const rangeEnd = parseJakartaDate(endStr);
        const [wdSetting, calRows, shiftOverrides, empFull] = await Promise.all([
          tx.settings.findUnique({ where: { key: 'workingDays' } }),
          tx.companyCalendar.findMany({ where: { date: { gte: rangeStart, lte: rangeEnd } } }),
          tx.employeeShiftOverride.findMany({
            where: { employeeId: leave.employeeId, startDate: { lte: rangeEnd }, endDate: { gte: rangeStart } },
            include: { shift: true }
          }),
          tx.employee.findUnique({ where: { id: leave.employeeId }, include: { shift: true } })
        ]);
        const workingDays = (() => { try { return JSON.parse(wdSetting?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();
        const calMap = new Map(calRows.map(c => [toJakartaDateString(c.date), c]));

        const chargeableDates = dateRangeList.filter(dStr => {
          const dObj = parseJakartaDate(dStr);
          const ovShift = shiftOverrides.find(o => dStr >= toJakartaDateString(o.startDate) && dStr <= toJakartaDateString(o.endDate))?.shift || null;
          const effShift = ovShift || empFull?.shift || null;
          return !isRestDay(dObj, { workingDays, calendarOverride: calMap.get(dStr) || null, effectiveShift: effShift });
        });

        const normLeaveType = String(leave.type || '').trim().toUpperCase();
        // Potong kuota hanya untuk hari kerja efektif bila jenis = CUTI (case-insensitive)
        if (normLeaveType === 'CUTI' && chargeableDates.length > 0) {
          if (!empFull || empFull.remainingLeave < chargeableDates.length) {
            throw new Error(`Kuota cuti tidak mencukupi. Sisa: ${empFull?.remainingLeave ?? 0} hari, dibutuhkan: ${chargeableDates.length} hari kerja.`);
          }

          await tx.employee.update({
            where: { id: leave.employeeId },
            data: { remainingLeave: { decrement: chargeableDates.length } }
          });
        }

        const statusMap = {
          'CUTI': 'CUTI',
          'SAKIT': 'SAKIT',
          'IZIN': 'IZIN'
        };
        const attStatus = statusMap[normLeaveType] || 'IZIN';

        const targetDates = chargeableDates.length > 0 ? chargeableDates : dateRangeList;
        for (const dStr of targetDates) {
          const dateKey = parseJakartaDate(dStr);

          const existingAtt = await tx.attendance.findUnique({
            where: { 
              employeeId_date: { 
                employeeId: leave.employeeId, 
                date: dateKey 
              } 
            }
          });

          const attData = {
            status: attStatus,
            checkIn: null,
            checkOut: null,
            lateMinutes: 0,
            overtimeHours: 0,
            mode: 'Leave System',
            notes: `Approved ${leave.type}: ${leave.reason}`
          };

          if (existingAtt) {
            await tx.attendance.update({
              where: { id: existingAtt.id },
              data: attData
            });
          } else {
            await tx.attendance.create({
              data: {
                ...attData,
                employeeId: leave.employeeId,
                date: dateKey
              }
            });
          }
        }
      }

      return result;
    });

    // Notify employee (outside transaction — non-critical)
    await prisma.notification.create({
      data: {
        employeeId: leave.employeeId,
        title: `Leave Request ${status}`,
        message: `Your ${leave.type} request for ${leave.startDate.toLocaleDateString()} to ${leave.endDate.toLocaleDateString()} has been ${status.toLowerCase()}. ${reviewNote ? `Note: ${reviewNote}` : ''}`
      }
    });

    // Send Push Notification
    try {
      const pushService = require('../services/pushNotificationService');
      const statusText = status === 'APPROVED' ? 'Disetujui' : 'Ditolak';
      const noteText = reviewNote ? ` Catatan: ${reviewNote}` : '';
      const formattedStart = new Date(leave.startDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
      const formattedEnd = new Date(leave.endDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
      const dateStr = formattedStart === formattedEnd ? formattedStart : `${formattedStart} - ${formattedEnd}`;
      
      await pushService.sendPushNotification(
        leave.employeeId,
        `Pengajuan Cuti ${statusText}`,
        `Pengajuan ${leave.type} Anda (${dateStr}) telah ${statusText.toLowerCase()}.${noteText}`
      );
    } catch (pushErr) {
      console.error('[Push Notification Error] Failed to send push in leave review:', pushErr);
    }

    // Kirim notifikasi WhatsApp
    if (leave.employee && leave.employee.phone) {
      const formatDate = (dateStr) => {
        const d = new Date(dateStr);
        return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' });
      };
      
      const startStr = formatDate(leave.startDate);
      const endStr = formatDate(leave.endDate);
      const dateRange = startStr === endStr ? startStr : `${startStr} s.d. ${endStr}`;
      
      const waMsg = `*Smart HRIS Platform - Leave Request Update*\n\n` +
        `Halo ${leave.employee.name},\n\n` +
        `Pengajuan cuti/izin Anda:\n` +
        `• Jenis: ${leave.type}\n` +
        `• Tanggal: ${dateRange}\n` +
        `• Alasan: ${leave.reason}\n` +
        `• Status: *${status === 'APPROVED' ? 'DISETUJUI' : 'DITOLAK'}*\n` +
        (reviewNote ? `• Catatan Peninjau: ${reviewNote}\n` : '') +
        `\nTerima kasih,\nTim HRD Smart HRIS Platform`;
      
      sendWAMessage(leave.employee.phone, waMsg).catch(err => {
        console.error('[LeaveController] Failed to send WA notification:', err);
      });
    }

    res.json({ success: true, message: `Request ${status.toLowerCase()} successfully`, data: mapLeaveRequest(updated) });
  } catch (err) {
    handleControllerError(res, err, 'leaveController');
  }
};

/**
 * POST /api/leave/mass
 * Admin applies leave to all employees (e.g., Eid Leave)
 */
const massApply = async (req, res) => {
  try {
    const { startDate, endDate, type, reason, deductQuota = false } = req.body;

    if (!startDate || !endDate || !type || !reason) {
      return res.status(400).json({ success: false, message: 'Start date, end date, type, and reason are required' });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    
    if (start > end) {
      return res.status(400).json({ success: false, message: 'End date cannot be earlier than start date.' });
    }

    // Calculate duration
    const diffTime = end - start;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;

    if (diffDays > 30) {
      return res.status(400).json({ success: false, message: 'Mass leave duration cannot exceed 30 days to prevent buffer overflow.' });
    }

    const employees = await prisma.employee.findMany({ 
      where: { 
        status: 'ACTIVE',
        ...nonBhlWhere()
      },
      include: { shift: true }
    });

    const massDates = eachDateInRange(toJakartaDateString(start), toJakartaDateString(end));
    const [wdSetting, calRows] = await Promise.all([
      prisma.settings.findUnique({ where: { key: 'workingDays' } }),
      prisma.companyCalendar.findMany({ where: { date: { gte: parseJakartaDate(massDates[0]), lte: parseJakartaDate(massDates[massDates.length - 1]) } } })
    ]);
    const workingDays = (() => { try { return JSON.parse(wdSetting?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();
    const calMap = new Map(calRows.map(c => [toJakartaDateString(c.date), c]));
    const normMassType = String(type || '').trim().toUpperCase();

    // Transaction for safety
    await prisma.$transaction(async (tx) => {
      // 1. Save Mass Leave Event Record
      await tx.massLeave.create({
        data: {
          startDate: start,
          endDate: end,
          type,
          reason
        }
      });

      for (const emp of employees) {
        const empWorkDates = normMassType === 'CUTI'
          ? massDates.filter(dStr => !isRestDay(parseJakartaDate(dStr), { workingDays, calendarOverride: calMap.get(dStr) || null, effectiveShift: emp.shift }))
          : massDates;

        // 1. Deduct Quota (case-insensitive & potong sisa kuota proporsional, jangan dilewati diam-diam saat 0 < sisa < hari)
        if (deductQuota && normMassType === 'CUTI' && emp.remainingLeave > 0 && empWorkDates.length > 0) {
          const toDeduct = Math.min(emp.remainingLeave, empWorkDates.length);
          await tx.employee.update({
            where: { id: emp.id },
            data: { remainingLeave: { decrement: toDeduct } }
          });
        }

        // 2. Create Attendance Records (UTC midnight aman untuk semua timezone)
        for (const dStr of empWorkDates) {
          const dateKey = parseJakartaDate(dStr);

          await tx.attendance.upsert({
            where: { employeeId_date: { employeeId: emp.id, date: dateKey } },
            update: {
              status: normMassType === 'CUTI' ? 'CUTI' : 'HOLIDAY',
              checkIn: null,
              checkOut: null,
              lateMinutes: 0,
              overtimeHours: 0,
              mode: 'Mass Leave',
              notes: `[Mass Leave] ${reason}`
            },
            create: {
              employeeId: emp.id,
              date: dateKey,
              status: normMassType === 'CUTI' ? 'CUTI' : 'HOLIDAY',
              checkIn: null,
              checkOut: null,
              lateMinutes: 0,
              overtimeHours: 0,
              mode: 'Mass Leave',
              notes: `[Mass Leave] ${reason}`
            }
          });
        }
      }
    });

    res.json({ success: true, message: `Mass leave applied to ${employees.length} employees.` });
  } catch (err) {
    console.error('Mass leave error:', err);
    handleControllerError(res, err, 'leaveController');
  }
};

/**
 * GET /api/leave/mass
 * Admin lists all mass leave events
 */
const getMassLeaves = async (req, res) => {
  try {
    const list = await prisma.massLeave.findMany({
      orderBy: { startDate: 'desc' }
    });
    res.json({ success: true, data: list });
  } catch (err) {
    handleControllerError(res, err, 'leaveController');
  }
};

/**
 * PUT /api/leave/:id/cancel
 * Employee cancels their own pending leave request
 */
const cancelLeave = async (req, res) => {
  try {
    const id = parseInt(req.params.id);

    const leave = await prisma.leaveRequest.findUnique({ where: { id } });

    if (!leave) {
      return res.status(404).json({ success: false, message: 'Leave request not found' });
    }

    if (leave.status !== 'PENDING') {
      return res.status(400).json({ success: false, message: 'Only pending leave requests can be cancelled' });
    }

    if (leave.employeeId !== req.user.employeeId) {
      return res.status(403).json({ success: false, message: 'You can only cancel your own leave requests' });
    }

    const updated = await prisma.leaveRequest.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });

    res.json({ success: true, message: 'Leave request cancelled successfully', data: mapLeaveRequest(updated) });
  } catch (err) {
    handleControllerError(res, err, 'leaveController');
  }
};

module.exports = { create, getAll, getByEmployee, review, massApply, getMassLeaves, cancelLeave };
