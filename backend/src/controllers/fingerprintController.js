/**
 * Fingerprint Management Controller
 * Handles device user management, fingerprint enrollment & push operations
 */

const prisma = require('../prismaClient');
const zkHelper = require('../utils/zkHelper');
const deviceSync = require('../utils/deviceSync');
const { recordAuditLog } = require('./auditLogController');

const { handleControllerError } = require('../middleware/validate');

/**
 * Normalisasi nama untuk perbandingan mesin ZKTeco (terpotong maks 24 karakter) vs nama lengkap DB.
 */
const normalizePersonName = (str) => String(str || '')
  .toLowerCase()
  .replace(/[^a-z0-9\s]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

/**
 * Skor kecocokan nama mesin vs nama karyawan DB (0.0 - 1.0).
 * Menangani pemotongan 24 karakter khas ZKTeco (mis. "Friska Amelia Nur Apriy" -> "Friska Amelia Nur Apriyani").
 */
const computeNameMatchScore = (machineName, empName) => {
  const m = normalizePersonName(machineName);
  const e = normalizePersonName(empName);
  if (!m || !e) return 0;
  if (m === e) return 1.0;
  // ZKTeco sering memotong nama di karakter 20-24
  if (m.length >= 6 && e.startsWith(m)) return 0.98;
  if (e.length >= 6 && m.startsWith(e)) return 0.95;

  const mTokens = m.split(' ').filter(Boolean);
  const eTokens = e.split(' ').filter(Boolean);
  if (mTokens.length === 0 || eTokens.length === 0) return 0;

  let matched = 0;
  for (let i = 0; i < mTokens.length; i++) {
    const mt = mTokens[i];
    const isLastToken = i === mTokens.length - 1;
    const hit = eTokens.some(et => {
      if (et === mt) return true;
      // Token terakhir mesin mungkin terpotong (mis. "apriy" vs "apriyani")
      if (isLastToken && mt.length >= 3 && et.startsWith(mt)) return true;
      // Inisial 1 huruf (mis. "m" vs "muhamad")
      if (mt.length === 1 && et.startsWith(mt)) return true;
      return false;
    });
    if (hit) matched++;
  }

  const recallMachine = matched / mTokens.length;
  const recallEmp = matched / eTokens.length;
  // Jika semua kata dari nama mesin (yang terpotong) cocok dengan nama DB dan minimal 2 kata cocok (atau 1 kata penuh >= 4 huruf)
  if (recallMachine === 1 && (matched >= 2 || (mTokens.length === 1 && m.length >= 4 && recallEmp >= 0.5))) {
    return 0.9;
  }
  return (recallMachine * 0.65) + (recallEmp * 0.35);
};

/**
 * Cari kandidat karyawan aktif terbaik di DB berdasarkan nama di mesin.
 */
const findBestEmployeeByMachineName = (machineName, activeEmployees) => {
  const m = normalizePersonName(machineName);
  if (!m || m.length < 3 || /^\d+$/.test(m)) return null;

  let best = null;
  let bestScore = 0;
  let secondScore = 0;

  for (const emp of activeEmployees) {
    const score = computeNameMatchScore(machineName, emp.name);
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = emp;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  // Harus cukup yakin (>= 0.8) dan tidak ambigu dengan karyawan lain
  if (!best || bestScore < 0.8) return null;
  if (secondScore >= bestScore - 0.05 && secondScore >= 0.8) return null;
  return { employee: best, score: bestScore };
};

// ============================================================
// GET DEVICE DETAIL (Users on device + info)
// ============================================================
const getDeviceDetail = async (req, res) => {
  const { id } = req.params;
  
  try {
    const device = await prisma.device.findUnique({ 
      where: { id: parseInt(id) },
      include: { 
        deviceUsers: { 
          include: { employee: { select: { id: true, name: true, employeeCode: true, department: { select: { name: true } } } } } 
        }
      }
    });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    let deviceInfo = null;
    let machineUsers = [];

    try {
      await deviceSync.withDeviceLock(device.ipAddress, async () => {
        const zk = await zkHelper.createConnection(device.ipAddress, device.port);
        try {
          deviceInfo = await zkHelper.getDeviceInfo(zk);
          const usersResult = await zkHelper.getUsersReliable(zk);
          machineUsers = usersResult?.data || [];
        } finally {
          await zkHelper.safeDisconnect(zk);
        }
      });
    } catch (connErr) {
      console.log(`[FP] Cannot connect to device ${device.name}: ${connErr.message}`);
    }

    // Self-heal Employee.fingerPrintId yang kosong bila punya DeviceUser.acNo valid & unik
    await deviceSync.healMissingFingerPrintIds();

    // Cross-reference machine users with DB employees (deteksi duplikat PIN & salah link nama)
    const employees = await prisma.employee.findMany({
      select: { id: true, name: true, employeeCode: true, fingerPrintId: true, status: true, department: { select: { name: true } } }
    });
    const activeEmployees = employees.filter(e => e.status !== 'TERMINATED');

    const empListByFP = {};
    const empByCode = {};
    employees.forEach(e => {
      if (e.fingerPrintId) {
        const key = e.fingerPrintId.trim();
        if (!empListByFP[key]) empListByFP[key] = [];
        empListByFP[key].push(e);
      }
      if (e.employeeCode) empByCode[e.employeeCode.trim()] = e;
    });

    let conflictCount = 0;

    const enrichedUsers = machineUsers.map(mu => {
      const pinStr = String(mu.userId).trim();
      const fpCandidates = empListByFP[pinStr] || [];
      const activeFpCandidates = fpCandidates.filter(c => c.status !== 'TERMINATED');
      const isDuplicatePin = activeFpCandidates.length > 1;

      // Pilih kandidat terbaik: prioritaskan yang aktif dan namanya paling cocok dengan nama mesin
      let emp = null;
      const pool = activeFpCandidates.length > 0 ? activeFpCandidates : fpCandidates;
      if (pool.length === 1) {
        emp = pool[0];
      } else if (pool.length > 1) {
        emp = pool
          .slice()
          .sort((a, b) => computeNameMatchScore(mu.name, b.name) - computeNameMatchScore(mu.name, a.name))[0];
      } else if (empByCode[pinStr]) {
        emp = empByCode[pinStr];
      }

      const normMachine = normalizePersonName(mu.name);
      const matchScore = emp && normMachine.length >= 3 && !/^\d+$/.test(normMachine)
        ? computeNameMatchScore(mu.name, emp.name)
        : 1;
      const isNameMismatch = !!(emp && normMachine.length >= 3 && !/^\d+$/.test(normMachine) && matchScore < 0.45);

      let suggestedEmployee = null;
      if (isNameMismatch || !emp) {
        const best = findBestEmployeeByMachineName(mu.name, activeEmployees);
        if (best && (!emp || best.employee.id !== emp.id)) {
          suggestedEmployee = {
            id: best.employee.id,
            name: best.employee.name,
            employeeCode: best.employee.employeeCode,
            currentFingerPrintId: best.employee.fingerPrintId || null,
            score: Number(best.score.toFixed(2))
          };
        }
      }

      if (isNameMismatch || isDuplicatePin) conflictCount++;

      return {
        uid: mu.uid,
        userId: mu.userId,
        name: mu.name,
        role: mu.role,
        cardno: mu.cardno,
        linked: !!emp,
        isNameMismatch,
        isDuplicatePin,
        duplicateEmployees: isDuplicatePin
          ? activeFpCandidates.map(c => ({ id: c.id, name: c.name, employeeCode: c.employeeCode }))
          : [],
        suggestedEmployee,
        employee: emp ? { id: emp.id, name: emp.name, employeeCode: emp.employeeCode, department: emp.department?.name } : null
      };
    });

    res.json({ 
      success: true, 
      data: { 
        device, 
        deviceInfo, 
        machineUsers: enrichedUsers,
        conflictCount,
        dbUserCount: device.deviceUsers.length
      } 
    });
  } catch (err) {
    console.error('[FP] getDeviceDetail error:', err);
    handleControllerError(res, err, 'fingerprintController');
  }
};

// ============================================================
// PUSH USERS TO DEVICE (Write employee + fingerprints to device)
// ============================================================
const pushUsersToDevice = async (req, res) => {
  const { id } = req.params; // device id
  const { employeeIds } = req.body;
  
  if (!employeeIds || employeeIds.length === 0) {
    return res.status(400).json({ success: false, message: 'Tidak ada karyawan yang dipilih' });
  }

  try {
    const device = await prisma.device.findUnique({ where: { id: parseInt(id) } });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    const employees = await prisma.employee.findMany({
      where: { id: { in: employeeIds.map(Number) } },
      include: { fingerTemplates: true }
    });

    const results = [];

    await deviceSync.withDeviceLock(device.ipAddress, async () => {
      const zk = await zkHelper.createConnection(device.ipAddress, device.port);
      try {
        // Get existing users to determine next available UID
        const existingUsers = await zkHelper.getUsersReliable(zk);
        const existingUids = new Set((existingUsers?.data || []).map(u => u.uid));
        
        let nextUid = 1;
        while (existingUids.has(nextUid)) nextUid++;

        for (const emp of employees) {
          let pinStr = String(emp.fingerPrintId || '').trim();
          // Protokol 72-byte ZKTeco membatasi userId (PIN/AC No.) maksimal 9 karakter ASCII.
          // Jika fingerPrintId kosong atau > 9 karakter (mis. NIK 10 digit), gunakan ID internal karyawan (<= 9 digit) dan simpan ke DB.
          if (!pinStr || pinStr.length > 9) {
            pinStr = String(emp.id);
            await prisma.employee.update({
              where: { id: emp.id },
              data: { fingerPrintId: pinStr }
            });
          }
          
          try {
            // Check if user already on device
            let uid;
            const existingMachineUser = (existingUsers?.data || []).find(
              u => String(u.userId).trim() === pinStr.trim()
            );
            
            if (existingMachineUser) {
              uid = existingMachineUser.uid;
            } else {
              uid = nextUid;
              nextUid++;
              while (existingUids.has(nextUid)) nextUid++;
            }
            
            // Step 1: Write user info to device
            await zkHelper.setUser(zk, uid, pinStr, emp.name, '', 0, 0);
            
            // Step 2: Write fingerprint templates (if any in our DB)
            let fpPushed = 0;
            for (const ft of emp.fingerTemplates) {
              try {
                await zkHelper.uploadFingerTemplate(zk, uid, ft.fingerId, ft.templateData, 1);
                fpPushed++;
              } catch (fpErr) {
                console.log(`[FP] Failed to push template finger ${ft.fingerId} for ${emp.name}: ${fpErr.message}`);
              }
            }
            
            // Step 3: Update DeviceUser record in DB
            await prisma.deviceUser.upsert({
              where: { deviceId_employeeId: { deviceId: device.id, employeeId: emp.id } },
              create: { deviceId: device.id, employeeId: emp.id, uid, acNo: pinStr, fpCount: fpPushed },
              update: { uid, acNo: pinStr, fpCount: fpPushed, syncedAt: new Date() }
            });

            results.push({ employeeId: emp.id, name: emp.name, success: true, uid, fpPushed });
          } catch (empErr) {
            results.push({ employeeId: emp.id, name: emp.name, success: false, error: empErr.message });
          }
        }
      } finally {
        await zkHelper.safeDisconnect(zk);
      }
    });

    const successCount = results.filter(r => r.success).length;

    await recordAuditLog({
      userId: req.user.id,
      username: req.user.username,
      role: req.user.role,
      action: 'SYNC',
      entity: 'Device',
      entityId: device.id,
      details: JSON.stringify({
        message: `Pushed users to device ${device.name}`,
        totalRequested: employees.length,
        successCount,
        results: results.map(r => ({ name: r.name, success: r.success, fpPushed: r.fpPushed }))
      }),
      ipAddress: req.ip
    });

    res.json({ 
      success: true, 
      message: `${successCount}/${employees.length} karyawan berhasil di-push ke mesin ${device.name}`,
      data: results 
    });
  } catch (err) {
    console.error('[FP] pushUsersToDevice error:', err);
    handleControllerError(res, err, 'fingerprintController');
  }
};

// ============================================================
// PULL TEMPLATES FROM DEVICE (Read FP templates, save to DB)
// ============================================================
const pullTemplatesFromDevice = async (req, res) => {
  const { id } = req.params; // device id
  const { uids } = req.body; // optional filter: only specific uids

  try {
    const device = await prisma.device.findUnique({ where: { id: parseInt(id) } });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    let templates = [];
    let machineUsers = [];

    await deviceSync.withDeviceLock(device.ipAddress, async () => {
      const zk = await zkHelper.createConnection(device.ipAddress, device.port);
      try {
        const usersResult = await zkHelper.getUsersReliable(zk);
        machineUsers = usersResult?.data || [];
        
        templates = await zkHelper.readAllTemplates(zk);
      } finally {
        await zkHelper.safeDisconnect(zk);
      }
    });

    if (templates.length === 0) {
      return res.json({ success: true, message: 'Tidak ada template sidik jari di mesin', data: { saved: 0 } });
    }

    // Cross-reference UIDs with employees
    const employees = await prisma.employee.findMany({
      select: { id: true, employeeCode: true, fingerPrintId: true }
    });

    const empByFP = {};
    const empByCode = {};
    employees.forEach(e => {
      if (e.fingerPrintId) empByFP[e.fingerPrintId.trim()] = e;
      if (e.employeeCode) empByCode[e.employeeCode.trim()] = e;
    });

    // Map machine UID -> userId (PIN)
    const uidToPin = {};
    machineUsers.forEach(mu => { uidToPin[mu.uid] = String(mu.userId).trim(); });

    let savedCount = 0;
    let skippedCount = 0;

    for (const tpl of templates) {
      if (uids && uids.length > 0 && !uids.includes(tpl.uid)) continue;

      const pin = uidToPin[tpl.uid];
      if (!pin) { skippedCount++; continue; }

      const emp = empByFP[pin] || empByCode[pin];
      if (!emp) { skippedCount++; continue; }

      try {
        await prisma.fingerTemplate.upsert({
          where: { employeeId_fingerId: { employeeId: emp.id, fingerId: tpl.fingerId } },
          create: {
            employeeId: emp.id,
            fingerId: tpl.fingerId,
            templateData: tpl.template,
            templateSize: tpl.size,
            enrolledFrom: device.id
          },
          update: {
            templateData: tpl.template,
            templateSize: tpl.size,
            enrolledFrom: device.id,
            enrolledAt: new Date()
          }
        });
        savedCount++;
      } catch (saveErr) {
        console.log(`[FP] Failed to save template for emp ${emp.id} finger ${tpl.fingerId}: ${saveErr.message}`);
      }
    }

    await recordAuditLog({
      userId: req.user.id,
      username: req.user.username,
      role: req.user.role,
      action: 'SYNC',
      entity: 'Device',
      entityId: device.id,
      details: JSON.stringify({
        message: `Pulled templates from device ${device.name}`,
        savedCount,
        skippedCount,
        totalOnDevice: templates.length
      }),
      ipAddress: req.ip
    });

    res.json({
      success: true,
      message: `${savedCount} template berhasil ditarik, ${skippedCount} dilewati (unlinked)`,
      data: { saved: savedCount, skipped: skippedCount, totalOnDevice: templates.length }
    });
  } catch (err) {
    console.error('[FP] pullTemplatesFromDevice error:', err);
    handleControllerError(res, err, 'fingerprintController');
  }
};

// ============================================================
// DELETE USER FROM DEVICE
// ============================================================
const deleteUserFromDevice = async (req, res) => {
  const { id, uid } = req.params; // device id, machine uid
  
  try {
    const device = await prisma.device.findUnique({ where: { id: parseInt(id) } });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    await deviceSync.withDeviceLock(device.ipAddress, async () => {
      const zk = await zkHelper.createConnection(device.ipAddress, device.port);
      try {
        await zkHelper.deleteUser(zk, parseInt(uid));
      } finally {
        await zkHelper.safeDisconnect(zk);
      }
    });

    // Remove DeviceUser record by uid
    await prisma.deviceUser.deleteMany({ 
      where: { deviceId: device.id, uid: parseInt(uid) } 
    });

    await recordAuditLog({
      userId: req.user.id,
      username: req.user.username,
      role: req.user.role,
      action: 'DELETE',
      entity: 'DeviceUser',
      entityId: device.id,
      details: JSON.stringify({
        message: `Deleted user uid ${uid} from device ${device.name}`,
        uid: parseInt(uid),
        device: device.name
      }),
      ipAddress: req.ip
    });

    res.json({ success: true, message: `User uid ${uid} berhasil dihapus dari mesin` });
  } catch (err) {
    console.error('[FP] deleteUserFromDevice error:', err);
    handleControllerError(res, err, 'fingerprintController');
  }
};

// ============================================================
// GET EMPLOYEE FINGERPRINT INFO (Templates stored in DB)
// ============================================================
const getEmployeeTemplates = async (req, res) => {
  const { empId } = req.params;
  
  try {
    const templates = await prisma.fingerTemplate.findMany({
      where: { employeeId: parseInt(empId) },
      select: { id: true, fingerId: true, templateSize: true, enrolledAt: true, enrolledFrom: true }
    });

    const deviceUsers = await prisma.deviceUser.findMany({
      where: { employeeId: parseInt(empId) },
      include: { device: { select: { id: true, name: true, ipAddress: true } } }
    });

    res.json({
      success: true,
      data: {
        fingerCount: templates.length,
        templates,
        enrolledDevices: deviceUsers
      }
    });
  } catch (err) {
    handleControllerError(res, err, 'fingerprintController');
  }
};

// ============================================================
// GET ALL EMPLOYEES WITH FP STATUS (For push page)
// ============================================================
const getEmployeesWithFPStatus = async (req, res) => {
  try {
    const { search } = req.query;
    const where = {
      status: 'ACTIVE',
      AND: [
        {
          OR: [
            { employmentStatus: null },
            { employmentStatus: { notIn: ['HARIAN', 'Harian', 'BHL', 'DAILY', 'harian', 'bhl', 'daily'] } }
          ]
        },
        {
          OR: [
            { salaryCategory: null },
            { salaryCategory: { notIn: ['HARIAN', 'Harian', 'BHL', 'DAILY', 'harian', 'bhl', 'daily'] } }
          ]
        }
      ]
    };

    if (search) {
      where.AND.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { employeeCode: { contains: search, mode: 'insensitive' } }
        ]
      });
    }

    const employees = await prisma.employee.findMany({
      where,
      select: {
        id: true, name: true, employeeCode: true, fingerPrintId: true,
        department: { select: { name: true } },
        shift: { select: { name: true } },
        _count: { select: { fingerTemplates: true, deviceUsers: true } }
      },
      orderBy: { name: 'asc' }
    });

    res.json({ success: true, data: employees });
  } catch (err) {
    handleControllerError(res, err, 'fingerprintController');
  }
};

