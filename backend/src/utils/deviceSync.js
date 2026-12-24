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
const ZKLib = require('node-zklib');
const { parsePenaltySettings, getShiftEndForDate, isRestDay, evaluateAttendance } = require('./lateCalculator');
const { parseOvertimeSettings, computeOvertimeHours } = require('./overtimeCalculator');

const MACHINE_MODE = 'Fingered';
const MACHINE_SOURCE = 'fingerprint';

// ── Per-Device Connection Mutex Lock ──────────────────────────────────────
// Mencegah 2 operasi socket ZKTeco (misal getDeviceStats vs Auto-Sync / Tarik Absensi)
// berjalan bersamaan pada IP mesin yang sama yang dapat membuat firmware ZKTeco hang.
const deviceLocks = new Map();

function isDeviceBusy(deviceKey) {
  return deviceLocks.has(String(deviceKey));
}

async function withDeviceLock(deviceKey, fn) {
  const key = String(deviceKey);
  while (deviceLocks.has(key)) {
    try {
      await deviceLocks.get(key);
    } catch (_) { /* ignore previous error */ }
  }
  let release;
  const lockPromise = new Promise((resolve) => { release = resolve; });
  deviceLocks.set(key, lockPromise);
  try {
    return await fn();
  } finally {
    deviceLocks.delete(key);
    release();
  }
}

/**
 * Helper bersama: Tarik log absensi dari mesin ZKTeco/Solution secara utuh & andal.
 * Menggunakan pembaca TCP chunk sekuensial (zkHelper.getAttendancesReliable) agar
 * buffer mesin tidak meluap dan chunk ekor (log terbaru) tidak terpotong seperti bug node-zklib.
 * Dipakai oleh Tarik Absensi Manual, Auto-Sync Cron, dan Hapus Log Mesin.
 */
