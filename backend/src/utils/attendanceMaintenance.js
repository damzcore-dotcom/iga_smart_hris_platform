const prisma = require('../prismaClient');
const { toJakartaDateString } = require('./timezoneHelper');
const { getUTCYesterday } = require('./dateHelper');
const { isRestDay } = require('./lateCalculator');
const { nonBhlWhere, BHL_TOKENS } = require('./deviceSync');

const BHL_VALUES = BHL_TOKENS;

/**
 * Pastikan setiap karyawan aktif (non-BHL) punya baris absensi untuk satu tanggal.
 * Menghormati joinDate, terminationDate, CompanyCalendar, workingDays, serta
 * saturdayType/EmployeeShiftOverride per karyawan agar tidak pernah membuat ABSENT
 * pada hari libur/Sabtu OFF atau sebelum tanggal masuk karyawan.
 *
 * @param {Date} dateUTC - Tanggal (UTC midnight) yang merepresentasikan tanggal WIB.
 */
async function materializeAbsencesForDate(dateUTC, { dryRun = false, minExisting = 0 } = {}) {
  const dateStr = toJakartaDateString(dateUTC);

  const wdSetting = await prisma.settings.findUnique({ where: { key: 'workingDays' } });
  const workingDays = JSON.parse(wdSetting?.value || '[1,2,3,4,5]');

  const override = await prisma.companyCalendar.findFirst({ where: { date: dateUTC } });
  // Jika hari libur nasional eksplisit (CompanyCalendar HOLIDAY), tidak ada materialisasi absen
  if (override && override.type === 'HOLIDAY') {
    return { date: dateStr, isWorkday: false, candidates: 0, existing: 0, leaves: 0, willCreate: 0, created: 0 };
  }

  const emps = await prisma.employee.findMany({
    where: {
      status: 'ACTIVE',
      ...nonBhlWhere(),
    },
    select: {
      id: true,
      joinDate: true,
      terminationDate: true,
      shift: true,
    },
  });

  if (emps.length === 0) {
    return { date: dateStr, isWorkday: true, candidates: 0, existing: 0, leaves: 0, willCreate: 0, created: 0 };
  }

  const empIds = emps.map(e => e.id);
  const [existing, leaves, shiftOverrides] = await Promise.all([
    prisma.attendance.findMany({ where: { date: dateUTC, employeeId: { in: empIds } }, select: { employeeId: true } }),
    prisma.leaveRequest.findMany({
      where: { status: 'APPROVED', startDate: { lte: dateUTC }, endDate: { gte: dateUTC } },
      select: { employeeId: true },
    }),
    prisma.employeeShiftOverride.findMany({
      where: { employeeId: { in: empIds }, startDate: { lte: dateUTC }, endDate: { gte: dateUTC } },
      include: { shift: true },
    }),
  ]);

  const overrideByEmp = new Map();
  for (const ov of shiftOverrides) overrideByEmp.set(ov.employeeId, ov.shift);

  // Saring karyawan yang memang wajib kerja di tanggal ini (joinDate, terminationDate, shift saturdayType)
  const eligibleIds = [];
  for (const emp of emps) {
    if (emp.joinDate && toJakartaDateString(emp.joinDate) > dateStr) continue;
    if (emp.terminationDate && toJakartaDateString(emp.terminationDate) < dateStr) continue;
    const effShift = overrideByEmp.get(emp.id) || emp.shift || null;
    if (isRestDay(dateUTC, { workingDays, calendarOverride: override, effectiveShift: effShift })) continue;
    eligibleIds.push(emp.id);
  }

  if (eligibleIds.length === 0) {
    return { date: dateStr, isWorkday: false, candidates: 0, existing: existing.length, leaves: 0, willCreate: 0, created: 0 };
  }

  const haveSet = new Set(existing.map(e => e.employeeId));
  const leaveSet = new Set(leaves.map(l => l.employeeId));

  // Pengaman: jangan tandai absen pada hari yang BELUM ter-sync sama sekali (data absen = 0
  // atau di bawah ambang). Itu berarti datanya belum ditarik, bukan semua karyawan absen.
  if (existing.length < minExisting) {
    return { date: dateStr, isWorkday: true, skipped: true, candidates: eligibleIds.length, existing: existing.length, leaves: leaveSet.size, willCreate: 0, created: 0 };
  }

  const toCreate = eligibleIds.filter(id => !haveSet.has(id) && !leaveSet.has(id));

  let created = 0;
  if (!dryRun && toCreate.length) {
    const r = await prisma.attendance.createMany({
      data: toCreate.map(id => ({ employeeId: id, date: dateUTC, status: 'ABSENT', mode: 'System', source: 'auto-absence' })),
      skipDuplicates: true,
    });
    created = r.count;
  }

  return {
    date: dateStr,
    isWorkday: true,
    candidates: eligibleIds.length,
    existing: existing.length,
    leaves: leaveSet.size,
    willCreate: toCreate.length,
    created,
  };
}

/** Materialisasi absen untuk KEMARIN dalam Asia/Jakarta (dipakai cron harian). */
async function materializeYesterday() {
  const dateUTC = getUTCYesterday();
  return materializeAbsencesForDate(dateUTC);
}

/**
 * Backfill absen untuk rentang tanggal (inclusive). Default dryRun=true (hanya menghitung).
 * @param {string} startStr - 'YYYY-MM-DD'
 * @param {string} endStr   - 'YYYY-MM-DD'
 */
async function backfillAbsences(startStr, endStr, { dryRun = true, minExisting = 1 } = {}) {
  const [sy, sm, sd] = startStr.split('-').map(Number);
  const [ey, em, ed] = endStr.split('-').map(Number);
  let cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));

  const days = [];
  let totalWillCreate = 0;
  let totalCreated = 0;
  let workdays = 0;
  let skippedUnsynced = 0;
  let guard = 0;

  while (cur <= end && guard < 400) {
    const r = await materializeAbsencesForDate(new Date(cur), { dryRun, minExisting });
    if (r.isWorkday) {
      days.push(r);
      workdays++;
      if (r.skipped) skippedUnsynced++;
      totalWillCreate += r.willCreate;
      totalCreated += r.created;
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard++;
  }

  return { dryRun, minExisting, start: startStr, end: endStr, workdays, skippedUnsynced, totalWillCreate, totalCreated, days };
}

module.exports = { materializeAbsencesForDate, materializeYesterday, backfillAbsences, BHL_VALUES };