// Helper for next employee code
async function getNextEmployeeCode() {
  const allEmployees = await prisma.employee.findMany({
    select: { employeeCode: true },
    orderBy: { id: 'desc' }
  });
  
  let maxCode = 0;
  for (const emp of allEmployees) {
    const code = emp.employeeCode || '';
    const numericPart = parseInt(code.replace(/\D/g, ''), 10);
    if (!isNaN(numericPart) && numericPart > maxCode) {
      maxCode = numericPart;
    }
  }
  
  return String(maxCode + 1);
}

// ============================================================
// LINK USER TO EMPLOYEE (1 koneksi tunggal + support re-link & sync mesin lama)
// ============================================================
const linkUserToEmployee = async (req, res) => {
  const { id, uid } = req.params; // device id, machine uid
  const { employeeId, syncOtherDevices = true } = req.body;

  try {
    const device = await prisma.device.findUnique({ where: { id: parseInt(id) } });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    const employee = await prisma.employee.findUnique({ where: { id: parseInt(employeeId) } });
    if (!employee) return res.status(404).json({ success: false, message: 'Employee not found' });

    const oldFingerId = (employee.fingerPrintId || '').trim();

    // Gunakan 1 koneksi tunggal di dalam mutex lock (hindari tabrakan dengan cron auto-sync)
    let mUser = null;
    let pulledTemplates = [];
    await deviceSync.withDeviceLock(device.ipAddress, async () => {
      const zk = await zkHelper.createConnection(device.ipAddress, device.port);
      try {
        const usersResult = await zkHelper.getUsersReliable(zk);
        const machineUsers = usersResult?.data || [];
        mUser = machineUsers.find(mu => mu.uid === parseInt(uid));
        if (!mUser) return;

        try {
          pulledTemplates = await zkHelper.getAllUserTemplates(zk, mUser.uid);
        } catch (tplErr) {
          console.warn(`[FP Link] Could not pull templates for uid ${uid}: ${tplErr.message}`);
        }
      } finally {
        await zkHelper.safeDisconnect(zk);
      }
    });

    if (!mUser) {
      return res.status(400).json({ success: false, message: 'User tidak ditemukan di mesin' });
    }

    const pinStr = String(mUser.userId).trim();

    // Cek apakah PIN ini sudah dihubungkan dengan karyawan LAIN
    const otherEmp = await prisma.employee.findFirst({
      where: {
        id: { not: employee.id },
        fingerPrintId: pinStr
      }
    });
    if (otherEmp) {
      return res.status(400).json({ success: false, message: `PIN/AC No. ${pinStr} sudah dihubungkan dengan karyawan lain (${otherEmp.name} - ${otherEmp.employeeCode})` });
    }

    // Step 1: Update Employee's fingerPrintId
    await prisma.employee.update({
      where: { id: employee.id },
      data: { fingerPrintId: pinStr }
    });

    // Step 2: Simpan template sidik jari yang ditarik
    let pulledFpCount = 0;
    for (const tpl of pulledTemplates) {
      await prisma.fingerTemplate.upsert({
        where: { employeeId_fingerId: { employeeId: employee.id, fingerId: tpl.fingerId } },
        create: {
          employeeId: employee.id,
          fingerId: tpl.fingerId,
          templateData: tpl.template,
          templateSize: tpl.template.length,
          enrolledFrom: device.id
        },
        update: {
          templateData: tpl.template,
          templateSize: tpl.template.length,
          enrolledFrom: device.id,
          enrolledAt: new Date()
        }
      });
      pulledFpCount++;
    }

    // Step 3: Hapus baris DeviceUser basi milik karyawan LAIN yang masih memakai PIN ini, lalu upsert untuk karyawan ini
    await prisma.deviceUser.deleteMany({
      where: { acNo: pinStr, NOT: { employeeId: employee.id } }
    });
    await prisma.deviceUser.upsert({
      where: { deviceId_employeeId: { deviceId: device.id, employeeId: employee.id } },
      create: { deviceId: device.id, employeeId: employee.id, uid: mUser.uid, acNo: pinStr, fpCount: pulledFpCount },
      update: { uid: mUser.uid, acNo: pinStr, fpCount: pulledFpCount, syncedAt: new Date() }
    });

    // Step 4: Jika karyawan sebelumnya punya Finger ID lama berbeda & syncOtherDevices aktif,
    // sinkronkan PIN baru ini ke mesin-mesin sebelumnya (Opsi A, mengecualikan mesin ini)
    let otherDeviceSyncSummary = null;
    if (oldFingerId && oldFingerId !== pinStr && syncOtherDevices) {
      try {
        otherDeviceSyncSummary = await deviceSync.syncEmployeeFingerIdToDevices(
          employee,
          oldFingerId,
          pinStr,
          { excludeDeviceId: device.id }
        );
      } catch (syncErr) {
        console.warn(`[FP Link] Failed syncing other devices for emp ${employee.id}: ${syncErr.message}`);
      }
    }

    // Step 5: Audit Log
    await recordAuditLog({
      userId: req.user.id,
      username: req.user.username,
      role: req.user.role,
      action: 'UPDATE',
      entity: 'DeviceUser',
      entityId: device.id,
      details: JSON.stringify({
        message: `Linked machine user uid ${uid} to employee ${employee.name}`,
        employeeId: employee.id,
        employeeName: employee.name,
        oldPin: oldFingerId || null,
        pin: pinStr,
        device: device.name,
        templatesPulled: pulledFpCount,
        otherDeviceSyncSummary
      }),
      ipAddress: req.ip
    });

    res.json({ 
      success: true, 
      message: `Karyawan ${employee.name} berhasil dihubungkan ke PIN ${pinStr}${oldFingerId && oldFingerId !== pinStr ? ` (sebelumnya ${oldFingerId})` : ''}. ${pulledFpCount} template sidik jari ditarik.`,
      otherDeviceSyncSummary
    });
  } catch (err) {
    console.error('[FP] linkUserToEmployee error:', err);
    handleControllerError(res, err, 'fingerprintController');
  }
};

