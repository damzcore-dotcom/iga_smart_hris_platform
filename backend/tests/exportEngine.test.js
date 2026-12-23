const test = require('node:test');
const assert = require('node:assert/strict');

const {
  resolvePeriodRange,
  validateDateRange,
  enforceDepartmentAccess,
  transformRowsByReportType
} = require('../src/services/export/queryBuilder');

const {
  sanitizeSheetName,
  buildSingleSheetWorkbook,
  buildMultiSheetWorkbook,
  COLUMN_DEFS,
  STATUS_COLORS
} = require('../src/services/export/excelBuilder');

const { buildCsvStream, escapeCsvValue } = require('../src/services/export/csvBuilder');
const { DEFAULT_PRESETS } = require('../src/services/export/presetService');
const { STATUS_CATEGORY } = require('../src/utils/attendanceStatus');

// ─── 1. Period Range Resolving ──────────────────────────────────────────
test('resolvePeriodRange resolves TODAY, THIS_WEEK, THIS_MONTH, LAST_MONTH, and CUSTOM', () => {
  const today = resolvePeriodRange({ preset: 'TODAY' });
  assert.equal(typeof today.startDate, 'string');
  assert.equal(today.startDate, today.endDate);

  const thisWeek = resolvePeriodRange({ preset: 'THIS_WEEK' });
  assert.ok(thisWeek.startDate <= thisWeek.endDate);

  const thisMonth = resolvePeriodRange({ preset: 'THIS_MONTH' });
  assert.ok(thisMonth.startDate <= thisMonth.endDate);
  assert.ok(thisMonth.startDate.endsWith('-01'));

  const lastMonth = resolvePeriodRange({ preset: 'LAST_MONTH' });
  assert.ok(lastMonth.startDate < lastMonth.endDate);
  assert.ok(lastMonth.startDate.endsWith('-01'));

  const custom = resolvePeriodRange({ preset: 'CUSTOM', startDate: '2026-05-01', endDate: '2026-05-31' });
  assert.equal(custom.startDate, '2026-05-01');
  assert.equal(custom.endDate, '2026-05-31');
});

// ─── 2. Date Range Validation ───────────────────────────────────────────
test('validateDateRange accepts valid dates and rejects invalid or oversized ranges', () => {
  const valid = validateDateRange('2026-01-01', '2026-01-31');
  assert.equal(valid.diffDays, 31);

  // Inverted dates
  assert.throws(() => {
    validateDateRange('2026-02-01', '2026-01-01');
  }, (err) => err.statusCode === 400);

  // Over 12 months (> 366 days)
  assert.throws(() => {
    validateDateRange('2025-01-01', '2026-02-01');
  }, (err) => err.statusCode === 400 && err.message.includes('melebihi batas'));
});

// ─── 3. Sheet Name Sanitization (TC-29) ──────────────────────────────────
test('sanitizeSheetName: strips forbidden chars, truncates > 31 chars, and handles collisions', () => {
  const existing = new Set();

  // Strip forbidden characters: \ / ? * [ ] :
  const clean1 = sanitizeSheetName('Departemen / Produksi [Line 1]: Utama?', existing);
  assert.equal(clean1, 'Departemen _ Produksi _Line 1');
  assert.ok(clean1.length <= 31);
  assert.ok(!/[\\/?*[\]:]/.test(clean1));

  // Truncate long name to 31 chars
  const longName = 'Departemen Riset dan Pengembangan Mutu Produk Otomotif Indonesia';
  const clean2 = sanitizeSheetName(longName, existing);
  assert.ok(clean2.length <= 31);

  // Collision handling: duplicate name gets suffix
  const dup1 = sanitizeSheetName('Produksi', existing);
  assert.equal(dup1, 'Produksi');
  const dup2 = sanitizeSheetName('Produksi', existing);
  assert.equal(dup2, 'Produksi_1');
  const dup3 = sanitizeSheetName('Produksi', existing);
  assert.equal(dup3, 'Produksi_2');
});

// ─── 4. Column Formatting & NIK as Text (TC-22) ─────────────────────────
test('COLUMN_DEFS: NIK is configured as text format @ to preserve leading zeroes', () => {
  assert.ok(COLUMN_DEFS.nik);
  assert.equal(COLUMN_DEFS.nik.numFmt, '@');
  assert.equal(COLUMN_DEFS.nik.key, 'nik');
});

// ─── 5. Status Color Tokens ─────────────────────────────────────────────
test('STATUS_COLORS: defines appropriate design token colors for every status', () => {
  assert.ok(STATUS_COLORS[STATUS_CATEGORY.HADIR]);
  assert.ok(STATUS_COLORS[STATUS_CATEGORY.TERLAMBAT]);
  assert.ok(STATUS_COLORS[STATUS_CATEGORY.ALPA]);
  assert.ok(STATUS_COLORS[STATUS_CATEGORY.CUTI]);
  assert.ok(STATUS_COLORS[STATUS_CATEGORY.LIBUR]);
});

