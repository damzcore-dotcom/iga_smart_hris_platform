/**
 * Centralized Attendance Status Normalization (statusCategory)
 * Single source of truth for attendance classification across backend, frontend, export, and matrix.
 */

const { toJakartaDateString, getJakartaTodayString, getJakartaParts } = require('./timezoneHelper');

const STATUS_CATEGORY = {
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

const MATRIX_CODES = {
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

const STATUS_LABELS = {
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
};

/**
 * Check if a shift is still active in Jakarta time for a given date.
 * @param {string} dateStr 'YYYY-MM-DD'
 * @param {string} shiftEndTime 'HH:mm' (e.g. '17:00')
 * @param {string} [shiftStartTime='08:00']
 * @returns {boolean}
 */
function isShiftActiveInJakarta(dateStr, shiftEndTime, shiftStartTime = '08:00') {
  if (!dateStr || !shiftEndTime) return false;
  const todayStr = getJakartaTodayString();
  const nowParts = getJakartaParts(new Date());
  const nowMins = nowParts.hour * 60 + nowParts.minute;

  const [endH, endM] = shiftEndTime.split(':').map(Number);
  const [startH, startM] = shiftStartTime.split(':').map(Number);

  const shiftEndMins = endH * 60 + endM;
  const shiftStartMins = startH * 60 + startM;
  const isNightShift = shiftEndMins < shiftStartMins;

  if (isNightShift) {
    // Shift malam (mis. 22:00–06:00):
    // - Tanggal hari ini baru berakhir besok pagi → masih aktif
    if (dateStr === todayStr) return true;
    // - Tanggal kemarin masih aktif sampai jam pulang pagi hari ini
    const yDate = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day - 1));
    const yesterdayStr = `${yDate.getUTCFullYear()}-${String(yDate.getUTCMonth() + 1).padStart(2, '0')}-${String(yDate.getUTCDate()).padStart(2, '0')}`;
    if (dateStr === yesterdayStr) {
      return nowMins < shiftEndMins;
    }
    return false;
  }

  if (dateStr !== todayStr) return false;
  return nowMins < shiftEndMins;
}

/**
 * Determine the unified statusCategory following the strict priority rules in perbaikan_Plan.md:
 * Priority:
 * 1. Sebelum joinDate -> BELUM_JOIN
 * 2. Setelah terminationDate -> SUDAH_KELUAR
 * 3. Cuti/izin/sakit/dinas disetujui -> kategori terkait
 * 4. Hari libur nasional atau hari non-kerja menurut jadwal karyawan -> LIBUR
 * 5. Ada scan -> HADIR / TERLAMBAT / TIDAK_LENGKAP
 * 6. Tidak ada scan dan shift belum selesai (hari ini) -> BELUM_ABSEN
 * 7. Selain itu -> ALPA
 *
 * @param {object} params
 * @returns {string} One of STATUS_CATEGORY values
 */
