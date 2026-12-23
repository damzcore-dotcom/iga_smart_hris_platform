const prisma = require('../../prismaClient');
const { determineStatusCategory, STATUS_CATEGORY, calculateAttendanceRate } = require('../../utils/attendanceStatus');
const { getShiftEndForDate } = require('../../utils/lateCalculator');
const { nonBhlWhere } = require('../../utils/deviceSync');
const {
  toJakartaDateString,
  getJakartaTodayString,
  getJakartaParts,
  startOfMonthJakarta,
  endOfMonthJakarta,
  parseJakartaDate,
  eachDateInRange,
} = require('../../utils/timezoneHelper');

/**
 * Helper to parse multi-value inputs (array, comma-separated string, or single value)
 */
const parseMulti = (val) => {
  if (!val || val === 'All') return [];
  if (Array.isArray(val)) return val.map(s => String(s).trim()).filter(Boolean);
  return String(val).split(',').map(s => s.trim()).filter(Boolean);
};

/**
 * Resolve period into startDate and endDate string ('YYYY-MM-DD')
 */
const resolvePeriodRange = (period = {}) => {
  const preset = (period.preset || 'TODAY').toUpperCase();
  const todayStr = getJakartaTodayString();
  const nowParts = getJakartaParts(new Date());

  if (preset === 'TODAY') {
    return { startDate: todayStr, endDate: todayStr, label: 'Hari Ini' };
  }

  if (preset === 'THIS_WEEK') {
    const todayDate = parseJakartaDate(todayStr);
    const dayOfWeek = todayDate.getUTCDay(); // 0 is Sun, 1 is Mon
    const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const mondayDate = new Date(todayDate.getTime() - diffToMonday * 86400000);
    return {
      startDate: toJakartaDateString(mondayDate),
      endDate: todayStr,
      label: 'Minggu Ini'
    };
  }

  if (preset === 'THIS_MONTH') {
    const startStr = startOfMonthJakarta(nowParts.year, nowParts.month);
    return {
      startDate: startStr,
      endDate: todayStr,
      label: 'Bulan Ini'
    };
  }

  if (preset === 'LAST_MONTH') {
    let lmYear = nowParts.year;
    let lmMonth = nowParts.month - 1;
    if (lmMonth === 0) {
      lmMonth = 12;
      lmYear -= 1;
    }
    const startStr = startOfMonthJakarta(lmYear, lmMonth);
    const endStr = endOfMonthJakarta(lmYear, lmMonth);
    return {
      startDate: startStr,
      endDate: endStr,
      label: 'Bulan Lalu'
    };
  }

  // CUSTOM
  if (period.startDate && period.endDate) {
    return {
      startDate: period.startDate,
      endDate: period.endDate,
      label: `${period.startDate} s/d ${period.endDate}`
    };
  }

  return { startDate: todayStr, endDate: todayStr, label: 'Hari Ini' };
};

/**
 * Validate date range limits (max 366 days / 12 months)
 */
const validateDateRange = (startDateStr, endDateStr) => {
  const start = parseJakartaDate(startDateStr);
  const end = parseJakartaDate(endDateStr);

  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    const err = new Error('Rentang tanggal tidak valid.');
    err.statusCode = 400;
    throw err;
  }

  if (end < start) {
    const err = new Error('Tanggal akhir tidak boleh lebih awal dari tanggal awal.');
    err.statusCode = 400;
    throw err;
  }

  const diffMs = end.getTime() - start.getTime();
  const diffDays = Math.round(diffMs / 86400000) + 1;
  const maxDays = 366; // Maks 12 bulan

  if (diffDays > maxDays) {
    const err = new Error(`Rentang tanggal melebihi batas maksimum (${maxDays} hari / 12 bulan). Silakan perkecil rentang.`);
    err.statusCode = 400;
    throw err;
  }

  return { start, end, diffDays };
};

/**
 * Check and enforce Role-Based Access Control (RBAC) on department scope.
 * Returns { enforcedDeptId } when the user is restricted to a single department,
 * so omitting dept filters can NEVER leak other departments' records.
 */