// ─── 6. Access Control Enforcement (TC-25) ──────────────────────────────
test('enforceDepartmentAccess: superadmin allows all; manager restricted to managed dept', async () => {
  const superAdmin = { role: 'SUPER_ADMIN' };
  await assert.doesNotReject(async () => {
    await enforceDepartmentAccess(superAdmin, [1, 2, 3]);
  });

  const managerRestricted = {
    role: 'MANAGER',
    managerAccess: { managedDeptId: 5, manageAllDepts: false }
  };

  // Manager accessing own dept -> passes
  await assert.doesNotReject(async () => {
    await enforceDepartmentAccess(managerRestricted, [5]);
  });

  // Manager accessing foreign dept -> rejected with 403
  await assert.rejects(async () => {
    await enforceDepartmentAccess(managerRestricted, [9]);
  }, (err) => err.statusCode === 403);
});

// ─── 7. CSV Builder & UTF-8 BOM ─────────────────────────────────────────
test('buildCsvStream: generates valid CSV with UTF-8 BOM prefix and escaped values', () => {
  const rows = [
    { nik: '00123', name: 'Budi, S.Kom', department: 'IT "Tech"', date: '2026-10-21', statusCategory: 'HADIR' }
  ];
  const columns = ['nik', 'name', 'department', 'date', 'statusCategory'];

  const csv = buildCsvStream(rows, columns);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV must start with UTF-8 BOM');
  assert.ok(csv.includes('"00123"'));
  assert.ok(csv.includes('"Budi, S.Kom"'));
  assert.ok(csv.includes('"IT ""Tech"""'));
});

// ─── 8. ExcelJS Single & Multi-Sheet Generation ─────────────────────────
test('buildSingleSheetWorkbook & buildMultiSheetWorkbook create valid workbooks', async () => {
  const sampleRows = [
    {
      employeeId: 1,
      nik: '00987',
      name: 'Ahmad Fauzi',
      department: 'Produksi',
      shift: 'Pagi',
      date: '2026-10-21',
      checkIn: '08:00:00',
      checkOut: '17:00:00',
      lateMinutes: 0,
      overtime: 1.5,
      statusCategory: STATUS_CATEGORY.HADIR
    },
    {
      employeeId: 2,
      nik: '00124',
      name: 'Siti Aminah',
      department: 'Gudang',
      shift: 'Pagi',
      date: '2026-10-21',
      checkIn: '08:15:00',
      checkOut: '17:00:00',
      lateMinutes: 15,
      overtime: 0,
      statusCategory: STATUS_CATEGORY.TERLAMBAT
    }
  ];

  const columns = ['nik', 'name', 'department', 'date', 'checkIn', 'checkOut', 'lateMinutes', 'overtime', 'statusCategory'];
  const period = { startDate: '2026-10-01', endDate: '2026-10-21', label: '1 - 21 Okt 2026' };

  // Single Sheet Workbook
  const singleWb = await buildSingleSheetWorkbook({
    rows: sampleRows,
    columns,
    period,
    employeeCount: 2,
    reportType: 'DAILY_DETAIL',
    user: { username: 'hrd_admin' }
  });

  const worksheets = singleWb.worksheets;
  assert.equal(worksheets.length, 2); // Ringkasan + Data Absensi
  assert.equal(worksheets[0].name, 'Ringkasan');

  // Verify NIK cell format in data sheet
  const dataWs = worksheets[1];
  const row2 = dataWs.getRow(2);
  const nikCell = row2.getCell(1);
  assert.equal(nikCell.numFmt, '@');
  assert.equal(String(nikCell.value), '00987');

  // Multi Sheet Workbook (Sheet per department)
  const multiWb = await buildMultiSheetWorkbook({
    rows: sampleRows,
    columns,
    period,
    employeeCount: 2,
    reportType: 'DAILY_DETAIL',
    user: { username: 'hrd_admin' }
  });

  const multiNames = multiWb.worksheets.map(w => w.name);
  assert.ok(multiNames.includes('Ringkasan'));
  assert.ok(multiNames.includes('Produksi'));
  assert.ok(multiNames.includes('Gudang'));
});

