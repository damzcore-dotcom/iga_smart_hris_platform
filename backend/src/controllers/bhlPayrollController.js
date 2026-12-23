const prisma = require('../prismaClient');
const { recordAuditLog } = require('./auditLogController');
const { handleControllerError } = require('../middleware/validate');
const { BHL_TOKENS } = require('../utils/deviceSync');

const monthNames = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

// Hitung rekap upah BHL untuk satu bulan (dipakai untuk pratinjau & snapshot generate).
// Kebijakan jam kerja standar, potongan jam istirahat, dan lembur BHL dibaca dari PayrollConfig
// sehingga dapat disesuaikan sewaktu-waktu oleh HRD melalui menu Pengaturan BHL.
async function computeBhlSummaryData(month) {
  const [year, m] = month.split('-').map(Number);
  const startDate = new Date(Date.UTC(year, m - 1, 1));
  const endDate = new Date(Date.UTC(year, m, 0, 23, 59, 59, 999));

  const [bhlConfigs, bhlEmployees] = await Promise.all([
    prisma.payrollConfig.findMany({
      where: { key: { in: ['bhlStandardHours', 'bhlBreakMinutes', 'bhlOvertimeEnabled'] } },
    }),
    prisma.employee.findMany({
      where: {
        AND: [
          {
            OR: [
              { employmentStatus: { in: BHL_TOKENS } },
              { salaryCategory: { in: BHL_TOKENS } },
              { salary: { employmentType: { in: BHL_TOKENS } } },
            ],
          },
          {
            // Sertakan BHL ACTIVE maupun BHL yang keluar di tengah bulan tapi punya absen/target
            OR: [
              { status: 'ACTIVE' },
              { attendance: { some: { date: { gte: startDate, lte: endDate } } } },
              { bhlDailyTargets: { some: { date: { gte: startDate, lte: endDate } } } },
            ],
          },
        ],
      },
      include: {
        salary: { include: { bhlJobRate: true } },
        department: true,
        attendance: { where: { date: { gte: startDate, lte: endDate } } },
        bhlDailyTargets: {
          where: { date: { gte: startDate, lte: endDate } },
          include: { jobRate: true },
        },
      },
      orderBy: { name: 'asc' },
    }),
  ]);

  const cfgMap = {};
  bhlConfigs.forEach(c => { cfgMap[c.key] = c.value; });
  const parsedStd = parseFloat(cfgMap.bhlStandardHours);
  const STANDARD_HOURS_PER_DAY = (!isNaN(parsedStd) && parsedStd > 0) ? parsedStd : 8;
  const parsedBreak = parseFloat(cfgMap.bhlBreakMinutes);
  const BREAK_MINUTES = (!isNaN(parsedBreak) && parsedBreak >= 0) ? parsedBreak : 60;
  const BREAK_HOURS = BREAK_MINUTES / 60;
  const BHL_OVERTIME_ENABLED = cfgMap.bhlOvertimeEnabled === 'true';

  const rows = bhlEmployees.map(emp => {
    const dailyRate = emp.salary?.dailyRate || 0;
    const bhlType = emp.salary?.bhlType || 'FLAT';
    const workingDays = emp.attendance.filter(a => ['PRESENT', 'LATE', 'EARLY_DEPARTURE'].includes(a.status)).length;
    const halfDays = emp.attendance.filter(a => a.status === 'HALF_DAY').length;
    const sickDays = emp.attendance.filter(a => a.status === 'SAKIT').length;
    const leaveDays = emp.attendance.filter(a => a.status === 'IZIN').length;
    const absentDays = emp.attendance.filter(a => ['ABSENT', 'MANGKIR'].includes(a.status)).length;
    const effectiveDays = workingDays + halfDays * 0.5;

    // Target calculation
    const jobTargets = emp.bhlDailyTargets || [];
    let totalTargetUnits = 0;
    let totalActualUnits = 0;
    let accumulatedUnitsBalance = 0;
    let ratePerUnit = 0;
    let wageFromTarget = 0;
    let jobName = emp.salary?.bhlJobRate?.jobName || null;

    // Hourly & Overtime for FLAT BHL (mengikuti kebijakan menu Pengaturan BHL)
    const hourlyRate = dailyRate > 0 ? (dailyRate / STANDARD_HOURS_PER_DAY) : 0;
    let totalHoursWorked = 0;
    let regularHours = 0;
    let overtimeHours = 0;

    emp.attendance.forEach(att => {
      if (['PRESENT', 'LATE', 'EARLY_DEPARTURE', 'HALF_DAY'].includes(att.status)) {
        let dayHours = 0;
        if (att.checkIn && att.checkOut) {
          let diffMs = new Date(att.checkOut).getTime() - new Date(att.checkIn).getTime();
          // Fallback aman untuk data shift malam lama yang checkOut-nya tersimpan di hari yang sama
          if (diffMs < 0) diffMs += 24 * 60 * 60 * 1000;
          let rawHours = Math.max(0, diffMs / (1000 * 60 * 60));
          // Potong durasi istirahat (default 60 mnt) bila durasi kerja bruto > 4 jam + istirahat
          if (BREAK_HOURS > 0 && rawHours > 4 + BREAK_HOURS) {
            rawHours = Math.max(0, rawHours - BREAK_HOURS);
          }
          dayHours = rawHours;
        } else if (att.status === 'HALF_DAY') {
          dayHours = STANDARD_HOURS_PER_DAY / 2;
        } else {
          dayHours = STANDARD_HOURS_PER_DAY;
        }

        dayHours = Math.round(dayHours * 100) / 100;
        totalHoursWorked += dayHours;

        const reg = Math.min(STANDARD_HOURS_PER_DAY, dayHours);
        const ot = BHL_OVERTIME_ENABLED ? Math.max(0, dayHours - STANDARD_HOURS_PER_DAY) : 0;
        regularHours += reg;
        overtimeHours += ot;
      }
    });

    totalHoursWorked = Math.round(totalHoursWorked * 100) / 100;
    regularHours = Math.round(regularHours * 100) / 100;
    overtimeHours = Math.round(overtimeHours * 100) / 100;

    const baseHourlyWage = Math.round(regularHours * hourlyRate);
    const overtimeWage = Math.round(overtimeHours * hourlyRate);

    if (bhlType === 'TARGET') {
      totalTargetUnits = jobTargets.reduce((s, r) => s + r.targetUnits, 0);
      totalActualUnits = jobTargets.reduce((s, r) => s + r.actualUnits, 0);
      accumulatedUnitsBalance = totalActualUnits - totalTargetUnits;
      ratePerUnit = jobTargets[0]?.ratePerUnit || emp.salary?.bhlJobRate?.ratePerUnit || 0;
      wageFromTarget = jobTargets.reduce((s, r) => s + r.dailyWageEarned, 0);
      if (!jobName && jobTargets[0]?.jobRate?.jobName) {
        jobName = jobTargets[0].jobRate.jobName;
      }
    }

    const flatWage = baseHourlyWage + overtimeWage;
    const totalWage = bhlType === 'TARGET' ? wageFromTarget : flatWage;

    return {
      employeeId: emp.id,
      employeeCode: emp.employeeCode,
      employeeName: emp.name,
      department: emp.department?.name || '-',
      bhlType,
      jobName,
      dailyRate,
      workingDays,
      halfDays,
      sickDays,
      leaveDays,
      absentDays,
      effectiveDays,
      totalTargetUnits,
      totalActualUnits,
      accumulatedUnitsBalance,
      ratePerUnit,
      wageFromTarget,
      totalHoursWorked,
      regularHours,
      overtimeHours,
      hourlyRate,
      baseHourlyWage,
      overtimeWage,
      totalWage,
    };
  });

  return {
    rows,
    periodName: `${monthNames[m - 1]} ${year}`,
    policy: {
      bhlStandardHours: STANDARD_HOURS_PER_DAY,
      bhlBreakMinutes: BREAK_MINUTES,
      bhlOvertimeEnabled: BHL_OVERTIME_ENABLED,
    },
  };
}

