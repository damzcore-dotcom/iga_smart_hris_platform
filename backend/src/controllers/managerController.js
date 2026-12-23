const prisma = require('../prismaClient');
const { resolveStatus, parsePenaltySettings, isRestDay, getShiftEndForDate } = require('../utils/lateCalculator');
const { handleControllerError } = require('../middleware/validate');
const { toJakartaDateString, eachDateInRange, parseJakartaDate } = require('../utils/timezoneHelper');
const { getUTCToday, getUTCStartOfWeek, getUTCStartOfMonth, getUTCEndOfDay, parseUTCDate } = require('../utils/dateHelper');
const { nonBhlWhere } = require('../utils/deviceSync');

/**
 * Resolve & enforce Manager department RBAC scope strictly.
 * Prevents missing ManagerAccess or undefined managedDeptId from leaking all company departments.
 */
async function resolveManagerScope(userId, role) {
  if (role === 'SUPER_ADMIN' || role === 'ADMIN' || role === 'DIREKTUR') {
    return { authorized: true, isAllDepts: true, deptId: null };
  }
  const ma = await prisma.managerAccess.findUnique({ where: { userId } });
  if (!ma) return { authorized: false, isAllDepts: false, deptId: null };
  if (ma.manageAllDepts) return { authorized: true, isAllDepts: true, deptId: null };
  if (!ma.managedDeptId) return { authorized: false, isAllDepts: false, deptId: null };
  return { authorized: true, isAllDepts: false, deptId: ma.managedDeptId };
}

/**
 * GET /api/manager/dashboard
 */
const getDashboard = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const scope = await resolveManagerScope(user.id, user.role);
    if (!scope.authorized) {
      return res.status(403).json({ success: false, message: 'Akun Manager belum ditugaskan ke departemen mana pun.' });
    }
    const { isAllDepts, deptId } = scope;

    const startOfDay = getUTCToday();
    const endOfDay = getUTCEndOfDay(startOfDay);

    const empWhere = {
      status: 'ACTIVE',
      ...nonBhlWhere(),
    };
    if (!isAllDepts) empWhere.departmentId = deptId;

    const employees = await prisma.employee.findMany({ where: empWhere });
    const employeeIds = employees.map(e => e.id);

    const attendance = await prisma.attendance.findMany({
      where: { employeeId: { in: employeeIds }, date: { gte: startOfDay, lte: endOfDay } },
      include: { employee: true }
    });

    const totalEmployees = employeeIds.length;
    const present = attendance.filter(a => ['PRESENT', 'LATE', 'EARLY_DEPARTURE', 'HALF_DAY'].includes(a.status));
    const late = attendance.filter(a => a.status === 'LATE');
    const onLeave = await prisma.leaveRequest.count({
      where: { employeeId: { in: employeeIds }, status: 'APPROVED', startDate: { lte: endOfDay }, endDate: { gte: startOfDay } }
    });
    const absent = Math.max(0, totalEmployees - present.length - onLeave);

    res.json({
      success: true,
      data: {
        stats: {
          totalEmployees,
          present: present.length,
          late: late.length,
          onLeave,
          absent
        },
        lateEmployees: late.map(a => ({
          name: a.employee.name,
          employeeCode: a.employee.employeeCode,
          checkIn: a.checkIn,
          lateMinutes: a.lateMinutes
        }))
      }
    });
  } catch (err) { handleControllerError(res, err, 'managerController'); }
};

/**
 * GET /api/manager/attendance-options
 */
const getAttendanceOptions = async (req, res) => {
  try {
    const scope = await resolveManagerScope(req.user.id, req.user.role);
    if (!scope.authorized) {
      return res.status(403).json({ success: false, message: 'Akun Manager belum ditugaskan ke departemen mana pun.' });
    }
    const { isAllDepts, deptId } = scope;

    const departments = isAllDepts
      ? await prisma.department.findMany({ orderBy: { name: 'asc' } })
      : await prisma.department.findMany({ where: { id: deptId } });

    const baseWhere = {
      status: 'ACTIVE',
      ...nonBhlWhere(),
    };
    if (!isAllDepts) baseWhere.departmentId = deptId;

    const empOptions = await prisma.employee.findMany({ where: baseWhere, select: { section: true, position: true } });
    const sections = [...new Set(empOptions.map(e => e.section).filter(Boolean))].sort();
    const positions = [...new Set(empOptions.map(e => e.position).filter(Boolean))].sort();

    const statuses = ['PRESENT', 'LATE', 'MANGKIR', 'HOLIDAY', 'CUTI', 'SAKIT', 'IZIN', 'ABSENT'];

    res.json({ success: true, data: { departments, sections, positions, statuses } });
  } catch (err) { handleControllerError(res, err, 'managerController'); }
};

