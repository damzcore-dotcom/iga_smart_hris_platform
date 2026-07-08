/**
 * Logika sinkronisasi absensi mesin (ZKTeco) yang DIPAKAI BERSAMA oleh:
 *  - Tarik Absensi manual (deviceController.syncAttendance & commitAttendance)
 *  - Auto-sync terjadwal (cronJobs)
 *  - Hapus Log Mesin (sync-dulu sebelum clear)
 *
 * Tujuan: satu sumber kebenaran agar perilaku konsisten —
 *  - Pemasangan masuk/pulang + status sama persis di semua jalur.
 *  - MERGE anti-tindih: jam masuk paling awal & pulang paling akhir.
 *  - PROTEKSI koreksi HRD / cuti-izin-sakit (tidak ditimpa sync mesin).
 *  - Label seragam: mode 'Fingerprint', source 'fingerprint'.
 */
const prisma = require('../prismaClient');
const { parsePenaltySettings, getShiftEndForDate, isRestDay, evaluateAttendance } = require('./lateCalculator');
const { parseOvertimeSettings, computeOvertimeHours } = require('./overtimeCalculator');

const MACHINE_MODE = 'Fingerprint';
const MACHINE_SOURCE = 'fingerprint';
// Asia/Jakarta = UTC+7 tetap (tanpa DST). node-zklib mengembalikan recordTime sebagai
// Date wall-clock di TZ proses; kita ubah ke instan UTC sejati secara EKSPLISIT agar
// penyimpanan & perhitungan tidak bergantung pada TZ proses (selaras importer Excel).
const WIB_OFFSET_H = 7;
const BHL_TOKENS = ['HARIAN', 'Harian', 'BHL', 'DAILY', 'harian', 'bhl', 'daily'];
const LEAVE_STATUSES = ['CUTI', 'IZIN', 'SAKIT', 'HOLIDAY', 'HALF_DAY'];

// Klausa where untuk mengecualikan karyawan harian/BHL dari sinkronisasi absen.
function nonBhlWhere() {
  return {
    AND: [
      { OR: [{ employmentStatus: null }, { employmentStatus: { notIn: BHL_TOKENS } }] },
      { OR: [{ salaryCategory: null }, { salaryCategory: { notIn: BHL_TOKENS } }] },
    ],
  };
}

function loadSyncSettings(settingsList) {
  const { penaltyRules, roundingConfig } = parsePenaltySettings(settingsList);
  return {
    penaltyRules,
    roundingConfig,
    isSaturdayHalfDay: settingsList.find(s => s.key === 'saturdayHalfDay')?.value === 'true',
    satCheckoutTime: settingsList.find(s => s.key === 'saturdayCheckoutTime')?.value || '13:00',
    globalGracePeriod: parseInt(settingsList.find(s => s.key === 'gracePeriod')?.value || '15', 10),
    workingDays: (() => {
      try { return JSON.parse(settingsList.find(s => s.key === 'workingDays')?.value || '[1,2,3,4,5]'); }
      catch { return [1, 2, 3, 4, 5]; }
    })(),
    otSettings: parseOvertimeSettings(settingsList),
    timezoneOffset: parseInt(settingsList.find(s => s.key === 'timezoneOffset')?.value || '420', 10),
  };
}

// Saat satu PIN/kode dipakai >1 karyawan (duplikat), pilih secara DETERMINISTIK:
// ACTIVE mengalahkan non-ACTIVE; bila status sama, id terkecil (record asli, bukan duplikat batch baru).
// Ini menggantikan perilaku "last-wins" lama yang acak & bisa salah-atribusi absensi ke record TERMINATED.
function _preferEmployee(current, candidate) {
  if (!current) return candidate;
  if (!candidate) return current;
  const curActive = current.status === 'ACTIVE';
  const canActive = candidate.status === 'ACTIVE';
  if (curActive !== canActive) return curActive ? current : candidate;
  return current.id <= candidate.id ? current : candidate;
}

