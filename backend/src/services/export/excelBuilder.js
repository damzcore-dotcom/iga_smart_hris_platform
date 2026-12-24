const ExcelJS = require('exceljs');
const archiver = require('archiver');
const stream = require('stream');
const { STATUS_CATEGORY } = require('../../utils/attendanceStatus');
const { getJakartaTodayString } = require('../../utils/timezoneHelper');
const { getExportI18n, formatExportStatusLabel } = require('./exportI18n');

/**
 * Status color tokens matching U.2 & Design System
 */
const STATUS_COLORS = {
  [STATUS_CATEGORY.HADIR]: { fg: 'FF15803D', bg: 'FFDCFCE7' },
  [STATUS_CATEGORY.TERLAMBAT]: { fg: 'FFB45309', bg: 'FFFEF3C7' },
  [STATUS_CATEGORY.TIDAK_LENGKAP]: { fg: 'FFC2410C', bg: 'FFFFEDD5' },
  [STATUS_CATEGORY.ALPA]: { fg: 'FFB91C1C', bg: 'FFFEE2E2' },
  [STATUS_CATEGORY.SAKIT]: { fg: 'FF0369A1', bg: 'FFE0F2FE' },
  [STATUS_CATEGORY.IZIN]: { fg: 'FF1D4ED8', bg: 'FFDBEAFE' },
  [STATUS_CATEGORY.CUTI]: { fg: 'FF6D28D9', bg: 'FFEDE9FE' },
  [STATUS_CATEGORY.DINAS]: { fg: 'FF0F766E', bg: 'FFCCFBF1' },
  [STATUS_CATEGORY.LIBUR]: { fg: 'FF4B5563', bg: 'FFF3F4F6' },
  [STATUS_CATEGORY.BELUM_JOIN]: { fg: 'FF9CA3AF', bg: 'FFFFFFFF' },
  [STATUS_CATEGORY.SUDAH_KELUAR]: { fg: 'FF9CA3AF', bg: 'FFFFFFFF' },
  [STATUS_CATEGORY.BELUM_ABSEN]: { fg: 'FF6B7280', bg: 'FFFFFFFF' },
};

/**
 * Sanitize Excel sheet name (TC-29)
 * - Max 31 characters
 * - Strip forbidden characters: \ / ? * [ ] :
 * - Handle duplicate names by appending incremental suffix
 */
