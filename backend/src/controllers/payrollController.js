const prisma = require('../prismaClient');
const XLSX = require('xlsx');
const { recordAuditLog } = require('./auditLogController');
const { parsePenaltySettings, getShiftEndForDate, isRestDay } = require('../utils/lateCalculator');
const { parseOvertimeSettings, computeOvertimeHours } = require('../utils/overtimeCalculator');
const { nonBhlWhere, BHL_TOKENS } = require('../utils/deviceSync');
const { handleControllerError } = require('../middleware/validate');
const { toJakartaDateString, getJakartaParts } = require('../utils/timezoneHelper');

// Tentukan jenis hari untuk lembur: WORKDAY | WEEKEND | HOLIDAY (menghormati shift saturdayType & CompanyCalendar).
const resolveDayType = (dateObj, workingDaysOfWeek, calendarMap, effectiveShift = null) => {
  const dObj = new Date(dateObj);
  const dateStr = toJakartaDateString(dObj);
  const ov = calendarMap[dateStr];
  if (ov === 'HOLIDAY') return 'HOLIDAY';
  if (ov === 'WORKDAY') return 'WORKDAY';
  const rest = isRestDay(dObj, { workingDays: workingDaysOfWeek, calendarOverride: ov ? { type: ov } : null, effectiveShift });
  return rest ? 'WEEKEND' : 'WORKDAY';
};

// ─── Helper: Calculate BPJS and PPh 21 ─────────────

const calculateBPJS = (baseSalary, emp, opts = {}) => {
  const maxBpjsKesSalary = opts.bpjsKesMax || 12000000;
  const maxJpSalary = opts.jpMax || 10022900;

  const hasBPJSKes = opts.applyAll || !!(emp.bpjsKesehatan && emp.bpjsKesehatan.trim());
  const hasBPJSTk = opts.applyAll || !!(emp.bpjsTk && emp.bpjsTk.trim());

  const bpjsKesSalaryBase = Math.min(baseSalary, maxBpjsKesSalary);
  const jpSalaryBase = Math.min(baseSalary, maxJpSalary);

  const bpjsKesEmployee = hasBPJSKes ? Math.round(bpjsKesSalaryBase * 0.01) : 0;
  const bpjsKesEmployer = hasBPJSKes ? Math.round(bpjsKesSalaryBase * 0.04) : 0;

  const jhtEmployee = hasBPJSTk ? Math.round(baseSalary * 0.02) : 0;
  const jhtEmployer = hasBPJSTk ? Math.round(baseSalary * 0.037) : 0;

  const jpEmployee = hasBPJSTk ? Math.round(jpSalaryBase * 0.01) : 0;
  const jpEmployer = hasBPJSTk ? Math.round(jpSalaryBase * 0.02) : 0;

  const jkkEmployer = hasBPJSTk ? Math.round(baseSalary * 0.0024) : 0;
  const jkmEmployer = hasBPJSTk ? Math.round(baseSalary * 0.003) : 0;

  return {
    bpjsKesEmployee,
    bpjsKesEmployer,
    jhtEmployee,
    jhtEmployer,
    jpEmployee,
    jpEmployer,
    jkkEmployer,
    jkmEmployer,
  };
};

const calculatePPh21 = (baseSalary, proRatedSalary, taxableAllowances, overtimePay, bpjsResults, emp, opts = {}) => {
  const bjRate = opts.biayaJabatanRate != null ? opts.biayaJabatanRate : 0.05;
  const bjMax = opts.biayaJabatanMax != null ? opts.biayaJabatanMax : 500000;
  const ptkpMap = {
    'TK/0': 54000000,
    'TK/1': 58500000,
    'TK/2': 63000000,
    'TK/3': 67500000,
    'K/0': 58500000,
    'K/1': 63000000,
    'K/2': 67500000,
    'K/3': 72000000,
  };

  const status = (emp.ptkpStatus || 'TK/0').toUpperCase().replace(/\s+/g, '');
  const ptkp = ptkpMap[status] || ptkpMap['TK/0'];

  const grossIncome = proRatedSalary + taxableAllowances + overtimePay +
    bpjsResults.bpjsKesEmployer + bpjsResults.jkkEmployer + bpjsResults.jkmEmployer;

  const biayaJabatan = Math.min(grossIncome * bjRate, bjMax);
  const totalDeductions = biayaJabatan + bpjsResults.jhtEmployee + bpjsResults.jpEmployee;

  const netMonthlyIncome = Math.max(0, grossIncome - totalDeductions);
  const netAnnualIncome = netMonthlyIncome * 12;

  const pkp = Math.max(0, netAnnualIncome - ptkp);
  const roundedPkp = Math.floor(pkp / 1000) * 1000;

  let tax = 0;
  let remainingPkp = roundedPkp;

  if (remainingPkp > 0) {
    const tier1 = Math.min(remainingPkp, 60000000);
    tax += tier1 * 0.05;
    remainingPkp -= tier1;
  }
  if (remainingPkp > 0) {
    const tier2 = Math.min(remainingPkp, 190000000);
    tax += tier2 * 0.15;
    remainingPkp -= tier2;
  }
  if (remainingPkp > 0) {
    const tier3 = Math.min(remainingPkp, 250000000);
    tax += tier3 * 0.25;
    remainingPkp -= tier3;
  }
  if (remainingPkp > 0) {
    const tier4 = Math.min(remainingPkp, 4500000000);
    tax += tier4 * 0.30;
    remainingPkp -= tier4;
  }
  if (remainingPkp > 0) {
    tax += remainingPkp * 0.35;
  }

  const hasNpwp = !!(emp.npwp && emp.npwp.trim());
  if (!hasNpwp) {
    tax = tax * 1.2;
  }

  return Math.round(tax / 12);
};