// Indeks karyawan untuk pencocokan PIN mesin: fingerPrintId (utama) → employeeCode/idNumber (fallback).
// Mengembalikan juga daftar PIN ambigu (dipakai >1 karyawan) agar bisa diperingatkan saat sync.
function buildEmployeeIndex(employees) {
  const empByFingerPrint = {};
  const empByCode = {};
  const empById = {};
  const fpCandidates = {}; // fingerPrintId -> [karyawan]
  for (const e of employees) {
    empById[e.id] = e;
    if (e.fingerPrintId) {
      const k = String(e.fingerPrintId).trim();
      (fpCandidates[k] = fpCandidates[k] || []).push(e);
      empByFingerPrint[k] = _preferEmployee(empByFingerPrint[k], e);
    }
    if (e.employeeCode) {
      const k = String(e.employeeCode).trim();
      empByCode[k] = _preferEmployee(empByCode[k], e);
    }
    if (e.idNumber) {
      const k = String(e.idNumber).trim();
      empByCode[k] = _preferEmployee(empByCode[k], e);
    }
  }
  // PIN yang dipakai >1 karyawan → duplikasi data; dilaporkan lewat diagnostics.
  const duplicateFingerPrints = Object.entries(fpCandidates)
    .filter(([, arr]) => arr.length > 1)
    .map(([fingerPrintId, arr]) => ({
      fingerPrintId,
      chosenId: empByFingerPrint[fingerPrintId]?.id ?? null,
      employees: arr.map(e => ({ id: e.id, name: e.name, status: e.status, employeeCode: e.employeeCode })),
    }));
  return { empByFingerPrint, empByCode, empById, duplicateFingerPrints };
}

// Peta override shift roster: `${employeeId}_YYYY-MM-DD` -> shift
function buildOverrideMap(overrides) {
  const map = new Map();
  for (const ov of overrides || []) {
    let d = new Date(ov.startDate);
    const endD = new Date(ov.endDate);
    while (d <= endD) {
      const dStr = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      map.set(`${ov.employeeId}_${dStr}`, ov.shift);
      d.setUTCDate(d.getUTCDate() + 1);
    }
  }
  return map;
}

/**
 * Bangun record absensi dari log mentah mesin.
 * @returns {{ records: Array, diagnostics: object }}
 */