const sanitizeSheetName = (rawName, existingSheetNames = new Set()) => {
  let clean = String(rawName || 'Sheet')
    .replace(/[\\/?*[\]:]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .trim();

  if (!clean) clean = 'Sheet';

  // Truncate to max 31 characters
  if (clean.length > 31) {
    clean = clean.substring(0, 31).trim().replace(/^_+|_+$/g, '');
  }

  // Handle collision
  let finalName = clean;
  let counter = 1;
  while (existingSheetNames.has(finalName.toLowerCase())) {
    const suffix = `_${counter}`;
    const baseLength = 31 - suffix.length;
    finalName = `${clean.substring(0, baseLength)}${suffix}`;
    counter++;
  }

  existingSheetNames.add(finalName.toLowerCase());
  return finalName;
};

/**
 * Standard column definitions
 */
const COLUMN_DEFS = {
  nik: { header: 'NIK', key: 'nik', width: 14, numFmt: '@' },
  name: { header: 'Nama Karyawan', key: 'name', width: 26 },
  department: { header: 'Departemen', key: 'department', width: 18 },
  section: { header: 'Bagian', key: 'section', width: 16 },
  position: { header: 'Jabatan', key: 'position', width: 18 },
  branch: { header: 'Cabang / Lokasi', key: 'branch', width: 16 },
  shift: { header: 'Shift', key: 'shift', width: 18 },
  date: { header: 'Tanggal', key: 'date', width: 14 },
  checkIn: { header: 'Jam Masuk', key: 'checkIn', width: 12 },
  checkOut: { header: 'Jam Pulang', key: 'checkOut', width: 12 },
  lateMinutes: { header: 'Telat (Mnt)', key: 'lateMinutes', width: 12, numFmt: '#,##0' },
  overtime: { header: 'Lembur (Jam)', key: 'overtime', width: 14, numFmt: '0.0' },
  statusCategory: { header: 'Status', key: 'statusCategory', width: 16 },
  location: { header: 'Lokasi', key: 'location', width: 14 },
  notes: { header: 'Catatan', key: 'notes', width: 24 },
  scanSource: { header: 'Sumber Scan', key: 'scanSource', width: 14 },
  mode: { header: 'Metode', key: 'mode', width: 14 },
  // Summary specific columns
  totalHadir: { header: 'Hadir', key: 'totalHadir', width: 10, numFmt: '#,##0' },
  totalTelat: { header: 'Telat', key: 'totalTelat', width: 10, numFmt: '#,##0' },
  totalTidakLengkap: { header: 'Tdk Lengkap', key: 'totalTidakLengkap', width: 12, numFmt: '#,##0' },
  totalAlpa: { header: 'Alpa', key: 'totalAlpa', width: 10, numFmt: '#,##0' },
  totalSakit: { header: 'Sakit', key: 'totalSakit', width: 10, numFmt: '#,##0' },
  totalIzin: { header: 'Izin', key: 'totalIzin', width: 10, numFmt: '#,##0' },
  totalCuti: { header: 'Cuti', key: 'totalCuti', width: 10, numFmt: '#,##0' },
  totalDinas: { header: 'Dinas', key: 'totalDinas', width: 10, numFmt: '#,##0' },
  totalLibur: { header: 'Libur', key: 'totalLibur', width: 10, numFmt: '#,##0' },
  totalMenitTelat: { header: 'Total Telat (Mnt)', key: 'totalMenitTelat', width: 16, numFmt: '#,##0' },
  totalOvertimeHours: { header: 'Total Lembur', key: 'totalOvertimeHours', width: 14, numFmt: '0.0' },
  rate: { header: '% Kehadiran', key: 'rate', width: 14, numFmt: '0.0%' },
  totalEmployees: { header: 'Total Karyawan', key: 'totalEmployees', width: 16, numFmt: '#,##0' },
  cutiIzin: { header: 'Cuti / Izin', key: 'cutiIzin', width: 12, numFmt: '#,##0' },
};

/**
 * Add "Ringkasan" (Summary) metadata sheet (Fase 4.3)
 */
const addSummarySheet = (workbook, { metadata, period, employeeCount, rowCount, reportType, user, lang = 'id' }) => {
  const i18n = getExportI18n(lang);
  const { meta, reportTypes } = i18n;
  const ws = workbook.addWorksheet(meta.summarySheet, {
    views: [{ showGridLines: true }]
  });

  ws.columns = [
    { header: meta.paramHeader, key: 'param', width: 24 },
    { header: meta.valueHeader, key: 'val', width: 44 }
  ];

  // Header style
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E3A8A' } // Slate/Navy Blue
  };

  const rows = [
    [meta.reportType, reportTypes[reportType] || reportType || reportTypes.DAILY_DETAIL],
    [meta.period, period?.label || `${period?.startDate} ${meta.to} ${period?.endDate}`],
    [meta.startDate, period?.startDate || '-'],
    [meta.endDate, period?.endDate || '-'],
    [meta.totalEmployees, employeeCount || 0],
    [meta.totalRows, rowCount || 0],
    [meta.printedAt, new Date().toLocaleString(meta.locale, { timeZone: 'Asia/Jakarta' }) + ' WIB'],
    [meta.printedBy, user?.username ? `${user.username} (${user.role || 'HRD'})` : 'Smart HRIS Platform'],
    [meta.deptFilter, metadata?.dept || metadata?.department || meta.allDepts],
    [meta.empStatus, metadata?.employeeStatus || meta.allEmpStatus],
  ];

  rows.forEach(([param, val]) => {
    const r = ws.addRow({ param, val });
    r.getCell('param').font = { bold: true, color: { argb: 'FF1F2937' } };
  });

  // Borders
  ws.eachRow((row) => {
    row.eachCell((cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
      };
    });
  });
};

