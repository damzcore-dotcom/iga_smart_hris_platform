const prisma = require('../../prismaClient');

const DEFAULT_PRESETS = [
  {
    id: 'preset_default_monthly_payroll',
    name: 'Rekap Bulanan Payroll',
    description: 'Satu sheet per departemen untuk perhitungan gaji bulan lalu',
    reportType: 'EMPLOYEE_SUMMARY',
    period: { preset: 'LAST_MONTH' },
    scope: { useCurrentScreenFilter: false },
    grouping: 'SHEET_PER_DEPARTMENT',
    columns: ['nik', 'name', 'department', 'section', 'totalHadir', 'totalTelat', 'totalAlpa', 'totalSakit', 'totalIzin', 'totalCuti', 'totalMenitTelat', 'totalOvertimeHours', 'rate'],
    format: 'xlsx',
    options: { includeSummarySheet: true, useFormulas: true },
    isDefault: true
  },
  {
    id: 'preset_default_daily_detail',
    name: 'Detail Absensi Hari Ini',
    description: 'Seluruh baris absensi hari ini dengan jam masuk & pulang',
    reportType: 'DAILY_DETAIL',
    period: { preset: 'TODAY' },
    scope: { useCurrentScreenFilter: true },
    grouping: 'SINGLE_SHEET',
    columns: ['nik', 'name', 'department', 'shift', 'checkIn', 'checkOut', 'lateMinutes', 'statusCategory', 'location', 'notes'],
    format: 'xlsx',
    options: { includeSummarySheet: true, useFormulas: true },
    isDefault: true
  },
  {
    id: 'preset_default_late_list',
    name: 'Daftar Karyawan Terlambat',
    description: 'Daftar karyawan terlambat bulan berjalan',
    reportType: 'LATE_LIST',
    period: { preset: 'THIS_MONTH' },
    scope: { useCurrentScreenFilter: false },
    grouping: 'SINGLE_SHEET',
    columns: ['nik', 'name', 'department', 'date', 'checkIn', 'lateMinutes', 'statusCategory', 'notes'],
    format: 'xlsx',
    options: { includeSummarySheet: true, useFormulas: true },
    isDefault: true
  }
];

const getSettingKey = (userId) => `export_presets_user_${userId || 'default'}`;

/**
 * List presets for user
 */
const getPresets = async (userId) => {
  try {
    const key = getSettingKey(userId);
    const row = await prisma.settings.findUnique({ where: { key } });
    const userPresets = row ? JSON.parse(row.value) : [];
    return [...DEFAULT_PRESETS, ...userPresets];
  } catch (err) {
    console.error('Error fetching export presets:', err.message);
    return DEFAULT_PRESETS;
  }
};

/**
 * Save new preset
 */
const savePreset = async (userId, presetData) => {
  const key = getSettingKey(userId);
  const row = await prisma.settings.findUnique({ where: { key } });
  const userPresets = row ? JSON.parse(row.value) : [];

  const newPreset = {
    id: `preset_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    name: presetData.name || 'Preset Baru',
    description: presetData.description || '',
    reportType: presetData.reportType || 'DAILY_DETAIL',
    period: presetData.period || { preset: 'THIS_MONTH' },
    scope: presetData.scope || {},
    grouping: presetData.grouping || 'SINGLE_SHEET',
    columns: presetData.columns || ['nik', 'name', 'department', 'date', 'checkIn', 'checkOut', 'lateMinutes', 'statusCategory'],
    format: presetData.format || 'xlsx',
    options: presetData.options || { includeSummarySheet: true, useFormulas: true },
    createdAt: new Date().toISOString(),
    isDefault: false
  };

  userPresets.push(newPreset);

  await prisma.settings.upsert({
    where: { key },
    update: { value: JSON.stringify(userPresets) },
    create: { key, value: JSON.stringify(userPresets) }
  });

  return newPreset;
};

/**
 * Delete preset
 */
const deletePreset = async (userId, presetId) => {
  if (String(presetId).startsWith('preset_default_')) {
    const err = new Error('Preset default sistem tidak dapat dihapus.');
    err.statusCode = 400;
    throw err;
  }

  const key = getSettingKey(userId);
  const row = await prisma.settings.findUnique({ where: { key } });
  if (!row) return false;

  let userPresets = JSON.parse(row.value);
  const initialLength = userPresets.length;
  userPresets = userPresets.filter(p => p.id !== presetId);

  if (userPresets.length !== initialLength) {
    await prisma.settings.update({
      where: { key },
      data: { value: JSON.stringify(userPresets) }
    });
    return true;
  }

  return false;
};

module.exports = {
  getPresets,
  savePreset,
  deletePreset,
  DEFAULT_PRESETS
};