function buildAttendanceRecords({ logs, index, overrideMap, settings, filterStart = null, filterEnd = null }) {
  const { empByFingerPrint, empByCode } = index;
  const { penaltyRules, roundingConfig, isSaturdayHalfDay, satCheckoutTime, globalGracePeriod, workingDays, otSettings, timezoneOffset } = settings;

  const grouped = {};
  let totalLogs = 0;
  let logsInRange = 0;
  let logsMatched = 0;
  const unmatchedPins = new Map();

  for (const log of (logs?.data || [])) {
    totalLogs++;
    const recordTime = new Date(log.recordTime);
    if (isNaN(recordTime.getTime())) continue;
    if (filterStart && recordTime < filterStart) continue;
    if (filterEnd && recordTime > filterEnd) continue;
    logsInRange++;

    const pinStr = String(log.deviceUserId).trim();
    // Komponen WALL-CLOCK WIB dari mesin (round-trip getFullYear/getHours → lepas dari TZ proses).
    const wy = recordTime.getFullYear();
    const wmo = recordTime.getMonth();
    const wd = recordTime.getDate();
    const wh = recordTime.getHours();
    const wmi = recordTime.getMinutes();
    const ws = recordTime.getSeconds();
    const dateKey = `${wy}-${String(wmo + 1).padStart(2, '0')}-${String(wd).padStart(2, '0')}`;
    // Instan UTC sejati dari wall-clock WIB (env-independent) untuk disimpan & dihitung.
    const instant = new Date(Date.UTC(wy, wmo, wd, wh - WIB_OFFSET_H, wmi, ws));

    const emp = empByFingerPrint[pinStr] || empByCode[pinStr];
    if (!emp) {
      if (!unmatchedPins.has(pinStr)) unmatchedPins.set(pinStr, log.userName || log.name || `User PIN ${pinStr}`);
      continue;
    }
    logsMatched++;

    const key = `${emp.id}|${dateKey}`;
    if (!grouped[key]) {
      const [gy, gm, gd] = dateKey.split('-').map(Number);
      grouped[key] = { employeeId: emp.id, employee: emp, date: new Date(Date.UTC(gy, gm - 1, gd, 0, 0, 0, 0)), scans: [] };
    }
    const verifyMode = log.verifyMode !== undefined ? log.verifyMode : 1;
    // wallMin = menit-dalam-hari (WIB) untuk klasifikasi masuk/pulang, lepas dari TZ.
    grouped[key].scans.push({ time: instant, wallMin: wh * 60 + wmi, verifyMode });
  }

  const records = [];
  for (const entry of Object.values(grouped)) {
    const emp = entry.employee;
    const dStr = `${entry.date.getUTCFullYear()}-${String(entry.date.getUTCMonth() + 1).padStart(2, '0')}-${String(entry.date.getUTCDate()).padStart(2, '0')}`;
    const overrideShift = overrideMap ? overrideMap.get(`${emp.id}_${dStr}`) : null;
    const effectiveShift = overrideShift || emp.shift || null;

    const shiftStart = effectiveShift?.startTime || '08:00';
    // Jam pulang efektif (menerapkan aturan Sabtu shift) — sumber tunggal di lateCalculator.
    const shiftEnd = getShiftEndForDate(effectiveShift, entry.date, { isSaturdayHalfDay, satCheckoutTime });
    const gracePeriod = effectiveShift ? effectiveShift.gracePeriod : globalGracePeriod;
    // Hari libur (Sabtu OFF / di luar hari kerja) → tanpa penalti keterlambatan.
    const restDay = isRestDay(entry.date, { workingDays, effectiveShift });

    entry.scans.sort((a, b) => a.time - b.time);
    const earliestScan = entry.scans[0];
    const latestScan = entry.scans[entry.scans.length - 1];
    const earliest = earliestScan.time;
    const latest = latestScan.time;

    let checkIn = null;
    let checkOut = null;
    const timeDiffMinutes = (latest - earliest) / (1000 * 60);
    const isSingleScan = entry.scans.length === 1 || timeDiffMinutes < 60;

    if (isSingleScan) {
      const [sH, sM] = shiftStart.split(':').map(Number);
      const [eH, eM] = shiftEnd.split(':').map(Number);
      const startMin = sH * 60 + sM;
      let endMin = eH * 60 + eM;
      if (endMin < startMin) endMin += 24 * 60; // shift malam lintas tengah malam
      const midpoint = Math.floor((startMin + endMin) / 2);
      let scanMin = earliestScan.wallMin; // menit WIB, lepas dari TZ proses
      if (endMin > 1440 && scanMin < startMin - 6 * 60) scanMin += 24 * 60;
      if (scanMin <= midpoint) checkIn = earliest; else checkOut = earliest;
    } else {
      checkIn = earliest;
      checkOut = latest;
    }

    const { lateMinutes, status } = evaluateAttendance({
      checkIn, checkOut, dateObj: entry.date,
      shiftStart, shiftEnd, gracePeriod, penaltyRules, roundingConfig, restDay,
    });
    const calc = { lateMinutes, status };

    // Lembur otomatis HANYA bila mode = AUTO. Mode MANUAL → lembur lewat SPL (jangan hitung/timpa).
    // Batas per-bulan tidak diterapkan pada sync massal (biarkan default 0); jalur live tetap menegakkannya.
    let overtimeHours;
    if (otSettings && otSettings.overtimeMode !== 'MANUAL' && checkIn && checkOut) {
      overtimeHours = computeOvertimeHours({
        checkIn, checkOut, dateObj: entry.date, shiftStart, shiftEnd, restDay,
        effectiveShift, otSettings, timezoneOffset, monthSoFar: 0,
      });
    }

    let finalMode = MACHINE_MODE;
    const vm = earliestScan.verifyMode;
    if (vm === 0 || vm === 3 || vm === 4) finalMode = 'Pinned';
    else if (vm === 2) finalMode = 'Carded';
    else if (vm === 15) finalMode = 'Face Machine';

    records.push({
      employeeId: entry.employeeId,
      date: entry.date,
      checkIn,
      checkOut,
      status,
      lateMinutes: calc.lateMinutes,
      mode: finalMode,
      shiftStart,
      shiftEnd,
      gracePeriod,
      restDay,
      overtimeHours, // undefined bila mode MANUAL → tidak menimpa OT yang ada
    });
  }

  const duplicateFingerPrints = index.duplicateFingerPrints || [];
  if (duplicateFingerPrints.length > 0) {
    console.warn(`[DeviceSync] PERINGATAN: ${duplicateFingerPrints.length} PIN dipakai >1 karyawan (duplikat). ` +
      `Absensi diarahkan ke record ACTIVE/id-terkecil. Perlu pembersihan data. Contoh: ` +
      duplicateFingerPrints.slice(0, 5).map(d => `PIN ${d.fingerPrintId}→id ${d.chosenId} (dari ${d.employees.length})`).join(', '));
  }

  return { records, diagnostics: { totalLogs, logsInRange, logsMatched, unmatchedPins, duplicateFingerPrints } };
}