// ─── Helper: Month Names ─────────────────────────

const monthNames = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

// ─── List Payrolls ───────────────────────────────

const getAll = async (req, res) => {
  try {
    const { year, status } = req.query;
    const where = {};
    if (year) where.period = { startsWith: year };
    if (status && status !== 'All') where.status = status;

    const payrolls = await prisma.payroll.findMany({
      where,
      orderBy: { period: 'desc' },
      include: { _count: { select: { details: true } } },
    });

    res.json({ success: true, data: payrolls });
  } catch (err) {
    handleControllerError(res, err, 'payrollController');
  }
};

// ─── Get Payroll Detail ──────────────────────────

const getById = async (req, res) => {
  try {
    const payroll = await prisma.payroll.findUnique({
      where: { id: parseInt(req.params.id, 10) },
      include: {
        details: {
          orderBy: { employeeName: 'asc' },
        },
      },
    });

    if (!payroll) return res.status(404).json({ success: false, message: 'Payroll not found' });
    res.json({ success: true, data: payroll });
  } catch (err) {
    handleControllerError(res, err, 'payrollController');
  }
};

// ─── Generate Payroll ────────────────────────────

const generate = async (req, res) => {
  try {
    const { period, notes } = req.body; // period = "2026-05"
    if (!period || !/^\d{4}-\d{2}$/.test(period)) {
      return res.status(400).json({ success: false, message: 'Period format must be YYYY-MM' });
    }

    // Check if payroll already exists for this period
    const existing = await prisma.payroll.findUnique({ where: { period } });
    if (existing && existing.status !== 'CANCELLED') {
      return res.status(400).json({ success: false, message: `Payroll for ${period} already exists (Status: ${existing.status})` });
    }

    const [yearStr, monthStr] = period.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);
    const periodName = `${monthNames[month - 1]} ${year}`;

    // Get global settings
    const settingsList = await prisma.settings.findMany();
    const { penaltyRules } = parsePenaltySettings(settingsList);
    const otSettings = parseOvertimeSettings(settingsList);
    const workingDaysSetting = settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]';
    const workingDaysOfWeek = JSON.parse(workingDaysSetting);
    const isSaturdayHalfDay = settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true';
    const satCheckoutTime = settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00';
    const timezoneOffset = parseInt(settingsList.find(s => s.key === 'timezoneOffset')?.value || '420', 10);

    // CUT-OFF DATE LOGIC (clamped aman terhadap bulan pendek: Feb 28/29 & bulan 30 hari)
    const cutoffDateSetting = settingsList.find(s => s.key === 'payrollCutoffDate')?.value || '0';
    const cutoffDay = parseInt(cutoffDateSetting, 10);

    let startDate, endDate;
    if (cutoffDay > 0 && cutoffDay <= 31) {
      let prevMonth = month - 1;
      let prevYear = year;
      if (prevMonth === 0) {
        prevMonth = 12;
        prevYear -= 1;
      }
      const daysInPrevMonth = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
      const prevCutoffClamped = Math.min(cutoffDay, daysInPrevMonth);
      startDate = new Date(Date.UTC(prevYear, prevMonth - 1, prevCutoffClamped + 1));

      const daysInCurrMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const currCutoffClamped = Math.min(cutoffDay, daysInCurrMonth);
      endDate = new Date(Date.UTC(year, month - 1, currCutoffClamped, 23, 59, 59, 999));
    } else {
      startDate = new Date(Date.UTC(year, month - 1, 1));
      endDate = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
    }

    const startDateStr = toJakartaDateString(startDate);
    const endDateStr = toJakartaDateString(endDate);

    // Get payroll config
    const payrollConfigs = await prisma.payrollConfig.findMany();
    const configObj = {};
    payrollConfigs.forEach(c => { configObj[c.key] = c.value; });
    const cfgNum = (k, def) => { const v = parseFloat(configObj[k]); return isNaN(v) ? def : v; };

    const umkSalary = cfgNum('umkSalary', 0);

    // Kalender perusahaan (libur / hari kerja khusus) untuk periode ini → peta tanggal.
    const calendarEntries = await prisma.companyCalendar.findMany({ where: { date: { gte: startDate, lte: endDate } } });
    const calendarMap = {};
    calendarEntries.forEach(c => { calendarMap[toJakartaDateString(new Date(c.date))] = c.type; });

    // Hari kerja global periode ini (fallback default)
    let globalWorkingDays = 0;
    const periodDates = [];
    for (let d = new Date(startDate); d <= endDate; d.setUTCDate(d.getUTCDate() + 1)) {
      const cur = new Date(d);
      periodDates.push(cur);
      if (resolveDayType(cur, workingDaysOfWeek, calendarMap) === 'WORKDAY') globalWorkingDays++;
    }

    const overtimeEnabled = configObj.overtimeEnabled === 'true';
    const attendancePenaltyEnabled = configObj.attendancePenaltyEnabled !== 'false';
    const penaltyPerMinute = parseFloat(configObj.penaltyPerMinute) || 0;

    // Unifikasi overtimeMode: prioritaskan PayrollConfig.overtimeMode → Settings.overtimeMode
    const overtimeMode = (configObj.overtimeMode || otSettings.overtimeMode || 'AUTO').toUpperCase();

    const overtimeFlatMode = configObj.overtimeFlatMode === 'true';
    const overtimeFlatMultiplier = cfgNum('overtimeFlatMultiplier', 1.5);
    const otDivisor = cfgNum('overtimeHourlyDivisor', 173) || 173;

    const pph21Enabled = configObj.pph21Enabled !== 'false';
    const bpjsOpts = { bpjsKesMax: cfgNum('bpjsKesMaxSalary', 12000000), jpMax: cfgNum('jpMaxSalary', 10022900), applyAll: configObj.bpjsApplyMode === 'ALL' };
    const pphOpts = { biayaJabatanRate: cfgNum('biayaJabatanRate', 0.05), biayaJabatanMax: cfgNum('biayaJabatanMaxMonthly', 500000) };

    const overtimeRules = overtimeEnabled ? await prisma.overtimeRule.findMany({ where: { isActive: true }, orderBy: { hourFrom: 'asc' } }) : [];
    const rulesByType = { WORKDAY: [], WEEKEND: [], HOLIDAY: [] };
    overtimeRules.forEach(r => { const t = (r.dayType || 'WORKDAY').toUpperCase(); if (rulesByType[t]) rulesByType[t].push(r); });

    const priceOvertimeDay = (hours, dayType, baseSalary) => {
      if (hours <= 0 || baseSalary <= 0) return 0;
      const hourlyRate = baseSalary / otDivisor;
      if (overtimeFlatMode) return hours * hourlyRate * overtimeFlatMultiplier;
      const rules = rulesByType[dayType] && rulesByType[dayType].length ? rulesByType[dayType] : null;
      if (!rules) {
        if (dayType === 'WORKDAY') {
          const h1 = Math.min(1, hours);
          const hRest = Math.max(0, hours - 1);
          return (h1 * 1.5 + hRest * 2.0) * hourlyRate;
        }
        return hours * hourlyRate * 2;
      }
      let remaining = hours, pay = 0;
      for (const rule of rules) {
        const tier = Math.max(0, rule.hourTo - rule.hourFrom);
        if (tier === 0) continue;
        const applic = Math.min(remaining, tier);
        if (applic > 0) { pay += applic * hourlyRate * rule.multiplier; remaining -= applic; }
        if (remaining <= 0) break;
      }
      if (remaining > 0) pay += remaining * hourlyRate * rules[rules.length - 1].multiplier;
      return pay;
    };

    // Karyawan reguler (pakai nonBhlWhere agar NULL tidak terbuang & kecualikan salary.employmentType HARIAN agar tak dobel bayar)
    const employees = await prisma.employee.findMany({
      where: {
        AND: [
          {
            OR: [
              { status: 'ACTIVE' },
              { attendance: { some: { date: { gte: startDate, lte: endDate } } } }
            ]
          },
          nonBhlWhere(),
          {
            OR: [
              { salary: null },
              { salary: { employmentType: { notIn: BHL_TOKENS } } }
            ]
          }
        ]
      },
      include: {
        department: true,
        shift: true,
        salary: true,
      },
    });

    const empIds = employees.map(e => e.id);
    const [components, positionAllowances, approvedClaims, allAttendances, allShiftOverrides] = await Promise.all([
      prisma.salaryComponent.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      prisma.positionAllowance.findMany(),
      prisma.reimbursementClaim.findMany({
        where: { employeeId: { in: empIds }, status: 'APPROVED', payrollId: null }
      }),
      prisma.attendance.findMany({
        where: { date: { gte: startDate, lte: endDate }, employeeId: { in: empIds } }
      }),
      prisma.employeeShiftOverride.findMany({
        where: { employeeId: { in: empIds }, startDate: { lte: endDate }, endDate: { gte: startDate } },
        include: { shift: true }
      }),
    ]);

    const attendanceMap = {};
    allAttendances.forEach(a => {
      if (!attendanceMap[a.employeeId]) attendanceMap[a.employeeId] = [];
      attendanceMap[a.employeeId].push(a);
    });

    const shiftOvMap = new Map();
    for (const ov of allShiftOverrides) {
      let cur = new Date(ov.startDate);
      const endOv = new Date(ov.endDate);
      while (cur <= endOv) {
        shiftOvMap.set(`${ov.employeeId}_${toJakartaDateString(cur)}`, ov.shift);
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }

    const details = [];
    const processedClaimIds = [];
    let totalGross = 0, totalDeductions = 0, totalNet = 0, totalOvertimePay = 0;

    for (const emp of employees) {
      const normCategory = String(emp.salaryCategory || 'UMK/UMR').trim().toUpperCase();
      const isUmkCategory = normCategory.includes('UMK') || normCategory.includes('UMR');
      const isAllIn = normCategory.replace(/\s+/g, '') === 'ALLIN';

      // Hubungkan setting umkSalary untuk karyawan UMK/UMR yang belum di-assign EmployeeSalary
      let salary = emp.salary;
      if (!salary) {
        if (isUmkCategory && umkSalary > 0) {
          salary = {
            employmentType: (emp.employmentStatus || '').toUpperCase().includes('KONTRAK') || (emp.employmentStatus || '').toUpperCase().includes('PKWT') ? 'KONTRAK' : 'TETAP',
            salaryType: 'MONTHLY',
            baseSalary: umkSalary,
            dailyRate: null,
            components: [],
          };
        } else {
          continue; // Skip karyawan tanpa konfigurasi gaji dan tanpa fallback UMK
        }
      } else if (isUmkCategory && (!salary.baseSalary || salary.baseSalary <= 0) && umkSalary > 0 && salary.salaryType !== 'DAILY') {
        salary = { ...salary, baseSalary: umkSalary };
      }

      const baseSalary = salary.baseSalary || 0;
      const attendanceRecords = attendanceMap[emp.id] || [];

      // Hitung hari kerja efektif per-karyawan (menghormati shift saturdayType, joinDate, dan terminationDate)
      const joinStr = emp.joinDate ? toJakartaDateString(emp.joinDate) : null;
      const termStr = emp.terminationDate ? toJakartaDateString(emp.terminationDate) : null;
      let empPeriodWorkingDays = 0;
      let empEligibleWorkingDays = 0;
      for (const curDate of periodDates) {
        const dStr = toJakartaDateString(curDate);
        const effShift = shiftOvMap.get(`${emp.id}_${dStr}`) || emp.shift || null;
        if (resolveDayType(curDate, workingDaysOfWeek, calendarMap, effShift) === 'WORKDAY') {
          empPeriodWorkingDays++;
          if ((!joinStr || dStr >= joinStr) && (!termStr || dStr <= termStr)) {
            empEligibleWorkingDays++;
          }
        }
      }
      const totalWorkingDays = empPeriodWorkingDays > 0 ? empPeriodWorkingDays : globalWorkingDays;

      // Claims hanya dicatat untuk karyawan yang benar-benar diproses masuk payroll!
      const empClaims = approvedClaims.filter(c => c.employeeId === emp.id);
      const totalClaimsAmount = empClaims.reduce((sum, c) => sum + Math.round(c.amount || 0), 0);
      empClaims.forEach(c => processedClaimIds.push(c.id));

      let daysPresent = 0, daysPaidLeave = 0, daysAbsent = 0, daysLate = 0, totalLateMinutes = 0;
      let overtimeHoursTotal = 0;
      let overtimePay = 0;

      attendanceRecords.forEach(a => {
        const dStr = toJakartaDateString(a.date);
        // Abaikan absen di luar masa aktif karyawan (sebelum joinDate / sesudah terminationDate)
        if (joinStr && dStr < joinStr) return;
        if (termStr && dStr > termStr) return;

        const effShift = shiftOvMap.get(`${emp.id}_${dStr}`) || emp.shift || null;
        const dayType = resolveDayType(a.date, workingDaysOfWeek, calendarMap, effShift);
        const isWorkingDay = dayType === 'WORKDAY';

        if (['PRESENT', 'LATE', 'EARLY_DEPARTURE'].includes(a.status)) {
          daysPresent++;
          if (a.status === 'LATE' || (a.status === 'EARLY_DEPARTURE' && (a.lateMinutes || 0) > 0)) {
            daysLate++;
            totalLateMinutes += a.lateMinutes || 0;
          }
        } else if (a.status === 'HALF_DAY') {
          daysPresent += 0.5;
        } else if (['SAKIT', 'IZIN', 'CUTI', 'HOLIDAY'].includes(a.status)) {
          if (isWorkingDay) daysPaidLeave++;
        } else if (a.status === 'MANGKIR') {
          const penaltyMinutes = (a.lateMinutes || 0) > 0
            ? a.lateMinutes
            : (!a.checkIn ? penaltyRules.rule1Minutes : penaltyRules.rule3Minutes);
          totalLateMinutes += penaltyMinutes;
          daysLate++;
        } else if (a.status === 'ABSENT' && isWorkingDay) {
          // Jangan hukum placeholder SPL hari non-kerja/pra-scan
          if (!(a.mode === 'Manual (SPL)' && !a.checkIn && !a.checkOut && (a.overtimeHours || 0) > 0)) {
            daysAbsent++;
          }
        }

        // Lembur: ALL IN tidak pernah mendapat upah lembur. SPL manual (a.overtimeHours > 0) tetap berlaku walau emp.shift null.
        if (overtimeEnabled && !isAllIn) {
          let otHours = 0;
          if (overtimeMode === 'MANUAL' || (a.overtimeHours || 0) > 0) {
            otHours = a.overtimeHours || 0;
          } else if (a.checkIn && a.checkOut && effShift && ['PRESENT', 'LATE', 'EARLY_DEPARTURE'].includes(a.status)) {
            const shiftStart = effShift.startTime || '08:00';
            const shiftEnd = getShiftEndForDate(effShift, new Date(a.date), { isSaturdayHalfDay, satCheckoutTime });
            otHours = computeOvertimeHours({
              checkIn: a.checkIn,
              checkOut: a.checkOut,
              dateObj: a.date,
              shiftStart,
              shiftEnd,
              restDay: !isWorkingDay,
              effectiveShift: effShift,
              otSettings,
              timezoneOffset,
              monthSoFar: overtimeHoursTotal,
            });
          }
          if (otHours > 0) {
            overtimeHoursTotal += otHours;
            overtimePay += priceOvertimeDay(otHours, dayType, baseSalary);
          }
        }
      });

      // Hitung Gaji Pokok Pro-Rata
      let proRatedSalary = 0;
      if (salary.salaryType === 'DAILY') {
        const rate = salary.dailyRate || 0;
        proRatedSalary = rate * daysPresent;
      } else if (totalWorkingDays > 0) {
        if (emp.status !== 'ACTIVE') {
          // Karyawan keluar/resign: dibayar pro-rata berdasarkan kehadiran + cuti/sakit/libur berbayar
          const paidDays = Math.min(totalWorkingDays, daysPresent + daysPaidLeave);
          proRatedSalary = (baseSalary / totalWorkingDays) * paidDays;
        } else if (joinStr && joinStr > startDateStr && empEligibleWorkingDays < totalWorkingDays) {
          // Karyawan baru masuk di tengah periode: pro-rata berdasarkan hari wajib kerja pasca joinDate minus alpa
          const effectiveWorked = Math.max(0, empEligibleWorkingDays - daysAbsent);
          proRatedSalary = (baseSalary / totalWorkingDays) * effectiveWorked;
        } else if (daysAbsent > 0) {
          proRatedSalary = baseSalary * Math.max(0, 1 - (daysAbsent / totalWorkingDays));
        } else {
          proRatedSalary = baseSalary;
        }
      } else {
        proRatedSalary = baseSalary;
      }

      const rProRatedSalary = Math.round(proRatedSalary);
      const rOvertimePay = Math.round(overtimePay);

      // Helper komponen tunjangan/potongan
      const empComponents = Array.isArray(salary.components) ? salary.components : [];
      const empAllowances = empComponents.filter(c => {
        const def = components.find(comp => comp.id === c.componentId || comp.name === c.name);
        return def ? def.type === 'ALLOWANCE' : c.type === 'ALLOWANCE';
      });
      const empDeductionMap = new Map();
      empComponents.forEach(c => {
        const def = components.find(comp => comp.id === c.componentId || comp.name === c.name);
        if (def && def.type === 'DEDUCTION') {
          empDeductionMap.set(def.name, c);
        }
      });

      const allowanceList = [];
      const deductionList = [];

      const applyComponentLogic = (compDefinition, nominalValue) => {
        let finalValue = nominalValue;
        if (compDefinition.type === 'ALLOWANCE') {
          if (compDefinition.calculationType === 'PER_ATTENDANCE') {
            finalValue = nominalValue * daysPresent;
          } else if (compDefinition.calculationType === 'CONDITIONAL') {
            if (daysAbsent > 0 || daysLate > 0) finalValue = 0;
          }
        }
        return Math.round(finalValue);
      };

      // 1. Allowances (gunakan compDef.isFixed agar tunjangan persentase custom tidak jadi Rp 5)
      if (empAllowances.length > 0) {
        empAllowances.forEach(c => {
          const compDef = components.find(comp => comp.id === c.componentId || comp.name === c.name);
          if (!compDef || compDef.type !== 'ALLOWANCE') return;

          const rawVal = Number(c.value) || 0;
          const baseVal = compDef.isFixed ? rawVal : (baseSalary * rawVal / 100);
          const value = applyComponentLogic(compDef, baseVal);
          allowanceList.push({ name: compDef.name, value, isTaxable: compDef.isTaxable === true });
        });
      } else {
        components.forEach(c => {
          if (c.type !== 'ALLOWANCE') return;
          let nominalValue = c.isFixed ? c.defaultValue : (baseSalary * c.defaultValue / 100);

          if (emp.position) {
            const matrixOverride = positionAllowances.find(pa => pa.position === emp.position && pa.salaryComponentId === c.id);
            if (matrixOverride) {
              nominalValue = matrixOverride.nominal;
            }
          }

          const finalValue = applyComponentLogic(c, nominalValue);
          allowanceList.push({ name: c.name, value: finalValue, isTaxable: c.isTaxable === true });
        });
      }

      // 2. BPJS & PPh 21 (hanya tunjangan isTaxable === true yang masuk penghasilan bruto PPh 21)
      const bpjsResults = calculateBPJS(baseSalary, emp, bpjsOpts);
      const taxableAllowances = allowanceList
        .filter(a => a.isTaxable)
        .reduce((sum, a) => sum + a.value, 0);
      const pph21Value = pph21Enabled
        ? calculatePPh21(baseSalary, rProRatedSalary, taxableAllowances, rOvertimePay, bpjsResults, emp, pphOpts)
        : 0;

      // 3. Deductions — SELALU jalankan komponen potongan global (BPJS Kes, JHT, JP, PPh 21, dll.)
      // meskipun karyawan memiliki custom allowances di EmployeeSalary.components!
      components.forEach(compDef => {
        if (compDef.type !== 'DEDUCTION') return;
        const customOverride = empDeductionMap.get(compDef.name);

        let value = 0;
        if (compDef.name === 'BPJS Kesehatan') {
          value = bpjsResults.bpjsKesEmployee;
        } else if (compDef.name === 'BPJS Ketenagakerjaan (JHT)') {
          value = bpjsResults.jhtEmployee;
        } else if (compDef.name === 'BPJS Ketenagakerjaan (JP)') {
          value = bpjsResults.jpEmployee;
        } else if (compDef.name === 'PPh 21') {
          value = pph21Value;
        } else {
          const rawVal = customOverride !== undefined ? (Number(customOverride.value) || 0) : compDef.defaultValue;
          const baseVal = compDef.isFixed ? rawVal : (baseSalary * rawVal / 100);
          value = applyComponentLogic(compDef, baseVal);
        }

        deductionList.push({ name: compDef.name, value: Math.round(value) });
      });

      // Bersihkan properti internal isTaxable sebelum disimpan ke JSON slip
      const cleanAllowances = allowanceList.map(({ name, value }) => ({ name, value }));
      if (totalClaimsAmount > 0) {
        cleanAllowances.push({ name: 'Reimbursement', value: totalClaimsAmount });
      }

      const totalAllowances = cleanAllowances.reduce((sum, a) => sum + a.value, 0);
      const totalDeductionComponents = deductionList.reduce((sum, d) => sum + d.value, 0);

      let attendancePenalty = 0;
      if (attendancePenaltyEnabled && totalLateMinutes > 0 && penaltyPerMinute > 0) {
        attendancePenalty = Math.round(totalLateMinutes * penaltyPerMinute);
      }

      // Hitung dari komponen yang sudah bulat agar Gross - Total Potongan === Net Pay persis (nol selisih Rp 1)
      const rGross = rProRatedSalary + totalAllowances + rOvertimePay;
      const rDeduction = totalDeductionComponents + attendancePenalty;
      const rNet = Math.max(0, rGross - rDeduction);

      totalGross += rGross;
      totalDeductions += rDeduction;
      totalNet += rNet;
      totalOvertimePay += rOvertimePay;

      details.push({
        employeeId: emp.id,
        employeeName: emp.name,
        employeeCode: emp.employeeCode,
        department: emp.department?.name || '-',
        employmentType: salary.employmentType,
        salaryType: salary.salaryType,
        workingDays: totalWorkingDays,
        daysPresent: Math.round(daysPresent * 100) / 100,
        daysAbsent,
        daysLate,
        totalLateMinutes,
        baseSalary,
        proRatedSalary: rProRatedSalary,
        allowances: cleanAllowances,
        deductions: deductionList,
        attendancePenalty,
        overtimeHours: Math.round(overtimeHoursTotal * 100) / 100,
        overtimePay: rOvertimePay,
        grossPay: rGross,
        totalDeduction: rDeduction,
        netPay: rNet,
      });
    }

    // Simpan Payroll & tautkan hanya klaim milik karyawan yang benar-benar terproses dalam satu transaksi
    const payroll = await prisma.$transaction(async (tx) => {
      if (existing && existing.status === 'CANCELLED') {
        await tx.reimbursementClaim.updateMany({ where: { payrollId: existing.id }, data: { payrollId: null } });
        await tx.payrollDetail.deleteMany({ where: { payrollId: existing.id } });
        await tx.payroll.delete({ where: { id: existing.id } });
      }

      const created = await tx.payroll.create({
        data: {
          period,
          periodName,
          status: 'DRAFT',
          totalEmployees: details.length,
          totalGross,
          totalDeductions,
          totalNet,
          totalOvertime: totalOvertimePay,
          generatedBy: req.user?.username || 'System',
          notes: notes || null,
          details: {
            create: details,
          },
        },
        include: { details: true },
      });

      if (processedClaimIds.length > 0) {
        await tx.reimbursementClaim.updateMany({
          where: { id: { in: processedClaimIds } },
          data: { payrollId: created.id },
        });
      }

      return created;
    });

    res.status(201).json({
      success: true,
      message: `Payroll ${periodName} berhasil di-generate untuk ${details.length} karyawan`,
      data: payroll,
    });

    if (req.user) {
      recordAuditLog({
        userId: req.user.id, username: req.user.username, role: req.user.role,
        action: 'CREATE', entity: 'Payroll', entityId: payroll.id,
        details: { period, totalEmployees: details.length, totalNet },
        ipAddress: req.ip,
      });
    }
  } catch (err) {
    console.error('Payroll generate error:', err);
    handleControllerError(res, err, 'payrollController');
  }
};