/** POST /api/bhl-payroll/generate  { month: "2026-05" } — snapshot rekap BHL ke record tersimpan. */
const generateBhlPayroll = async (req, res) => {
  try {
    const { month, notes } = req.body;
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ success: false, message: 'Format bulan harus YYYY-MM' });
    }

    const existing = await prisma.bhlPayroll.findUnique({ where: { period: month } });
    if (existing && existing.status === 'FINALIZED') {
      return res.status(400).json({ success: false, message: `Penggajian BHL ${month} sudah FINAL dan terkunci.` });
    }

    const { rows, periodName } = await computeBhlSummaryData(month);
    const totalWage = rows.reduce((s, r) => s + r.totalWage, 0);
    const totalDays = rows.reduce((s, r) => s + r.workingDays, 0);

    // DRAFT yang ada di-refresh (snapshot ulang dari absensi terkini)
    if (existing) {
      await prisma.bhlPayrollDetail.deleteMany({ where: { bhlPayrollId: existing.id } });
      await prisma.bhlPayroll.delete({ where: { id: existing.id } });
    }

    const payroll = await prisma.bhlPayroll.create({
      data: {
        period: month,
        periodName,
        status: 'DRAFT',
        totalEmployees: rows.length,
        totalWage,
        totalDays,
        generatedBy: req.user?.username || 'System',
        notes: notes || null,
        details: { create: rows },
      },
      include: { details: true },
    });

    if (req.user) {
      recordAuditLog({
        userId: req.user.id, username: req.user.username, role: req.user.role,
        action: 'CREATE', entity: 'BhlPayroll', entityId: payroll.id,
        details: { period: month, totalEmployees: rows.length, totalWage }, ipAddress: req.ip,
      });
    }

    res.status(201).json({ success: true, message: `Penggajian BHL ${periodName} dibuat untuk ${rows.length} pekerja.`, data: payroll });
  } catch (err) {
    handleControllerError(res, err, 'bhlPayrollController.generate');
  }
};

