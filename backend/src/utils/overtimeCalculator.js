/**
 * Overtime Calculator — SATU sumber kebenaran perhitungan lembur otomatis.
 *
 * Dipakai bersama oleh semua jalur yang memfinalisasi checkout (Face ponsel/web,
 * Face CCTV, Fingerprint sync) agar hasil lembur SERAGAM.
 *
 * Prinsip mode (sesuai Pengaturan Lembur di menu Setting):
 *  - overtimeMode = 'MANUAL' → lembur HANYA dari input SPL (bulk-overtime); jangan auto-hitung.
 *  - overtimeMode = 'AUTO'   → hitung otomatis sesuai aturan di bawah.
 */

/**
 * Bulatkan jam lembur ke kelipatan menit tertentu (DOWN/NEAREST/UP).
 * roundingMinutes <= 0 berarti tanpa pembulatan.
 */
function roundOvertime(hours, roundingMinutes, mode) {
  if (!roundingMinutes || roundingMinutes <= 0) {
    return parseFloat(hours.toFixed(2));
  }
  const totalMin = hours * 60;
  let rounded;
  if (mode === 'UP') rounded = Math.ceil(totalMin / roundingMinutes) * roundingMinutes;
  else if (mode === 'NEAREST') rounded = Math.round(totalMin / roundingMinutes) * roundingMinutes;
  else rounded = Math.floor(totalMin / roundingMinutes) * roundingMinutes; // DOWN (default)
  return parseFloat((rounded / 60).toFixed(2));
}

/**
 * Durasi istirahat (menit) dari shift, mis. 12:00–13:00 => 60 (mendukung istirahat lintas tengah malam).
 */
function breakDurationMinutes(shift) {
  if (!shift || !shift.breakStart || !shift.breakEnd) return 0;
  const [bsH, bsM] = shift.breakStart.split(':').map(Number);
  const [beH, beM] = shift.breakEnd.split(':').map(Number);
  let diff = (beH * 60 + beM) - (bsH * 60 + bsM);
  if (diff < 0) diff += 24 * 60;
  return diff > 0 && diff <= 240 ? diff : 0;
}

/**
 * Hitung overlap menit istirahat shift dengan rentang kerja aktual [inMs, outMs].
 */
function breakOverlapMinutes(shift, dateObj, inMs, outMs, shiftStart = '08:00', timezoneOffset = 420) {
  if (!shift || !shift.breakStart || !shift.breakEnd) return 0;
  const [sH, sM] = shiftStart.split(':').map(Number);
  const [bsH, bsM] = shift.breakStart.split(':').map(Number);
  const [beH, beM] = shift.breakEnd.split(':').map(Number);
  const startMins = sH * 60 + sM;
  let bStartMins = bsH * 60 + bsM;
  let bEndMins = beH * 60 + beM;
  if (bEndMins < bStartMins) bEndMins += 24 * 60;
  if (bStartMins < startMins - 6 * 60) {
    bStartMins += 24 * 60;
    bEndMins += 24 * 60;
  }
  const baseMs = new Date(dateObj).getTime();
  const breakStartMs = baseMs + (bStartMins - timezoneOffset) * 60000;
  const breakEndMs = baseMs + (bEndMins - timezoneOffset) * 60000;
  const overlapStart = Math.max(inMs, breakStartMs);
  const overlapEnd = Math.min(outMs, breakEndMs);
  return overlapEnd > overlapStart ? (overlapEnd - overlapStart) / 60000 : 0;
}

/**
 * Baca seluruh Pengaturan Lembur dari daftar settings menjadi satu objek.
 */