// ─── Submit for Approval ─────────────────────────

const submitForApproval = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const payroll = await prisma.payroll.findUnique({ where: { id } });
    if (!payroll) return res.status(404).json({ success: false, message: 'Payroll not found' });
    if (payroll.status !== 'DRAFT') return res.status(400).json({ success: false, message: 'Only DRAFT payroll can be submitted' });

    const updated = await prisma.payroll.update({
      where: { id },
      data: { status: 'AWAITING_APPROVAL' },
    });

    res.json({ success: true, message: 'Payroll submitted for director approval', data: updated });
  } catch (err) {
    handleControllerError(res, err, 'payrollController');
  }
};

// ─── Approve Payroll (Director) ──────────────────

const approve = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const payroll = await prisma.payroll.findUnique({ where: { id } });
    if (!payroll) return res.status(404).json({ success: false, message: 'Payroll not found' });
    if (payroll.status !== 'AWAITING_APPROVAL') return res.status(400).json({ success: false, message: 'Payroll is not awaiting approval' });

    const updated = await prisma.payroll.update({
      where: { id },
      data: {
        status: 'APPROVED',
        approvedBy: req.user?.username || 'Director',
        approvedAt: new Date(),
      },
    });

    res.json({ success: true, message: 'Payroll approved', data: updated });
  } catch (err) {
    handleControllerError(res, err, 'payrollController');
  }
};