// ─── 9. Report Type Transformations ─────────────────────────────────────
test('transformRowsByReportType filters or aggregates correctly', () => {
  const dataset = {
    employees: [
      { id: 1, employeeCode: '001', name: 'Budi', department: { name: 'IT' } },
      { id: 2, employeeCode: '002', name: 'Dewi', department: { name: 'HR' } }
    ],
    uniqueDepartments: ['HR', 'IT'],
    period: { startDate: '2026-10-01', endDate: '2026-10-02' },
    allRows: [
      { employeeId: 1, nik: '001', name: 'Budi', department: 'IT', lateMinutes: 10, statusCategory: STATUS_CATEGORY.TERLAMBAT, overtime: 0 },
      { employeeId: 1, nik: '001', name: 'Budi', department: 'IT', lateMinutes: 0, statusCategory: STATUS_CATEGORY.HADIR, overtime: 2 },
      { employeeId: 2, nik: '002', name: 'Dewi', department: 'HR', lateMinutes: 0, statusCategory: STATUS_CATEGORY.ALPA, overtime: 0 }
    ]
  };

  // LATE_LIST
  const lateList = transformRowsByReportType('LATE_LIST', dataset);
  assert.equal(lateList.length, 1);
  assert.equal(lateList[0].nik, '001');

  // ABSENT_LIST
  const absentList = transformRowsByReportType('ABSENT_LIST', dataset);
  assert.equal(absentList.length, 1);
  assert.equal(absentList[0].nik, '002');

  // OVERTIME
  const overtimeList = transformRowsByReportType('OVERTIME', dataset);
  assert.equal(overtimeList.length, 1);
  assert.equal(overtimeList[0].overtime, 2);

  // EMPLOYEE_SUMMARY
  const empSummary = transformRowsByReportType('EMPLOYEE_SUMMARY', dataset);
  assert.equal(empSummary.length, 2);
  const budi = empSummary.find(e => e.nik === '001');
  assert.equal(budi.totalHadir, 1);
  assert.equal(budi.totalTelat, 1);
  assert.equal(budi.totalMenitTelat, 10);
  assert.equal(budi.totalOvertimeHours, 2);
});

// ─── 10. Default Presets ────────────────────────────────────────────────
test('DEFAULT_PRESETS contains standard report presets', () => {
  assert.ok(DEFAULT_PRESETS.length >= 3);
  const payrollPreset = DEFAULT_PRESETS.find(p => p.id === 'preset_default_monthly_payroll');
  assert.ok(payrollPreset);
  assert.equal(payrollPreset.reportType, 'EMPLOYEE_SUMMARY');
  assert.equal(payrollPreset.grouping, 'SHEET_PER_DEPARTMENT');
});

// ─── 11. MONTHLY_MATRIX Transformation & Formulas ───────────────────────
test('MONTHLY_MATRIX transformation groups records by employee and maps date codes', () => {
  const dataset = {
    employees: [
      { id: 10, employeeCode: '00123', name: 'Budi Santoso', department: { name: 'Produksi' } },
      { id: 11, employeeCode: '00124', name: 'Siti Aminah', department: { name: 'Gudang' } }
    ],
    uniqueDepartments: ['Gudang', 'Produksi'],
    period: { startDate: '2026-10-01', endDate: '2026-10-03' },
    allRows: [
      { employeeId: 10, nik: '00123', name: 'Budi Santoso', department: 'Produksi', date: '2026-10-01', lateMinutes: 0, statusCategory: STATUS_CATEGORY.HADIR },
      { employeeId: 10, nik: '00123', name: 'Budi Santoso', department: 'Produksi', date: '2026-10-02', lateMinutes: 15, statusCategory: STATUS_CATEGORY.TERLAMBAT },
      { employeeId: 10, nik: '00123', name: 'Budi Santoso', department: 'Produksi', date: '2026-10-03', lateMinutes: 0, statusCategory: STATUS_CATEGORY.LIBUR },
      { employeeId: 11, nik: '00124', name: 'Siti Aminah', department: 'Gudang', date: '2026-10-01', lateMinutes: 0, statusCategory: STATUS_CATEGORY.ALPA }
    ]
  };

  const matrixRows = transformRowsByReportType('MONTHLY_MATRIX', dataset);
  assert.equal(matrixRows.length, 2);

  const budi = matrixRows.find(m => m.nik === '00123');
  assert.ok(budi);
  assert.equal(budi.days['2026-10-01'].code, 'H');
  assert.equal(budi.days['2026-10-02'].code, 'T');
  assert.equal(budi.days['2026-10-03'].code, 'L');
  assert.equal(budi.totalHadir, 1);
  assert.equal(budi.totalTelat, 1);
  assert.equal(budi.totalMenitTelat, 15);
  assert.equal(budi.totalAlpa, 0);

  const siti = matrixRows.find(m => m.nik === '00124');
  assert.equal(siti.days['2026-10-01'].code, 'A');
  assert.equal(siti.totalAlpa, 1);
});

