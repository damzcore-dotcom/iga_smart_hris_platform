const prisma = require('../prismaClient');
const { resolveStatus, parsePenaltySettings, getShiftEndForDate, isRestDay } = require('../utils/lateCalculator');
const { handleControllerError } = require('../middleware/validate');
const { toJakartaDateString } = require('../utils/timezoneHelper');
const { getUTCToday, getUTCStartOfWeek, getUTCStartOfMonth, getUTCEndOfDay, parseUTCDate } = require('../utils/dateHelper');
const { nonBhlWhere } = require('../utils/deviceSync');

// GET /api/direktur/stats — Summary statistics (eksklusif karyawan reguler aktif, timezone Asia/Jakarta)
const getStats = async (req, res) => {
  try {
    const today = getUTCToday();
    const todayEnd = getUTCEndOfDay(today);
    const activeRegularWhere = { status: 'ACTIVE', ...nonBhlWhere() };

    const [totalEmployees, presentToday, lateToday, pendingLeave, leaveToday, absentRecordsToday] = await Promise.all([
      prisma.employee.count({ where: activeRegularWhere }),
      prisma.attendance.count({ where: { date: { gte: today, lte: todayEnd }, status: { in: ['PRESENT', 'LATE', 'EARLY_DEPARTURE', 'HALF_DAY'] }, employee: activeRegularWhere } }),
      prisma.attendance.count({ where: { date: { gte: today, lte: todayEnd }, status: 'LATE', employee: activeRegularWhere } }),
      prisma.leaveRequest.count({ where: { status: 'PENDING', employee: activeRegularWhere } }),
      prisma.attendance.count({ where: { date: { gte: today, lte: todayEnd }, status: { in: ['CUTI', 'SAKIT', 'IZIN'] }, employee: activeRegularWhere } }),
      prisma.attendance.count({ where: { date: { gte: today, lte: todayEnd }, status: { in: ['ABSENT', 'MANGKIR'] }, employee: activeRegularWhere } }),
    ]);

    const absentToday = Math.max(absentRecordsToday, Math.max(0, totalEmployees - presentToday - leaveToday));

    res.json({
      success: true,
      data: { totalEmployees, presentToday, lateToday, pendingLeave, leaveToday, absentToday }
    });
  } catch (err) {
    handleControllerError(res, err, 'direkturController.getStats');
  }
};