function determineStatusCategory({
  dateStr,
  joinDate = null,
  terminationDate = null,
  isTerminated = false,
  approvedLeaveType = null,
  isHoliday = false,
  checkIn = null,
  checkOut = null,
  lateMinutes = 0,
  rawStatus = null,
  shiftStartTime = '08:00',
  shiftEndTime = '17:00',
  todayStrOverride = null
}) {
  const dStr = toJakartaDateString(dateStr);
  const todayStr = todayStrOverride || getJakartaTodayString();

  // 1. Sebelum joinDate -> BELUM_JOIN
  if (joinDate) {
    const jStr = toJakartaDateString(joinDate);
    if (jStr && dStr < jStr) {
      return STATUS_CATEGORY.BELUM_JOIN;
    }
  }

  // 2. Setelah terminationDate -> SUDAH_KELUAR
  if (terminationDate) {
    const tStr = toJakartaDateString(terminationDate);
    if (tStr && dStr > tStr) {
      return STATUS_CATEGORY.SUDAH_KELUAR;
    }
  } else if (isTerminated && dStr >= todayStr) {
    // Terminated tanpa tanggal keluar eksplisit → hari ini & mendatang pasti SUDAH_KELUAR
    return STATUS_CATEGORY.SUDAH_KELUAR;
  }

  // 3. Cuti/izin/sakit/dinas/libur (baik dari LeaveRequest yang disetujui MAUPUN status manual HRD di tabel Attendance)
  if (approvedLeaveType) {
    const normLeave = String(approvedLeaveType).trim().toUpperCase();
    if (normLeave === 'SAKIT') return STATUS_CATEGORY.SAKIT;
    if (normLeave === 'IZIN') return STATUS_CATEGORY.IZIN;
    if (normLeave === 'DINAS') return STATUS_CATEGORY.DINAS;
    return STATUS_CATEGORY.CUTI;
  }

  // Hormati status eksplisit dari tabel Attendance hasil input/koreksi HRD (SAKIT, IZIN, CUTI, DINAS, HOLIDAY)
  // agar tidak tertimpa menjadi ALPA, BELUM_ABSEN, atau TIDAK_LENGKAP.
  if (rawStatus) {
    const normRaw = String(rawStatus).trim().toUpperCase();
    if (normRaw === 'SAKIT' || normRaw === 'MEDICAL') return STATUS_CATEGORY.SAKIT;
    if (normRaw === 'IZIN' || normRaw === 'PERMIT') return STATUS_CATEGORY.IZIN;
    if (normRaw === 'CUTI' || normRaw === 'LEAVE') return STATUS_CATEGORY.CUTI;
    if (normRaw === 'DINAS') return STATUS_CATEGORY.DINAS;
    if (normRaw === 'HOLIDAY' || normRaw === 'LIBUR') return STATUS_CATEGORY.LIBUR;
  }

  const hasCheckIn = checkIn != null && checkIn !== '' && checkIn !== '--:--' && checkIn !== '-- : --' && checkIn !== '-';
  const hasCheckOut = checkOut != null && checkOut !== '' && checkOut !== '--:--' && checkOut !== '-- : --' && checkOut !== '-';

  // 4. Hari libur nasional atau hari non-kerja menurut jadwal karyawan -> LIBUR (jika tidak ada scan)
  if (isHoliday && !hasCheckIn && !hasCheckOut) {
    return STATUS_CATEGORY.LIBUR;
  }

  // 5. Ada scan -> HADIR / TERLAMBAT / TIDAK_LENGKAP
  if (hasCheckIn || hasCheckOut) {
    const isLate = (lateMinutes > 0) || rawStatus === 'LATE' || rawStatus === 'Terlambat';

    if (hasCheckIn && hasCheckOut) {
      return isLate ? STATUS_CATEGORY.TERLAMBAT : STATUS_CATEGORY.HADIR;
    }

    // Only one scan exists
    if (hasCheckIn && !hasCheckOut) {
      // Shift hari ini (atau shift malam kemarin yang belum selesai pagi ini) -> hitung Hadir/Terlambat
      const shiftActive = isShiftActiveInJakarta(dStr, shiftEndTime, shiftStartTime);
      if (shiftActive) {
        return isLate ? STATUS_CATEGORY.TERLAMBAT : STATUS_CATEGORY.HADIR;
      }
      // Shift sudah selesai tapi tidak ada scan pulang -> TIDAK_LENGKAP
      return STATUS_CATEGORY.TIDAK_LENGKAP;
    }

    // Sudah lewat harinya atau scan pulang saja tanpa masuk -> TIDAK_LENGKAP
    return STATUS_CATEGORY.TIDAK_LENGKAP;
  }

  // Karyawan sudah keluar tanpa terminationDate eksplisit dan tidak punya scan → SUDAH_KELUAR (jangan jadi ALPA palsu)
  if (isTerminated && !terminationDate) {
    return STATUS_CATEGORY.SUDAH_KELUAR;
  }

  // 6. Tidak ada scan dan shift belum selesai -> BELUM_ABSEN
  if (dStr === todayStr) {
    const shiftActive = isShiftActiveInJakarta(dStr, shiftEndTime, shiftStartTime);
    if (shiftActive) {
      return STATUS_CATEGORY.BELUM_ABSEN;
    }
    // Hari ini tetapi shift sudah selesai dan tidak ada scan -> ALPA
    return STATUS_CATEGORY.ALPA;
  }

  // Future dates without leave or holiday
  if (dStr > todayStr) {
    return STATUS_CATEGORY.BELUM_ABSEN;
  }

  // 7. Selain itu -> ALPA
  return STATUS_CATEGORY.ALPA;
}

