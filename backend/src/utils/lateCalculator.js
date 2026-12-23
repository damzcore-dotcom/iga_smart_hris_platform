/**
 * Late Calculator Utility
 * Automatically calculates lateness based on shift schedule
 *
 * PENTING (timezone): semua perhitungan jam/menit/hari diambil EKSPLISIT di Asia/Jakarta
 * lewat getJakartaTimeParts(), bukan Date.getHours() yang bergantung pada TZ proses.
 * Dengan begitu akurasi keterlambatan tidak bergantung pada setelan host/kontainer/skrip.
 * (WIB = UTC+7 tetap, tanpa DST.)
 */

const ATT_TZ = 'Asia/Jakarta';
const _jakartaFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: ATT_TZ, hour12: false,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short'
});
const _weekdayIdx = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/**
 * Ekstrak komponen waktu (tahun/bulan/hari/jam/menit/detik/hari-pekan) dari sebuah instan,
 * selalu dalam zona Asia/Jakarta — lepas dari timezone proses Node.
 */
function getJakartaTimeParts(date) {
  const d = (date instanceof Date) ? date : new Date(date);
  const map = {};
  for (const p of _jakartaFmt.formatToParts(d)) map[p.type] = p.value;
  let hour = parseInt(map.hour, 10);
  if (hour === 24) hour = 0; // sebagian engine memunculkan "24" untuk tengah malam
  return {
    year: parseInt(map.year, 10),
    month: parseInt(map.month, 10),
    day: parseInt(map.day, 10),
    hour,
    minute: parseInt(map.minute, 10),
    second: parseInt(map.second, 10),
    weekday: _weekdayIdx[map.weekday] ?? d.getUTCDay(),
  };
}

/**
 * Check if checkOut is before the shift end time (Early Departure)
 */
function isEarlyDeparture(checkOutTime, shiftEndTime, shiftStartTime = '08:00') {
  if (!checkOutTime || !shiftEndTime) return false;

  const [endHour, endMinute] = shiftEndTime.split(':').map(Number);
  const { hour: checkOutHour, minute: checkOutMinute } = getJakartaTimeParts(checkOutTime);
  
  let shiftEndMins = endHour * 60 + endMinute;
  let checkOutMins = checkOutHour * 60 + checkOutMinute;
  
  const [startHour, startMinute] = shiftStartTime.split(':').map(Number);
  const shiftStartMins = startHour * 60 + startMinute;
  
  const isNightShift = shiftEndMins < shiftStartMins;
  
  if (isNightShift) {
    // If checkOut happened after midnight but before shift ends
    if (checkOutMins < shiftStartMins - 6 * 60) {
      checkOutMins += 24 * 60;
    }
    shiftEndMins += 24 * 60;
  }
  
  // Return true if checkOut is strictly before shiftEnd
  return checkOutMins < shiftEndMins;
}

/**
 * Check if the shift is still active for a given date.
 * If the current time is before the shift's end time on that date, it's still active.
 */
function isShiftStillActive(date, shiftEndTime, shiftStartTime = '08:00') {
  if (!date || !shiftEndTime) return false;

  // Bandingkan tanggal dalam WIB (lepas dari TZ proses)
  const todayP = getJakartaTimeParts(new Date());
  const todayStr = `${todayP.year}-${String(todayP.month).padStart(2, '0')}-${String(todayP.day).padStart(2, '0')}`;

  let attDateStr;
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date.trim())) {
    attDateStr = date.trim().slice(0, 10);
  } else {
    const attP = getJakartaTimeParts(date);
    attDateStr = `${attP.year}-${String(attP.month).padStart(2, '0')}-${String(attP.day).padStart(2, '0')}`;
  }

  const [endHour, endMinute] = shiftEndTime.split(':').map(Number);
  const [startHour, startMinute] = shiftStartTime.split(':').map(Number);
  const shiftEndMins = endHour * 60 + endMinute;
  const shiftStartMins = startHour * 60 + startMinute;
  const nowMins = todayP.hour * 60 + todayP.minute;
  const isNightShift = shiftEndMins < shiftStartMins;

  if (isNightShift) {
    // Shift malam (mis. 22:00–06:00):
    // - Tanggal hari ini: selesai besok pagi → masih aktif sepanjang hari ini
    if (attDateStr === todayStr) return true;
    // - Tanggal kemarin: masih aktif selama jam sekarang < jam pulang pagi (mis. 00:00–05:59)
    const yDate = new Date(Date.UTC(todayP.year, todayP.month - 1, todayP.day - 1));
    const yesterdayStr = `${yDate.getUTCFullYear()}-${String(yDate.getUTCMonth() + 1).padStart(2, '0')}-${String(yDate.getUTCDate()).padStart(2, '0')}`;
    if (attDateStr === yesterdayStr) {
      return nowMins < shiftEndMins;
    }
    return false;
  }

  if (todayStr !== attDateStr) {
    return false;
  }

  return nowMins < shiftEndMins;
}