// ============================================================
// UNLINK USER FROM EMPLOYEE (Hanya putuskan di DB, TIDAK hapus di mesin)
// ============================================================
const unlinkUserFromEmployee = async (req, res) => {
  const { id, uid } = req.params;
  const { pin, employeeId } = req.body || {};

  try {
    const deviceId = parseInt(id, 10);
    const targetUid = parseInt(uid, 10);
    const device = await prisma.device.findUnique({ where: { id: deviceId } });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    const du = await prisma.deviceUser.findFirst({
      where: { deviceId, uid: targetUid },
      include: { employee: { select: { id: true, name: true, employeeCode: true, fingerPrintId: true } } }
    });

    let targetEmp = du?.employee || null;
    if (!targetEmp && employeeId) {
      targetEmp = await prisma.employee.findUnique({
        where: { id: parseInt(employeeId, 10) },
        select: { id: true, name: true, employeeCode: true, fingerPrintId: true }
      });
    }
    if (!targetEmp && pin) {
      targetEmp = await prisma.employee.findFirst({
        where: { fingerPrintId: String(pin).trim() },
        select: { id: true, name: true, employeeCode: true, fingerPrintId: true }
      });
    }

    if (!targetEmp) {
      return res.status(404).json({ success: false, message: 'Tautan karyawan untuk user mesin ini tidak ditemukan.' });
    }

    await prisma.deviceUser.deleteMany({
      where: { deviceId, OR: [{ uid: targetUid }, { employeeId: targetEmp.id }] }
    });

    const pinToClear = String(pin || du?.acNo || '').trim();
    if (pinToClear && String(targetEmp.fingerPrintId || '').trim() === pinToClear) {
      await prisma.employee.update({
        where: { id: targetEmp.id },
        data: { fingerPrintId: null }
      });
    }

    await recordAuditLog({
      userId: req.user.id,
      username: req.user.username,
      role: req.user.role,
      action: 'UPDATE',
      entity: 'DeviceUser',
      entityId: deviceId,
      details: JSON.stringify({
        message: `Unlinked machine user uid ${targetUid} (PIN ${pinToClear}) from employee ${targetEmp.name} without deleting machine data`,
        employeeId: targetEmp.id,
        employeeName: targetEmp.name,
        pin: pinToClear,
        device: device.name
      }),
      ipAddress: req.ip
    });

    res.json({
      success: true,
      message: `Tautan ${targetEmp.name} dari PIN ${pinToClear || targetUid} berhasil diputuskan (sidik jari di mesin tetap utuh).`
    });
  } catch (err) {
    console.error('[FP] unlinkUserFromEmployee error:', err);
    handleControllerError(res, err, 'fingerprintController');
  }
};