// GET /api/direktur/attendance — All attendance records (read-only)
const getAttendance = async (req, res) => {
  try {
    const {
      period = 'today', dept, status, search, section, position,
      startDate, endDate, page = 1, limit = 50,
      sortBy = 'date', order = 'desc'
    } = req.query;

    let dateFilter = {};
    const now = new Date();
    const normPeriod = String(period || 'today').toLowerCase();
    const todayUtc = getUTCToday();
    if (normPeriod === 'today') {
      dateFilter = { gte: todayUtc, lte: getUTCEndOfDay(todayUtc) };
    } else if (normPeriod === 'week') {
      dateFilter = { gte: getUTCStartOfWeek(now), lte: getUTCEndOfDay(todayUtc) };
    } else if (normPeriod === 'month') {
      dateFilter = { gte: getUTCStartOfMonth(now), lte: getUTCEndOfDay(todayUtc) };
    } else if (normPeriod === 'custom' && startDate && endDate) {
      dateFilter = { gte: parseUTCDate(startDate), lte: getUTCEndOfDay(parseUTCDate(endDate)) };
    }

    const empWhere = { status: 'ACTIVE', ...nonBhlWhere() };
    if (dept && dept !== 'All' && dept !== 'ALL') empWhere.department = { name: dept };
    if (section && section !== 'All') empWhere.section = section;
    if (position && position !== 'All') empWhere.position = position;
    if (search) {
      empWhere.AND = [
        ...(empWhere.AND || []),
        {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { employeeCode: { contains: search, mode: 'insensitive' } },
          ]
        }
      ];
    }

    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);

    let orderBy = [];
    if (sortBy === 'name') orderBy.push({ employee: { name: order } });
    else if (sortBy === 'nik') orderBy.push({ employee: { employeeCode: order } });
    else if (sortBy === 'dept') orderBy.push({ employee: { department: { name: order } } });
    else if (sortBy === 'date') orderBy.push({ date: order });
    else if (sortBy === 'checkIn') orderBy.push({ checkIn: order });
    else if (sortBy === 'checkOut') orderBy.push({ checkOut: order });
    else if (sortBy === 'status') orderBy.push({ status: order });
    else orderBy.push({ date: 'desc' }, { employee: { name: 'asc' } });

    if (status === 'Absent' || status === 'ABSENT') {
      const allEmployees = await prisma.employee.findMany({
        where: empWhere,
        include: { department: true }
      });

      const attendedIds = (await prisma.attendance.findMany({
        where: { ...(Object.keys(dateFilter).length ? { date: dateFilter } : {}), employee: empWhere, status: { not: 'ABSENT' } },
        select: { employeeId: true }
      })).map(a => a.employeeId);

      const absentList = allEmployees.filter(e => !attendedIds.includes(e.id));

      if (sortBy === 'name') {
        absentList.sort((a, b) => order === 'asc' ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name));
      } else if (sortBy === 'nik') {
        absentList.sort((a, b) => order === 'asc' ? a.employeeCode.localeCompare(b.employeeCode) : b.employeeCode.localeCompare(a.employeeCode));
      } else if (sortBy === 'dept') {
        absentList.sort((a, b) => {
          const da = a.department?.name || '';
          const db = b.department?.name || '';
          return order === 'asc' ? da.localeCompare(db) : db.localeCompare(da);
        });
      }

      const total = absentList.length;
      const paginated = absentList.slice(skip, skip + parseInt(limit, 10));

      const finalData = paginated.map(e => ({
        id: `absent-${e.id}`,
        date: dateFilter.gte || todayUtc,
        employeeCode: e.employeeCode,
        nik: e.employeeCode,
        name: e.name,
        dept: e.department?.name || '-',
        section: e.section || '-',
        position: e.position || '-',
        checkIn: null,
        checkOut: null,
        status: 'ABSENT',
        displayStatus: 'Alpa',
        lateMinutes: 0,
        mode: '-',
        source: 'system'
      }));

      return res.json({ success: true, data: finalData, total, page: parseInt(page, 10), totalPages: Math.ceil(total / parseInt(limit, 10)) });
    }

    const where = {
      ...(Object.keys(dateFilter).length && { date: dateFilter }),
      employee: empWhere
    };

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

    const [records, total, calendarOverrides, rosterOverrides, allRecordsForSummary, settings] = await Promise.all([
      prisma.attendance.findMany({
        where,
        skip,
        take: parseInt(limit, 10),
        orderBy,
        include: {
          employee: {
            include: { department: true, shift: true }
          }
        }
      }),
      prisma.attendance.count({ where }),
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
      prisma.attendance.findMany({
        where,
        include: { employee: { include: { shift: true } } }
      }),
      prisma.settings.findMany(),
    ]);

    const overrideMap = {};
    calendarOverrides.forEach(c => { overrideMap[toJakartaDateString(c.date)] = c; });

    const rosterMap = new Map();
    for (const ov of rosterOverrides) {
      let d = new Date(ov.startDate);
      const endD = new Date(ov.endDate);
      while (d <= endD) {
        const dStr = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
        rosterMap.set(`${ov.employeeId}_${dStr}`, ov.shift);
        d.setUTCDate(d.getUTCDate() + 1);
      }
    }

    const { penaltyRules } = parsePenaltySettings(settings);
    const workingDays = (() => { try { return JSON.parse(settings.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); } catch { return [1, 2, 3, 4, 5]; } })();
    const isSaturdayHalfDay = settings.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
    const satCheckoutTime = settings.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';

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

    const summary = {
      total: allRecordsForSummary.length,
      hadir: 0, telat: 0, mangkir: 0, absen: 0, holiday: 0, cuti: 0, sakit: 0, izin: 0, earlyDeparture: 0, totalLate: 0, uniqueEmployeeCount: 0
    };
    const uniqueEmps = new Set();

    allRecordsForSummary.forEach(r => {
      const resolved = resolveRecordStatus(r);
      if (resolved === 'PRESENT') summary.hadir++;
      else if (resolved === 'LATE') { summary.telat++; summary.totalLate += (r.lateMinutes || 0); }
      else if (resolved === 'MANGKIR') {
        summary.mangkir++;
        const penalty = ((r.lateMinutes || 0) > 0 ? r.lateMinutes : (!r.checkIn ? penaltyRules.rule1Minutes : penaltyRules.rule3Minutes));
        summary.totalLate += penalty;
      }
      else if (resolved === 'HOLIDAY') summary.holiday++;
      else if (resolved === 'CUTI') summary.cuti++;
      else if (resolved === 'SAKIT') summary.sakit++;
      else if (resolved === 'IZIN') summary.izin++;
      else if (resolved === 'EARLY_DEPARTURE') { summary.earlyDeparture++; summary.totalLate += (r.lateMinutes || 0); }
      else summary.absen++;

      uniqueEmps.add(r.employeeId);
    });
    summary.uniqueEmployeeCount = uniqueEmps.size;

    res.json({
      success: true,
      data: records.map(att => {
        const resolved = resolveRecordStatus(att);
        const lateMins = resolved === 'HOLIDAY' ? 0 : (att.lateMinutes || 0);

        let displayStatus = 'Alpa';
        if (resolved === 'PRESENT') displayStatus = 'Present';
        else if (resolved === 'LATE') displayStatus = 'Late';
        else if (resolved === 'MANGKIR') displayStatus = 'Mangkir';
        else if (resolved === 'HOLIDAY') displayStatus = 'Holiday';
        else if (resolved === 'EARLY_DEPARTURE') displayStatus = 'Early Departure';
        else if (resolved === 'CUTI') displayStatus = 'Leave';
        else if (resolved === 'SAKIT') displayStatus = 'Medical';
        else if (resolved === 'IZIN') displayStatus = 'Permit';
        else if (resolved === 'ABSENT') displayStatus = 'Alpa';

        return {
          id: att.id,
          name: att.employee.name,
          employeeCode: att.employee.employeeCode,
          dept: att.employee.department?.name || '-',
          section: att.employee.section,
          position: att.employee.position,
          date: att.date,
          checkIn: att.checkIn,
          checkOut: att.checkOut,
          status: resolved,
          displayStatus,
          lateMinutes: lateMins,
          mode: att.mode,
          source: att.source,
        };
      }),
      total,
      page: parseInt(page, 10),
      totalPages: Math.ceil(total / parseInt(limit, 10)),
      summary
    });
  } catch (err) {
    handleControllerError(res, err, 'direkturController.getAttendance');
  }
};