/**
 * Calculate late minutes
 * @param {Date} checkInTime - Actual check-in time
 * @param {string} shiftStartTime - Shift start time in "HH:mm" format
 * @param {number} gracePeriodMinutes - Grace period in minutes
 * @param {string} shiftEndTime - Shift end time in "HH:mm" format
 * @param {object} roundingConfig - Configuration for late rounding
 * @returns {{ lateMinutes: number, status: 'PRESENT' | 'LATE' }}
 */
function calculateLateness(
  checkInTime, 
  shiftStartTime, 
  gracePeriodMinutes = 15, 
  shiftEndTime = null,
  roundingConfig = { enabled: true, interval: 30 }
) {
  // Parse shift start time (e.g. "08:00")
  const [shiftHour, shiftMinute] = shiftStartTime.split(':').map(Number);

  // Extract checkIn hour and minute EXPLICITLY in Asia/Jakarta (lepas dari TZ proses)
  const { hour: checkInHour, minute: checkInMinute } = getJakartaTimeParts(checkInTime);

  // Convert both into absolute minutes from midnight for safe comparison
  let shiftMins = shiftHour * 60 + shiftMinute;
  let checkInMins = checkInHour * 60 + checkInMinute;

  // Handle Night Shift logic
  let isNightShift = false;
  if (shiftEndTime) {
    const [endHour, endMinute] = shiftEndTime.split(':').map(Number);
    const shiftEndMins = endHour * 60 + endMinute;
    isNightShift = shiftEndMins < shiftMins;
  } else {
    // Backward compatibility fallback
    isNightShift = shiftHour >= 18;
  }

  if (isNightShift) {
    if (checkInMins < shiftMins - 6 * 60) {
      checkInMins += 24 * 60; // Push checkIn into the "next day" continuum
    }
  } else if (shiftMins < 3 * 60 && checkInMins >= 20 * 60) {
    // Graveyard shift starting at/near 00:00 with early check-in before midnight (e.g. 23:50)
    checkInMins -= 24 * 60;
  }

  // Grace deadline in minutes
  const graceDeadlineMins = shiftMins + gracePeriodMinutes;

  if (checkInMins <= graceDeadlineMins) {
    return { lateMinutes: 0, status: 'PRESENT' };
  }
  
  const exactLateMinutes = checkInMins - shiftMins;
  
  // Respect rounding configuration
  let finalLateMinutes = exactLateMinutes;
  if (roundingConfig && roundingConfig.enabled !== false) {
    const interval = roundingConfig.interval || 30;
    finalLateMinutes = Math.ceil(exactLateMinutes / interval) * interval;
  }
  
  return { lateMinutes: finalLateMinutes, status: 'LATE' };
}

/**
 * Determine final attendance status based on check-in/out presence and penalty rules
 * @param {Date|null} checkIn 
 * @param {Date|null} checkOut 
 * @param {string} currentStatus - Current status (PRESENT or LATE) from check-in
 * @param {Date|string|null} date - The date of attendance
 * @param {object|null} penaltyRules - Configuration rules
 * @param {string} shiftEndTime - Shift end time (HH:mm)
 * @param {string} shiftStartTime - Shift start time (HH:mm)
 * @returns {string} - ABSENT, MANGKIR, PRESENT, LATE, HOLIDAY, or EARLY_DEPARTURE
 */