/** GET /api/bhl-payroll/list */
const listBhlPayrolls = async (req, res) => {
  try {
    const data = await prisma.bhlPayroll.findMany({ orderBy: { period: 'desc' } });
    res.json({ success: true, data });
  } catch (err) {
    handleControllerError(res, err, 'bhlPayrollController.list');
  }
};

/** GET /api/bhl-payroll/:id */
const getBhlPayrollById = async (req, res) => {
  try {
    const payroll = await prisma.bhlPayroll.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { details: { orderBy: { employeeName: 'asc' } } },
    });
    if (!payroll) return res.status(404).json({ success: false, message: 'Data tidak ditemukan.' });
    res.json({ success: true, data: payroll });
  } catch (err) {
    handleControllerError(res, err, 'bhlPayrollController.getById');
  }
};

/** PUT /api/bhl-payroll/:id/finalize — kunci agar tidak berubah retroaktif. */
const finalizeBhlPayroll = async (req, res) => {
  try {
    const payroll = await prisma.bhlPayroll.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!payroll) return res.status(404).json({ success: false, message: 'Data tidak ditemukan.' });
    if (payroll.status === 'FINALIZED') return res.status(400).json({ success: false, message: 'Sudah final.' });

    const updated = await prisma.bhlPayroll.update({
      where: { id: payroll.id },
      data: { status: 'FINALIZED', finalizedBy: req.user?.username || 'System', finalizedAt: new Date() },
    });
    if (req.user) {
      recordAuditLog({
        userId: req.user.id, username: req.user.username, role: req.user.role,
        action: 'UPDATE', entity: 'BhlPayroll', entityId: payroll.id,
        details: { period: payroll.period, status: 'FINALIZED' }, ipAddress: req.ip,
      });
    }
    res.json({ success: true, message: 'Penggajian BHL dikunci (FINAL).', data: updated });
  } catch (err) {
    handleControllerError(res, err, 'bhlPayrollController.finalize');
  }
};

/** DELETE /api/bhl-payroll/:id — hanya DRAFT yang boleh dihapus. */
const deleteBhlPayroll = async (req, res) => {
  try {
    const payroll = await prisma.bhlPayroll.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!payroll) return res.status(404).json({ success: false, message: 'Data tidak ditemukan.' });
    if (payroll.status === 'FINALIZED') return res.status(400).json({ success: false, message: 'Tidak bisa hapus — sudah final.' });
    await prisma.bhlPayroll.delete({ where: { id: payroll.id } });
    res.json({ success: true, message: 'Draf penggajian BHL dihapus.' });
  } catch (err) {
    handleControllerError(res, err, 'bhlPayrollController.delete');
  }
};

/** GET /api/bhl-payroll/:id/slip/:empId — data slip 1 pekerja BHL. */
const getBhlSlip = async (req, res) => {
  try {
    const detail = await prisma.bhlPayrollDetail.findFirst({
      where: { bhlPayrollId: parseInt(req.params.id), employeeId: parseInt(req.params.empId) },
      include: { bhlPayroll: true },
    });
    if (!detail) return res.status(404).json({ success: false, message: 'Slip tidak ditemukan.' });
    res.json({ success: true, data: detail });
  } catch (err) {
    handleControllerError(res, err, 'bhlPayrollController.slip');
  }
};

/** GET /api/bhl-payroll/preview?month=YYYY-MM — pratinjau langsung (belum tersimpan). */
const previewBhlPayroll = async (req, res) => {
  try {
    const { month } = req.query;
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ success: false, message: 'Format bulan harus YYYY-MM' });
    }
    const { rows, periodName, policy } = await computeBhlSummaryData(month);
    res.json({
      success: true,
      data: rows,
      periodName,
      policy,
      totals: { totalEmployees: rows.length, totalWage: rows.reduce((s, r) => s + r.totalWage, 0), totalDays: rows.reduce((s, r) => s + r.workingDays, 0) },
    });
  } catch (err) {
    handleControllerError(res, err, 'bhlPayrollController.preview');
  }
};

module.exports = {
  generateBhlPayroll,
  listBhlPayrolls,
  getBhlPayrollById,
  finalizeBhlPayroll,
  deleteBhlPayroll,
  getBhlSlip,
  previewBhlPayroll,
  computeBhlSummaryData,
};
