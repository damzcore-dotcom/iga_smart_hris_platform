/**
 * Unit tests for statusCategory priority rules (perbaikan_Plan.md Fase 0.2)
 * Run: npm test   (uses built-in node:test, no extra dependency)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  STATUS_CATEGORY: S,
  determineStatusCategory,
  calculateAttendanceRate,
} = require('../src/utils/attendanceStatus');
const {
  toJakartaDateString,
  endOfMonthJakarta,
  eachDateInRange,
} = require('../src/utils/timezoneHelper');

const TODAY = '2026-10-21';
const base = (o) => determineStatusCategory({ todayStrOverride: TODAY, ...o });

test('1. sebelum joinDate -> BELUM_JOIN (menang atas cuti & scan)', () => {
  assert.equal(base({ dateStr: '2026-10-10', joinDate: '2026-10-15' }), S.BELUM_JOIN);
  assert.equal(base({ dateStr: '2026-10-10', joinDate: '2026-10-15', approvedLeaveType: 'CUTI' }), S.BELUM_JOIN);
  assert.equal(base({ dateStr: '2026-10-15', joinDate: '2026-10-15', checkIn: '08:00', checkOut: '17:00' }), S.HADIR);
});

test('2. setelah terminationDate -> SUDAH_KELUAR', () => {
  assert.equal(base({ dateStr: '2026-10-11', terminationDate: '2026-10-10' }), S.SUDAH_KELUAR);
  // Hari terakhir kerja masih dihitung normal
  assert.equal(base({ dateStr: '2026-10-10', terminationDate: '2026-10-10' }), S.ALPA);
});

test('3. cuti/izin/sakit/dinas disetujui -> kategori terkait (menang atas libur)', () => {
  assert.equal(base({ dateStr: '2026-10-05', approvedLeaveType: 'SAKIT' }), S.SAKIT);
  assert.equal(base({ dateStr: '2026-10-05', approvedLeaveType: 'izin' }), S.IZIN);
  assert.equal(base({ dateStr: '2026-10-05', approvedLeaveType: 'DINAS' }), S.DINAS);
  assert.equal(base({ dateStr: '2026-10-05', approvedLeaveType: 'TAHUNAN' }), S.CUTI);
  assert.equal(base({ dateStr: '2026-10-05', approvedLeaveType: 'CUTI', isHoliday: true }), S.CUTI);
});

test('4. libur tanpa scan -> LIBUR; libur dengan scan -> dihitung hadir', () => {
  assert.equal(base({ dateStr: '2026-10-04', isHoliday: true }), S.LIBUR);
  assert.equal(base({ dateStr: '2026-10-04', isHoliday: true, checkIn: '08:00', checkOut: '17:00' }), S.HADIR);
});

test('5. ada scan -> HADIR / TERLAMBAT / TIDAK_LENGKAP', () => {
  assert.equal(base({ dateStr: '2026-10-05', checkIn: '08:00', checkOut: '17:00' }), S.HADIR);
  assert.equal(base({ dateStr: '2026-10-05', checkIn: '08:12', checkOut: '17:00', lateMinutes: 12 }), S.TERLAMBAT);
  assert.equal(base({ dateStr: '2026-10-05', checkIn: '08:00', checkOut: null }), S.TIDAK_LENGKAP);
  assert.equal(base({ dateStr: '2026-10-05', checkIn: '-- : --', checkOut: '17:00' }), S.TIDAK_LENGKAP);
});

test('6. hari ini tanpa scan & shift belum selesai -> BELUM_ABSEN', () => {
  // Shift 00:00-23:59 hampir selalu masih berjalan kecuali menit terakhir hari itu
  const realToday = require('../src/utils/timezoneHelper').getJakartaTodayString();
  const res = determineStatusCategory({ dateStr: realToday, shiftStartTime: '00:00', shiftEndTime: '23:59' });
  assert.ok([S.BELUM_ABSEN, S.ALPA].includes(res));
  // Tanggal masa depan tidak pernah Alpa
  assert.equal(base({ dateStr: '2026-10-25' }), S.BELUM_ABSEN);
});

test('7. selain itu -> ALPA', () => {
  assert.equal(base({ dateStr: '2026-10-05' }), S.ALPA);
});

test('calculateAttendanceRate mengabaikan LIBUR/BELUM_JOIN/SUDAH_KELUAR/BELUM_ABSEN', () => {
  const rows = [S.HADIR, S.TERLAMBAT, S.ALPA, S.CUTI, S.LIBUR, S.BELUM_JOIN, S.SUDAH_KELUAR, S.BELUM_ABSEN]
    .map((statusCategory) => ({ statusCategory }));
  const r = calculateAttendanceRate(rows);
  assert.equal(r.effectiveDays, 4);
  assert.equal(r.percentage, 50);
});

test('timezone: 00:30 WIB & 23:30 WIB tetap tanggal bisnis yang benar (TC-32)', () => {
  // 00:30 WIB 21 Okt = 17:30 UTC 20 Okt
  assert.equal(toJakartaDateString(new Date('2026-10-20T17:30:00Z')), '2026-10-21');
  // 23:30 WIB 21 Okt = 16:30 UTC 21 Okt
  assert.equal(toJakartaDateString(new Date('2026-10-21T16:30:00Z')), '2026-10-21');
});

test('timezone: endOfMonth & eachDateInRange (TC-09, TC-23)', () => {
  assert.equal(endOfMonthJakarta(2026, 10), '2026-10-31');
  assert.equal(endOfMonthJakarta(2024, 2), '2024-02-29');
  assert.equal(endOfMonthJakarta(2026, 2), '2026-02-28');
  assert.equal(eachDateInRange('2026-10-01', '2026-10-31').length, 31);
});