function resolveStatus(
  checkIn, 
  checkOut, 
  currentStatus = 'PRESENT', 
  date = null, 
  penaltyRules = null,
  shiftEndTime = '17:00',
  shiftStartTime = '08:00'
) {
  // If it's explicitly marked as HOLIDAY, CUTI, SAKIT, or IZIN (e.g. from Leave System or Mass Leave)
  if (['HOLIDAY', 'CUTI', 'SAKIT', 'IZIN', 'HALF_DAY'].includes(currentStatus)) return currentStatus;
  
  // Extract configurations with fallback to default rules
  const rule1Enabled = penaltyRules ? penaltyRules.rule1Enabled !== false : true;
  const rule1Status = penaltyRules ? penaltyRules.rule1Status || 'MANGKIR' : 'MANGKIR';
  
  const rule2Enabled = penaltyRules ? penaltyRules.rule2Enabled !== false : true;
  
  const rule3Enabled = penaltyRules ? penaltyRules.rule3Enabled !== false : true;
  const rule3Status = penaltyRules ? penaltyRules.rule3Status || 'MANGKIR' : 'MANGKIR';

  const isEarly = isEarlyDeparture(checkOut, shiftEndTime, shiftStartTime);
  
  if (!checkIn && !checkOut) return 'ABSENT';
  
  // Rule 1: Tidak melakukan finger masuk (ada finger pulang saja)
  if (!checkIn) {
    return rule1Enabled ? rule1Status : 'PRESENT';
  }
  
  // Rule 3: Ada finger masuk (baik PRESENT maupun LATE) tapi tidak ada finger pulang
  if (checkIn && !checkOut) {
    // Jika shift masih berjalan, jangan tandai Mangkir dulu
    if (isShiftStillActive(date, shiftEndTime, shiftStartTime)) {
      return currentStatus;
    }
    return rule3Enabled ? rule3Status : currentStatus;
  }

  // Ada check-in & check-out, dan pulang sebelum jam selesai shift
  if (checkIn && checkOut && isEarly) {
    return 'EARLY_DEPARTURE';
  }
  
  return currentStatus; // Either PRESENT or LATE
}

/**
 * Tentukan jam pulang efektif untuk sebuah tanggal, menerapkan aturan Sabtu shift.
 * SATU sumber kebenaran untuk logika Sabtu yang sebelumnya diduplikasi di banyak controller.
 *
 * Prioritas: saturdayType per-shift > fallback global (isSaturdayHalfDay) > FULL_DAY.
 * @param {object|null} effectiveShift - shift efektif (override > shift karyawan)
 * @param {Date} dateObj - tanggal absensi (UTC-midnight dari tanggal WIB)
 * @param {{ isSaturdayHalfDay?: boolean, satCheckoutTime?: string }} globals
 * @returns {string} shiftEnd "HH:mm" yang sudah disesuaikan
 */
function getShiftEndForDate(effectiveShift, dateObj, { isSaturdayHalfDay = false, satCheckoutTime = '13:00' } = {}) {
  let shiftEnd = effectiveShift?.endTime || '17:00';
  if (dateObj && dateObj.getUTCDay() === 6) {
    const satType = effectiveShift?.saturdayType || (isSaturdayHalfDay ? 'HALF_DAY' : 'FULL_DAY');
    if (satType === 'HALF_DAY') shiftEnd = effectiveShift?.saturdayEndTime || satCheckoutTime;
  }
  return shiftEnd;
}

/**
 * Apakah tanggal ini hari libur/istirahat bagi karyawan (bukan hari kerja).
 * Prioritas: override kalender (WORKDAY/HOLIDAY) > Sabtu shift OFF > di luar working days.
 * SATU sumber kebenaran — dipakai bersama oleh semua jalur absensi & tampilan.
 */