// GET /api/direktur/leave — All leave requests (read-only)
const getLeave = async (req, res) => {
  try {
    const { status, dept, type, search, page = 1, limit = 50, sortBy = 'createdAt', order = 'desc' } = req.query;
    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);

    const empFilter = {};
    if (dept && dept !== 'ALL' && dept !== 'All') {
      const numericDeptId = parseInt(dept, 10);
      if (!isNaN(numericDeptId) && String(numericDeptId) === String(dept).trim()) {
        empFilter.departmentId = numericDeptId;
      } else {
        empFilter.department = { name: dept };
      }
    }
    if (search && String(search).trim()) {
      empFilter.OR = [
        { name: { contains: String(search).trim(), mode: 'insensitive' } },
        { employeeCode: { contains: String(search).trim(), mode: 'insensitive' } },
      ];
    }

    const where = {
      ...(status && status !== 'ALL' && { status }),
      ...(type && type !== 'ALL' && { type }),
      ...(Object.keys(empFilter).length > 0 && { employee: empFilter }),
    };

    let orderBy = {};
    if (sortBy === 'name') orderBy = { employee: { name: order } };
    else if (sortBy === 'nik') orderBy = { employee: { employeeCode: order } };
    else if (sortBy === 'dept') orderBy = { employee: { department: { name: order } } };
    else if (sortBy === 'type') orderBy = { type: order };
    else if (sortBy === 'status') orderBy = { status: order };
    else if (sortBy === 'startDate') orderBy = { startDate: order };
    else orderBy = { createdAt: order };

    const [records, total] = await Promise.all([
      prisma.leaveRequest.findMany({
        where,
        skip,
        take: parseInt(limit, 10),
        orderBy,
        include: {
          employee: {
            select: {
              employeeCode: true,
              name: true,
              department: { select: { name: true } },
              position: true,
            }
          }
        }
      }),
      prisma.leaveRequest.count({ where }),
    ]);

    const formatted = records.map(r => ({
      id: r.id,
      nik: r.employee.employeeCode,
      name: r.employee.name,
      dept: r.employee.department?.name || '-',
      position: r.employee.position || '-',
      type: r.type,
      startDate: r.startDate,
      endDate: r.endDate,
      duration: Math.ceil((new Date(r.endDate) - new Date(r.startDate)) / (1000 * 60 * 60 * 24)) + 1,
      reason: r.reason,
      status: r.status,
      reviewNote: r.reviewNote || '-',
      medicalAttachment: r.medicalAttachment && r.medicalAttachment.startsWith('leave-attachments/')
        ? `/minio/${r.medicalAttachment}`
        : r.medicalAttachment,
      createdAt: r.createdAt,
    }));

    res.json({ success: true, data: formatted, total, page: parseInt(page, 10), totalPages: Math.ceil(total / parseInt(limit, 10)) });
  } catch (err) {
    handleControllerError(res, err, 'direkturController.getLeave');
  }
};