/**
 * GET /api/manager/attendance
 */
const getAttendance = async (req, res) => {
  try {
    const scope = await resolveManagerScope(req.user.id, req.user.role);
    if (!scope.authorized) {
      return res.status(403).json({ success: false, message: 'Akun Manager belum ditugaskan ke departemen mana pun.' });
    }
    const { isAllDepts, deptId: managedDeptId } = scope;

    const { period, startDate, endDate, dept, section, position, status, search, page = 1, limit = 50, sortBy, order } = req.query;

    const dateRange = {};
    const now = new Date();
    const normPeriod = String(period || '').toLowerCase();
    const todayUtc = getUTCToday();
    if (normPeriod === 'today') {
      dateRange.gte = todayUtc; dateRange.lte = getUTCEndOfDay(todayUtc);
    } else if (normPeriod === 'week') {
      dateRange.gte = getUTCStartOfWeek(now); dateRange.lte = getUTCEndOfDay(todayUtc);
    } else if (normPeriod === 'month') {
      dateRange.gte = getUTCStartOfMonth(now); dateRange.lte = getUTCEndOfDay(todayUtc);
    } else if (normPeriod === 'custom' && startDate && endDate) {
      dateRange.gte = parseUTCDate(startDate);
      dateRange.lte = getUTCEndOfDay(parseUTCDate(endDate));
    }

    const where = Object.keys(dateRange).length ? { date: dateRange } : {};
    const empWhere = {
      status: 'ACTIVE',
      ...nonBhlWhere(),
    };
    if (!isAllDepts) empWhere.departmentId = managedDeptId;
    if (dept && dept !== 'All' && isAllDepts) empWhere.department = { name: dept };
    if (section && section !== 'All') empWhere.section = section;
    if (position && position !== 'All') empWhere.position = position;
    if (search) {
      empWhere.AND = [
        ...(empWhere.AND || []),
        {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { employeeCode: { contains: search, mode: 'insensitive' } }
          ]
        }
      ];
    }

    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);

    if (status === 'Absent' || status === 'ABSENT') {
      const allEmployees = await prisma.employee.findMany({
        where: empWhere,
        include: { department: true }
      });

      const attendedIds = (await prisma.attendance.findMany({
        where: { ...(Object.keys(dateRange).length ? { date: dateRange } : {}), employee: empWhere },
        select: { employeeId: true }
      })).map(a => a.employeeId);

      const absentList = allEmployees.filter(e => !attendedIds.includes(e.id));
      const total = absentList.length;

      if (sortBy === 'name') {
        absentList.sort((a, b) => order === 'asc' ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name));
      }

      const paginated = absentList.slice(skip, skip + parseInt(limit, 10));

      const finalData = paginated.map(e => ({
        id: `absent-${e.id}`,
        date: (dateRange.gte || todayUtc).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }),
        rawDate: dateRange.gte || todayUtc,
        employeeCode: e.employeeCode,
        nik: e.employeeCode,
        name: e.name,
        dept: e.department?.name || '-',
        section: e.section,
        position: e.position,
        checkIn: '-- : --',
        checkOut: '-- : --',
        status: 'Alpa',
        rawStatus: 'ABSENT',
        lateMinutes: 0
      }));

      return res.json({ success: true, data: finalData, total, totalPages: Math.ceil(total / parseInt(limit, 10)) });
    }

    where.employee = empWhere;
    if (status) {
      const statusMap = {
        'Present': 'PRESENT',
        'Late': 'LATE',
        'Mangkir': 'MANGKIR',
        'Missing': 'MANGKIR',
        'Absent': 'ABSENT',
        'Alpa': 'ABSENT',
        'Holiday': 'HOLIDAY',
        'Cuti': 'CUTI',
        'Sakit': 'SAKIT',
        'Izin': 'IZIN',
        'Early Departure': 'EARLY_DEPARTURE',
        'Pulang Cepat': 'EARLY_DEPARTURE'
      };
      const statusValues = status.split(',').map(s => {
        const trimmed = s.trim();
        return statusMap[trimmed] || trimmed.toUpperCase();
      });
      if (statusValues.length === 1) {
        where.status = statusValues[0];
      } else {
        where.status = { in: statusValues };
      }
    }

    let orderBy = { date: 'desc' };
    if (sortBy) {
      const sortDir = order === 'asc' ? 'asc' : 'desc';
      if (sortBy === 'name') orderBy = { employee: { name: sortDir } };
      else if (sortBy === 'dept') orderBy = { employee: { department: { name: sortDir } } };
      else orderBy = { [sortBy]: sortDir };
    }

    const settingsList = await prisma.settings.findMany();
    const { penaltyRules } = parsePenaltySettings(settingsList);
    const workingDays = (() => { try { return JSON.parse(settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();
    const isSaturdayHalfDay = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
    const satCheckoutTime = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';

    const [records, total, allRecords, calendarOverrides, rosterOverrides] = await Promise.all([
      prisma.attendance.findMany({
        where,
        include: { employee: { include: { department: true, shift: true } } },
        orderBy,
        skip,
        take: parseInt(limit, 10)
      }),
      prisma.attendance.count({ where }),
      prisma.attendance.findMany({
        where,
        include: { employee: { include: { shift: true } } }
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
      })
    ]);

    const overrideMap = {};
    if (calendarOverrides) {
      calendarOverrides.forEach(c => {
        overrideMap[toJakartaDateString(c.date)] = c;
      });
    }

    const rosterMap = new Map();
    if (rosterOverrides) {
      for (const ov of rosterOverrides) {
        let d = new Date(ov.startDate);
        const endD = new Date(ov.endDate);
        while (d <= endD) {
          const dStr = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
          rosterMap.set(`${ov.employeeId}_${dStr}`, ov.shift);
          d.setUTCDate(d.getUTCDate() + 1);
        }
      }
    }

    const resolveRecordStatus = (r) => {
      const dateStr = toJakartaDateString(r.date);
      const rosterShift = rosterMap.get(`${r.employeeId}_${dateStr}`);
      const effectiveShift = rosterShift || r.employee?.shift || null;
      const shiftStart = effectiveShift?.startTime || '08:00';
      const shiftEnd = getShiftEndForDate(effectiveShift, r.date, { isSaturdayHalfDay, satCheckoutTime });
      let resolved = resolveStatus(r.checkIn, r.checkOut, r.status, r.date, penaltyRules, shiftEnd, shiftStart);

      if (resolved === 'MANGKIR' || resolved === 'ABSENT' || resolved === 'HOLIDAY') {
        const override = overrideMap[dateStr] || null;
        if (isRestDay(r.date, { workingDays, calendarOverride: override, effectiveShift })) {
          resolved = 'HOLIDAY';
        }
      }
      return resolved;
    };

    const summary = { total: allRecords.length, hadir: 0, telat: 0, mangkir: 0, absen: 0, holiday: 0, cuti: 0, sakit: 0, izin: 0, earlyDeparture: 0, totalLate: 0, uniqueEmployeeCount: 0 };
    const uniqueEmployees = new Set();
    allRecords.forEach(r => {
      uniqueEmployees.add(r.employeeId);
      const resolved = resolveRecordStatus(r);

      if (resolved === 'PRESENT') summary.hadir++;
      else if (resolved === 'LATE') summary.telat++;
      else if (resolved === 'MANGKIR') summary.mangkir++;
      else if (resolved === 'HOLIDAY') summary.holiday++;
      else if (resolved === 'CUTI') summary.cuti++;
      else if (resolved === 'SAKIT') summary.sakit++;
      else if (resolved === 'IZIN') summary.izin++;
      else if (resolved === 'EARLY_DEPARTURE') summary.earlyDeparture++;
      else summary.absen++;

      const penalty = (resolved === 'MANGKIR')
        ? ((r.lateMinutes || 0) > 0 ? r.lateMinutes : (!r.checkIn ? penaltyRules.rule1Minutes : penaltyRules.rule3Minutes))
        : 0;
      summary.totalLate += (resolved === 'MANGKIR' ? 0 : (r.lateMinutes || 0)) + penalty;
    });
    summary.uniqueEmployeeCount = uniqueEmployees.size;

    res.json({
      success: true,
      total,
      page: parseInt(page, 10),
      totalPages: Math.ceil(total / parseInt(limit, 10)),
      summary,
      data: records.map(att => {
        const resolved = resolveRecordStatus(att);
        const lateMins = resolved === 'HOLIDAY' ? 0 : (att.lateMinutes || 0);

        let displayStatus = 'Alpa';
        if (resolved === 'PRESENT') displayStatus = 'Hadir';
        else if (resolved === 'LATE') displayStatus = 'Terlambat';
        else if (resolved === 'MANGKIR') displayStatus = 'Mangkir';
        else if (resolved === 'HOLIDAY') displayStatus = 'Libur';
        else if (resolved === 'CUTI') displayStatus = 'Cuti';
        else if (resolved === 'SAKIT') displayStatus = 'Sakit';
        else if (resolved === 'IZIN') displayStatus = 'Izin';
        else if (resolved === 'EARLY_DEPARTURE') displayStatus = 'Pulang Cepat';
        else if (resolved === 'ABSENT') displayStatus = 'Alpa';

        return {
          id: att.id,
          name: att.employee.name,
          employeeCode: att.employee.employeeCode,
          dept: att.employee.department?.name || '-',
          section: att.employee.section,
          position: att.employee.position,
          date: att.date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }),
          rawDate: att.date,
          checkIn: att.checkIn ? att.checkIn.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta', hour12: false }) : '-- : --',
          checkOut: att.checkOut ? att.checkOut.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta', hour12: false }) : '-- : --',
          status: displayStatus,
          rawStatus: resolved,
          lateMinutes: lateMins,
          mode: att.mode,
          source: att.source,
        };
      }),
    });
  } catch (err) { handleControllerError(res, err, 'managerController'); }
};