function parseOvertimeSettings(settingsList) {
  const get = (k) => settingsList.find(s => s.key === k)?.value;
  // Prioritaskan setting eksplisit overtimeMode; fallback ke flag lama autoCalculateOvertime hanya bila overtimeMode kosong.
  const explicitMode = get('overtimeMode');
  const legacyAutoOt = get('autoCalculateOvertime');
  const overtimeMode = explicitMode
    ? String(explicitMode).toUpperCase()
    : (legacyAutoOt === 'false' ? 'MANUAL' : 'AUTO');
  return {
    overtimeMode,
    otMinMinutes: parseInt(get('overtimeMinMinutes') || '30', 10),
    otRoundingMin: parseInt(get('overtimeRoundingMinutes') || '30', 10),
    otRoundingMode: get('overtimeRoundingMode') || 'DOWN',
    otDeductBreak: get('overtimeDeductBreak') === 'true',
    otMaxPerDay: parseFloat(get('overtimeMaxPerDay') || '4'),
    holidayOtEnabled: get('holidayOvertimeEnabled') !== 'false',
    holidayOtCalcMode: get('holidayOvertimeCalcMode') || 'FULL_WORKED',
    holidayOtStartTime: get('holidayOvertimeStartTime') || '08:00',
    holidayOtMaxHours: parseFloat(get('holidayOvertimeMaxHours') || '12'),
    otMaxPerMonth: parseFloat(get('overtimeMaxPerMonth') || '0'),
  };
}

/**
 * Hitung jam lembur (murni, tanpa akses DB) untuk satu record yang punya checkIn & checkOut.
 * Batas per-bulan diterapkan memakai `monthSoFar` (total lembur bulan berjalan DI LUAR record ini)
 * yang di-query oleh pemanggil.
 *
 * @returns {number} jam lembur (0 bila tak memenuhi syarat / mode manual ditangani pemanggil)
 */
function computeOvertimeHours({
  checkIn,
  checkOut,
  dateObj,
  shiftStart = '08:00',
  shiftEnd = '17:00',
  restDay = false,
  effectiveShift = null,
  otSettings,
  timezoneOffset = 420,
  monthSoFar = 0,
}) {
  if (!checkIn || !checkOut || !otSettings) return 0;
  const s = otSettings;

  // Jam pulang shift yang diharapkan (mendukung shift malam lintas tengah malam).
  const [startHour, startMinute] = shiftStart.split(':').map(Number);
  const [endHour, endMinute] = shiftEnd.split(':').map(Number);
  const startMins = startHour * 60 + startMinute;
  const endMins = endHour * 60 + endMinute;
  let targetEndMinutes = endMins;
  if (endMins < startMins) targetEndMinutes += 24 * 60; // shift malam
  const expectedEnd = new Date(new Date(dateObj).getTime() + (targetEndMinutes - timezoneOffset) * 60000);

  const inMs = new Date(checkIn).getTime();
  const outMs = new Date(checkOut).getTime();
  if (outMs <= inMs) return 0;

  let overtimeHours = 0;

  if (restDay) {
    // Lembur hari libur
    if (s.holidayOtEnabled) {
      let effectiveInMs = inMs;
      if (s.holidayOtCalcMode === 'AFTER_TIME') {
        const [hH, hM] = s.holidayOtStartTime.split(':').map(Number);
        const holidayStart = new Date(new Date(dateObj).getTime() + (hH * 60 + hM - timezoneOffset) * 60000);
        // Jangan pernah membayar lembur sebelum karyawan benar-benar masuk
        effectiveInMs = Math.max(inMs, holidayStart.getTime());
      }
      let mins = (outMs - effectiveInMs) / 60000;
      if (s.otDeductBreak) {
        mins -= breakOverlapMinutes(effectiveShift, dateObj, effectiveInMs, outMs, shiftStart, timezoneOffset);
      }
      if (mins >= (s.otMinMinutes || 0)) {
        const h = roundOvertime(Math.max(0, mins / 60), s.otRoundingMin, s.otRoundingMode);
        overtimeHours = Math.min(h, s.holidayOtMaxHours);
      }
    }
  } else if (outMs > expectedEnd.getTime()) {
    // Hari kerja normal — kelebihan jam setelah jam pulang efektif
    const mins = (outMs - expectedEnd.getTime()) / 60000;
    if (mins >= s.otMinMinutes) {
      const h = roundOvertime(mins / 60, s.otRoundingMin, s.otRoundingMode);
      overtimeHours = Math.min(h, s.otMaxPerDay);
    }
  }

  // Batas lembur per bulan
  if (s.otMaxPerMonth > 0 && overtimeHours > 0) {
    const remainingQuota = Math.max(0, s.otMaxPerMonth - monthSoFar);
    overtimeHours = Math.min(overtimeHours, remainingQuota);
  }

  return overtimeHours;
}

module.exports = { roundOvertime, breakDurationMinutes, breakOverlapMinutes, parseOvertimeSettings, computeOvertimeHours };