// GET /api/direktur/attendance-options
const getAttendanceOptions = async (req, res) => {
  try {
    const { period, date, startDate, endDate, dept, search } = req.query;
    const where = {};

    const now = new Date();
    const normPeriod = String(period || 'today').toLowerCase();
    const todayUtc = getUTCToday();
    if (normPeriod === 'today' || (!period && !date && !startDate)) {
      where.date = { gte: todayUtc, lte: getUTCEndOfDay(todayUtc) };
    } else if (normPeriod === 'week') {
      where.date = { gte: getUTCStartOfWeek(now), lte: getUTCEndOfDay(todayUtc) };
    } else if (normPeriod === 'month') {
      where.date = { gte: getUTCStartOfMonth(now), lte: getUTCEndOfDay(todayUtc) };
    } else if (normPeriod === 'custom' && startDate && endDate) {
      where.date = { gte: parseUTCDate(startDate), lte: getUTCEndOfDay(parseUTCDate(endDate)) };
    } else if (date) {
      const d = parseUTCDate(date);
      where.date = { gte: d, lte: getUTCEndOfDay(d) };
    }

    const employeeWhere = { status: 'ACTIVE', ...nonBhlWhere() };
    if (dept && dept !== '' && dept !== 'All') {
      employeeWhere.department = { name: dept };
    }
    if (search && search.trim()) {
      employeeWhere.AND = [
        ...(employeeWhere.AND || []),
        {
          OR: [
            { name: { contains: search.trim(), mode: 'insensitive' } },
            { employeeCode: { contains: search.trim(), mode: 'insensitive' } },
          ]
        }
      ];
    }

    const records = await prisma.attendance.findMany({
      where: { ...where, employee: employeeWhere },
      select: {
        employee: {
          select: {
            department: { select: { id: true, name: true } },
            section: true,
            position: true,
          }
        }
      }
    });

    const departments = new Map();
    const sections = new Set();
    const positions = new Set();

    records.forEach(r => {
      if (r.employee.department) {
        departments.set(r.employee.department.id, r.employee.department.name);
      }
      if (r.employee.section) sections.add(r.employee.section);
      if (r.employee.position) positions.add(r.employee.position);
    });

    res.json({
      success: true,
      data: {
        departments: Array.from(departments.entries()).map(([id, name]) => ({ id, name })),
        sections: Array.from(sections).sort(),
        positions: Array.from(positions).sort(),
        statuses: ['PRESENT', 'LATE', 'MANGKIR', 'HOLIDAY', 'CUTI', 'SAKIT', 'IZIN', 'ABSENT'],
      }
    });
  } catch (err) {
    handleControllerError(res, err, 'direkturController.getAttendanceOptions');
  }
};

// GET /api/direktur/weekly-trends
const getWeeklyTrends = async (req, res) => {
  try {
    const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const todayUtc = getUTCToday();
    const weekStart = new Date(todayUtc);
    weekStart.setUTCDate(weekStart.getUTCDate() - 6);
    const weekEnd = new Date(todayUtc);
    weekEnd.setUTCDate(weekEnd.getUTCDate() + 1);

    const records = await prisma.attendance.findMany({
      where: {
        date: { gte: weekStart, lt: weekEnd },
        employee: { status: 'ACTIVE', ...nonBhlWhere() }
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
    handleControllerError(res, err, 'direkturController.getWeeklyTrends');
  }
};

// GET /api/direktur/recent-late
const getRecentLate = async (req, res) => {
  try {
    const records = await prisma.attendance.findMany({
      where: {
        status: 'LATE',
        employee: { status: 'ACTIVE', ...nonBhlWhere() }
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
    handleControllerError(res, err, 'direkturController.getRecentLate');
  }
};

// GET /api/direktur/departments
const getDepartments = async (req, res) => {
  try {
    const depts = await prisma.department.findMany({ orderBy: { name: 'asc' } });
    res.json({ success: true, data: depts });
  } catch (err) {
    handleControllerError(res, err, 'direkturController.getDepartments');
  }
};

module.exports = {
  getStats,
  getAttendance,
  getLeave,
  getAttendanceOptions,
  getWeeklyTrends,
  getRecentLate,
  getDepartments
};