// Record yang TIDAK boleh ditimpa sync mesin: koreksi manual HRD atau status cuti/izin/sakit.
function isProtected(existing) {
  if (!existing) return false;
  if (existing.mode === 'Manual' || existing.mode === 'Manual (SPL)' || existing.mode === 'Manual (BHL)') return true;
  if (existing.notes && existing.notes.includes('HRD')) return true;
  if (LEAVE_STATUSES.includes(existing.status)) return true;
  return false;
}

/**
 * Simpan record ke DB dengan MERGE (masuk paling awal, pulang paling akhir),
 * proteksi HRD/cuti, dan label seragam. Aman dipanggil dari semua jalur.
 * @returns {{ saved:number, skipped:number, failed:number, employeeCount:number }}
 */
async function persistAttendanceRecords(records, { penaltyRules, roundingConfig }) {
  let saved = 0;
  let skipped = 0;
  let failed = 0;
  const savedEmployees = new Set();

  for (const record of records) {
    try {
      const existing = await prisma.attendance.findUnique({
        where: { employeeId_date: { employeeId: record.employeeId, date: record.date } },
      });

      if (isProtected(existing)) {
        skipped++;
        continue;
      }

      const recIn = record.checkIn ? new Date(record.checkIn) : null;
      const recOut = record.checkOut ? new Date(record.checkOut) : null;

      let mergedCheckIn = recIn;
      let mergedCheckOut = recOut;
      let finalStatus = record.status;
      let lateMins = record.lateMinutes;

      if (existing) {
        mergedCheckIn = recIn
          ? (existing.checkIn ? (recIn < existing.checkIn ? recIn : existing.checkIn) : recIn)
          : existing.checkIn;
        mergedCheckOut = recOut
          ? (existing.checkOut ? (recOut > existing.checkOut ? recOut : existing.checkOut) : recOut)
          : existing.checkOut;

        const evalResult = evaluateAttendance({
          checkIn: mergedCheckIn, checkOut: mergedCheckOut, dateObj: record.date,
          shiftStart: record.shiftStart, shiftEnd: record.shiftEnd, gracePeriod: record.gracePeriod,
          penaltyRules, roundingConfig, restDay: record.restDay === true,
        });
        lateMins = evalResult.lateMinutes;
        finalStatus = evalResult.status;
      }

      // overtimeHours hanya ditulis bila mode AUTO (record.overtimeHours terdefinisi);
      // mode MANUAL membiarkannya (preservasi lembur SPL yang sudah ada).
      const otField = record.overtimeHours !== undefined ? { overtimeHours: record.overtimeHours } : {};
      await prisma.attendance.upsert({
        where: { employeeId_date: { employeeId: record.employeeId, date: record.date } },
        update: { checkIn: mergedCheckIn, checkOut: mergedCheckOut, status: finalStatus, lateMinutes: lateMins, mode: record.mode || MACHINE_MODE, source: MACHINE_SOURCE, ...otField },
        create: { employeeId: record.employeeId, date: record.date, checkIn: recIn, checkOut: recOut, status: record.status, lateMinutes: record.lateMinutes, mode: record.mode || MACHINE_MODE, source: MACHINE_SOURCE, ...otField },
      });
      saved++;
      savedEmployees.add(record.employeeId);
    } catch (e) {
      failed++;
      console.error(`[DeviceSync] Gagal simpan record emp ${record.employeeId}:`, e.message);
    }
  }

  return { saved, skipped, failed, employeeCount: savedEmployees.size };
}

module.exports = {
  MACHINE_MODE,
  MACHINE_SOURCE,
  BHL_TOKENS,
  nonBhlWhere,
  loadSyncSettings,
  buildEmployeeIndex,
  buildOverrideMap,
  buildAttendanceRecords,
  isProtected,
  persistAttendanceRecords,
};