// ============================================================
// UPDATE MACHINE USER (Edit PIN & Nama langsung di mesin + DB)
// ============================================================
const updateMachineUser = async (req, res) => {
  const { id, uid } = req.params;
  const { newPin, newName, syncOtherDevices = true } = req.body || {};

  try {
    const deviceId = parseInt(id, 10);
    const targetUid = parseInt(uid, 10);
    const device = await prisma.device.findUnique({ where: { id: deviceId } });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    const fmt = deviceSync.validateFingerIdFormat(newPin);
    if (!fmt.valid || !fmt.value) {
      return res.status(400).json({ success: false, message: fmt.message || 'PIN/No. AC baru wajib diisi (maks 9 karakter).' });
    }
    const cleanNewPin = fmt.value;

    let oldPin = '';
    let updatedName = '';
    let conflictOnMachine = null;
    let notFound = false;

    // Step 1: Periksa user di mesin & validasi konflik di mesin
    let targetMachineUser = null;
    await deviceSync.withDeviceLock(device.ipAddress, async () => {
      const zk = await zkHelper.createConnection(device.ipAddress, device.port);
      try {
        const usersResult = await zkHelper.getUsersReliable(zk);
        const machineUsers = usersResult?.data || [];
        targetMachineUser = machineUsers.find(mu => mu.uid === targetUid);
        if (!targetMachineUser) {
          notFound = true;
          return;
        }
        oldPin = String(targetMachineUser.userId).trim();

        conflictOnMachine = machineUsers.find(
          mu => String(mu.userId).trim() === cleanNewPin && mu.uid !== targetUid
        );
        if (conflictOnMachine) return;

        // Cek konflik di DB sebelum menulis ke mesin
        const linkedDu = await prisma.deviceUser.findFirst({ where: { deviceId, uid: targetUid } });
        const linkedEmp = linkedDu
          ? await prisma.employee.findUnique({ where: { id: linkedDu.employeeId } })
          : await prisma.employee.findFirst({ where: { fingerPrintId: oldPin } });

        const dbClash = await prisma.employee.findFirst({
          where: {
            fingerPrintId: cleanNewPin,
            ...(linkedEmp ? { NOT: { id: linkedEmp.id } } : {})
          },
          select: { name: true, employeeCode: true }
        });
        if (dbClash) {
          conflictOnMachine = { isDbConflict: true, name: `${dbClash.name} (${dbClash.employeeCode})` };
          return;
        }

        updatedName = (newName !== undefined && String(newName).trim() !== '')
          ? String(newName).trim()
          : (targetMachineUser.name || linkedEmp?.name || '');

        await zkHelper.setUser(
          zk,
          targetUid,
          cleanNewPin,
          updatedName,
          targetMachineUser.password || '',
          targetMachineUser.role || 0,
          targetMachineUser.cardno || 0
        );
      } finally {
        await zkHelper.safeDisconnect(zk);
      }
    });

    if (notFound) {
      return res.status(404).json({ success: false, message: `User UID ${targetUid} tidak ditemukan di mesin.` });
    }
    if (conflictOnMachine) {
      if (conflictOnMachine.isDbConflict) {
        return res.status(400).json({ success: false, message: `PIN ${cleanNewPin} sudah digunakan di database oleh karyawan: ${conflictOnMachine.name}.` });
      }
      return res.status(400).json({ success: false, message: `PIN ${cleanNewPin} sudah dipakai di mesin ini oleh UID ${conflictOnMachine.uid} (${conflictOnMachine.name || 'Tanpa Nama'}).` });
    }

    // Step 2: Jika user ini terhubung dengan karyawan di DB, perbarui Employee & DeviceUser + sinkronkan mesin lama lain
    const linkedDu = await prisma.deviceUser.findFirst({ where: { deviceId, uid: targetUid } });
    const linkedEmp = linkedDu
      ? await prisma.employee.findUnique({ where: { id: linkedDu.employeeId } })
      : (oldPin ? await prisma.employee.findFirst({ where: { fingerPrintId: oldPin } }) : null);

    let otherDeviceSyncSummary = null;
    if (linkedEmp) {
      await prisma.employee.update({
        where: { id: linkedEmp.id },
        data: { fingerPrintId: cleanNewPin }
      });
      await prisma.deviceUser.upsert({
        where: { deviceId_employeeId: { deviceId, employeeId: linkedEmp.id } },
        create: { deviceId, employeeId: linkedEmp.id, uid: targetUid, acNo: cleanNewPin, fpCount: linkedDu?.fpCount || 0 },
        update: { uid: targetUid, acNo: cleanNewPin, syncedAt: new Date() }
      });

      if (oldPin && oldPin !== cleanNewPin && syncOtherDevices) {
        otherDeviceSyncSummary = await deviceSync.syncEmployeeFingerIdToDevices(
          linkedEmp,
          oldPin,
          cleanNewPin,
          { excludeDeviceId: deviceId }
        );
      }
    }

    await recordAuditLog({
      userId: req.user.id,
      username: req.user.username,
      role: req.user.role,
      action: 'UPDATE',
      entity: 'DeviceUser',
      entityId: deviceId,
      details: JSON.stringify({
        message: `Updated machine user uid ${targetUid} on ${device.name}: PIN ${oldPin} -> ${cleanNewPin}`,
        uid: targetUid,
        oldPin,
        newPin: cleanNewPin,
        newName: updatedName,
        linkedEmployee: linkedEmp ? `${linkedEmp.name} (${linkedEmp.employeeCode})` : null,
        otherDeviceSyncSummary
      }),
      ipAddress: req.ip
    });

    res.json({
      success: true,
      message: `Data mesin UID ${targetUid} berhasil diperbarui (${oldPin} → ${cleanNewPin}, sidik jari utuh).`,
      otherDeviceSyncSummary
    });
  } catch (err) {
    console.error('[FP] updateMachineUser error:', err);
    handleControllerError(res, err, 'fingerprintController');
  }
};