function isRestDay(dateObj, { workingDays = [1, 2, 3, 4, 5], calendarOverride = null, effectiveShift = null } = {}) {
  if (calendarOverride) {
    if (calendarOverride.type === 'WORKDAY') return false;
    if (calendarOverride.type === 'HOLIDAY') return true;
  }
  const day = dateObj.getUTCDay();
  if (day === 6 && effectiveShift) {
    return effectiveShift.saturdayType === 'OFF';
  }
  return !workingDays.includes(day);
}

/**
 * Evaluasi status & keterlambatan absensi secara SERAGAM untuk semua jalur tangkapan
 * (Face ponsel/web, Face CCTV, Fingerprint). Menuntaskan inkonsistensi antar-jalur.
 *
 * Kunci: pada HARI LIBUR (restDay) tidak ada penalti keterlambatan — kehadiran bersifat
 * sukarela/lembur hari libur, sehingga tidak boleh ditandai LATE.
 *
 * @returns {{ lateMinutes: number, status: string }}
 */
function evaluateAttendance({
  checkIn,
  checkOut = null,
  dateObj = null,
  shiftStart = '08:00',
  shiftEnd = '17:00',
  gracePeriod = 15,
  penaltyRules = null,
  roundingConfig = { enabled: true, interval: 30 },
  restDay = false,
}) {
  // Hari libur (Sabtu OFF / di luar hari kerja / override kalender): kehadiran bersifat
  // sukarela/lembur hari libur → TIDAK ada penalti keterlambatan, mangkir, maupun pulang cepat.
  // Record ABSENT pada hari libur akan direlabel HOLIDAY di lapisan tampilan.
  if (restDay) {
    return { lateMinutes: 0, status: checkIn ? 'PRESENT' : 'ABSENT' };
  }

  let lateMinutes = 0;
  let baseStatus;
  if (!checkIn) {
    baseStatus = 'MANGKIR';
  } else {
    const calc = calculateLateness(checkIn, shiftStart, gracePeriod, shiftEnd, roundingConfig);
    lateMinutes = calc.lateMinutes;
    baseStatus = calc.status;
    if (
      baseStatus === 'LATE' &&
      penaltyRules &&
      penaltyRules.rule2Enabled !== false &&
      penaltyRules.rule2AddPenalty === true &&
      Number(penaltyRules.rule2ExtraMinutes) > 0
    ) {
      lateMinutes += Number(penaltyRules.rule2ExtraMinutes);
    }
  }

  const status = resolveStatus(checkIn, checkOut, baseStatus, dateObj, penaltyRules, shiftEnd, shiftStart);
  return { lateMinutes, status };
}

function parsePenaltySettings(settingsList) {
  const settingsMap = {};
  if (Array.isArray(settingsList)) {
    settingsList.forEach(s => {
      settingsMap[s.key] = s.value;
    });
  }
  return {
    penaltyRules: {
      rule1Enabled: settingsMap.penaltyRule1Enabled !== 'false',
      rule1Status: settingsMap.penaltyRule1Status || 'MANGKIR',
      rule1Minutes: parseInt(settingsMap.penaltyRule1Minutes || '30', 10),
      rule2Enabled: settingsMap.penaltyRule2Enabled !== 'false',
      rule2AddPenalty: settingsMap.penaltyRule2AddPenalty === 'true',
      rule2ExtraMinutes: parseInt(settingsMap.penaltyRule2ExtraMinutes || '0', 10),
      rule3Enabled: settingsMap.penaltyRule3Enabled !== 'false',
      rule3Status: settingsMap.penaltyRule3Status || 'MANGKIR',
      rule3Minutes: parseInt(settingsMap.penaltyRule3Minutes || '30', 10),
    },
    roundingConfig: {
      enabled: settingsMap.lateRoundingEnabled !== 'false',
      interval: parseInt(settingsMap.lateRoundingInterval || '30', 10)
    }
  };
}

module.exports = { calculateLateness, resolveStatus, isEarlyDeparture, isShiftStillActive, parsePenaltySettings, getJakartaTimeParts, getShiftEndForDate, isRestDay, evaluateAttendance };