const enforceDepartmentAccess = async (user, requestedDeptIds = [], requestedDeptNames = []) => {
  if (!user) return { enforcedDeptId: null };

  const role = (user.role || '').toUpperCase();
  const isAdminOrHRD = ['SUPER_ADMIN', 'ADMIN', 'DIREKTUR', 'HRD', 'ACCOUNTING'].includes(role);

  if (isAdminOrHRD) {
    return { enforcedDeptId: null }; // Full access
  }

  // Always resolve ManagerAccess from DB (JWT payload does not include managerAccess)
  if (role === 'MANAGER' || user.managerAccess) {
    let ma = user.managerAccess || null;
    if (!ma && user.id) {
      ma = await prisma.managerAccess.findUnique({ where: { userId: user.id } });
    }

    if (ma?.manageAllDepts) return { enforcedDeptId: null };

    const allowedDeptId = ma?.managedDeptId || null;
    if (!allowedDeptId) {
      const err = new Error('Akun Manager belum ditugaskan ke departemen mana pun.');
      err.statusCode = 403;
      throw err;
    }

    if (requestedDeptIds.length > 0) {
      const numericIds = requestedDeptIds.map(Number);
      const isUnauthorized = numericIds.some(id => id !== allowedDeptId);
      if (isUnauthorized) {
        const err = new Error('Anda hanya dapat meng-export departemen Anda sendiri.');
        err.statusCode = 403;
        throw err;
      }
    }

    if (requestedDeptNames.length > 0) {
      const allowedDept = await prisma.department.findUnique({ where: { id: allowedDeptId } });
      const allowedName = (allowedDept?.name || '').toLowerCase();
      const isUnauthorized = requestedDeptNames.some(name => String(name).toLowerCase() !== allowedName);
      if (isUnauthorized) {
        const err = new Error('Anda hanya dapat meng-export departemen Anda sendiri.');
        err.statusCode = 403;
        throw err;
      }
    }

    return { enforcedDeptId: allowedDeptId };
  }

  return { enforcedDeptId: null };
};

/**
 * Build scope condition and fetch employees & attendance records
 */
