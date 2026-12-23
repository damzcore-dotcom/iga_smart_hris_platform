const test = require('node:test');
const assert = require('node:assert/strict');
const { determineStatusCategory, STATUS_CATEGORY } = require('../src/utils/attendanceStatus');

test('Multi-select status category matching logic', () => {
  const parseMulti = (val) => {
    if (!val || val === 'All') return [];
    if (Array.isArray(val)) return val.map(s => String(s).trim()).filter(Boolean);
    return String(val).split(',').map(s => s.trim()).filter(Boolean);
  };

  // Test parseMulti with various inputs
  assert.deepEqual(parseMulti('Produksi, Gudang, IT'), ['Produksi', 'Gudang', 'IT']);
  assert.deepEqual(parseMulti(['Produksi', 'Gudang']), ['Produksi', 'Gudang']);
  assert.deepEqual(parseMulti('All'), []);
  assert.deepEqual(parseMulti(''), []);
  assert.deepEqual(parseMulti(null), []);

  // Test status matching logic
  const matchStatus = (row, filterStatusStr) => {
    if (!filterStatusStr || filterStatusStr === 'All') return true;
    const statusValues = filterStatusStr.split(',').map(s => s.trim().toUpperCase());
    const rCat = (row.statusCategory || '').toUpperCase();
    const rStat = (row.status || '').toUpperCase();
    if (statusValues.includes(rCat) || statusValues.includes(rStat)) return true;
    if ((statusValues.includes('ABSENT') || statusValues.includes('ALPA') || statusValues.includes('TIDAK_HADIR')) &&
        (rCat === 'ALPA' || rStat === 'TIDAK_HADIR' || rStat === 'ABSENT' || rStat === 'ALPA')) {
      return true;
    }
    if ((statusValues.includes('PRESENT') || statusValues.includes('HADIR')) &&
        (rCat === 'HADIR' || rStat === 'PRESENT' || rStat === 'HADIR')) {
      return true;
    }
    if ((statusValues.includes('LATE') || statusValues.includes('TERLAMBAT')) &&
        (rCat === 'TERLAMBAT' || rStat === 'LATE' || rStat === 'TERLAMBAT')) {
      return true;
    }
    if ((statusValues.includes('MANGKIR') || statusValues.includes('TIDAK_LENGKAP') || statusValues.includes('MISSING')) &&
        (rCat === 'TIDAK_LENGKAP' || rStat === 'MANGKIR' || rStat === 'MISSING' || rStat === 'TIDAK_LENGKAP')) {
      return true;
    }
    if ((statusValues.includes('HOLIDAY') || statusValues.includes('LIBUR')) &&
        (rCat === 'LIBUR' || rStat === 'HOLIDAY' || rStat === 'LIBUR')) {
      return true;
    }
    if ((statusValues.includes('LEAVE') || statusValues.includes('CUTI')) &&
        (rCat === 'CUTI' || rStat === 'CUTI' || rStat === 'LEAVE')) {
      return true;
    }
    if ((statusValues.includes('MEDICAL') || statusValues.includes('SAKIT')) &&
        (rCat === 'SAKIT' || rStat === 'SAKIT' || rStat === 'MEDICAL')) {
      return true;
    }
    if ((statusValues.includes('PERMIT') || statusValues.includes('IZIN')) &&
        (rCat === 'IZIN' || rStat === 'IZIN' || rStat === 'PERMIT')) {
      return true;
    }
    return false;
  };

  const sampleRows = [
    { id: 1, statusCategory: STATUS_CATEGORY.HADIR, status: 'PRESENT' },
    { id: 2, statusCategory: STATUS_CATEGORY.TERLAMBAT, status: 'LATE' },
    { id: 3, statusCategory: STATUS_CATEGORY.ALPA, status: 'TIDAK_HADIR' },
    { id: 4, statusCategory: STATUS_CATEGORY.TIDAK_LENGKAP, status: 'MANGKIR' },
    { id: 5, statusCategory: STATUS_CATEGORY.SAKIT, status: 'SAKIT' },
    { id: 6, statusCategory: STATUS_CATEGORY.CUTI, status: 'CUTI' },
    { id: 7, statusCategory: STATUS_CATEGORY.LIBUR, status: 'HOLIDAY' },
    { id: 8, statusCategory: STATUS_CATEGORY.BELUM_ABSEN, status: 'BELUM_ABSEN' }
  ];

  // Test single status
  const hadirOnly = sampleRows.filter(r => matchStatus(r, 'HADIR'));
  assert.equal(hadirOnly.length, 1);
  assert.equal(hadirOnly[0].id, 1);

  // Test multi status
  const hadirDanTelat = sampleRows.filter(r => matchStatus(r, 'HADIR,TERLAMBAT'));
  assert.equal(hadirDanTelat.length, 2);

  // Test Alpa with English & Indonesian alias
  const alpaList = sampleRows.filter(r => matchStatus(r, 'ALPA'));
  assert.equal(alpaList.length, 1);
  assert.equal(alpaList[0].id, 3);

  const absentList = sampleRows.filter(r => matchStatus(r, 'ABSENT'));
  assert.equal(absentList.length, 1);
  assert.equal(absentList[0].id, 3);

  // Test Sakit, Izin, Cuti
  const leaveGroup = sampleRows.filter(r => matchStatus(r, 'SAKIT,IZIN,CUTI'));
  assert.equal(leaveGroup.length, 2); // id 5 & 6
});
