/**
 * Shared attendance status utilities.
 * Single source of truth for status labels, codes, colors, and display logic.
 *
 * Implements Fase 0.2: Normalisasi Status Terpusat (statusCategory)
 * Compatible with both new statusCategory and legacy DB status enums.
 */

export const STATUS_CATEGORY = {
  HADIR: 'HADIR',
  TERLAMBAT: 'TERLAMBAT',
  TIDAK_LENGKAP: 'TIDAK_LENGKAP',
  ALPA: 'ALPA',
  SAKIT: 'SAKIT',
  IZIN: 'IZIN',
  CUTI: 'CUTI',
  DINAS: 'DINAS',
  LIBUR: 'LIBUR',
  BELUM_ABSEN: 'BELUM_ABSEN',
  BELUM_JOIN: 'BELUM_JOIN',
  SUDAH_KELUAR: 'SUDAH_KELUAR',
};

export const MATRIX_CODES = {
  [STATUS_CATEGORY.HADIR]: 'H',
  [STATUS_CATEGORY.TERLAMBAT]: 'T',
  [STATUS_CATEGORY.TIDAK_LENGKAP]: 'TM',
  [STATUS_CATEGORY.ALPA]: 'A',
  [STATUS_CATEGORY.SAKIT]: 'S',
  [STATUS_CATEGORY.IZIN]: 'I',
  [STATUS_CATEGORY.CUTI]: 'C',
  [STATUS_CATEGORY.DINAS]: 'D',
  [STATUS_CATEGORY.LIBUR]: 'L',
  [STATUS_CATEGORY.BELUM_ABSEN]: '?',
  [STATUS_CATEGORY.BELUM_JOIN]: '-',
  [STATUS_CATEGORY.SUDAH_KELUAR]: '-',
};

/** Exact Design Tokens from perbaikan_Plan.md section U.2 */
export const STATUS_DESIGN_TOKENS = {
  [STATUS_CATEGORY.HADIR]: { code: 'H', text: '#15803D', bg: '#DCFCE7' },
  [STATUS_CATEGORY.TERLAMBAT]: { code: 'T', text: '#B45309', bg: '#FEF3C7' },
  [STATUS_CATEGORY.TIDAK_LENGKAP]: { code: 'TM', text: '#C2410C', bg: '#FFEDD5' },
  [STATUS_CATEGORY.ALPA]: { code: 'A', text: '#B91C1C', bg: '#FEE2E2' },
  [STATUS_CATEGORY.SAKIT]: { code: 'S', text: '#0369A1', bg: '#E0F2FE' },
  [STATUS_CATEGORY.IZIN]: { code: 'I', text: '#1D4ED8', bg: '#DBEAFE' },
  [STATUS_CATEGORY.CUTI]: { code: 'C', text: '#6D28D9', bg: '#EDE9FE' },
  [STATUS_CATEGORY.DINAS]: { code: 'D', text: '#0F766E', bg: '#CCFBF1' },
  [STATUS_CATEGORY.LIBUR]: { code: 'L', text: '#4B5563', bg: '#F3F4F6' },
  [STATUS_CATEGORY.BELUM_ABSEN]: { code: '?', text: '#6B7280', bg: '#FFFFFF' },
  [STATUS_CATEGORY.BELUM_JOIN]: { code: '-', text: '#9CA3AF', bg: '#F9FAFB' },
  [STATUS_CATEGORY.SUDAH_KELUAR]: { code: '-', text: '#9CA3AF', bg: '#F9FAFB' },
};

/** Map statusCategory & legacy enums → Indonesian display label */
export const STATUS_LABELS = {
  // New standardized categories
  [STATUS_CATEGORY.HADIR]: 'Hadir',
  [STATUS_CATEGORY.TERLAMBAT]: 'Terlambat',
  [STATUS_CATEGORY.TIDAK_LENGKAP]: 'Tidak Lengkap',
  [STATUS_CATEGORY.ALPA]: 'Alpa',
  [STATUS_CATEGORY.SAKIT]: 'Sakit',
  [STATUS_CATEGORY.IZIN]: 'Izin',
  [STATUS_CATEGORY.CUTI]: 'Cuti',
  [STATUS_CATEGORY.DINAS]: 'Dinas',
  [STATUS_CATEGORY.LIBUR]: 'Libur',
  [STATUS_CATEGORY.BELUM_ABSEN]: 'Belum Absen',
  [STATUS_CATEGORY.BELUM_JOIN]: 'Belum Bergabung',
  [STATUS_CATEGORY.SUDAH_KELUAR]: 'Sudah Keluar',

  // Legacy enums mapping
  PRESENT: 'Hadir',
  LATE: 'Terlambat',
  ABSENT: 'Alpa',
  MANGKIR: 'Tidak Lengkap',
  HOLIDAY: 'Libur',
  EARLY_DEPARTURE: 'Pulang Cepat',
  TIDAK_HADIR: 'Alpa',
  HALF_DAY: 'Setengah Hari',
};