// ─── Reject Payroll (Director) ───────────────────

const reject = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const rejectionNote = req.body.rejectionNote || req.body.note || null;
    const payroll = await prisma.payroll.findUnique({ where: { id } });
    if (!payroll) return res.status(404).json({ success: false, message: 'Payroll not found' });
    if (payroll.status !== 'AWAITING_APPROVAL') return res.status(400).json({ success: false, message: 'Payroll is not awaiting approval' });

    const updated = await prisma.$transaction(async (tx) => {
      const upd = await tx.payroll.update({
        where: { id },
        data: {
          status: 'REJECTED',
          rejectedBy: req.user?.username || 'Director',
          rejectionNote,
        },
      });
      // Lepaskan klaim reimbursement yang tertaut agar tidak terkunci permanen bila payroll ditolak
      await tx.reimbursementClaim.updateMany({
        where: { payrollId: id },
        data: { payrollId: null },
      });
      return upd;
    });

    res.json({ success: true, message: 'Payroll rejected', data: updated });
  } catch (err) {
    handleControllerError(res, err, 'payrollController');
  }
};

// ─── Finalize Payroll ────────────────────────────

const finalize = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const payroll = await prisma.payroll.findUnique({ where: { id } });
    if (!payroll) return res.status(404).json({ success: false, message: 'Payroll not found' });
    if (payroll.status !== 'APPROVED') return res.status(400).json({ success: false, message: 'Only APPROVED payroll can be finalized' });

    const updated = await prisma.payroll.update({
      where: { id },
      data: { status: 'COMPLETED' },
    });

    res.json({ success: true, message: 'Payroll finalized', data: updated });
  } catch (err) {
    handleControllerError(res, err, 'payrollController');
  }
};