/**
 * Standar Tunggal Tingkat Kehadiran (%) — Opsi A:
 * Persentase Kehadiran = (HADIR + TERLAMBAT + DINAS) / Total Hari Kerja Efektif * 100
 * Total Hari Kerja Efektif = HADIR + TERLAMBAT + DINAS + TIDAK_LENGKAP + ALPA + SAKIT + IZIN + CUTI
 * (TIDAK menghitung: LIBUR, BELUM_JOIN, SUDAH_KELUAR, BELUM_ABSEN).
 *
 * @param {Array<{ statusCategory: string }>|object} records
 * @returns {{ hadir: number, terlambat: number, dinas: number, tidakLengkap: number, effectiveDays: number, percentage: number }}
 */
function calculateAttendanceRate(records) {
  if (!records) {
    return { hadir: 0, terlambat: 0, dinas: 0, tidakLengkap: 0, effectiveDays: 0, percentage: 0 };
  }

  if (Array.isArray(records)) {
    if (records.length === 0) {
      return { hadir: 0, terlambat: 0, dinas: 0, tidakLengkap: 0, effectiveDays: 0, percentage: 0 };
    }

    let hadir = 0;
    let terlambat = 0;
    let dinas = 0;
    let tidakLengkap = 0;
    let effectiveDays = 0;

    for (const r of records) {
      const cat = r.statusCategory || r.status;
      if (cat === STATUS_CATEGORY.HADIR) {
        hadir++;
        effectiveDays++;
      } else if (cat === STATUS_CATEGORY.TERLAMBAT) {
        terlambat++;
        effectiveDays++;
      } else if (cat === STATUS_CATEGORY.DINAS) {
        dinas++;
        effectiveDays++;
      } else if (cat === STATUS_CATEGORY.TIDAK_LENGKAP) {
        tidakLengkap++;
        effectiveDays++;
      } else if (
        cat === STATUS_CATEGORY.ALPA ||
        cat === STATUS_CATEGORY.SAKIT ||
        cat === STATUS_CATEGORY.IZIN ||
        cat === STATUS_CATEGORY.CUTI
      ) {
        effectiveDays++;
      }
      // LIBUR, BELUM_JOIN, SUDAH_KELUAR, BELUM_ABSEN dikeluarkan dari pembagi
    }

    const attended = hadir + terlambat + dinas;
    const percentage = effectiveDays > 0 ? Math.round((attended / effectiveDays) * 100) : 0;
    return { hadir, terlambat, dinas, tidakLengkap, effectiveDays, percentage };
  }

  // Object with counts
  const hadir = Number(records.hadirCount ?? records.hadir ?? 0);
  const terlambat = Number(records.telatCount ?? records.terlambat ?? records.telat ?? 0);
  const dinas = Number(records.dinasCount ?? records.dinas ?? 0);
  const tidakLengkap = Number(records.tidakLengkapCount ?? records.tidakLengkap ?? records.mangkir ?? 0);
  const alpa = Number(records.alpaCount ?? records.alpa ?? 0);
  const sakit = Number(records.sakitCount ?? records.sakit ?? 0);
  const hasSeparateCutiIzin = records.cutiCount !== undefined || records.cuti !== undefined || records.izinCount !== undefined || records.izin !== undefined;
  const cuti = hasSeparateCutiIzin ? Number(records.cutiCount ?? records.cuti ?? 0) : Number(records.cutiIzin ?? 0);
  const izin = hasSeparateCutiIzin ? Number(records.izinCount ?? records.izin ?? 0) : 0;

  const effectiveDays = hadir + terlambat + dinas + tidakLengkap + alpa + sakit + izin + cuti;
  const attended = hadir + terlambat + dinas;
  const percentage = effectiveDays > 0 ? Math.round((attended / effectiveDays) * 100) : 0;
  return { hadir, terlambat, dinas, tidakLengkap, effectiveDays, percentage };
}

module.exports = {
  STATUS_CATEGORY,
  MATRIX_CODES,
  STATUS_LABELS,
  determineStatusCategory,
  calculateAttendanceRate,
  isShiftActiveInJakarta,
};