/**
 * Configure and populate a data worksheet
 */
const populateDataSheet = (ws, rows, columns, options = {}) => {
  const i18n = getExportI18n(options.lang || 'id');
  // 1. Setup columns with translated headers
  const activeColumns = columns
    .map(c => {
      const def = COLUMN_DEFS[c];
      if (!def) return { header: i18n.columns[c] || c, key: c, width: 14 };
      return { ...def, header: i18n.columns[c] || def.header };
    })
    .filter(Boolean);

  ws.columns = activeColumns;

  // 2. Freeze header & enable auto-filter
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  if (activeColumns.length > 0) {
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: activeColumns.length }
    };
  }

  // 3. Style Header Row
  const headerRow = ws.getRow(1);
  headerRow.height = 28;
  headerRow.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF2563EB' } // Primary Blue
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };

  // 4. Populate rows & format cells
  rows.forEach((item) => {
    const row = ws.addRow(item);
    row.height = 20;

    activeColumns.forEach((col) => {
      const cell = row.getCell(col.key);
      cell.alignment = { vertical: 'middle' };

      // NIK text format `@` (TC-22)
      if (col.key === 'nik') {
        cell.numFmt = '@';
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        if (cell.value !== null && cell.value !== undefined) {
          cell.value = String(cell.value);
        }
      }

      // Percentage formatting
      if (col.key === 'rate' && typeof cell.value === 'number') {
        cell.numFmt = '0.0%';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      }

      // Numbers formatting
      if (['lateMinutes', 'totalHadir', 'totalTelat', 'totalTidakLengkap', 'totalAlpa', 'totalSakit', 'totalIzin', 'totalCuti', 'totalDinas', 'totalLibur', 'cutiIzin', 'totalMenitTelat', 'totalEmployees'].includes(col.key)) {
        cell.numFmt = '#,##0';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      }

      if (['overtime', 'totalOvertimeHours'].includes(col.key)) {
        cell.numFmt = '0.0';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      }

      if (['checkIn', 'checkOut', 'date'].includes(col.key)) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }

      // Status styling & localized display label based on statusCategory
      if (col.key === 'statusCategory' && cell.value) {
        const rawCat = cell.value;
        const color = STATUS_COLORS[rawCat];
        cell.value = formatExportStatusLabel(rawCat, item, i18n.statuses);
        if (color) {
          cell.font = { bold: true, size: 9, color: { argb: color.fg } };
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: color.bg }
          };
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
        }
      }

      // Cell border
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFF3F4F6' } },
        left: { style: 'thin', color: { argb: 'FFF3F4F6' } },
        bottom: { style: 'thin', color: { argb: 'FFF3F4F6' } },
        right: { style: 'thin', color: { argb: 'FFF3F4F6' } }
      };
    });
  });

  // 5. Add Total Row using Excel Formulas if requested (TC-26, Fase 4.3)
  if (options.useFormulas !== false && rows.length > 0) {
    const totalRowIndex = rows.length + 2;
    const totalRow = ws.getRow(totalRowIndex);
    totalRow.height = 24;
    totalRow.font = { bold: true, size: 10, color: { argb: 'FF1F2937' } };

    // Fill total label
    const firstColKey = activeColumns[0]?.key;
    if (firstColKey) {
      totalRow.getCell(firstColKey).value = i18n.meta.totalRecap;
    }

    activeColumns.forEach((col, idx) => {
      const colLetter = ws.getColumn(idx + 1).letter;
      const cell = totalRow.getCell(col.key);

      if (['lateMinutes', 'totalMenitTelat', 'totalEmployees'].includes(col.key)) {
        cell.value = { formula: `SUM(${colLetter}2:${colLetter}${totalRowIndex - 1})` };
        cell.numFmt = '#,##0';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if (['overtime', 'totalOvertimeHours'].includes(col.key)) {
        cell.value = { formula: `SUM(${colLetter}2:${colLetter}${totalRowIndex - 1})` };
        cell.numFmt = '0.0';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if (['totalHadir', 'totalTelat', 'totalAlpa', 'totalTidakLengkap'].includes(col.key)) {
        cell.value = { formula: `SUM(${colLetter}2:${colLetter}${totalRowIndex - 1})` };
        cell.numFmt = '#,##0';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      }

      // Double bottom border for accounting total
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF9CA3AF' } },
        bottom: { style: 'double', color: { argb: 'FF1F2937' } }
      };
    });
  }
};