/** Map statusCategory & legacy enums → Tailwind color classes */
export const STATUS_COLORS = {
  [STATUS_CATEGORY.HADIR]: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  [STATUS_CATEGORY.TERLAMBAT]: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  [STATUS_CATEGORY.TIDAK_LENGKAP]: 'bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800',
  [STATUS_CATEGORY.ALPA]: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
  [STATUS_CATEGORY.SAKIT]: 'bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
  [STATUS_CATEGORY.IZIN]: 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800',
  [STATUS_CATEGORY.CUTI]: 'bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800',
  [STATUS_CATEGORY.DINAS]: 'bg-teal-100 text-teal-800 border-teal-300 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800',
  [STATUS_CATEGORY.LIBUR]: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  [STATUS_CATEGORY.BELUM_ABSEN]: 'bg-gray-50 text-gray-600 border border-dashed border-gray-300 dark:bg-gray-900 dark:text-gray-400 dark:border-gray-700 font-semibold',
  [STATUS_CATEGORY.BELUM_JOIN]: 'bg-gray-100 text-gray-400 border border-gray-200 dark:bg-gray-800/50 dark:text-gray-500',
  [STATUS_CATEGORY.SUDAH_KELUAR]: 'bg-gray-100 text-gray-400 border border-gray-200 dark:bg-gray-800/50 dark:text-gray-500',

  // Legacy fallbacks
  PRESENT: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  LATE: 'bg-amber-100 text-amber-800 border-amber-300',
  ABSENT: 'bg-rose-100 text-rose-800 border-rose-300',
  MANGKIR: 'bg-orange-100 text-orange-800 border-orange-300',
  HOLIDAY: 'bg-slate-100 text-slate-700 border-slate-300',
  EARLY_DEPARTURE: 'bg-blue-100 text-blue-800 border-blue-300',
  TIDAK_HADIR: 'bg-rose-100 text-rose-800 border-rose-300 font-semibold',
};

/**
 * Normalize any status value or record to standard statusCategory enum.
 * @param {string|object} input - Status string or attendance record object
 * @returns {string} One of STATUS_CATEGORY
 */
export function normalizeStatusCategory(input) {
  if (!input) return STATUS_CATEGORY.ALPA;

  let val = '';
  if (typeof input === 'object') {
    if (input.statusCategory) return input.statusCategory;
    val = input.status || '';
  } else {
    val = String(input);
  }

  const upper = val.trim().toUpperCase();

  // If already standard statusCategory
  if (STATUS_CATEGORY[upper]) return STATUS_CATEGORY[upper];

  // Map legacy strings
  if (upper === 'PRESENT' || upper === 'HADIR') return STATUS_CATEGORY.HADIR;
  if (upper === 'LATE' || upper === 'TERLAMBAT') return STATUS_CATEGORY.TERLAMBAT;
  if (upper === 'EARLY_DEPARTURE' || upper === 'PULANG CEPAT') return STATUS_CATEGORY.HADIR;
  if (upper === 'MANGKIR' || upper === 'MISSING' || upper === 'TIDAK_LENGKAP') return STATUS_CATEGORY.TIDAK_LENGKAP;
  if (upper === 'SAKIT') return STATUS_CATEGORY.SAKIT;
  if (upper === 'IZIN') return STATUS_CATEGORY.IZIN;
  if (upper === 'CUTI') return STATUS_CATEGORY.CUTI;
  if (upper === 'DINAS') return STATUS_CATEGORY.DINAS;
  if (upper === 'HOLIDAY' || upper === 'LIBUR') return STATUS_CATEGORY.LIBUR;
  if (upper === 'BELUM_ABSEN') return STATUS_CATEGORY.BELUM_ABSEN;
  if (upper === 'BELUM_JOIN') return STATUS_CATEGORY.BELUM_JOIN;
  if (upper === 'SUDAH_KELUAR' || upper === 'TERMINATED') return STATUS_CATEGORY.SUDAH_KELUAR;
  if (upper === 'ABSENT' || upper === 'ALPA' || upper === 'TIDAK_HADIR') return STATUS_CATEGORY.ALPA;

  return STATUS_CATEGORY.ALPA;
}

/** Legacy alias for normalizeStatusCategory */
export function normalizeStatus(status) {
  return normalizeStatusCategory(status);
}

/**
 * Check whether a checkIn / checkOut value represents a real scan time (not empty / placeholder).
 */
export function hasValidScanTime(val) {
  if (!val) return false;
  if (val instanceof Date) return !Number.isNaN(val.getTime());
  const s = String(val).trim();
  if (!s) return false;
  return s !== '-' && s !== '—' && s !== '--:--' && s !== '-- : --' && s !== '--:--:--';
}