const fetchExportDataset = async ({ scope = {}, period = {}, user, options = {} }) => {
  const { startDate: startDateStr, endDate: endDateStr, label: periodLabel } = resolvePeriodRange(period);
  const { start, end, diffDays } = validateDateRange(startDateStr, endDateStr);

  const deptIds = parseMulti(scope.departmentIds);
  const deptNames = parseMulti(scope.dept || scope.departments);
  const sectionList = parseMulti(scope.sectionIds || scope.section || scope.sections);
  const positionList = parseMulti(scope.positionIds || scope.position || scope.positions);
  const locationList = parseMulti(scope.branchIds || scope.locationId || scope.locations);
  const employeeIdList = parseMulti(scope.employeeIds);
  const empStatusList = parseMulti(scope.employeeStatus);
  const attStatusList = parseMulti(scope.attendanceStatus || scope.status);
  const search = (scope.search || '').trim();

  // Enforce access control — returns enforcedDeptId for scoped Managers
  const { enforcedDeptId } = await enforceDepartmentAccess(user, deptIds, deptNames);

  // Settings for working days & Saturday half-day
  const settingsList = await prisma.settings.findMany();
  const workingDaysSetting = settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]';
  const workingDays = JSON.parse(workingDaysSetting);
  const isSaturdayHalfDay = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
  const satCheckoutTime = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';

  // 1. Employee Where Clause
  const empWhere = {};

  if (enforcedDeptId) {
    empWhere.departmentId = enforcedDeptId;
  } else if (deptIds.length > 0) {
    empWhere.departmentId = deptIds.length === 1 ? Number(deptIds[0]) : { in: deptIds.map(Number) };
  } else if (deptNames.length > 0) {
    empWhere.department = { name: deptNames.length === 1 ? { equals: deptNames[0], mode: 'insensitive' } : { in: deptNames, mode: 'insensitive' } };
  }

  if (sectionList.length > 0) {
    empWhere.section = sectionList.length === 1 ? sectionList[0] : { in: sectionList };
  }

  if (positionList.length > 0) {
    empWhere.position = positionList.length === 1 ? positionList[0] : { in: positionList };
  }

  if (locationList.length > 0) {
    const locConditions = locationList.flatMap(loc => [
      { locationId: { equals: loc } },
      { locationId: { startsWith: `${loc},` } },
      { locationId: { endsWith: `,${loc}` } },
      { locationId: { contains: `,${loc},` } }
    ]);
    empWhere.AND = [...(empWhere.AND || []), { OR: locConditions }];
  }

  if (employeeIdList.length > 0) {
    empWhere.id = employeeIdList.length === 1 ? Number(employeeIdList[0]) : { in: employeeIdList.map(Number) };
  }

  // Employee status filter (hormati opsi includeTerminatedInPeriod dari ExportDialog)
  const includeTerminated = options?.includeTerminatedInPeriod !== false;
  if (empStatusList.length > 0) {
    const upperStatuses = empStatusList.map(s => s.toUpperCase());
    empWhere.status = upperStatuses.length === 1 ? upperStatuses[0] : { in: upperStatuses };
  } else if (!includeTerminated) {
    empWhere.status = { in: ['ACTIVE', 'ON_LEAVE'] };
  } else {
    // Default: include ACTIVE, ON_LEAVE, and TERMINATED that left in or after this period
    empWhere.OR = [
      { status: { in: ['ACTIVE', 'ON_LEAVE'] } },
      {
        AND: [
          { status: 'TERMINATED' },
          {
            OR: [
              { terminationDate: null },
              { terminationDate: { gte: start } }
            ]
          }
        ]
      }
    ];
  }

  if (search) {
    const searchCond = {
      OR: [
        { name: { contains: search, mode: 'insensitive' } },
        { employeeCode: { equals: search } }
      ]
    };
    empWhere.AND = [...(empWhere.AND || []), searchCond];
  }

  // Exclude daily workers unless requested (pakai nonBhlWhere agar nilai NULL tidak ikut terbuang di SQL NOT IN)
  if (scope.onlyBhl !== true) {
    empWhere.AND = [...(empWhere.AND || []), nonBhlWhere()];
  }

  // 2. Fetch Data
  const dateList = eachDateInRange(startDateStr, endDateStr);
  const endOfDayDate = new Date(end.getTime() + 86400000 - 1);

  const [employees, rawAttendances, calendarOverrides, shiftOverrides, approvedLeaves] = await Promise.all([
    prisma.employee.findMany({
      where: empWhere,
      include: { department: true, shift: true },
      orderBy: [{ department: { name: 'asc' } }, { name: 'asc' }]
    }),
    prisma.attendance.findMany({
      where: {
        date: { gte: start, lte: endOfDayDate },
        employee: empWhere
      },
      include: { employee: { include: { department: true, shift: true } } }
    }),
    prisma.companyCalendar.findMany({
      where: { date: { gte: start, lte: endOfDayDate } }
    }),
    prisma.employeeShiftOverride.findMany({
      where: {
        startDate: { lte: endOfDayDate },
        endDate: { gte: start }
      },
      include: { shift: true }
    }),
    prisma.leaveRequest.findMany({
      where: {
        status: 'APPROVED',
        startDate: { lte: endOfDayDate },
        endDate: { gte: start }
      }
    })
  ]);

  // Indexing maps
  const overrideMap = {};
  calendarOverrides.forEach(c => {
    overrideMap[toJakartaDateString(c.date)] = c;
  });

  const rosterMap = new Map();
  for (const ov of shiftOverrides) {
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
    let cur = new Date(Math.max(new Date(l.startDate).getTime(), start.getTime()));
    const endL = new Date(Math.min(new Date(l.endDate).getTime(), end.getTime()));
    while (cur <= endL) {
      const dStr = toJakartaDateString(cur);
      leaveMap.set(`${l.employeeId}_${dStr}`, l.type || 'CUTI');
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
  });

  const attendanceMap = new Map();
  rawAttendances.forEach(r => {
    const dStr = toJakartaDateString(r.date);
    attendanceMap.set(`${r.employeeId}_${dStr}`, r);
  });

  // Assemble full attendance rows
  const todayStr = getJakartaTodayString();
  const allRows = [];

  for (const dItem of dateList) {
    const dStr = typeof dItem === 'string' ? dItem : toJakartaDateString(dItem);
    const dObj = typeof dItem === 'string' ? parseJakartaDate(dItem) : dItem;
    const recordDay = dObj.getUTCDay();
    const calOverride = overrideMap[dStr];

    for (const emp of employees) {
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

      let checkInStr = null;
      let checkOutStr = null;
      let lateMinutes = 0;
      let overtimeHours = 0;
      let rawStatus = 'ABSENT';
      let mode = '-';
      let source = 'MANUAL';
      let notes = '';

      if (existing) {
        checkInStr = existing.checkIn
          ? existing.checkIn.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta', hour12: false })
          : null;
        checkOutStr = existing.checkOut
          ? existing.checkOut.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta', hour12: false })
          : null;
        lateMinutes = existing.lateMinutes || 0;
        overtimeHours = existing.overtimeHours || 0;
        rawStatus = existing.status;
        mode = existing.mode || '-';
        source = existing.source || 'DEVICE';
        notes = existing.notes || '';
      }

      const effShiftEnd = getShiftEndForDate(effectiveShift, dObj, { isSaturdayHalfDay, satCheckoutTime });
      const statusCategory = determineStatusCategory({
        dateStr: dStr,
        joinDate: emp.joinDate,
        terminationDate: emp.terminationDate,
        isTerminated: (emp.status || '').toUpperCase() === 'TERMINATED',
        approvedLeaveType,
        isHoliday: isLibur,
        checkIn: existing?.checkIn,
        checkOut: existing?.checkOut,
        lateMinutes,
        rawStatus,
        shiftStartTime: effectiveShift?.startTime || '08:00',
        shiftEndTime: effShiftEnd,
        todayStrOverride: todayStr
      });

      // Filter by attendance status category if specified
      if (attStatusList.length > 0) {
        const matchesCategory = attStatusList.includes(statusCategory) ||
          (existing && attStatusList.includes(existing.status));
        if (!matchesCategory) continue;
      }

      allRows.push({
        recordId: existing?.id || null,
        employeeId: emp.id,
        nik: emp.employeeCode,
        name: emp.name,
        department: emp.department?.name || 'UMUM',
        departmentId: emp.departmentId,
        section: emp.section || '-',
        position: emp.position || '-',
        branch: emp.locationId || '-',
        shift: effectiveShift?.name || 'Default Shift',
        shiftTime: effectiveShift ? `${effectiveShift.startTime} - ${effectiveShift.endTime}` : '08:00 - 17:00',
        date: dStr,
        rawDate: dObj,
        checkIn: checkInStr || '--:--',
        checkOut: checkOutStr || '--:--',
        lateMinutes,
        overtime: overtimeHours,
        statusCategory,
        status: rawStatus,
        location: emp.locationId || '-',
        notes,
        scanSource: source,
        mode,
        isTerminated: (emp.status || '').toUpperCase() === 'TERMINATED',
        terminationDate: emp.terminationDate ? toJakartaDateString(emp.terminationDate) : null,
      });
    }
  }

  return {
    employees,
    allRows,
    period: {
      startDate: startDateStr,
      endDate: endDateStr,
      label: periodLabel,
      totalDays: diffDays
    },
    uniqueDepartments: [...new Set(employees.map(e => e.department?.name || 'UMUM'))].sort()
  };
};