/**
 * Configure and populate a monthly matrix grid worksheet (Fase 5.2, TC-14, TC-23)
 */
const populateMatrixSheet = (ws, rows, period, options = {}) => {
  const { eachDateInRange, toJakartaDateString, parseJakartaDate } = require('../../utils/timezoneHelper');
  const i18n = getExportI18n(options.lang || 'id');
  const { meta, columns: colLabels } = i18n;
  const dateList = eachDateInRange(period.startDate, period.endDate);
  const dayNames = meta.dayNames;

  // Base Columns: NIK, Nama, Dept
  const baseCols = [
    { header: colLabels.nik, key: 'nik', width: 14, numFmt: '@' },
    { header: colLabels.name, key: 'name', width: 24 },
    { header: colLabels.department, key: 'department', width: 16 }
  ];

  // Date Columns: 1, 2, ..., 28/29/30/31
  const dateCols = dateList.map((dItem) => {
    const dStr = typeof dItem === 'string' ? dItem : toJakartaDateString(dItem);
    const dObj = typeof dItem === 'string' ? parseJakartaDate(dItem) : dItem;
    const dayNum = dObj.getUTCDate();
    const dayOfWeek = dObj.getUTCDay();
    const dayName = dayNames[dayOfWeek];
    return {
      header: `${dayNum}\n${dayName}`,
      key: `date_${dStr}`,
      width: 6,
      dateStr: dStr,
      isWeekend: dayOfWeek === 0 || dayOfWeek === 6
    };
  });

  // Summary Columns
  const summaryCols = [
    { header: meta.matrixSumHadir, key: 'totalHadir', width: 10, numFmt: '#,##0' },
    { header: meta.matrixSumTelat, key: 'totalTelat', width: 10, numFmt: '#,##0' },
    { header: meta.matrixSumAlpa, key: 'totalAlpa', width: 10, numFmt: '#,##0' },
    { header: meta.matrixSumLeave, key: 'totalSakitIzinCuti', width: 10, numFmt: '#,##0' },
    { header: meta.matrixLateMin, key: 'totalMenitTelat', width: 12, numFmt: '#,##0' },
    { header: meta.matrixRate, key: 'rate', width: 12, numFmt: '0.0%' }
  ];

  const allCols = [...baseCols, ...dateCols, ...summaryCols];
  ws.columns = allCols;

  // Freeze top row and freeze NIK & Nama
  ws.views = [{ state: 'frozen', xSplit: 2, ySplit: 1 }];

  // Style Header
  const headerRow = ws.getRow(1);
  headerRow.height = 32;
  headerRow.font = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E3A8A' }
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

  // Highlight weekend columns in header
  dateCols.forEach((dCol, idx) => {
    if (dCol.isWeekend) {
      const cell = headerRow.getCell(baseCols.length + idx + 1);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF374151' }
      };
    }
  });

  const firstDateColIdx = baseCols.length + 1;
  const lastDateColIdx = baseCols.length + dateCols.length;

  rows.forEach((emp) => {
    const rowObj = {
      nik: String(emp.nik || ''),
      name: emp.name || '',
      department: emp.department || '',
      totalMenitTelat: emp.totalMenitTelat || 0,
      rate: emp.rate || 0
    };

    dateCols.forEach(dCol => {
      const dayData = emp.days?.[dCol.dateStr];
      rowObj[`date_${dCol.dateStr}`] = dayData ? dayData.code : '-';
    });

    const row = ws.addRow(rowObj);
    row.height = 20;

    // Format NIK
    const nikCell = row.getCell('nik');
    nikCell.numFmt = '@';
    nikCell.alignment = { vertical: 'middle', horizontal: 'center' };

    // Format Date cells
    dateCols.forEach((dCol, idx) => {
      const cell = row.getCell(baseCols.length + idx + 1);
      const dayData = emp.days?.[dCol.dateStr];
      const statusCat = dayData?.statusCategory;
      const color = statusCat ? STATUS_COLORS[statusCat] : null;

      if (color) {
        cell.font = { bold: true, size: 9, color: { argb: color.fg } };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: color.bg }
        };
      } else if (dCol.isWeekend) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF3F4F6' }
        };
      }
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
      };
    });

    // Summary Formulas for the row (TC-310)
    const rowNum = row.number;
    const startColLetter = ws.getColumn(firstDateColIdx).letter;
    const endColLetter = ws.getColumn(lastDateColIdx).letter;

    const hadirCell = row.getCell('totalHadir');
    hadirCell.value = { formula: `COUNTIF(${startColLetter}${rowNum}:${endColLetter}${rowNum}, "H")` };
    hadirCell.alignment = { vertical: 'middle', horizontal: 'center' };

    const telatCell = row.getCell('totalTelat');
    telatCell.value = { formula: `COUNTIF(${startColLetter}${rowNum}:${endColLetter}${rowNum}, "T")` };
    telatCell.alignment = { vertical: 'middle', horizontal: 'center' };

    const alpaCell = row.getCell('totalAlpa');
    alpaCell.value = { formula: `COUNTIF(${startColLetter}${rowNum}:${endColLetter}${rowNum}, "A")` };
    alpaCell.alignment = { vertical: 'middle', horizontal: 'center' };

    const cutiCell = row.getCell('totalSakitIzinCuti');
    cutiCell.value = { formula: `COUNTIF(${startColLetter}${rowNum}:${endColLetter}${rowNum}, "C") + COUNTIF(${startColLetter}${rowNum}:${endColLetter}${rowNum}, "S") + COUNTIF(${startColLetter}${rowNum}:${endColLetter}${rowNum}, "I")` };
    cutiCell.alignment = { vertical: 'middle', horizontal: 'center' };

    const rateCell = row.getCell('rate');
    rateCell.numFmt = '0.0%';
    rateCell.alignment = { vertical: 'middle', horizontal: 'right' };
  });

  // Bottom Total Row (Sum Hadir per Date)
  if (rows.length > 0) {
    const totalRowIndex = rows.length + 2;
    const totalRow = ws.getRow(totalRowIndex);
    totalRow.height = 24;
    totalRow.font = { bold: true, size: 9, color: { argb: 'FF1F2937' } };

    totalRow.getCell('nik').value = '';
    totalRow.getCell('name').value = meta.totalPresent;

    dateCols.forEach((dCol, idx) => {
      const colLetter = ws.getColumn(baseCols.length + idx + 1).letter;
      const cell = totalRow.getCell(baseCols.length + idx + 1);
      cell.value = { formula: `COUNTIF(${colLetter}2:${colLetter}${totalRowIndex - 1}, "H")` };
      cell.numFmt = '#,##0';
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF9CA3AF' } },
        bottom: { style: 'double', color: { argb: 'FF1F2937' } }
      };
    });
  }
};