// ============================================================
// START REMOTE ENROLLMENT
// ============================================================
const startDeviceEnrollment = async (req, res) => {
  const { id } = req.params; // device id
  const { employeeId, fingerId } = req.body;

  try {
    const device = await prisma.device.findUnique({ where: { id: parseInt(id) } });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    const employee = await prisma.employee.findUnique({ where: { id: parseInt(employeeId) } });
    if (!employee) return res.status(404).json({ success: false, message: 'Employee not found' });

    // Step 1: Check if employee has DeviceUser for this device
    let deviceUser = await prisma.deviceUser.findUnique({
      where: { deviceId_employeeId: { deviceId: device.id, employeeId: employee.id } }
    });

    let uid, pinStr;
    await deviceSync.withDeviceLock(device.ipAddress, async () => {
      const zk = await zkHelper.createConnection(device.ipAddress, device.port);

      try {
        if (deviceUser) {
          uid = deviceUser.uid;
          pinStr = deviceUser.acNo;
        } else {
          // Find if user already exists on device under fingerPrintId or employeeCode
          const existingUsers = await zkHelper.getUsersReliable(zk);
          pinStr = (employee.fingerPrintId || '').trim();
          if (!pinStr || pinStr.length > 9) {
            const codeCandidate = (employee.employeeCode || '').trim();
            pinStr = (codeCandidate && codeCandidate.length <= 9) ? codeCandidate : String(employee.id);
            await prisma.employee.update({
              where: { id: employee.id },
              data: { fingerPrintId: pinStr }
            });
          }

          const existingMachineUser = (existingUsers?.data || []).find(
            u => String(u.userId).trim() === pinStr
          );

          if (existingMachineUser) {
            uid = existingMachineUser.uid;
          } else {
            // Find next available UID
            const existingUids = new Set((existingUsers?.data || []).map(u => u.uid));
            let nextUid = 1;
            while (existingUids.has(nextUid)) nextUid++;
            uid = nextUid;

            // Register user on device
            await zkHelper.setUser(zk, uid, pinStr, employee.name, '', 0, 0);
          }

          // Create DeviceUser in DB
          deviceUser = await prisma.deviceUser.upsert({
            where: { deviceId_employeeId: { deviceId: device.id, employeeId: employee.id } },
            create: { deviceId: device.id, employeeId: employee.id, uid, acNo: pinStr, fpCount: 0 },
            update: { uid, acNo: pinStr, syncedAt: new Date() }
          });
        }

        // Step 2: Trigger enrollment mode on machine
        await zkHelper.startEnroll(zk, uid, parseInt(fingerId));
      } finally {
        await zkHelper.safeDisconnect(zk);
      }
    });

    res.json({
      success: true,
      message: `Mesin ${device.name} siap! Silakan tempelkan sidik jari karyawan di sensor sebanyak 3 kali.`,
      data: { uid, acNo: pinStr }
    });
  } catch (err) {
    handleControllerError(res, err, 'fingerprintController.startDeviceEnrollment');
  }
};

