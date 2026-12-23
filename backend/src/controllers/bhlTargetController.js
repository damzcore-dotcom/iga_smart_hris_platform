const prisma = require('../prismaClient');
const { handleControllerError } = require('../middleware/validate');
const { recordAuditLog } = require('./auditLogController');
const { toJakartaDateString } = require('../utils/timezoneHelper');

// ─── MASTER JOB RATES ──────────────────────────────────

const getJobRates = async (req, res) => {
  try {
    const rates = await prisma.bhlJobRate.findMany({
      orderBy: { jobCode: 'asc' },
      include: {
        _count: { select: { dailyTargets: true, assignedSalaries: true } },
      },
    });
    res.json({ success: true, data: rates });
  } catch (err) {
    handleControllerError(res, err, 'bhlTargetController.getJobRates');
  }
};

const upsertJobRate = async (req, res) => {
  try {
    const { id, jobCode, jobName, unit, defaultTarget, targetWage, description } = req.body;

    if (!jobCode || !jobName || !defaultTarget || targetWage === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Kode pekerjaan, nama pekerjaan, target standar, dan nominal upah wajib diisi.',
      });
    }

    const dTarget = Math.max(1, Number(defaultTarget));
    const tWage = Math.max(0, Number(targetWage));
    const ratePerUnit = parseFloat((tWage / dTarget).toFixed(4));

    let result;
    const cleanCode = jobCode.trim().toUpperCase();
    const dataPayload = {
      jobCode: cleanCode,
      jobName: jobName.trim(),
      unit: (unit || 'PCS').trim().toUpperCase(),
      defaultTarget: dTarget,
      targetWage: tWage,
      ratePerUnit,
      description: description?.trim() || null,
    };

    if (id) {
      result = await prisma.bhlJobRate.update({
        where: { id: Number(id) },
        data: dataPayload,
      });
    } else {
      result = await prisma.bhlJobRate.upsert({
        where: { jobCode: cleanCode },
        update: dataPayload,
        create: dataPayload,
      });
    }

    if (req.user) {
      try {
        await recordAuditLog({
          userId: req.user.id,
          username: req.user.username,
          role: req.user.role,
          action: id ? 'UPDATE' : 'CREATE',
          entity: 'BhlJobRate',
          entityId: result.id,
          details: JSON.stringify(result),
          ipAddress: req.ip,
        });
      } catch (e) {}
    }

    res.json({
      success: true,
      message: 'Katalog tarif pekerjaan target BHL berhasil disimpan.',
      data: result,
    });
  } catch (err) {
    handleControllerError(res, err, 'bhlTargetController.upsertJobRate');
  }
};

const deleteJobRate = async (req, res) => {
  try {
    const id = Number(req.params.id);
    await prisma.bhlJobRate.delete({ where: { id } });

    if (req.user) {
      try {
        await recordAuditLog({
          userId: req.user.id,
          username: req.user.username,
          role: req.user.role,
          action: 'DELETE',
          entity: 'BhlJobRate',
          entityId: id,
          details: JSON.stringify({ deletedId: id }),
          ipAddress: req.ip,
        });
      } catch (e) {}
    }

    res.json({ success: true, message: 'Katalog tarif pekerjaan berhasil dihapus.' });
  } catch (err) {
    handleControllerError(res, err, 'bhlTargetController.deleteJobRate');
  }
};

// ─── DAILY TARGET ENTRIES ──────────────────────────────

/**
 * GET /api/bhl-targets/daily?date=YYYY-MM-DD
 * Mengambil data hasil kerja target harian pada tanggal yang dipilih
 */
const getDailyTargets = async (req, res) => {
  try {
    const { date } = req.query;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ success: false, message: 'Format tanggal harus YYYY-MM-DD' });
    }

    const [y, m, d] = date.split('-').map(Number);
    const dateObj = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));

    const records = await prisma.bhlDailyTarget.findMany({
      where: { date: dateObj },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            name: true,
            position: true,
            section: true,
            department: { select: { id: true, name: true } },
          },
        },
        jobRate: true,
      },
      orderBy: { employee: { name: 'asc' } },
    });

    res.json({ success: true, data: records });
  } catch (err) {
    handleControllerError(res, err, 'bhlTargetController.getDailyTargets');
  }
};

/**
 * POST /api/bhl-targets/daily/bulk
 * Input/update massal hasil kerja BHL target pada tanggal tertentu
 * Payload: { date: 'YYYY-MM-DD', records: [{ employeeId, jobRateId, targetUnits, actualUnits, notes }] }
 */