/**
 * Preview export calculation without generating file
 */
const previewAttendanceExport = async ({ scope = {}, period = {}, reportType = 'DAILY_DETAIL', options = {}, user }) => {
  const dataset = await fetchExportDataset({ scope, period, options, user });
  const transformed = transformRowsByReportType(reportType, dataset);

  const employeeCount = dataset.employees.length;
  const estimatedRows = transformed.length;
  const departments = dataset.uniqueDepartments;

  return {
    period: dataset.period,
    employeeCount,
    estimatedRows,
    departmentCount: departments.length,
    departments,
    isLarge: estimatedRows > 5000,
    warning: estimatedRows > 5000
      ? 'Laporan ini besar (> 5.000 baris) dan akan diproses di latar belakang.'
      : estimatedRows === 0
      ? 'Tidak ada data pada cakupan ini. Ubah filter atau periode.'
      : null
  };
};

/**
 * Transform allRows based on reportType
 */
const transformRowsByReportType = (reportType = 'DAILY_DETAIL', dataset) => {
  const { allRows, employees, period, uniqueDepartments } = dataset;

  if (reportType === 'DAILY_DETAIL') {
    return allRows;
  }

  if (reportType === 'LATE_LIST') {
    return allRows.filter(r => r.lateMinutes > 0 || r.statusCategory === STATUS_CATEGORY.TERLAMBAT);
  }

  if (reportType === 'ABSENT_LIST') {
    return allRows.filter(r => r.statusCategory === STATUS_CATEGORY.ALPA);
  }

  if (reportType === 'OVERTIME') {
    return allRows.filter(r => r.overtime > 0);
  }

  if (reportType === 'EMPLOYEE_SUMMARY') {
    const summaryMap = new Map();

    employees.forEach(emp => {
      summaryMap.set(emp.id, {
        nik: emp.employeeCode,
        name: emp.name,
        department: emp.department?.name || 'UMUM',
        section: emp.section || '-',
        position: emp.position || '-',
        totalHadir: 0,
        totalTelat: 0,
        totalTidakLengkap: 0,
        totalAlpa: 0,
        totalSakit: 0,
        totalIzin: 0,
        totalCuti: 0,
        totalDinas: 0,
        totalLibur: 0,
        totalMenitTelat: 0,
        totalOvertimeHours: 0,
        rate: 0
      });
    });

    allRows.forEach(r => {
      const summary = summaryMap.get(r.employeeId);
      if (!summary) return;

      const cat = r.statusCategory;
      if (cat === STATUS_CATEGORY.HADIR) summary.totalHadir += 1;
      else if (cat === STATUS_CATEGORY.TERLAMBAT) {
        summary.totalTelat += 1;
        summary.totalMenitTelat += r.lateMinutes;
      } else if (cat === STATUS_CATEGORY.TIDAK_LENGKAP) {
        summary.totalTidakLengkap += 1;
        summary.totalMenitTelat += r.lateMinutes;
      } else if (cat === STATUS_CATEGORY.ALPA) summary.totalAlpa += 1;
      else if (cat === STATUS_CATEGORY.SAKIT) summary.totalSakit += 1;
      else if (cat === STATUS_CATEGORY.IZIN) summary.totalIzin += 1;
      else if (cat === STATUS_CATEGORY.CUTI) summary.totalCuti += 1;
      else if (cat === STATUS_CATEGORY.DINAS) summary.totalDinas += 1;
      else if (cat === STATUS_CATEGORY.LIBUR) summary.totalLibur += 1;

      summary.totalOvertimeHours += r.overtime || 0;
    });

    return Array.from(summaryMap.values()).map(s => {
      const rateObj = calculateAttendanceRate({
        hadirCount: s.totalHadir,
        telatCount: s.totalTelat,
        tidakLengkapCount: s.totalTidakLengkap,
        alpaCount: s.totalAlpa,
        sakitCount: s.totalSakit,
        izinCount: s.totalIzin,
        cutiCount: s.totalCuti,
        dinasCount: s.totalDinas
      });
      s.rate = rateObj.effectiveDays > 0 ? Number((rateObj.percentage / 100).toFixed(4)) : 0;
      return s;
    });
  }

  if (reportType === 'DEPARTMENT_SUMMARY') {
    const deptMap = new Map();

    uniqueDepartments.forEach(deptName => {
      deptMap.set(deptName, {
        department: deptName,
        totalEmployees: 0,
        totalHadir: 0,
        totalTelat: 0,
        totalTidakLengkap: 0,
        totalAlpa: 0,
        totalSakit: 0,
        totalIzin: 0,
        totalCuti: 0,
        totalDinas: 0,
        cutiIzin: 0,
        totalMenitTelat: 0,
        totalOvertimeHours: 0,
        rate: 0
      });
    });

    const empCountByDept = {};
    employees.forEach(e => {
      const dName = e.department?.name || 'UMUM';
      empCountByDept[dName] = (empCountByDept[dName] || 0) + 1;
    });

    for (const [dName, count] of Object.entries(empCountByDept)) {
      if (deptMap.has(dName)) {
        deptMap.get(dName).totalEmployees = count;
      }
    }

    allRows.forEach(r => {
      const d = deptMap.get(r.department);
      if (!d) return;

      const cat = r.statusCategory;
      if (cat === STATUS_CATEGORY.HADIR) d.totalHadir += 1;
      else if (cat === STATUS_CATEGORY.TERLAMBAT) {
        d.totalTelat += 1;
        d.totalMenitTelat += r.lateMinutes;
      } else if (cat === STATUS_CATEGORY.TIDAK_LENGKAP) {
        d.totalTidakLengkap += 1;
        d.totalMenitTelat += r.lateMinutes;
      } else if (cat === STATUS_CATEGORY.ALPA) d.totalAlpa += 1;
      else if (cat === STATUS_CATEGORY.SAKIT) { d.totalSakit += 1; d.cutiIzin += 1; }
      else if (cat === STATUS_CATEGORY.IZIN) { d.totalIzin += 1; d.cutiIzin += 1; }
      else if (cat === STATUS_CATEGORY.CUTI) { d.totalCuti += 1; d.cutiIzin += 1; }
      else if (cat === STATUS_CATEGORY.DINAS) { d.totalDinas += 1; }

      d.totalOvertimeHours += r.overtime || 0;
    });

    return Array.from(deptMap.values()).map(d => {
      const rateObj = calculateAttendanceRate({
        hadirCount: d.totalHadir,
        telatCount: d.totalTelat,
        dinasCount: d.totalDinas,
        tidakLengkapCount: d.totalTidakLengkap,
        alpaCount: d.totalAlpa,
        sakitCount: d.totalSakit,
        izinCount: d.totalIzin,
        cutiCount: d.totalCuti,
      });
      d.rate = rateObj.effectiveDays > 0 ? Number((rateObj.percentage / 100).toFixed(4)) : 0;
      return d;
    });
  }

  if (reportType === 'MONTHLY_MATRIX') {
    const { MATRIX_CODES } = require('../../utils/attendanceStatus');
    const matrixMap = new Map();

    employees.forEach(emp => {
      matrixMap.set(emp.id, {
        employeeId: emp.id,
        nik: emp.employeeCode,
        name: emp.name,
        department: emp.department?.name || 'UMUM',
        section: emp.section || '-',
        position: emp.position || '-',
        days: {},
        totalHadir: 0,
        totalTelat: 0,
        totalDinas: 0,
        totalTidakLengkap: 0,
        totalAlpa: 0,
        totalSakitIzinCuti: 0,
        totalMenitTelat: 0,
        rate: 0
      });
    });

    allRows.forEach(r => {
      const empData = matrixMap.get(r.employeeId);
      if (!empData) return;

      const code = MATRIX_CODES[r.statusCategory] || '-';
      empData.days[r.date] = {
        code,
        statusCategory: r.statusCategory,
        lateMinutes: r.lateMinutes,
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        shift: r.shift,
        mode: r.mode,
        source: r.scanSource,
        notes: r.notes
      };

      if (r.statusCategory === STATUS_CATEGORY.HADIR) empData.totalHadir += 1;
      else if (r.statusCategory === STATUS_CATEGORY.TERLAMBAT) {
        empData.totalTelat += 1;
        empData.totalMenitTelat += r.lateMinutes;
      } else if (r.statusCategory === STATUS_CATEGORY.DINAS) empData.totalDinas += 1;
      else if (r.statusCategory === STATUS_CATEGORY.TIDAK_LENGKAP) empData.totalTidakLengkap += 1;
      else if (r.statusCategory === STATUS_CATEGORY.ALPA) empData.totalAlpa += 1;
      else if ([STATUS_CATEGORY.CUTI, STATUS_CATEGORY.IZIN, STATUS_CATEGORY.SAKIT].includes(r.statusCategory)) {
        empData.totalSakitIzinCuti += 1;
      }
    });

    return Array.from(matrixMap.values()).map(e => {
      const rateObj = calculateAttendanceRate({
        hadirCount: e.totalHadir,
        telatCount: e.totalTelat,
        dinasCount: e.totalDinas,
        tidakLengkapCount: e.totalTidakLengkap,
        alpaCount: e.totalAlpa,
        cutiIzin: e.totalSakitIzinCuti
      });
      e.rate = rateObj.effectiveDays > 0 ? Number((rateObj.percentage / 100).toFixed(4)) : 0;
      return e;
    });
  }

  return allRows;
};

module.exports = {
  resolvePeriodRange,
  validateDateRange,
  enforceDepartmentAccess,
  fetchExportDataset,
  previewAttendanceExport,
  transformRowsByReportType,
  parseMulti
};