/**
 * Distinguish missing check-in vs missing check-out for TIDAK_LENGKAP / MANGKIR records.
 * @param {object|null} row
 * @returns {'FORGOT_IN'|'FORGOT_OUT'|'INCOMPLETE'}
 */
export function getIncompleteSubtype(row) {
  if (!row || typeof row !== 'object') return 'INCOMPLETE';
  const hasIn = hasValidScanTime(row.checkIn);
  const hasOut = hasValidScanTime(row.checkOut);
  if (!hasIn && hasOut) return 'FORGOT_IN';
  if (hasIn && !hasOut) return 'FORGOT_OUT';
  return 'INCOMPLETE';
}

/**
 * Get Indonesian display label for a statusCategory or legacy status.
 * When passed an attendance record object with TIDAK_LENGKAP, distinguishes
 * "Lupa Finger Masuk" (only checkOut) vs "Lupa Finger Keluar" (only checkIn).
 * @param {string|object} input
 * @returns {string}
 */
export function getStatusLabel(input) {
  const cat = normalizeStatusCategory(input);
  if (cat === STATUS_CATEGORY.TIDAK_LENGKAP && input && typeof input === 'object') {
    const subtype = getIncompleteSubtype(input);
    if (subtype === 'FORGOT_IN') return 'Lupa Finger Masuk';
    if (subtype === 'FORGOT_OUT') return 'Lupa Finger Keluar';
  }
  return STATUS_LABELS[cat] || cat;
}

/**
 * Get Tailwind CSS badge styling classes for a statusCategory or legacy status.
 * @param {string|object} input
 * @returns {string}
 */
export function getStatusColor(input) {
  const cat = normalizeStatusCategory(input);
  return STATUS_COLORS[cat] || 'bg-slate-50 text-slate-500 border-slate-200';
}

/**
 * Get Matrix letter code (H, T, TM, A, S, I, C, D, L, ?, -)
 * @param {string|object} input
 * @returns {string}
 */
export function getMatrixCode(input) {
  const cat = normalizeStatusCategory(input);
  return MATRIX_CODES[cat] || '-';
}

/** Alias for getMatrixCode */
export const getStatusCode = getMatrixCode;

/**
 * Check if a status represents attendance at work (either on-time or late).
 * @param {string|object} input
 * @returns {boolean}
 */
export function isPresent(input) {
  const cat = normalizeStatusCategory(input);
  return cat === STATUS_CATEGORY.HADIR || cat === STATUS_CATEGORY.TERLAMBAT;
}

/**
 * Check if a status represents an absence (Alpa / no show).
 * @param {string|object} input
 * @returns {boolean}
 */
export function isAbsent(input) {
  const cat = normalizeStatusCategory(input);
  return cat === STATUS_CATEGORY.ALPA;
}

/**
 * Check if an employee is terminated (Bug K2 helper).
 * Checks status case-insensitively or presence of terminationDate.
 * @param {object} emp
 * @returns {boolean}
 */
export function isTerminated(emp) {
  if (!emp) return false;
  const s = String(emp.status || '').trim().toUpperCase();
  const es = String(emp.employmentStatus || '').trim().toUpperCase();
  return s === 'TERMINATED' || !!emp.terminationDate || es.includes('KELUAR') || es.includes('OUT');
}

/**
 * Calculate length of service (masa kerja) between joinDate and terminationDate.
 * @param {Date|string} joinDate
 * @param {Date|string} terminationDate
 * @returns {string} e.g. "2 Tahun 3 Bulan 5 Hari"
 */
export function calculateTenure(joinDate, terminationDate) {
  if (!joinDate || !terminationDate) return '-';
  const start = new Date(joinDate);
  const end = new Date(terminationDate);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return '-';

  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();

  if (days < 0) {
    months--;
    const prevMonthDays = new Date(end.getFullYear(), end.getMonth(), 0).getDate();
    days += prevMonthDays;
  }
  if (months < 0) {
    years--;
    months += 12;
  }

  const parts = [];
  if (years > 0) parts.push(`${years} Tahun`);
  if (months > 0) parts.push(`${months} Bulan`);
  if (days > 0 || parts.length === 0) parts.push(`${days} Hari`);
  return parts.join(' ');
}

/**
 * Categorize termination reason (Resign, PHK, Habis Kontrak, Lainnya).
 * @param {string} reason
 * @returns {string}
 */
export function categorizeTerminationReason(reason) {
  const r = String(reason || '').toLowerCase().trim();
  if (!r) return 'Lainnya';
  if (r.includes('resign') || r.includes('diri')) return 'Resign';
  if (r.includes('phk') || r.includes('putus')) return 'PHK';
  if (r.includes('pensiun') || r.includes('habis') || r.includes('kontrak')) return 'Habis Kontrak / Pensiun';
  return 'Lainnya';
}

/** Default mangkir penalty in minutes */
export const DEFAULT_MANGKIR_PENALTY_MINUTES = 30;