/**
 * GET /api/manager/leave-requests
 */
const getLeaveRequests = async (req, res) => {
  try {
    const scope = await resolveManagerScope(req.user.id, req.user.role);
    if (!scope.authorized) {
      return res.status(403).json({ success: false, message: 'Akun Manager belum ditugaskan ke departemen mana pun.' });
    }
    const { isAllDepts, deptId } = scope;

    const leaveWhere = {
      employee: {
        ...nonBhlWhere(),
        ...(isAllDepts ? {} : { departmentId: deptId })
      }
    };

    const requests = await prisma.leaveRequest.findMany({
      where: leaveWhere,
      include: { employee: { include: { department: true } } },
      orderBy: { createdAt: 'desc' }
    });

    res.json({
      success: true,
      data: requests.map(r => ({
        id: r.id,
        nik: r.employee.employeeCode,
        name: r.employee.name,
        department: r.employee.department?.name || '-',
        section: r.employee.section || '-',
        type: r.type,
        startDate: r.startDate,
        endDate: r.endDate,
        reason: r.reason,
        status: r.status,
        medicalAttachment: r.medicalAttachment && r.medicalAttachment.startsWith('leave-attachments/')
          ? `/minio/${r.medicalAttachment}`
          : r.medicalAttachment
      }))
    });
  } catch (err) { handleControllerError(res, err, 'managerController'); }
};