const bulkSaveDailyTargets = async (req, res) => {
  try {
    const { date, records } = req.body;
    if (!date || !records || !Array.isArray(records)) {
      return res.status(400).json({ success: false, message: 'Payload tidak valid.' });
    }

    const [y, m, d] = date.split('-').map(Number);
    const dateObj = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));

    let processedCount = 0;

    await prisma.$transaction(async (tx) => {
      for (const rec of records) {
        if (!rec.employeeId || !rec.jobRateId) continue;

        // Jika status DELETE atau target dibersihkan
        if (rec.action === 'DELETE') {
          await tx.bhlDailyTarget.deleteMany({
            where: { employeeId: Number(rec.employeeId), date: dateObj },
          });
          processedCount++;
          continue;
        }

        const jobRate = await tx.bhlJobRate.findUnique({
          where: { id: Number(rec.jobRateId) },
        });

        if (!jobRate) continue;

        const targetUnits = Number(rec.targetUnits ?? jobRate.defaultTarget);
        const actualUnits = Number(rec.actualUnits ?? 0);
        const differenceUnits = actualUnits - targetUnits;
        const ratePerUnit = jobRate.ratePerUnit;
        const dailyWageEarned = Math.round(actualUnits * ratePerUnit);

        await tx.bhlDailyTarget.upsert({
          where: {
            employeeId_date: {
              employeeId: Number(rec.employeeId),
              date: dateObj,
            },
          },
          update: {
            jobRateId: jobRate.id,
            targetUnits,
            actualUnits,
            differenceUnits,
            ratePerUnit,
            dailyWageEarned,
            notes: rec.notes?.trim() || null,
            recordedBy: req.user?.username || 'Admin',
          },
          create: {
            employeeId: Number(rec.employeeId),
            date: dateObj,
            jobRateId: jobRate.id,
            targetUnits,
            actualUnits,
            differenceUnits,
            ratePerUnit,
            dailyWageEarned,
            notes: rec.notes?.trim() || null,
            recordedBy: req.user?.username || 'Admin',
          },
        });
        processedCount++;
      }
    });

    if (req.user) {
      try {
        await recordAuditLog({
          userId: req.user.id,
          username: req.user.username,
          role: req.user.role || 'ADMIN',
          action: 'BULK_UPDATE',
          entity: 'BhlDailyTarget',
          details: JSON.stringify({ date, processedCount }),
          ipAddress: req.ip,
        });
      } catch (e) {}
    }

    res.json({
      success: true,
      message: `Berhasil memproses hasil kerja target untuk ${processedCount} BHL.`,
      processedCount,
    });
  } catch (err) {
    handleControllerError(res, err, 'bhlTargetController.bulkSaveDailyTargets');
  }
};

// ─── LEDGER AKUMULASI TARGET BULANAN ────────────────────

/**
 * GET /api/bhl-targets/ledger?month=YYYY-MM
 * Menghitung saldo akumulasi carry-over / surplus tiap pekerja BHL target sepanjang bulan
 */
const getTargetLedger = async (req, res) => {
  try {
    const { month } = req.query;
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ success: false, message: 'Format bulan harus YYYY-MM' });
    }

    const [year, m] = month.split('-').map(Number);
    const startDate = new Date(Date.UTC(year, m - 1, 1, 0, 0, 0));
    const endDate = new Date(Date.UTC(year, m, 0, 23, 59, 59));

    // Ambil semua BHL berstatus ACTIVE + BHL keluar yang memiliki catatan target di bulan ini
    const { BHL_TOKENS } = require('../utils/deviceSync');
    const targetEmployees = await prisma.employee.findMany({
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
            OR: [
              { status: 'ACTIVE' },
              { bhlDailyTargets: { some: { date: { gte: startDate, lte: endDate } } } },
            ],
          },
        ],
      },
      include: {
        salary: { include: { bhlJobRate: true } },
        department: true,
        bhlDailyTargets: {
          where: { date: { gte: startDate, lte: endDate } },
          include: { jobRate: true },
          orderBy: { date: 'asc' },
        },
      },
    });

    const ledger = targetEmployees.map((emp) => {
      const bhlType = emp.salary?.bhlType || 'FLAT';
      const records = emp.bhlDailyTargets || [];
      const daysWorked = records.length;
      const totalTargetUnits = records.reduce((s, r) => s + r.targetUnits, 0);
      const totalActualUnits = records.reduce((s, r) => s + r.actualUnits, 0);
      const accumulatedBalance = totalActualUnits - totalTargetUnits;
      const totalWageEarned = records.reduce((s, r) => s + r.dailyWageEarned, 0);

      // Default job name
      const defaultJob = emp.salary?.bhlJobRate?.jobName || records[0]?.jobRate?.jobName || '-';

      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        department: emp.department?.name || '-',
        section: emp.section || '-',
        bhlType,
        jobName: defaultJob,
        daysWorked,
        totalTargetUnits,
        totalActualUnits,
        accumulatedBalance, // surplus (+) atau defisit (-)
        totalWageEarned,
        history: records.map((r) => ({
          date: toJakartaDateString(r.date),
          jobName: r.jobRate?.jobName,
          targetUnits: r.targetUnits,
          actualUnits: r.actualUnits,
          diff: r.differenceUnits,
          rate: r.ratePerUnit,
          earned: r.dailyWageEarned,
          notes: r.notes,
        })),
      };
    });

    res.json({ success: true, month, data: ledger });
  } catch (err) {
    handleControllerError(res, err, 'bhlTargetController.getTargetLedger');
  }
};

module.exports = {
  getJobRates,
  upsertJobRate,
  deleteJobRate,
  getDailyTargets,
  bulkSaveDailyTargets,
  getTargetLedger,
};