/**
 * Build Single Sheet Excel Workbook
 */
const buildSingleSheetWorkbook = async ({ rows, columns, period, employeeCount, reportType, user, metadata, options = {} }) => {
  const i18n = getExportI18n(options.lang || 'id');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Smart Attendance System';
  wb.lastModifiedBy = user?.username || 'HR Admin';
  wb.created = new Date();

  // Summary sheet
  if (options.includeSummarySheet !== false) {
    addSummarySheet(wb, {
      metadata,
      period,
      employeeCount,
      rowCount: rows.length,
      reportType,
      user,
      lang: options.lang
    });
  }

  // Data sheet
  const existingNames = new Set(wb.worksheets.map(w => w.name.toLowerCase()));
  const defaultSheetName = reportType === 'MONTHLY_MATRIX' ? i18n.meta.sheetMatrix : i18n.meta.sheetData;
  const sheetName = sanitizeSheetName(options.sheetName || defaultSheetName, existingNames);
  const ws = wb.addWorksheet(sheetName);

  if (reportType === 'MONTHLY_MATRIX' && rows[0]?.days) {
    populateMatrixSheet(ws, rows, period, options);
  } else {
    populateDataSheet(ws, rows, columns, options);
  }

  return wb;
};

/**
 * Build Multi-Sheet Excel Workbook (Sheet per Department)
 */