/**
 * PUT /api/manager/leave-requests/:id
 * Full transactional leave approval matching Admin workflow:
 * PENDING guard + quota deduction (skip rest days) + Attendance upsert + employee notification.
 */
const updateLeaveRequest = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { status, reviewNote } = req.body;

    if (!['APPROVED', 'REJECTED'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Status tidak valid (APPROVED / REJECTED).' });
    }

    const scope = await resolveManagerScope(req.user.id, req.user.role);
    if (!scope.authorized) {
      return res.status(403).json({ success: false, message: 'Akun Manager belum ditugaskan ke departemen mana pun.' });
    }
    const { isAllDepts, deptId } = scope;

    const request = await prisma.leaveRequest.findUnique({
      where: { id },
      include: { employee: { include: { shift: true } } }
    });

    if (!request) return res.status(404).json({ success: false, message: 'Leave request not found' });

    if (!isAllDepts && request.employee.departmentId !== deptId) {
      return res.status(403).json({ success: false, message: 'Authorization error: You do not have access to this department.' });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const fresh = await tx.leaveRequest.findUnique({ where: { id } });
      if (!fresh || fresh.status !== 'PENDING') {
        throw new Error('Pengajuan cuti ini sudah diproses sebelumnya.');
      }

      const result = await tx.leaveRequest.update({
        where: { id },
        data: { status, reviewNote }
      });

      if (status === 'APPROVED') {
        const startStr = toJakartaDateString(request.startDate);
        const endStr = toJakartaDateString(request.endDate);
        if (startStr > endStr) throw new Error('Rentang tanggal tidak valid.');
        const dateRangeList = eachDateInRange(startStr, endStr);
        if (dateRangeList.length > 60) throw new Error('Durasi cuti melebihi batas maksimal 60 hari.');

        const rangeStart = parseJakartaDate(startStr);
        const rangeEnd = parseJakartaDate(endStr);
        const [wdSetting, calRows, shiftOverrides, empFull] = await Promise.all([
          tx.settings.findUnique({ where: { key: 'workingDays' } }),
          tx.companyCalendar.findMany({ where: { date: { gte: rangeStart, lte: rangeEnd } } }),
          tx.employeeShiftOverride.findMany({
            where: { employeeId: request.employeeId, startDate: { lte: rangeEnd }, endDate: { gte: rangeStart } },
            include: { shift: true }
          }),
          tx.employee.findUnique({ where: { id: request.employeeId }, include: { shift: true } })
        ]);
        const workingDays = (() => { try { return JSON.parse(wdSetting?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();
        const calMap = new Map(calRows.map(c => [toJakartaDateString(c.date), c]));

        const chargeableDates = dateRangeList.filter(dStr => {
          const dObj = parseJakartaDate(dStr);
          const ovShift = shiftOverrides.find(o => dStr >= toJakartaDateString(o.startDate) && dStr <= toJakartaDateString(o.endDate))?.shift || null;
          const effShift = ovShift || empFull?.shift || null;
          return !isRestDay(dObj, { workingDays, calendarOverride: calMap.get(dStr) || null, effectiveShift: effShift });
        });

        const normType = String(request.type || '').trim().toUpperCase();
        if (normType === 'CUTI' && chargeableDates.length > 0) {
          if (!empFull || empFull.remainingLeave < chargeableDates.length) {
            throw new Error(`Kuota cuti tidak mencukupi. Sisa: ${empFull?.remainingLeave ?? 0} hari, dibutuhkan: ${chargeableDates.length} hari kerja.`);
          }
          await tx.employee.update({
            where: { id: request.employeeId },
            data: { remainingLeave: { decrement: chargeableDates.length } }
          });
        }

        const statusMap = { CUTI: 'CUTI', SAKIT: 'SAKIT', IZIN: 'IZIN' };
        const attStatus = statusMap[normType] || 'IZIN';
        const targetDates = chargeableDates.length > 0 ? chargeableDates : dateRangeList;

        for (const dStr of targetDates) {
          const dateKey = parseJakartaDate(dStr);
          await tx.attendance.upsert({
            where: { employeeId_date: { employeeId: request.employeeId, date: dateKey } },
            update: {
              status: attStatus,
              checkIn: null,
              checkOut: null,
              lateMinutes: 0,
              overtimeHours: 0,
              mode: 'Leave System',
              notes: `Approved ${request.type} (Manager): ${request.reason}`
            },
            create: {
              employeeId: request.employeeId,
              date: dateKey,
              status: attStatus,
              checkIn: null,
              checkOut: null,
              lateMinutes: 0,
              overtimeHours: 0,
              mode: 'Leave System',
              notes: `Approved ${request.type} (Manager): ${request.reason}`
            }
          });
        }
      }

      return result;
    });

    await prisma.notification.create({
      data: {
        employeeId: request.employeeId,
        title: `Pengajuan ${request.type} ${status === 'APPROVED' ? 'Disetujui' : 'Ditolak'}`,
        message: `Pengajuan ${request.type} Anda (${toJakartaDateString(request.startDate)} s.d. ${toJakartaDateString(request.endDate)}) telah ${status === 'APPROVED' ? 'disetujui' : 'ditolak'} oleh Manager.${reviewNote ? ` Catatan: ${reviewNote}` : ''}`
      }
    }).catch(() => {});

    res.json({ success: true, message: 'Leave request updated successfully', data: updated });
  } catch (err) { handleControllerError(res, err, 'managerController'); }
};

const getWeeklyTrends = async (req, res) => {
  try {
    const scope = await resolveManagerScope(req.user.id, req.user.role);
    if (!scope.authorized) {
      return res.status(403).json({ success: false, message: 'Akun Manager belum ditugaskan ke departemen mana pun.' });
    }
    const { isAllDepts, deptId } = scope;

    const empWhere = {
      status: 'ACTIVE',
      ...nonBhlWhere(),
    };
    if (!isAllDepts) empWhere.departmentId = deptId;

    const employees = await prisma.employee.findMany({ where: empWhere });
    const employeeIds = employees.map(e => e.id);

    const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const todayUtc = getUTCToday();
    const weekStart = new Date(todayUtc);
    weekStart.setUTCDate(weekStart.getUTCDate() - 6);
    const weekEnd = new Date(todayUtc);
    weekEnd.setUTCDate(weekEnd.getUTCDate() + 1);

    const records = await prisma.attendance.findMany({
      where: {
        employeeId: { in: employeeIds },
        date: { gte: weekStart, lt: weekEnd }
      },
      select: { date: true, status: true },
    });

    const dayMap = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(todayUtc);
      d.setUTCDate(d.getUTCDate() - i);
      const key = toJakartaDateString(d);
      dayMap[key] = { name: dayLabels[d.getUTCDay()], present: 0, late: 0, leave: 0 };
    }

    records.forEach(r => {
      const key = toJakartaDateString(r.date);
      if (dayMap[key]) {
        if (['PRESENT', 'EARLY_DEPARTURE', 'HALF_DAY'].includes(r.status)) dayMap[key].present++;
        else if (r.status === 'LATE') dayMap[key].late++;
        else if (['IZIN', 'SAKIT', 'CUTI'].includes(r.status)) dayMap[key].leave++;
      }
    });

    res.json({ success: true, data: Object.values(dayMap) });
  } catch (err) {
    handleControllerError(res, err, 'managerController');
  }
};

const getRecentLate = async (req, res) => {
  try {
    const scope = await resolveManagerScope(req.user.id, req.user.role);
    if (!scope.authorized) {
      return res.status(403).json({ success: false, message: 'Akun Manager belum ditugaskan ke departemen mana pun.' });
    }
    const { isAllDepts, deptId } = scope;

    const empWhere = {
      status: 'ACTIVE',
      ...nonBhlWhere(),
    };
    if (!isAllDepts) empWhere.departmentId = deptId;

    const employees = await prisma.employee.findMany({ where: empWhere });
    const employeeIds = employees.map(e => e.id);

    const records = await prisma.attendance.findMany({
      where: {
        employeeId: { in: employeeIds },
        status: 'LATE'
      },
      include: { employee: { include: { department: true } } },
      orderBy: { checkIn: 'desc' },
      take: 5,
    });

    res.json({
      success: true,
      data: records.map(r => ({
        name: r.employee.name,
        dept: r.employee.department?.name || '-',
        lateMinutes: r.lateMinutes,
        checkIn: r.checkIn ? r.checkIn.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta', hour12: false }) : '--:--',
        avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${r.employee.name}`,
      })),
    });
  } catch (err) {
    handleControllerError(res, err, 'managerController');
  }
};

module.exports = { getDashboard, getAttendanceOptions, getAttendance, getLeaveRequests, updateLeaveRequest, getWeeklyTrends, getRecentLate, resolveManagerScope };