// ─── 12. MONTHLY_MATRIX Excel Grid Export (TC-14) ───────────────────────
test('MONTHLY_MATRIX Excel export builds date grid with frozen panes and COUNTIF formulas', async () => {
  const dataset = {
    employees: [
      { id: 10, employeeCode: '00123', name: 'Budi Santoso', department: { name: 'Produksi' } }
    ],
    uniqueDepartments: ['Produksi'],
    period: { startDate: '2026-10-01', endDate: '2026-10-05' },
    allRows: [
      { employeeId: 10, nik: '00123', name: 'Budi Santoso', department: 'Produksi', date: '2026-10-01', lateMinutes: 0, statusCategory: STATUS_CATEGORY.HADIR },
      { employeeId: 10, nik: '00123', name: 'Budi Santoso', department: 'Produksi', date: '2026-10-02', lateMinutes: 10, statusCategory: STATUS_CATEGORY.TERLAMBAT },
      { employeeId: 10, nik: '00123', name: 'Budi Santoso', department: 'Produksi', date: '2026-10-03', lateMinutes: 0, statusCategory: STATUS_CATEGORY.LIBUR },
      { employeeId: 10, nik: '00123', name: 'Budi Santoso', department: 'Produksi', date: '2026-10-04', lateMinutes: 0, statusCategory: STATUS_CATEGORY.LIBUR },
      { employeeId: 10, nik: '00123', name: 'Budi Santoso', department: 'Produksi', date: '2026-10-05', lateMinutes: 0, statusCategory: STATUS_CATEGORY.HADIR }
    ]
  };

  const matrixRows = transformRowsByReportType('MONTHLY_MATRIX', dataset);

  const wb = await buildSingleSheetWorkbook({
    rows: matrixRows,
    columns: [],
    period: dataset.period,
    employeeCount: 1,
    reportType: 'MONTHLY_MATRIX',
    user: { username: 'hrd_admin' }
  });

  const ws = wb.getWorksheet('Matriks Absensi');
  assert.ok(ws, 'Worksheet "Matriks Absensi" must exist');

  // Verify frozen view (xSplit: 2 for NIK and Name, ySplit: 1 for Header)
  assert.equal(ws.views[0].state, 'frozen');
  assert.equal(ws.views[0].xSplit, 2);
  assert.equal(ws.views[0].ySplit, 1);

  // Verify Row 2 (Budi) has date cells and COUNTIF formulas
  const row2 = ws.getRow(2);
  const hadirCell = row2.getCell('totalHadir');
  assert.ok(hadirCell.value?.formula);
  assert.ok(hadirCell.value.formula.includes('COUNTIF'));
  assert.ok(hadirCell.value.formula.includes('"H"'));
});

// ─── 13. February (28/29 Days) vs 31 Days (TC-23) ───────────────────────
test('TC-23: Calendar helper correctly calculates days for February (leap & non-leap) vs 31-day months', () => {
  const { eachDateInRange, startOfMonthJakarta, endOfMonthJakarta } = require('../src/utils/timezoneHelper');

  // February 2026 (non leap year = 28 days)
  const feb2026Dates = eachDateInRange(startOfMonthJakarta(2026, 2), endOfMonthJakarta(2026, 2));
  assert.equal(feb2026Dates.length, 28);

  // February 2024 (leap year = 29 days)
  const feb2024Dates = eachDateInRange(startOfMonthJakarta(2024, 2), endOfMonthJakarta(2024, 2));
  assert.equal(feb2024Dates.length, 29);

  // October 2026 (31 days)
  const oct2026Dates = eachDateInRange(startOfMonthJakarta(2026, 10), endOfMonthJakarta(2026, 10));
  assert.equal(oct2026Dates.length, 31);
});

// ─── 14. Monthly Matrix Attendance Rate & Calculation Contract ──────────
test('Monthly Matrix calculation accurately computes dailyTotals and employee attendance rates', () => {
  const { calculateAttendanceRate } = require('../src/utils/attendanceStatus');

  // Case: Perfect attendance (10 hadir, 0 telat, 0 alpa)
  const rate1 = calculateAttendanceRate({ hadirCount: 10, telatCount: 0, alpaCount: 0, cutiCount: 0, sakitCount: 0 });
  assert.equal(rate1.percentage, 100);
  assert.equal(rate1.effectiveDays, 10);

  // Case: 8 hadir, 2 telat, 2 alpa (10 hadir/telat dari 12 hari efektif = 83%)
  const rate2 = calculateAttendanceRate({ hadirCount: 8, telatCount: 2, alpaCount: 2, cutiCount: 0, sakitCount: 0 });
  assert.equal(rate2.percentage, 83);
  assert.equal(rate2.effectiveDays, 12);

  // Case: With approved leave (cuti & sakit included in effective days)
  const rate3 = calculateAttendanceRate({ hadirCount: 15, telatCount: 0, alpaCount: 0, cutiCount: 3, sakitCount: 2 });
  assert.equal(rate3.percentage, 75); // 15 / 20 = 75%
  assert.equal(rate3.effectiveDays, 20);
});