// ─── Cancel Payroll ──────────────────────────────

const cancel = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const payroll = await prisma.payroll.findUnique({ where: { id } });
    if (!payroll) return res.status(404).json({ success: false, message: 'Payroll not found' });
    if (payroll.status === 'COMPLETED') return res.status(400).json({ success: false, message: 'Cannot cancel completed payroll' });

    const updated = await prisma.$transaction(async (tx) => {
      const upd = await tx.payroll.update({
        where: { id },
        data: { status: 'CANCELLED' },
      });
      await tx.reimbursementClaim.updateMany({
        where: { payrollId: id },
        data: { payrollId: null },
      });
      return upd;
    });

    res.json({ success: true, message: 'Payroll cancelled', data: updated });
  } catch (err) {
    handleControllerError(res, err, 'payrollController');
  }
};

// ─── Export to Excel ─────────────────────────────

const exportExcel = async (req, res) => {
  try {
    const payroll = await prisma.payroll.findUnique({
      where: { id: parseInt(req.params.id, 10) },
      include: { details: { orderBy: { department: 'asc' } } },
    });
    if (!payroll) return res.status(404).json({ success: false, message: 'Payroll not found' });

    const lang = req.query.lang || 'id';
    const isIndo = lang.startsWith('id');
    const isKo = lang.startsWith('ko');
    const isZh = lang.startsWith('zh');

    const isDemo = process.env.DEMO_MODE === 'true';
    const watermarkRow = isDemo ? ['⚠️ DEMO VERSION — SMART ATTENDANCE PRO | Hubungi: 082124130065'] : [];

    const wb = XLSX.utils.book_new();

    const summaryTitle = isIndo ? 'REKAP PAYROLL' : isKo ? '급여 요약 보고서' : isZh ? '薪资汇总表' : 'PAYROLL SUMMARY';
    const summaryData = [
      ...(isDemo ? [watermarkRow, []] : []),
      [summaryTitle, '', '', '', '', ''],
      [isIndo ? 'Periode' : isKo ? '귀속연월' : isZh ? '期间' : 'Period', payroll.periodName],
      [isIndo ? 'Status' : isKo ? '상태' : isZh ? '状态' : 'Status', payroll.status],
      [isIndo ? 'Total Karyawan' : isKo ? '총 사원수' : isZh ? '总员工数' : 'Total Employees', payroll.totalEmployees],
      [isIndo ? 'Total Gross' : isKo ? '총 지급액' : isZh ? '总应发金额' : 'Total Gross', payroll.totalGross],
      [isIndo ? 'Total Potongan' : isKo ? '총 공제액' : isZh ? '总扣款金额' : 'Total Deductions', payroll.totalDeductions],
      [isIndo ? 'Total Lembur' : isKo ? '총 연장근로수당' : isZh ? '总加班费' : 'Total Overtime', payroll.totalOvertime],
      [isIndo ? 'Total Net' : isKo ? '총 실수령액' : isZh ? '总实发金额' : 'Total Net', payroll.totalNet],
      [],
    ];
    const summarySheet = XLSX.utils.aoa_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(wb, summarySheet, isIndo ? 'Ringkasan' : isKo ? '요약' : isZh ? '摘要' : 'Summary');

    const headerRow = isIndo ? [
      'No', 'NIK', 'Nama', 'Departemen', 'Tipe', 'Hari Kerja', 'Hadir', 'Absen',
      'Terlambat', 'Menit Telat', 'Gaji Pokok', 'Gaji Pro-Rata', 'Tunjangan',
      'Lembur (Jam)', 'Lembur (Rp)', 'Pot. Kehadiran', 'BPJS Kes', 'BPJS JHT', 'BPJS JP', 'PPh 21', 'Pot. Lain', 'Gross', 'Total Pot.', 'Net Pay'
    ] : isKo ? [
      '번호', '사번', '성명', '부서', '구분', '소정근로일수', '출석일수', '결근일수',
      '지각횟수', '지각시간 (분)', '기본급', '일할계산 급여', '수당 총액',
      '연장근로 (시간)', '연장근로수당 (원)', '근태 패널티', '국민건강보험', '국민연금 (JHT)', '퇴직연금 (JP)', '소득세 (PPh 21)', '기타 공제', '총 지급액', '총 공제액', '실수령액'
    ] : isZh ? [
      '序号', '工号', '姓名', '部门', '类型', '工作日', '出勤', '缺勤',
      '迟到', '迟到时长 (分)', '基本工资', '按比例工资', '津贴',
      '加班 (小时)', '加班费 (元)', '考勤扣款', '医疗保险', '养老保险 (JHT)', '年金 (JP)', '个人所得税 (PPh 21)', '其他扣款', '应发金额', '总扣款', '实发金额'
    ] : [
      'No', 'NIK', 'Name', 'Department', 'Type', 'Working Days', 'Present', 'Absent',
      'Late', 'Late Minutes', 'Base Salary', 'Pro-Rated Salary', 'Allowances',
      'Overtime (Hours)', 'Overtime (Pay)', 'Attendance Penalty', 'BPJS Health', 'BPJS JHT', 'BPJS JP', 'PPh 21', 'Other Deductions', 'Gross', 'Total Deductions', 'Net Pay'
    ];

    const rows = payroll.details.map((d, i) => {
      const totalAllowances = (d.allowances || []).reduce((sum, a) => sum + a.value, 0);
      const deductionsArray = d.deductions || [];
      const bpjsKes = deductionsArray.find(x => x.name === 'BPJS Kesehatan')?.value || 0;
      const bpjsJht = deductionsArray.find(x => x.name === 'BPJS Ketenagakerjaan (JHT)')?.value || 0;
      const bpjsJp = deductionsArray.find(x => x.name === 'BPJS Ketenagakerjaan (JP)')?.value || 0;
      const pph21 = deductionsArray.find(x => x.name === 'PPh 21')?.value || 0;
      const otherDeduct = deductionsArray.filter(x => !['BPJS Kesehatan', 'BPJS Ketenagakerjaan (JHT)', 'BPJS Ketenagakerjaan (JP)', 'PPh 21'].includes(x.name)).reduce((sum, a) => sum + a.value, 0);

      return [
        i + 1, d.employeeCode, d.employeeName, d.department, d.employmentType,
        d.workingDays, d.daysPresent, d.daysAbsent, d.daysLate, d.totalLateMinutes,
        d.baseSalary, d.proRatedSalary, totalAllowances,
        d.overtimeHours, d.overtimePay, d.attendancePenalty,
        bpjsKes, bpjsJht, bpjsJp, pph21, otherDeduct,
        d.grossPay, d.totalDeduction, d.netPay,
      ];
    });

    const detailRows = [
      ...(isDemo ? [watermarkRow, []] : []),
      headerRow,
      ...rows
    ];
    const detailSheet = XLSX.utils.aoa_to_sheet(detailRows);

    detailSheet['!cols'] = [
      { wch: 4 }, { wch: 10 }, { wch: 25 }, { wch: 15 }, { wch: 10 },
      { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 10 },
      { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 14 },
      { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 },
      { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 },
    ];

    XLSX.utils.book_append_sheet(wb, detailSheet, isIndo ? 'Detail Payroll' : isKo ? '상세 급여' : isZh ? '薪资明细' : 'Payroll Details');

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=Payroll_${payroll.period}.xlsx`);
    res.send(buffer);
  } catch (err) {
    handleControllerError(res, err, 'payrollController');
  }
};

// ─── Get Employee Slip ───────────────────────────

const getSlip = async (req, res) => {
  try {
    const { id, empId } = req.params;

    const detail = await prisma.payrollDetail.findFirst({
      where: {
        payrollId: parseInt(id, 10),
        employeeId: parseInt(empId, 10),
      },
      include: {
        payroll: true,
      },
    });

    if (!detail) return res.status(404).json({ success: false, message: 'Slip gaji not found' });

    const settings = await prisma.settings.findMany({
      where: { key: { in: ['companyName', 'companyAddress'] } },
    });
    const company = {};
    settings.forEach(s => { company[s.key] = s.value; });

    res.json({
      success: true,
      data: {
        company,
        period: detail.payroll.periodName,
        status: detail.payroll.status,
        detail,
      },
    });
  } catch (err) {
    handleControllerError(res, err, 'payrollController');
  }
};

// ─── Get Employee's Own Slips ────────────────────

const getMySlips = async (req, res) => {
  try {
    const empId = parseInt(req.params.empId, 10);

    const allowedPrivilegedRoles = ['SUPER_ADMIN', 'ADMIN', 'ACCOUNTING', 'DIREKTUR'];
    if (!allowedPrivilegedRoles.includes(req.user.role) && req.user.employeeId !== empId) {
      return res.status(403).json({ success: false, message: 'You can only view your own payslips' });
    }

    const slips = await prisma.payrollDetail.findMany({
      where: {
        employeeId: empId,
        payroll: { status: { in: ['COMPLETED', 'APPROVED'] } },
      },
      include: { payroll: { select: { period: true, periodName: true, status: true } } },
      orderBy: { payroll: { period: 'desc' } },
    });

    res.json({ success: true, data: slips });
  } catch (err) {
    handleControllerError(res, err, 'payrollController');
  }
};

// ─── Director: Payroll Summary ───────────────────

const getPayrollSummary = async (req, res) => {
  try {
    const nowJ = getJakartaParts(new Date());
    const currentPeriod = `${nowJ.year}-${String(nowJ.month).padStart(2, '0')}`;
    const prevY = nowJ.month === 1 ? nowJ.year - 1 : nowJ.year;
    const prevM = nowJ.month === 1 ? 12 : nowJ.month - 1;
    const lastPeriod = `${prevY}-${String(prevM).padStart(2, '0')}`;

    const [current, previous, pendingApproval] = await Promise.all([
      prisma.payroll.findUnique({ where: { period: currentPeriod } }),
      prisma.payroll.findUnique({ where: { period: lastPeriod } }),
      prisma.payroll.count({ where: { status: 'AWAITING_APPROVAL' } }),
    ]);

    res.json({
      success: true,
      data: {
        currentPeriod: current ? {
          period: current.periodName,
          status: current.status,
          totalNet: current.totalNet,
          totalEmployees: current.totalEmployees,
        } : null,
        previousPeriod: previous ? {
          period: previous.periodName,
          totalNet: previous.totalNet,
        } : null,
        pendingApproval,
        change: current && previous && previous.totalNet > 0
          ? Math.round(((current.totalNet - previous.totalNet) / previous.totalNet) * 100)
          : 0,
      },
    });
  } catch (err) {
    handleControllerError(res, err, 'payrollController');
  }
};

module.exports = {
  getAll, getById, generate,
  submitForApproval, approve, reject, finalize, cancel,
  exportExcel, getSlip, getMySlips,
  getPayrollSummary,
};
