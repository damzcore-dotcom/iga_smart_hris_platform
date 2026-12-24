const { COLUMN_DEFS } = require('./excelBuilder');
const { getExportI18n, formatExportStatusLabel } = require('./exportI18n');

/**
 * Escape CSV field value
 */
const escapeCsvValue = (val) => {
  if (val === null || val === undefined) return '""';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return `"${str}"`;
};

/**
 * Generate CSV string with UTF-8 BOM (mendukung tabel datar maupun MONTHLY_MATRIX)
 */
const buildCsvStream = (rows = [], columns = [], period = null, lang = 'id') => {
  const i18n = getExportI18n(lang);
  const { columns: colLabels, statuses, meta } = i18n;
  const lines = [];

  // Khusus MONTHLY_MATRIX: ratakan kolom tanggal dinamis + ringkasan
  if (rows.length > 0 && rows[0]?.days) {
    const dateKeys = Object.keys(rows[0].days).sort();
    const headers = [
      colLabels.nik, colLabels.name, colLabels.department,
      ...dateKeys,
      colLabels.totalHadir, colLabels.totalTelat, colLabels.totalTidakLengkap,
      colLabels.totalAlpa, meta.csvLeaveCol, colLabels.lateMinutes, colLabels.rate
    ];
    lines.push(headers.map(h => escapeCsvValue(h)).join(','));

    rows.forEach(row => {
      const rateVal = typeof row.rate === 'number' ? `${(row.rate * 100).toFixed(1)}%` : (row.rate?.percentage !== undefined ? `${row.rate.percentage}%` : '0%');
      const vals = [
        row.nik || '',
        row.name || '',
        row.department || '',
        ...dateKeys.map(dk => row.days?.[dk]?.code || '-'),
        row.totalHadir ?? 0,
        row.totalTelat ?? 0,
        row.totalTidakLengkap ?? 0,
        row.totalAlpa ?? 0,
        row.totalSakitIzinCuti ?? 0,
        row.totalMenitTelat ?? 0,
        rateVal
      ];
      lines.push(vals.map(v => escapeCsvValue(v)).join(','));
    });

    return '\uFEFF' + lines.join('\r\n');
  }

  const activeCols = columns.map(c => {
    const def = COLUMN_DEFS[c];
    return { key: def ? def.key : c, header: colLabels[c] || (def ? def.header : c) };
  });

  // Header line
  lines.push(activeCols.map(c => escapeCsvValue(c.header)).join(','));

  // Data lines
  rows.forEach(row => {
    const rowValues = activeCols.map(col => {
      let val = row[col.key];
      if (col.key === 'statusCategory' && val) {
        val = formatExportStatusLabel(val, row, statuses);
      } else if (col.key === 'rate') {
        if (typeof val === 'number') val = `${(val * 100).toFixed(1)}%`;
        else if (val && typeof val === 'object' && val.percentage !== undefined) val = `${val.percentage}%`;
      }
      return escapeCsvValue(val);
    });
    lines.push(rowValues.join(','));
  });

  return '\uFEFF' + lines.join('\r\n');
};

module.exports = {
  buildCsvStream,
  escapeCsvValue
};