const buildMultiSheetWorkbook = async ({ rows, columns, period, employeeCount, reportType, user, metadata, options = {} }) => {
  const i18n = getExportI18n(options.lang || 'id');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Smart Attendance System';
  wb.lastModifiedBy = user?.username || 'HR Admin';
  wb.created = new Date();

  // Summary sheet
  if (options.includeSummarySheet !== false) {
    addSummarySheet(wb, {
      metadata,
      period,
      employeeCount,
      rowCount: rows.length,
      reportType,
      user,
      lang: options.lang
    });
  }

  // Group rows by department
  const deptGroups = new Map();
  rows.forEach(r => {
    const dept = r.department || i18n.meta.generalDept;
    if (!deptGroups.has(dept)) {
      deptGroups.set(dept, []);
    }
    deptGroups.get(dept).push(r);
  });

  const existingNames = new Set(wb.worksheets.map(w => w.name.toLowerCase()));

  for (const [deptName, deptRows] of deptGroups.entries()) {
    const validSheetName = sanitizeSheetName(deptName, existingNames);
    const ws = wb.addWorksheet(validSheetName);
    if (reportType === 'MONTHLY_MATRIX' && deptRows[0]?.days) {
      populateMatrixSheet(ws, deptRows, period, options);
    } else {
      populateDataSheet(ws, deptRows, columns, options);
    }
  }

  return wb;
};

/**
 * Build ZIP per Department (Archive containing one Excel workbook per department) (TC-17)
 */
const buildZipPerDepartment = async ({ rows, columns, period, reportType, user, metadata, options = {} }) => {
  const i18n = getExportI18n(options.lang || 'id');
  const archive = archiver('zip', { zlib: { level: 9 } });
  const passThrough = new stream.PassThrough();
  archive.pipe(passThrough);

  // Group rows by department
  const deptGroups = new Map();
  rows.forEach(r => {
    const dept = r.department || i18n.meta.generalDept;
    if (!deptGroups.has(dept)) {
      deptGroups.set(dept, []);
    }
    deptGroups.get(dept).push(r);
  });

  // Generate each workbook and append to zip
  for (const [deptName, deptRows] of deptGroups.entries()) {
    const cleanDeptForFile = deptName.replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = `${i18n.meta.filePrefix}_${cleanDeptForFile}_${period.startDate}_${period.endDate}.xlsx`;

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Smart Attendance System';
    wb.created = new Date();

    if (options.includeSummarySheet !== false) {
      addSummarySheet(wb, {
        metadata: { ...metadata, department: deptName },
        period,
        employeeCount: new Set(deptRows.map(r => r.nik)).size,
        rowCount: deptRows.length,
        reportType,
        user,
        lang: options.lang
      });
    }

    const ws = wb.addWorksheet(sanitizeSheetName(deptName, new Set()));
    if (reportType === 'MONTHLY_MATRIX' && deptRows[0]?.days) {
      populateMatrixSheet(ws, deptRows, period, options);
    } else {
      populateDataSheet(ws, deptRows, columns, options);
    }

    const buffer = await wb.xlsx.writeBuffer();
    archive.append(Buffer.from(buffer), { name: fileName });
  }

  archive.finalize();
  return passThrough;
};

module.exports = {
  sanitizeSheetName,
  populateDataSheet,
  buildSingleSheetWorkbook,
  buildMultiSheetWorkbook,
  buildZipPerDepartment,
  COLUMN_DEFS,
  STATUS_COLORS
};