// ============================================================
// VERIFY AND SAVE ENROLLMENT
// ============================================================
const verifyAndSaveEnrollment = async (req, res) => {
  const { id } = req.params;
  const { employeeId, fingerId } = req.body;

  try {
    const device = await prisma.device.findUnique({ where: { id: parseInt(id) } });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    const employee = await prisma.employee.findUnique({ where: { id: parseInt(employeeId) } });
    if (!employee) return res.status(404).json({ success: false, message: 'Employee not found' });

    const deviceUser = await prisma.deviceUser.findUnique({
      where: { deviceId_employeeId: { deviceId: device.id, employeeId: employee.id } }
    });

    if (!deviceUser) {
      return res.status(400).json({ success: false, message: 'User belum terdaftar di mesin ini. Silakan mulai registrasi dahulu.' });
    }

    let template = null;
    await deviceSync.withDeviceLock(device.ipAddress, async () => {
      const zk = await zkHelper.createConnection(device.ipAddress, device.port);
      try {
        template = await zkHelper.getFingerTemplate(zk, deviceUser.uid, parseInt(fingerId));
      } finally {
        await zkHelper.safeDisconnect(zk);
      }
    });

    if (!template || template.length === 0) {
      return res.status(400).json({ 
        success: false, 
        message: 'Template sidik jari tidak ditemukan di mesin. Karyawan mungkin belum menyelesaikan penempelan jari sebanyak 3 kali. Silakan coba lagi.' 
      });
    }

    // Save to FingerTemplate
    await prisma.fingerTemplate.upsert({
      where: { employeeId_fingerId: { employeeId: employee.id, fingerId: parseInt(fingerId) } },
      create: {
        employeeId: employee.id,
        fingerId: parseInt(fingerId),
        templateData: template,
        templateSize: template.length,
        enrolledFrom: device.id
      },
      update: {
        templateData: template,
        templateSize: template.length,
        enrolledFrom: device.id,
        enrolledAt: new Date()
      }
    });

    // Update DeviceUser fpCount
    const templatesCount = await prisma.fingerTemplate.count({
      where: { employeeId: employee.id }
    });

    await prisma.deviceUser.update({
      where: { id: deviceUser.id },
      data: { fpCount: templatesCount }
    });

    // Audit Log
    await recordAuditLog({
      userId: req.user.id,
      username: req.user.username,
      role: req.user.role,
      action: 'SYNC',
      entity: 'FingerTemplate',
      entityId: employee.id,
      details: JSON.stringify({
        message: `Fingerprint enrolled successfully via web wizard`,
        employeeName: employee.name,
        fingerId: parseInt(fingerId),
        device: device.name
      }),
      ipAddress: req.ip
    });

    res.json({
      success: true,
      message: `Sidik jari karyawan ${employee.name} berhasil diverifikasi dan disimpan ke database.`
    });
  } catch (err) {
    handleControllerError(res, err, 'fingerprintController.verifyAndSaveEnrollment');
  }
};

