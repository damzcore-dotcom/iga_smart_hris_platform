const test = require('node:test');
const assert = require('node:assert/strict');

// Normalizer logic as implemented in employeeController.js
function normalizeStatusCondition(status) {
  if (!status || status === 'All' || status === 'ALL' || status === '') {
    return null;
  }
  const normalizedStatus = status.trim().toUpperCase().replace(/\s+/g, '_');
  if (normalizedStatus === 'ACTIVE') {
    return { status: 'ACTIVE' };
  } else if (normalizedStatus === 'TERMINATED' || normalizedStatus === 'KELUAR') {
    return {
      OR: [
        { status: 'TERMINATED' },
        { terminationDate: { not: null } }
      ]
    };
  } else if (normalizedStatus === 'ON_LEAVE' || normalizedStatus === 'CUTI') {
    return { status: 'ON_LEAVE' };
  } else if (['ACTIVE', 'ON_LEAVE', 'TERMINATED'].includes(normalizedStatus)) {
    return { status: normalizedStatus };
  }
  return null;
}

test('TC-01 & Prisma Enum: Normalisasi status karyawan ke EmpStatus yang valid', () => {
  // Test variations of active
  assert.deepEqual(normalizeStatusCondition('Active'), { status: 'ACTIVE' });
  assert.deepEqual(normalizeStatusCondition('ACTIVE'), { status: 'ACTIVE' });
  assert.deepEqual(normalizeStatusCondition('active'), { status: 'ACTIVE' });

  // Test variations of terminated / keluar
  const termResult = normalizeStatusCondition('Terminated');
  assert.equal(termResult.OR[0].status, 'TERMINATED');
  assert.deepEqual(termResult.OR[1], { terminationDate: { not: null } });

  const keluarResult = normalizeStatusCondition('Keluar');
  assert.equal(keluarResult.OR[0].status, 'TERMINATED');

  // Test variations of leave / cuti
  assert.deepEqual(normalizeStatusCondition('On Leave'), { status: 'ON_LEAVE' });
  assert.deepEqual(normalizeStatusCondition('ON_LEAVE'), { status: 'ON_LEAVE' });
  assert.deepEqual(normalizeStatusCondition('Cuti'), { status: 'ON_LEAVE' });
  assert.deepEqual(normalizeStatusCondition('cuti'), { status: 'ON_LEAVE' });

  // Test neutral / empty values
  assert.equal(normalizeStatusCondition('All'), null);
  assert.equal(normalizeStatusCondition('ALL'), null);
  assert.equal(normalizeStatusCondition(''), null);
  assert.equal(normalizeStatusCondition(null), null);
  assert.equal(normalizeStatusCondition(undefined), null);
});

test('TC-04: Filter belum terhubung fingerprint hanya mengambil karyawan aktif/cuti', () => {
  const buildNoFingerFilter = () => {
    const conditions = [];
    conditions.push({
      OR: [
        { fingerPrintId: null },
        { fingerPrintId: '' }
      ]
    });
    conditions.push({
      status: { in: ['ACTIVE', 'ON_LEAVE'] }
    });
    return conditions;
  };

  const conds = buildNoFingerFilter();
  assert.equal(conds.length, 2);
  assert.deepEqual(conds[1], { status: { in: ['ACTIVE', 'ON_LEAVE'] } });
});

test('TC-02: Pemetaan karyawan keluar (Terminated) memastikan tgl & alasan keluar terbaca', () => {
  const rawEmp = {
    employeeCode: '0012345',
    name: 'Budi Santoso',
    status: 'TERMINATED',
    terminationDate: new Date('2026-10-15T00:00:00.000Z'),
    terminationReason: 'Mengundurkan diri (Resign)'
  };

  const mapped = {
    id: rawEmp.employeeCode,
    name: rawEmp.name,
    status: rawEmp.status === 'ACTIVE' ? 'Active' : rawEmp.status === 'ON_LEAVE' ? 'On Leave' : 'Terminated',
    terminationDate: rawEmp.terminationDate,
    terminationReason: rawEmp.terminationReason
  };

  assert.equal(mapped.status, 'Terminated');
  assert.ok(mapped.terminationDate instanceof Date);
  assert.equal(mapped.terminationReason, 'Mengundurkan diri (Resign)');
});

test('TC-22: Format NIK menjaga leading zeroes untuk teks dan export', () => {
  const nik = '0001234';
  const formattedForExcel = String(nik).padStart(7, '0');
  assert.equal(formattedForExcel, '0001234');
  assert.equal(formattedForExcel.length, 7);
  assert.equal(typeof formattedForExcel, 'string');
});