async function fetchAttendancesWithRetry(ipAddress, port, maxRetries = 5, onProgress = null) {
  return withDeviceLock(ipAddress, async () => {
    const zkHelper = require('./zkHelper');
    const zkemkeeperBridge = require('./zkemkeeperBridge');
    let bestResult = null;
    let bestCount = 0;
    let bestProtocol = null;
    const allAttemptCounts = [];
    let deviceReportedCount = null;

    let calibrate = true;
    try {
      const s = await prisma.settings.findUnique({ where: { key: 'deviceTimeAutoCalibrate' } });
      if (s && s.value === 'false') calibrate = false;
    } catch (_) { /* default aktif */ }

    // ── TAHAP 1: SDK Resmi Solution (zkemkeeper.ZKEM.1) pada Server Windows ──
    // Jika C:\Windows\SysWOW64\zkemkeeper.dll tersedia, tarik langsung memakai DLL yang
    // sama persis dengan aplikasi Att.exe bawaan Solution (100% identik, anti-terpotong).
    if (zkemkeeperBridge.isZkemkeeperInstalled()) {
      try {
        if (onProgress) onProgress(0.15, 1, maxRetries);
        const sdkRes = await zkemkeeperBridge.fetchAttendancesViaZkemkeeper(ipAddress, port, { calibrate });
        const sdkCount = sdkRes?.data?.length || 0;
        if (sdkRes?.deviceReportedCount != null) {
          deviceReportedCount = sdkRes.deviceReportedCount;
        }
        allAttemptCounts.push(sdkCount);
        console.log(
          `[Sync] Official SDK [zkemkeeper-sdk] (${ipAddress}): ` +
          `${sdkCount}${deviceReportedCount != null ? `/${deviceReportedCount}` : ''} logs`
        );
        if (sdkCount > bestCount || (sdkCount === 0 && deviceReportedCount === 0)) {
          bestCount = sdkCount;
          bestResult = sdkRes;
          bestProtocol = 'zkemkeeper-sdk';
        }
        if (onProgress) onProgress(1, 1, maxRetries);

        // Jika 100% lengkap sesuai laporan mesin (atau mesin memang kosong 0 log), langsung selesai!
        if (deviceReportedCount == null ? sdkCount > 0 : sdkCount >= deviceReportedCount) {
          return {
            logs: bestResult,
            bestCount,
            allAttemptCounts,
            deviceReportedCount,
            truncated: false,
            protocol: bestProtocol
          };
        }
      } catch (sdkErr) {
        console.warn(`[Sync] zkemkeeper.ZKEM.1 bridge skipped/failed (${sdkErr.message}); falling back to Node.js TCP sequential reader.`);
      }
    }

    // ── TAHAP 2: Pembaca Pure-Node TCP Chunk Sekuensial (+ auto DisableDevice pada retry ke-2+) ──
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      let zk = null;
      try {
        zk = new ZKLib(ipAddress, port, 180000, 90000);
        await zk.createSocket();

        if (calibrate && attempt === 1 && !bestProtocol) {
          try {
            await zk.setTime(new Date());
          } catch (err) {
            console.warn(`[Sync] Failed to calibrate device time: ${err.message}`);
          }
        }

        try {
          const info = await zk.getInfo();
          if (info && typeof info.logCounts === 'number') {
            deviceReportedCount = info.logCounts;
          }
        } catch (_) { /* sebagian firmware tak mendukung getInfo */ }

        let logs;
        const progressCb = (received, total) => {
          if (onProgress && total) onProgress(Math.min(1, received / total), attempt, maxRetries);
        };

        // Percobaan 1 tanpa lock mesin; percobaan >= 2 pakai disableDevice (seperti Att.exe) agar buffer RAM mesin stabil
        const useDisable = attempt >= 2;
        try {
          logs = await zkHelper.getAttendancesReliable(zk, progressCb, { disableDevice: useDisable });
          // Safeguard: jika sequential reader mengembalikan 0 padahal mesin melaporkan >0 log, coba legacy fallback segera
          if ((logs?.data?.length || 0) === 0 && deviceReportedCount != null && deviceReportedCount > 0) {
            console.warn(`[Sync] Sequential reader returned 0/${deviceReportedCount} on attempt ${attempt}; trying legacy zk.getAttendances() fallback.`);
            const fallback = await zk.getAttendances(progressCb);
            if ((fallback?.data?.length || 0) > 0) {
              logs = {
                data: fallback.data,
                err: fallback.err || null,
                complete: !fallback.err,
                protocol: `${zk.connectionType || 'unknown'}-fallback`
              };
            }
          }
        } catch (seqErr) {
          console.warn(`[Sync] Sequential TCP reader failed on attempt ${attempt} (${seqErr.message}); falling back to default zk.getAttendances()`);
          const fallback = await zk.getAttendances(progressCb);
          logs = {
            data: fallback?.data || [],
            err: fallback?.err || null,
            complete: !fallback?.err,
            protocol: `${zk.connectionType || 'unknown'}-fallback`
          };
        }

        const count = logs?.data?.length || 0;
        const hasErr = Boolean(logs?.err);
        allAttemptCounts.push(count);

        console.log(
          `[Sync] Attempt ${attempt}/${maxRetries} (${ipAddress}) [${logs?.protocol || 'unknown'}${useDisable ? '+lock' : ''}]: ` +
          `${count}${deviceReportedCount != null ? `/${deviceReportedCount}` : ''} logs` +
          `${hasErr ? ` (ERR: ${logs.err.message || logs.err})` : ' (OK)'}`
        );

        // Simpan hasil terbaik (jumlah terbanyak, atau sama tapi tanpa error)
        if (count > bestCount || (count === bestCount && !hasErr && bestResult?.err)) {
          bestCount = count;
          bestResult = logs;
          bestProtocol = logs?.protocol || null;
        }

        try { await zk.disconnect(); } catch (_) {}

        // Hentikan segera jika 100% lengkap sesuai laporan mesin (tidak buang waktu retry!)
        if (deviceReportedCount != null && count >= deviceReportedCount && !hasErr) {
          break;
        }
        // Jika mesin memang kosong (0 log) dan tidak ada error
        if (deviceReportedCount === 0 && count === 0 && !hasErr) {
          break;
        }
        // Jika firmware tidak mendukung getInfo(), berhenti setelah 2 percobaan sukses identik tanpa error
        if (deviceReportedCount == null && attempt >= 2 && count > 0 && count === bestCount && !hasErr) {
          break;
        }

        // Jika masih terpotong (< deviceReportedCount), beri jeda singkat agar RAM mesin pulih sebelum retry
        if (attempt < maxRetries) {
          await new Promise(resolve => setTimeout(resolve, 1200 * attempt));
        }
      } catch (err) {
        allAttemptCounts.push(0);
        console.warn(`[Sync] Attempt ${attempt}/${maxRetries} (${ipAddress}) FAILED: ${err.message}`);
        try { if (zk) await zk.disconnect(); } catch (_) {}

        if (attempt < maxRetries) {
          await new Promise(resolve => setTimeout(resolve, 1200 * attempt));
        }
      }
    }

    const truncated = (deviceReportedCount != null && bestCount < deviceReportedCount) || Boolean(bestResult?.err);
    return { logs: bestResult, bestCount, allAttemptCounts, deviceReportedCount, truncated, protocol: bestProtocol };
  });
}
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
  // PASS 1 — fingerPrintId di data karyawan adalah sumber kebenaran UTAMA untuk PIN mesin.
  for (const e of employees) {
    empById[e.id] = e;
    if (e.fingerPrintId) {
      const k = String(e.fingerPrintId).trim();
      if (!k) continue;
      (fpCandidates[k] = fpCandidates[k] || []).push(e);
      empByFingerPrint[k] = _preferEmployee(empByFingerPrint[k], e);
    }
  }
  // PASS 2 — DeviceUser.acNo hanya sebagai ALIAS tambahan, dan TIDAK BOLEH merebut PIN yang sudah
  // dimiliki karyawan lain lewat fingerPrintId. Tanpa aturan ini, baris DeviceUser lama/basi
  // (mis. PIN 15683 dulu ter-link ke "Dede Nurmansyah") bisa membajak seluruh scan milik
  // pemilik PIN sebenarnya ("Dede Nurwansah") karena _preferEmployee memilih id terkecil.
  const staleDeviceLinks = [];
  for (const e of employees) {
    if (!Array.isArray(e.deviceUsers)) continue;
    for (const du of e.deviceUsers) {
      const k = du && du.acNo ? String(du.acNo).trim() : '';
      if (!k) continue;
      if (fpCandidates[k]) {
        if (!fpCandidates[k].some(x => x.id === e.id)) {
          const owner = empByFingerPrint[k];
          staleDeviceLinks.push({
            acNo: k,
            deviceId: du.deviceId ?? null,
            staleEmployee: { id: e.id, name: e.name, employeeCode: e.employeeCode },
            owner: owner ? { id: owner.id, name: owner.name, employeeCode: owner.employeeCode } : null,
          });
        }
        continue; // PIN sudah dimiliki lewat fingerPrintId → abaikan alias DeviceUser
      }
      empByFingerPrint[k] = _preferEmployee(empByFingerPrint[k], e);
    }
  }
  for (const e of employees) {
    if (e.employeeCode) {
      const k = String(e.employeeCode).trim();
      empByCode[k] = _preferEmployee(empByCode[k], e);
    }
    if (e.idNumber) {
      const k = String(e.idNumber).trim();
      empByCode[k] = _preferEmployee(empByCode[k], e);
    }
    if (e.cardNo) {
      const k = String(e.cardNo).trim();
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
  if (staleDeviceLinks.length > 0) {
    console.warn(`[DeviceSync] ${staleDeviceLinks.length} link DeviceUser basi diabaikan (PIN sudah milik karyawan lain via Finger ID). Contoh: ` +
      staleDeviceLinks.slice(0, 5).map(s => `PIN ${s.acNo}: ${s.staleEmployee.name} → pemilik ${s.owner?.name}`).join(', '));
  }
  return { empByFingerPrint, empByCode, empById, duplicateFingerPrints, staleDeviceLinks };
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
function buildAttendanceRecords({ logs, index, overrideMap, calendarMap = null, settings, filterStart = null, filterEnd = null }) {
  const { empByFingerPrint, empByCode } = index;
  const { penaltyRules, roundingConfig, isSaturdayHalfDay, satCheckoutTime, globalGracePeriod, workingDays, otSettings, timezoneOffset } = settings;

  const grouped = {};
  let totalLogs = 0;
  let logsInRange = 0;
  let logsMatched = 0;
  const unmatchedPins = new Map();

  // Perluas batas atas intake log +12 jam agar checkout pagi shift malam (mis. 06:00 H+1)
  // tetap terbaca dan dipetakan ke tanggal H, lalu baru filter hasil akhir berdasarkan entry.date.
  const intakeFilterEnd = filterEnd ? new Date(filterEnd.getTime() + 12 * 60 * 60 * 1000) : null;
  const targetStartKey = filterStart
    ? `${filterStart.getFullYear()}-${String(filterStart.getMonth() + 1).padStart(2, '0')}-${String(filterStart.getDate()).padStart(2, '0')}`
    : null;
  const targetEndKey = filterEnd
    ? `${filterEnd.getFullYear()}-${String(filterEnd.getMonth() + 1).padStart(2, '0')}-${String(filterEnd.getDate()).padStart(2, '0')}`
    : null;

  for (const log of (logs?.data || [])) {
    totalLogs++;
    const recordTime = new Date(log.recordTime);
    if (isNaN(recordTime.getTime())) continue;
    if (filterStart && recordTime < filterStart) continue;
    if (intakeFilterEnd && recordTime > intakeFilterEnd) continue;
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

    let targetDateKey = dateKey;
    const prevDateObj = new Date(Date.UTC(wy, wmo, wd - 1, 0, 0, 0, 0));
    const prevDateKey = `${prevDateObj.getUTCFullYear()}-${String(prevDateObj.getUTCMonth() + 1).padStart(2, '0')}-${String(prevDateObj.getUTCDate()).padStart(2, '0')}`;
    // Periksa override shift pada H-1 maupun hari-H sebelum fallback ke emp.shift
    const empShift = (wh < 12 && overrideMap?.get(`${emp.id}_${prevDateKey}`))
      || overrideMap?.get(`${emp.id}_${dateKey}`)
      || emp.shift;
    if (empShift && empShift.startTime && empShift.endTime) {
      const [sH, sM] = empShift.startTime.split(':').map(Number);
      const [eH, eM] = empShift.endTime.split(':').map(Number);
      const isNight = (eH * 60 + eM) < (sH * 60 + sM);
      if (isNight && wh < 12) {
        targetDateKey = prevDateKey;
      }
    }

    const key = `${emp.id}|${targetDateKey}`;
    if (!grouped[key]) {
      const [gy, gm, gd] = targetDateKey.split('-').map(Number);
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
    if (targetStartKey && dStr < targetStartKey) continue;
    if (targetEndKey && dStr > targetEndKey) continue;
    const overrideShift = overrideMap ? overrideMap.get(`${emp.id}_${dStr}`) : null;
    const effectiveShift = overrideShift || emp.shift || null;

    const shiftStart = effectiveShift?.startTime || '08:00';
    // Jam pulang efektif (menerapkan aturan Sabtu shift) — sumber tunggal di lateCalculator.
    const shiftEnd = getShiftEndForDate(effectiveShift, entry.date, { isSaturdayHalfDay, satCheckoutTime });
    const gracePeriod = effectiveShift ? effectiveShift.gracePeriod : globalGracePeriod;
    // Hari libur (Sabtu OFF / di luar hari kerja / kalender perusahaan) → tanpa penalti keterlambatan.
    const calendarOverride = calendarMap ? calendarMap.get(dStr) : null;
    const restDay = isRestDay(entry.date, { workingDays, calendarOverride, effectiveShift });

    entry.scans.sort((a, b) => a.time - b.time);
    const earliestScan = entry.scans[0];
    const latestScan = entry.scans[entry.scans.length - 1];
    const earliest = earliestScan.time;
    const latest = latestScan.time;

    let checkIn = null;
    let checkOut = null;
    const timeDiffMinutes = (latest - earliest) / (1000 * 60);
    const isSingleScan = entry.scans.length === 1 || timeDiffMinutes < 60;

    const [sH, sM] = shiftStart.split(':').map(Number);
    const [eH, eM] = shiftEnd.split(':').map(Number);
    const startMin = sH * 60 + sM;
    let endMin = eH * 60 + eM;
    if (endMin < startMin) endMin += 24 * 60; // shift malam lintas tengah malam
    const midpoint = Math.floor((startMin + endMin) / 2);

    const adjustScanMin = (wMin) => {
      let sm = wMin;
      if (endMin > 1440 && sm < startMin - 6 * 60) sm += 24 * 60;
      return sm;
    };
    const earliestMin = adjustScanMin(earliestScan.wallMin);
    const latestMin = adjustScanMin(latestScan.wallMin);

    if (isSingleScan) {
      if (earliestMin <= midpoint) checkIn = earliest; else checkOut = earliest;
    } else if (restDay) {
      // Pada hari libur/lembur dengan >=2 scan berjarak >=60 menit, selalu pasangkan masuk & pulang
      checkIn = earliest;
      checkOut = latest;
    } else if (earliestMin <= midpoint && latestMin <= midpoint) {
      // Hanya anggap dobel-tap pagi bila jarak < 120 menit; bila >= 120 menit (mis. izin pulang siang), pasangkan masuk & pulang
      if (timeDiffMinutes < 120) {
        checkIn = earliest;
        checkOut = null;
      } else {
        checkIn = earliest;
        checkOut = latest;
      }
    } else if (earliestMin > midpoint && latestMin > midpoint) {
      // Hanya anggap dobel-tap sore bila jarak < 120 menit; bila >= 120 menit (mis. datang telat / Sabtu setengah hari), pasangkan masuk & pulang
      if (timeDiffMinutes < 120) {
        checkIn = null;
        checkOut = latest;
      } else {
        checkIn = earliest;
        checkOut = latest;
      }
    } else {
      checkIn = earliest;
      checkOut = latest;
    }

    const { lateMinutes, status } = evaluateAttendance({
      checkIn, checkOut, dateObj: entry.date,
      shiftStart, shiftEnd, gracePeriod, penaltyRules, roundingConfig, restDay,
    });
    const calc = { lateMinutes, status };

    // Lembur otomatis HANYA bila mode = AUTO dan karyawan bukan kategori ALL IN.
    let overtimeHours;
    const isAllIn = String(emp.salaryCategory || '').trim().toUpperCase() === 'ALL IN';
    if (otSettings && otSettings.overtimeMode !== 'MANUAL' && !isAllIn && checkIn && checkOut) {
      overtimeHours = computeOvertimeHours({
        checkIn, checkOut, dateObj: entry.date, shiftStart, shiftEnd, restDay,
        effectiveShift, otSettings, timezoneOffset, monthSoFar: 0,
      });
    }

    // Seluruh data dari mesin absensi diseragamkan menjadi 'Fingered' (tidak ada Pinned/Carded/Face Machine)
    const finalMode = MACHINE_MODE;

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
      effectiveShift,
      isAllIn,
      overtimeHours, // undefined bila mode MANUAL → tidak menimpa OT yang ada
    });
  }

  const duplicateFingerPrints = index.duplicateFingerPrints || [];
  if (duplicateFingerPrints.length > 0) {
    console.warn(`[DeviceSync] PERINGATAN: ${duplicateFingerPrints.length} PIN dipakai >1 karyawan (duplikat). ` +
      `Absensi diarahkan ke record ACTIVE/id-terkecil. Perlu pembersihan data. Contoh: ` +
      duplicateFingerPrints.slice(0, 5).map(d => `PIN ${d.fingerPrintId}→id ${d.chosenId} (dari ${d.employees.length})`).join(', '));
  }

  const staleDeviceLinks = index.staleDeviceLinks || [];
  return { records, diagnostics: { totalLogs, logsInRange, logsMatched, unmatchedPins, duplicateFingerPrints, staleDeviceLinks } };
}

// Record yang TIDAK boleh ditimpa sync mesin: koreksi manual HRD atau status cuti/izin/sakit.
// Catatan:
//  - 'Manual (SPL)' TIDAK memblokir checkIn/checkOut mesin — hanya memproteksi overtimeHours.
//  - Catatan otomatis "ANOMALI: hanya 1 rekam sidik ..." BUKAN koreksi manual HRD — WAJIB tetap
//    boleh di-merge saat scan pulang/masuk dari mesin masuk kemudian!
function isProtected(existing) {
  if (!existing) return false;
  if (
    existing.mode === 'Manual' ||
    existing.mode === 'Manual (BHL)' ||
    existing.mode === 'Koreksi HRD'
  ) return true;
  if (existing.notes) {
    const noteStr = String(existing.notes).trim();
    const isAutoAnomaly = noteStr.startsWith('ANOMALI:');
    if (!isAutoAnomaly && noteStr.includes('HRD')) return true;
  }
  if (LEAVE_STATUSES.includes(existing.status)) return true;
  return false;
}

function isSplProtected(existing) {
  if (!existing) return false;
  if (existing.mode === 'Manual (SPL)') return true;
  if (existing.notes && (existing.notes.includes('SPL') || existing.notes.includes('Lembur Manual'))) return true;
  return false;
}

/**
 * Simpan record ke DB dengan MERGE (masuk paling awal, pulang paling akhir),
 * proteksi HRD/cuti, proteksi SPL lembur, hitung ulang lembur pasca-merge, dan label seragam.
 * @returns {{ saved:number, skipped:number, failed:number, employeeCount:number }}
 */
async function persistAttendanceRecords(records, { penaltyRules, roundingConfig, otSettings = null, timezoneOffset = 420 } = {}) {
  if (!records || records.length === 0) {
    return { saved: 0, skipped: 0, failed: 0, employeeCount: 0 };
  }

  let saved = 0;
  let skipped = 0;
  let failed = 0;
  const savedEmployees = new Set();

  // 1. Preload seluruh existing attendance dalam 1 query (hindari N+1 findUnique)
  const empIds = [...new Set(records.map(r => r.employeeId))];
  let minDate = new Date(records[0].date);
  let maxDate = new Date(records[0].date);
  for (const r of records) {
    const d = new Date(r.date);
    if (d < minDate) minDate = d;
    if (d > maxDate) maxDate = d;
  }

  const existingList = await prisma.attendance.findMany({
    where: {
      employeeId: { in: empIds },
      date: { gte: minDate, lte: maxDate },
    },
  });
  const existingMap = new Map();
  for (const ex of existingList) {
    existingMap.set(`${ex.employeeId}|${ex.date.toISOString().slice(0, 10)}`, ex);
  }

  // Muat akumulasi lembur bulanan per karyawan bila otMaxPerMonth > 0
  const monthlyOtMap = new Map(); // `${empId}|YYYY-MM` -> totalHours
  if (otSettings && otSettings.overtimeMode !== 'MANUAL' && otSettings.otMaxPerMonth > 0) {
    const monthStart = new Date(Date.UTC(minDate.getUTCFullYear(), minDate.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(maxDate.getUTCFullYear(), maxDate.getUTCMonth() + 1, 0, 23, 59, 59, 999));
    const monthRows = await prisma.attendance.findMany({
      where: {
        employeeId: { in: empIds },
        date: { gte: monthStart, lte: monthEnd },
        overtimeHours: { gt: 0 },
      },
      select: { employeeId: true, date: true, overtimeHours: true },
    });
    for (const mr of monthRows) {
      const mk = `${mr.employeeId}|${mr.date.toISOString().slice(0, 7)}`;
      monthlyOtMap.set(mk, (monthlyOtMap.get(mk) || 0) + Number(mr.overtimeHours || 0));
    }
  }

  const toCreate = [];
  const toUpdate = [];

  for (const record of records) {
    const dateKey = new Date(record.date).toISOString().slice(0, 10);
    const monthKey = `${record.employeeId}|${dateKey.slice(0, 7)}`;
    const existing = existingMap.get(`${record.employeeId}|${dateKey}`);

    if (isProtected(existing)) {
      skipped++;
      continue;
    }

    const recIn = record.checkIn ? new Date(record.checkIn) : null;
    const recOut = record.checkOut ? new Date(record.checkOut) : null;

    if (!existing) {
      let computedOt = record.overtimeHours;
      if (otSettings && otSettings.overtimeMode !== 'MANUAL' && !record.isAllIn && recIn && recOut) {
        const monthSoFar = monthlyOtMap.get(monthKey) || 0;
        computedOt = computeOvertimeHours({
          checkIn: recIn,
          checkOut: recOut,
          dateObj: record.date,
          shiftStart: record.shiftStart,
          shiftEnd: record.shiftEnd,
          restDay: record.restDay === true,
          effectiveShift: record.effectiveShift || null,
          otSettings,
          timezoneOffset,
          monthSoFar,
        });
        monthlyOtMap.set(monthKey, monthSoFar + computedOt);
      }
      const otField = computedOt !== undefined ? { overtimeHours: computedOt } : {};
      toCreate.push({
        employeeId: record.employeeId,
        date: record.date,
        checkIn: recIn,
        checkOut: recOut,
        status: record.status,
        lateMinutes: record.lateMinutes,
        mode: record.mode || MACHINE_MODE,
        source: MACHINE_SOURCE,
        ...otField,
      });
    } else {
      const mergedCheckIn = recIn
        ? (existing.checkIn ? (recIn < existing.checkIn ? recIn : existing.checkIn) : recIn)
        : existing.checkIn;
      const mergedCheckOut = recOut
        ? (existing.checkOut ? (recOut > existing.checkOut ? recOut : existing.checkOut) : recOut)
        : existing.checkOut;

      const evalResult = evaluateAttendance({
        checkIn: mergedCheckIn, checkOut: mergedCheckOut, dateObj: record.date,
        shiftStart: record.shiftStart, shiftEnd: record.shiftEnd, gracePeriod: record.gracePeriod,
        penaltyRules, roundingConfig, restDay: record.restDay === true,
      });

      // Hitung ulang overtime pasca-merge (kecuali record diproteksi SPL atau mode MANUAL atau ALL IN)
      let otField = {};
      const splProtected = isSplProtected(existing);
      if (!splProtected && otSettings && otSettings.overtimeMode !== 'MANUAL' && !record.isAllIn && mergedCheckIn && mergedCheckOut) {
        const prevMonthOt = Math.max(0, (monthlyOtMap.get(monthKey) || 0) - Number(existing.overtimeHours || 0));
        const recomputedOt = computeOvertimeHours({
          checkIn: mergedCheckIn,
          checkOut: mergedCheckOut,
          dateObj: record.date,
          shiftStart: record.shiftStart,
          shiftEnd: record.shiftEnd,
          restDay: record.restDay === true,
          effectiveShift: record.effectiveShift || null,
          otSettings,
          timezoneOffset,
          monthSoFar: prevMonthOt,
        });
        monthlyOtMap.set(monthKey, prevMonthOt + recomputedOt);
        otField = { overtimeHours: recomputedOt };
      } else if (!splProtected && record.overtimeHours !== undefined) {
        otField = { overtimeHours: record.overtimeHours };
      }

      // Pertahankan source wajah bila record sebelumnya dari face_web/face_cctv
      const preservedSource = (existing.source === 'face_web' || existing.source === 'face_cctv')
        ? existing.source
        : MACHINE_SOURCE;
      const preservedMode = splProtected
        ? existing.mode
        : ((existing.source === 'face_web' || existing.source === 'face_cctv') ? existing.mode : (record.mode || MACHINE_MODE));

      // Bersihkan catatan ANOMALI otomatis jika masuk & pulang sekarang sudah lengkap
      const clearAutoAnomaly = (mergedCheckIn && mergedCheckOut && existing.notes && String(existing.notes).trim().startsWith('ANOMALI:'))
        ? { notes: null }
        : {};

      toUpdate.push({
        id: existing.id,
        employeeId: record.employeeId,
        data: {
          checkIn: mergedCheckIn,
          checkOut: mergedCheckOut,
          status: evalResult.status,
          lateMinutes: evalResult.lateMinutes,
          mode: preservedMode,
          source: preservedSource,
          ...clearAutoAnomaly,
          ...otField,
        },
      });
    }
  }

  // 2. Batch insert untuk record baru
  const BATCH_SIZE = 500;
  for (let i = 0; i < toCreate.length; i += BATCH_SIZE) {
    const batch = toCreate.slice(i, i + BATCH_SIZE);
    try {
      const res = await prisma.attendance.createMany({ data: batch, skipDuplicates: true });
      saved += res.count;
      batch.forEach(b => savedEmployees.add(b.employeeId));
    } catch (e) {
      // Fallback per-item jika batch gagal
      for (const item of batch) {
        try {
          await prisma.attendance.create({ data: item });
          saved++;
          savedEmployees.add(item.employeeId);
        } catch (err) {
          failed++;
          console.error(`[DeviceSync] Gagal insert record emp ${item.employeeId}:`, err.message);
        }
      }
    }
  }

  // 3. Update untuk record yang sudah ada (dalam chunk transaksi 100 per batch)
  const UPDATE_CHUNK = 100;
  for (let i = 0; i < toUpdate.length; i += UPDATE_CHUNK) {
    const chunk = toUpdate.slice(i, i + UPDATE_CHUNK);
    try {
      await prisma.$transaction(
        chunk.map(u => prisma.attendance.update({ where: { id: u.id }, data: u.data }))
      );
      saved += chunk.length;
      chunk.forEach(u => savedEmployees.add(u.employeeId));
    } catch (e) {
      for (const u of chunk) {
        try {
          await prisma.attendance.update({ where: { id: u.id }, data: u.data });
          saved++;
          savedEmployees.add(u.employeeId);
        } catch (err) {
          failed++;
          console.error(`[DeviceSync] Gagal update record emp ${u.employeeId}:`, err.message);
        }
      }
    }
  }

  return { saved, skipped, failed, employeeCount: savedEmployees.size };
}

async function loadCalendarMap(filterStart = null, filterEnd = null) {
  const where = {};
  if (filterStart || filterEnd) {
    where.date = {};
    if (filterStart) where.date.gte = filterStart;
    if (filterEnd) where.date.lte = filterEnd;
  }
  const rows = await prisma.companyCalendar.findMany({ where });
  const map = new Map();
  for (const r of rows) {
    const dStr = `${r.date.getUTCFullYear()}-${String(r.date.getUTCMonth() + 1).padStart(2, '0')}-${String(r.date.getUTCDate()).padStart(2, '0')}`;
    map.set(dStr, r);
  }
  return map;
}

/**
 * Validasi format Finger ID (PIN / No. AC ZKTeco).
 * Protokol 72-byte ZKTeco membatasi userId maksimal 9 karakter ASCII tanpa spasi.
 */
function validateFingerIdFormat(rawValue) {
  const val = String(rawValue || '').trim();
  if (!val) return { valid: true, value: '' };
  if (val.length > 9) {
    return { valid: false, value: val, message: 'ID Sidik Jari (No. AC) maksimal 9 karakter sesuai batas protokol mesin ZKTeco.' };
  }
  if (!/^[A-Za-z0-9_-]+$/.test(val)) {
    return { valid: false, value: val, message: 'ID Sidik Jari hanya boleh berisi huruf/angka tanpa spasi.' };
  }
  return { valid: true, value: val };
}

/**
 * Sinkronkan perubahan Finger ID (PIN / No. AC) karyawan ke mesin-mesin sebelumnya (Opsi A):
 * - Hanya meng-update mesin tempat karyawan sebelumnya terdaftar (berdasarkan tabel DeviceUser
 *   atau pencarian PIN lama pada mesin aktif), TIDAK mendaftarkan ke mesin baru yang belum memiliki karyawan ini.
 * - Menggunakan setUser dengan UID lama sehingga template sidik jari di mesin tetap utuh (in-place).
 * - Mengecek konflik PIN langsung di mesin sebelum menulis agar tidak menimpa user lain.
 */
async function syncEmployeeFingerIdToDevices(employee, oldFingerId, newFingerId, options = {}) {
  const zkHelper = options.zkHelperOverride || require('./zkHelper');
  const excludeDeviceId = options.excludeDeviceId ? parseInt(options.excludeDeviceId, 10) : null;
  const oldPin = String(oldFingerId || '').trim();
  const newPin = String(newFingerId || '').trim();

  if (!employee || !employee.id || !newPin) {
    return { totalChecked: 0, updated: 0, conflicts: 0, offline: 0, skipped: 0, results: [] };
  }

  const [knownDeviceUsers, allDevices] = await Promise.all([
    prisma.deviceUser.findMany({
      where: { employeeId: employee.id },
      include: { device: true }
    }),
    prisma.device.findMany({ orderBy: { id: 'asc' } })
  ]);

  const duByDeviceId = new Map();
  for (const du of knownDeviceUsers) {
    if (du.device) duByDeviceId.set(du.deviceId, du);
  }

  // Kandidat mesin (Opsi A):
  // 1) Semua mesin yang tercatat di DeviceUser untuk karyawan ini
  // 2) Jika oldPin ada, periksa juga mesin terdaftar lainnya untuk berjaga-jaga bila sebelumnya
  //    ter-link lewat Sync Personnel lama (belum sempat membuat baris DeviceUser).
  const candidateDevices = allDevices.filter(d => {
    if (excludeDeviceId && d.id === excludeDeviceId) return false;
    return duByDeviceId.has(d.id) || !!oldPin;
  });

  const results = [];

  for (const device of candidateDevices) {
    const knownDu = duByDeviceId.get(device.id) || null;

    const devResult = await withDeviceLock(device.ipAddress, async () => {
      let zk = null;
      try {
        zk = await zkHelper.createConnection(device.ipAddress, device.port, 10000);
        const usersResp = await (zkHelper.getUsersReliable ? zkHelper.getUsersReliable(zk) : zk.getUsers());
        const machineUsers = usersResp?.data || [];

        // Cari user lama di mesin berdasarkan DeviceUser.uid atau PIN lama
        let targetUser = null;
        if (knownDu) {
          targetUser = machineUsers.find(u => u.uid === knownDu.uid) || null;
        }
        if (!targetUser && oldPin) {
          targetUser = machineUsers.find(u => String(u.userId).trim() === oldPin) || null;
        }
        // Fallback: cek apakah mesin ini sudah memakai newPin milik karyawan yang sama
        if (!targetUser && knownDu) {
          const alreadyNew = machineUsers.find(u => String(u.userId).trim() === newPin);
          if (alreadyNew && alreadyNew.uid === knownDu.uid) {
            targetUser = alreadyNew;
          }
        }

        if (!targetUser) {
          // Tidak ada di mesin ini -> Opsi A: JANGAN mendaftarkan ke mesin yang belum pernah punya user ini
          if (knownDu) {
            return {
              deviceId: device.id,
              deviceName: device.name,
              ipAddress: device.ipAddress,
              status: 'NOT_FOUND_ON_DEVICE',
              message: `User tidak ditemukan lagi di mesin ${device.name} (mungkin sudah dihapus di mesin).`
            };
          }
          return null; // Bukan mesin lama karyawan ini, tidak perlu dilaporkan sebagai error
        }

        // Cek apakah newPin sudah dipakai oleh UID LAIN di mesin ini
        const conflictUser = machineUsers.find(
          u => String(u.userId).trim() === newPin && u.uid !== targetUser.uid
        );
        if (conflictUser) {
          return {
            deviceId: device.id,
            deviceName: device.name,
            ipAddress: device.ipAddress,
            status: 'CONFLICT_ON_DEVICE',
            message: `PIN ${newPin} sudah dipakai di mesin ${device.name} oleh UID ${conflictUser.uid} (${conflictUser.name || 'Tanpa Nama'}). Dilewati agar tidak menimpa.`
          };
        }

        // Jika di mesin sudah sama persis dengan newPin
        if (String(targetUser.userId).trim() === newPin) {
          await prisma.deviceUser.upsert({
            where: { deviceId_employeeId: { deviceId: device.id, employeeId: employee.id } },
            create: { deviceId: device.id, employeeId: employee.id, uid: targetUser.uid, acNo: newPin, fpCount: knownDu?.fpCount || 0 },
            update: { uid: targetUser.uid, acNo: newPin, syncedAt: new Date() }
          });
          return {
            deviceId: device.id,
            deviceName: device.name,
            ipAddress: device.ipAddress,
            status: 'ALREADY_SYNCED',
            uid: targetUser.uid,
            message: `Mesin ${device.name} sudah menggunakan PIN ${newPin}.`
          };
        }

        // Update PIN secara in-place memakai UID lama agar sidik jari tetap utuh
        await zkHelper.setUser(
          zk,
          targetUser.uid,
          newPin,
          employee.name || targetUser.name || '',
          targetUser.password || '',
          targetUser.role || 0,
          targetUser.cardno || 0
        );

        await prisma.deviceUser.upsert({
          where: { deviceId_employeeId: { deviceId: device.id, employeeId: employee.id } },
          create: { deviceId: device.id, employeeId: employee.id, uid: targetUser.uid, acNo: newPin, fpCount: knownDu?.fpCount || 0 },
          update: { uid: targetUser.uid, acNo: newPin, syncedAt: new Date() }
        });

        return {
          deviceId: device.id,
          deviceName: device.name,
          ipAddress: device.ipAddress,
          status: 'UPDATED',
          uid: targetUser.uid,
          oldPin: String(targetUser.userId).trim(),
          newPin,
          message: `PIN di mesin ${device.name} berhasil diubah ${String(targetUser.userId).trim()} → ${newPin} (sidik jari utuh).`
        };
      } catch (err) {
        return {
          deviceId: device.id,
          deviceName: device.name,
          ipAddress: device.ipAddress,
          status: 'OFFLINE',
          message: `Mesin ${device.name} tidak dapat dihubungi (${err.message || 'timeout'}). Silakan push ulang saat mesin online.`
        };
      } finally {
        await zkHelper.safeDisconnect(zk);
      }
    });

    if (devResult) results.push(devResult);
  }

  return {
    totalChecked: candidateDevices.length,
    updated: results.filter(r => r.status === 'UPDATED' || r.status === 'ALREADY_SYNCED').length,
    conflicts: results.filter(r => r.status === 'CONFLICT_ON_DEVICE').length,
    offline: results.filter(r => r.status === 'OFFLINE').length,
    notFound: results.filter(r => r.status === 'NOT_FOUND_ON_DEVICE').length,
    results
  };
}

/**
 * Sinkronisasi otomatis (self-heal) Employee.fingerPrintId yang kosong (null/'')
 * namun memiliki baris DeviceUser.acNo yang valid & 100% unik.
 *
 * Pengaman ketat:
 *  - Hanya karyawan non-TERMINATED dengan fingerPrintId kosong.
 *  - Hanya mengisi jika acNo TIDAK dipakai karyawan lain di Employee.fingerPrintId.
 *  - Hanya mengisi jika acNo TIDAK diperebutkan >= 2 karyawan tanpa PIN di DeviceUser.
 */
async function healMissingFingerPrintIds(prismaOverride = null) {
  const db = prismaOverride || prisma;
  try {
    const [unlinkedEmps, allWithFp] = await Promise.all([
      db.employee.findMany({
        where: {
          status: { not: 'TERMINATED' },
          OR: [{ fingerPrintId: null }, { fingerPrintId: '' }],
          deviceUsers: { some: {} },
        },
        select: {
          id: true,
          name: true,
          employeeCode: true,
          deviceUsers: {
            select: { acNo: true, syncedAt: true },
            orderBy: { syncedAt: 'desc' },
          },
        },
      }),
      db.employee.findMany({
        where: { NOT: [{ fingerPrintId: null }, { fingerPrintId: '' }] },
        select: { id: true, fingerPrintId: true },
      }),
    ]);

    if (unlinkedEmps.length === 0) {
      return { healedCount: 0, healed: [] };
    }

    const claimedPins = new Set(allWithFp.map(e => String(e.fingerPrintId).trim()).filter(Boolean));
    const candidateByEmp = [];
    const pinClaimCount = new Map();

    for (const emp of unlinkedEmps) {
      const validDu = (emp.deviceUsers || []).find(du => du && String(du.acNo || '').trim().length > 0);
      if (!validDu) continue;
      const pin = String(validDu.acNo).trim();
      if (!pin || claimedPins.has(pin)) continue;
      candidateByEmp.push({ emp, pin });
      pinClaimCount.set(pin, (pinClaimCount.get(pin) || 0) + 1);
    }

    const healed = [];
    for (const { emp, pin } of candidateByEmp) {
      if ((pinClaimCount.get(pin) || 0) !== 1) continue;
      await db.employee.update({
        where: { id: emp.id },
        data: { fingerPrintId: pin },
      });
      claimedPins.add(pin);
      healed.push({ employeeId: emp.id, employeeCode: emp.employeeCode, name: emp.name, fingerPrintId: pin });
    }

    if (healed.length > 0) {
      console.log(
        `[DeviceSync] Auto-healed ${healed.length} karyawan (fingerPrintId kosong → disinkronkan dari DeviceUser): ` +
        healed.slice(0, 10).map(h => `${h.name} (${h.employeeCode}) → PIN ${h.fingerPrintId}`).join(', ')
      );
    }

    return { healedCount: healed.length, healed };
  } catch (err) {
    console.warn(`[DeviceSync] healMissingFingerPrintIds skipped: ${err.message}`);
    return { healedCount: 0, healed: [] };
  }
}

module.exports = {
  MACHINE_MODE,
  MACHINE_SOURCE,
  BHL_TOKENS,
  isDeviceBusy,
  withDeviceLock,
  fetchAttendancesWithRetry,
  loadCalendarMap,
  nonBhlWhere,
  loadSyncSettings,
  buildEmployeeIndex,
  buildOverrideMap,
  buildAttendanceRecords,
  isProtected,
  isSplProtected,
  persistAttendanceRecords,
  validateFingerIdFormat,
  syncEmployeeFingerIdToDevices,
  healMissingFingerPrintIds,
};