// ============================================================
// REPAIR DEVICE LINKS FROM MACHINE (Source of Truth = Machine)
// ============================================================
const repairDeviceLinks = async (req, res) => {
  const { id } = req.params;
  const preview = req.body?.preview !== false; // default preview=true

  try {
    const device = await prisma.device.findUnique({ where: { id: parseInt(id) } });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    let machineUsers = [];
    await deviceSync.withDeviceLock(device.ipAddress, async () => {
      const zk = await zkHelper.createConnection(device.ipAddress, device.port);
      try {
        const usersResult = await zkHelper.getUsersReliable(zk);
        machineUsers = usersResult?.data || [];
      } finally {
        await zkHelper.safeDisconnect(zk);
      }
    });

    if (machineUsers.length === 0) {
      return res.json({
        success: true,
        preview,
        message: 'Tidak ada user terbaca dari mesin.',
        data: { actions: [], repairedCount: 0, clearedWrongPinsCount: 0 }
      });
    }

    const activeEmployees = await prisma.employee.findMany({
      where: { status: { not: 'TERMINATED' } },
      select: { id: true, name: true, employeeCode: true, fingerPrintId: true }
    });

    // 1. Petakan setiap user mesin -> karyawan aktif yang cocok kuat berdasarkan NAMA MESIN
    const claimedPinToEmp = new Map(); // pinStr -> { employee, uid, machineName, score }
    const claimedEmpToPin = new Map(); // empId -> { pinStr, uid, machineName, score }

    for (const mu of machineUsers) {
      const pinStr = String(mu.userId || '').trim();
      const machineName = String(mu.name || '').trim();
      if (!pinStr || !machineName) continue;

      const best = findBestEmployeeByMachineName(machineName, activeEmployees);
      if (!best) continue;

      const prevClaim = claimedEmpToPin.get(best.employee.id);
      if (!prevClaim || best.score > prevClaim.score) {
        if (prevClaim) claimedPinToEmp.delete(prevClaim.pinStr);
        claimedEmpToPin.set(best.employee.id, { pinStr, uid: mu.uid, machineName, score: best.score });
        claimedPinToEmp.set(pinStr, { employee: best.employee, uid: mu.uid, machineName, score: best.score });
      }
    }

    const actions = [];

    // 2. Karyawan yang namanya cocok dengan user mesin, tapi fingerPrintId di DB salah / kosong
    for (const [empId, claim] of claimedEmpToPin.entries()) {
      const emp = activeEmployees.find(e => e.id === empId);
      if (!emp) continue;
      const oldPin = String(emp.fingerPrintId || '').trim();
      if (oldPin !== claim.pinStr) {
        actions.push({
          type: 'UPDATE_PIN',
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          employeeName: emp.name,
          oldPin: oldPin || null,
          newPin: claim.pinStr,
          uid: claim.uid,
          machineName: claim.machineName,
          reason: oldPin
            ? `PIN di DB (${oldPin}) tidak sesuai mesin; nama "${claim.machineName}" di mesin adalah PIN ${claim.pinStr}`
            : `Belum terhubung; nama "${claim.machineName}" di mesin adalah PIN ${claim.pinStr}`
        });
      }
    }

    // 3. Karyawan aktif yang memegang PIN yang di mesin sebenarnya milik ORANG LAIN (dan dirinya tidak ter-claim di PIN lain)
    const activeByPin = new Map();
    activeEmployees.forEach(e => {
      const fp = String(e.fingerPrintId || '').trim();
      if (!fp) return;
      if (!activeByPin.has(fp)) activeByPin.set(fp, []);
      activeByPin.get(fp).push(e);
    });

    for (const [pinStr, claim] of claimedPinToEmp.entries()) {
      const currentHolders = activeByPin.get(pinStr) || [];
      for (const holder of currentHolders) {
        if (holder.id === claim.employee.id) continue;
        // Jika holder sudah mendapat PIN baru yang benar di langkah #2, skip clear
        if (claimedEmpToPin.has(holder.id)) continue;
        actions.push({
          type: 'CLEAR_WRONG_PIN',
          employeeId: holder.id,
          employeeCode: holder.employeeCode,
          employeeName: holder.name,
          oldPin: pinStr,
          newPin: null,
          uid: null,
          machineName: claim.machineName,
          reason: `PIN ${pinStr} di mesin milik "${claim.machineName}" (${claim.employee.name}), bukan ${holder.name}`
        });
      }
    }

    const repairedCount = actions.filter(a => a.type === 'UPDATE_PIN').length;
    const clearedWrongPinsCount = actions.filter(a => a.type === 'CLEAR_WRONG_PIN').length;

    if (preview) {
      return res.json({
        success: true,
        preview: true,
        message: actions.length > 0
          ? `Ditemukan ${repairedCount} link PIN yang dapat diperbaiki dan ${clearedWrongPinsCount} PIN salah yang akan dilepas.`
          : 'Semua tautan PIN antara mesin dan database sudah sinkron.',
        data: { actions, repairedCount, clearedWrongPinsCount }
      });
    }

    // COMMIT MODE
    if (actions.length > 0) {
      await prisma.$transaction(async (tx) => {
        // Lepas dulu PIN salah agar tidak ada bentrok sementara
        for (const act of actions.filter(a => a.type === 'CLEAR_WRONG_PIN')) {
          await tx.employee.update({
            where: { id: act.employeeId },
            data: { fingerPrintId: null }
          });
          await tx.deviceUser.deleteMany({
            where: { deviceId: device.id, employeeId: act.employeeId }
          });
        }

        // Terapkan PIN yang benar sesuai mesin + bersihkan DeviceUser basi karyawan lain yang memegang PIN ini
        for (const act of actions.filter(a => a.type === 'UPDATE_PIN')) {
          await tx.employee.update({
            where: { id: act.employeeId },
            data: { fingerPrintId: act.newPin }
          });
          await tx.deviceUser.deleteMany({
            where: { acNo: act.newPin, NOT: { employeeId: act.employeeId } }
          });
          await tx.deviceUser.upsert({
            where: { deviceId_employeeId: { deviceId: device.id, employeeId: act.employeeId } },
            create: { deviceId: device.id, employeeId: act.employeeId, uid: act.uid, acNo: act.newPin, fpCount: 0 },
            update: { uid: act.uid, acNo: act.newPin, syncedAt: new Date() }
          });
        }
      });

      await recordAuditLog({
        userId: req.user.id,
        username: req.user.username,
        role: req.user.role,
        action: 'REPAIR_DEVICE_LINKS',
        entity: 'Device',
        entityId: device.id,
        details: JSON.stringify({
          deviceName: device.name,
          repairedCount,
          clearedWrongPinsCount,
          sample: actions.slice(0, 20)
        }),
        ipAddress: req.ip
      }).catch(() => {});
    }

    res.json({
      success: true,
      preview: false,
      message: `Perbaikan selesai: ${repairedCount} karyawan diperbarui PIN-nya sesuai mesin, ${clearedWrongPinsCount} tautan PIN salah dilepas.`,
      data: { actions, repairedCount, clearedWrongPinsCount }
    });
  } catch (err) {
    handleControllerError(res, err, 'fingerprintController.repairDeviceLinks');
  }
};

module.exports = {
  getDeviceDetail,
  pushUsersToDevice,
  pullTemplatesFromDevice,
  deleteUserFromDevice,
  getEmployeeTemplates,
  getEmployeesWithFPStatus,
  linkUserToEmployee,
  unlinkUserFromEmployee,
  updateMachineUser,
  startDeviceEnrollment,
  verifyAndSaveEnrollment,
  repairDeviceLinks
};
