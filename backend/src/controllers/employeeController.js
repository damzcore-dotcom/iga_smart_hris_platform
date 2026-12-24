const prisma = require('../prismaClient');
const bcrypt = require('bcryptjs');
const xlsx = require('xlsx');
const { recordAuditLog } = require('./auditLogController');

const { handleControllerError } = require('../middleware/validate');

// Deteksi karyawan harian/BHL secara konsisten (lewat employmentStatus ATAU salaryCategory)
const BHL_TOKENS = ['harian', 'bhl', 'daily'];
const isHarian = (employmentStatus, salaryCategory) => {
  const a = String(employmentStatus || '').toLowerCase().trim();
  const b = String(salaryCategory || '').toLowerCase().trim();
  return BHL_TOKENS.includes(a) || BHL_TOKENS.includes(b);
};

const getAll = async (req, res) => {
  try {
    const { search, dept, section, position, status, empStatus, page = 1, limit = 20, sortBy = 'createdAt', order = 'desc', locationId } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const where = {};
    const conditions = [];

    if (search) {
      conditions.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { employeeCode: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ]
      });
    }
    if (dept && dept !== 'All') {
      const deptList = dept.includes(',') ? dept.split(',').map(s => s.trim()).filter(Boolean) : [dept.trim()];
      if (deptList.length === 1) {
        where.department = { name: { equals: deptList[0], mode: 'insensitive' } };
      } else if (deptList.length > 1) {
        where.department = { name: { in: deptList, mode: 'insensitive' } };
      }
    }
    if (section && section !== 'All') where.section = { equals: section, mode: 'insensitive' };
    if (position && position !== 'All') where.position = { equals: position, mode: 'insensitive' };
    if (status && status !== 'All' && status !== 'ALL' && status !== '') {
      const normalizedStatus = status.trim().toUpperCase().replace(/\s+/g, '_');
      if (normalizedStatus === 'ACTIVE') {
        conditions.push({ status: 'ACTIVE', terminationDate: null });
      } else if (normalizedStatus === 'TERMINATED' || normalizedStatus === 'KELUAR') {
        conditions.push({
          OR: [
            { status: 'TERMINATED' },
            { terminationDate: { not: null } },
            { employmentStatus: { contains: 'KELUAR', mode: 'insensitive' } },
            { employmentStatus: { contains: 'OUT', mode: 'insensitive' } }
          ]
        });
      } else if (normalizedStatus === 'ON_LEAVE' || normalizedStatus === 'CUTI') {
        conditions.push({ status: 'ON_LEAVE', terminationDate: null });
      } else if (['ACTIVE', 'ON_LEAVE', 'TERMINATED'].includes(normalizedStatus)) {
        conditions.push({ status: normalizedStatus });
      }
    }

    if (empStatus && empStatus !== 'All') {
      conditions.push({ employmentStatus: { equals: empStatus, mode: 'insensitive' } });
    }

    if (locationId && locationId !== 'All' && locationId !== '') {
      conditions.push({
        OR: [
          { locationId: { equals: locationId } },
          { locationId: { startsWith: `${locationId},` } },
          { locationId: { endsWith: `,${locationId}` } },
          { locationId: { contains: `,${locationId},` } }
        ]
      });
    }

    if (req.query.excludeBhl === 'true') {
      if (!empStatus || empStatus === 'All') {
        conditions.push({
          NOT: {
            OR: ['HARIAN', 'BHL', 'DAILY'].map(v => ({
              employmentStatus: { equals: v, mode: 'insensitive' }
            }))
          }
        });
      }
      conditions.push({
        NOT: {
          OR: ['HARIAN', 'BHL', 'DAILY'].map(v => ({
            salaryCategory: { equals: v, mode: 'insensitive' }
          }))
        }
      });
    }

    if (req.query.onlyBhl === 'true') {
      conditions.push({
        OR: [
          { employmentStatus: { in: ['HARIAN', 'Harian', 'BHL', 'DAILY', 'harian', 'bhl', 'daily'] } },
          { salaryCategory: { in: ['HARIAN', 'Harian', 'BHL', 'DAILY', 'harian', 'bhl', 'daily'] } }
        ]
      });
    }

    if (req.query.noFingerprint === 'true') {
      conditions.push({
        OR: [
          { fingerPrintId: null },
          { fingerPrintId: '' }
        ]
      });
      conditions.push({
        status: 'ACTIVE',
        terminationDate: null
      });
    }

    if (req.query.noFace === 'true') {
      conditions.push({
        faceStatus: { not: 'ENROLLED' }
      });
      conditions.push({
        status: 'ACTIVE',
        terminationDate: null
      });
    }

    if (conditions.length > 0) {
      where.AND = conditions;
    }

    let orderBy = {};
    if (sortBy === 'dept') {
      orderBy = { department: { name: order } };
    } else {
      orderBy = { [sortBy]: order };
    }

    const [employees, total] = await Promise.all([
      prisma.employee.findMany({
        where,
        include: { department: true, shift: true, salary: true },
        skip,
        take: parseInt(limit),
        orderBy,
      }),
      prisma.employee.count({ where }),
    ]);

    const isLight = req.query.light === 'true';

    res.json({
      success: true,
      data: employees.map(emp => {
        const base = {
          id: emp.employeeCode,
          dbId: emp.id,
          name: emp.name,
          dept: emp.department?.name || 'No Dept',
          employeeCode: emp.employeeCode,
          department: emp.department,
          position: emp.position,
          section: emp.section,
          employmentStatus: emp.employmentStatus,
          salaryCategory: emp.salaryCategory,
          status: emp.status === 'ACTIVE' ? 'Active' : emp.status === 'ON_LEAVE' ? 'On Leave' : 'Terminated',
          dailyRate: emp.salary?.dailyRate || emp.salary?.baseSalary || 0,
          salary: emp.salary ? {
            employmentType: emp.salary.employmentType,
            bhlType: emp.salary.bhlType,
            bhlJobRateId: emp.salary.bhlJobRateId,
            dailyRate: emp.salary.dailyRate,
            baseSalary: emp.salary.baseSalary,
          } : null,
        };

        if (isLight) return base;

        return {
          ...base,
          email: emp.email,
          phone: emp.phone,
          division: emp.division,
          locationId: emp.locationId,
          idNumber: emp.idNumber,
          cardNo: emp.cardNo,
          verifyCode: emp.verifyCode,
          grade: emp.grade,
          contractDuration: emp.contractDuration,
          joinDate: emp.joinDate,
          contractEnd: emp.contractEnd,
          terminationDate: emp.terminationDate,
          terminationReason: emp.terminationReason,
          fingerPrintId: emp.fingerPrintId,
          faceId: emp.faceId,
          faceIdDisplay: emp.faceId || (emp.faceStatus === 'ENROLLED' ? 'Enrolled' : 'Pending'),
          faceStatus: emp.faceStatus,
          faceSamples: emp.faceSamples,
          faceEmbeddingV2: emp.faceEmbeddingV2,
          facePhoto: emp.facePhoto,
          bpjsTk: emp.bpjsTk,
          bpjsKesehatan: emp.bpjsKesehatan,
          bpjsKesehatanFaskes: emp.bpjsKesehatanFaskes,
          npwp: emp.npwp,
          ptkpStatus: emp.ptkpStatus,
          maritalStatus: emp.maritalStatus,
          kkNumber: emp.kkNumber,
          birthDate: emp.birthDate,
          birthPlace: emp.birthPlace,
          address: emp.address,
          education: emp.education,
          major: emp.major,
          religion: emp.religion,
          numberOfChildren: emp.numberOfChildren,
          fatherName: emp.fatherName,
          motherName: emp.motherName,
          spouseName: emp.spouseName,
          emergencyContact: emp.emergencyContact,
          notes: emp.notes,
          gender: emp.gender,
          bankName: emp.bankName,
          bankAccountNumber: emp.bankAccountNumber,
          profilePhoto: emp.profilePhoto,
          shift: emp.shift ? { id: emp.shift.id, name: emp.shift.name } : null,
          shiftId: emp.shiftId,
          leaveQuota: emp.leaveQuota,
          remainingLeave: emp.remainingLeave,
        };
      }),
      total,
      page: parseInt(page),
      totalPages: Math.ceil(total / parseInt(limit)),
    });
  } catch (err) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : (err.meta?.target || 'data');
      return res.status(400).json({ success: false, message: `Data duplikat pada kolom (${target}). Gunakan nilai lain.` });
    }
    handleControllerError(res, err, 'employeeController');
  }
};

const getById = async (req, res) => {
  try {
    const employee = await prisma.employee.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { department: true, shift: true },
    });
    if (!employee) return res.status(404).json({ success: false, message: 'Employee not found' });
    res.json({ success: true, data: employee });
  } catch (err) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : (err.meta?.target || 'data');
      return res.status(400).json({ success: false, message: `Data duplikat pada kolom (${target}). Gunakan nilai lain.` });
    }
    handleControllerError(res, err, 'employeeController');
  }
};

const create = async (req, res) => {
  try {
    const { name, email, dept, phone, position, ...rest } = req.body;
    if (!name || !dept) return res.status(400).json({ success: false, message: 'Name and department are required' });

    let department = await prisma.department.findUnique({ where: { name: dept } });
    if (!department) department = await prisma.department.create({ data: { name: dept } });

    // Auto-generate NIK based on last numeric sequence
    let employeeCode = rest.employeeCode?.trim();
    if (!employeeCode) {
      if (isHarian(rest.employmentStatus, rest.salaryCategory)) {
        const allBhl = await prisma.employee.findMany({ 
          where: { OR: [{ employmentStatus: 'HARIAN' }, { salaryCategory: 'HARIAN' }] }, 
          select: { employeeCode: true } 
        });
        const allBhlUsers = await prisma.user.findMany({
          where: { username: { startsWith: 'BHL-' } },
          select: { username: true }
        });
        
        let maxNum = 0;
        allBhl.forEach(emp => {
          const num = parseInt(emp.employeeCode.replace(/\D/g, ''));
          if (!isNaN(num) && num > maxNum) maxNum = num;
        });
        allBhlUsers.forEach(u => {
          const num = parseInt(u.username.replace(/\D/g, ''));
          if (!isNaN(num) && num > maxNum) maxNum = num;
        });
        
        employeeCode = `BHL-${String(maxNum + 1).padStart(4, '0')}`;
      } else {
        const allEmployees = await prisma.employee.findMany({ 
          where: { AND: [{ employmentStatus: { not: 'HARIAN' } }, { salaryCategory: { not: 'HARIAN' } }] },
          select: { employeeCode: true } 
        });
        const allUsers = await prisma.user.findMany({
          where: { NOT: { username: { startsWith: 'BHL-' } } },
          select: { username: true }
        });

        let maxNum = 0;
        allEmployees.forEach(emp => {
          const num = parseInt(emp.employeeCode.replace(/\D/g, ''));
          if (!isNaN(num) && num > maxNum) maxNum = num;
        });
        allUsers.forEach(u => {
          const num = parseInt(u.username.replace(/\D/g, ''));
          if (!isNaN(num) && num > maxNum) maxNum = num;
        });
        
        employeeCode = String(maxNum + 1);
      }
    }

    if (employeeCode) {
      const existingNik = await prisma.employee.findUnique({ where: { employeeCode } });
      if (existingNik) {
        return res.status(400).json({ success: false, message: `NIK ${employeeCode} sudah terdaftar di sistem.` });
      }
    }

    // Normalisasi ID Sidik Jari (No. AC), validasi format ZKTeco (<= 9 karakter), cegah duplikasi,
    // dan auto-generate jika dikosongkan agar karyawan baru siap langsung di-push ke mesin fingerprint.
    const { validateFingerIdFormat } = require('../utils/deviceSync');
    let fingerId = rest.fingerPrintId ? String(rest.fingerPrintId).trim() : '';
    if (fingerId) {
      const fmt = validateFingerIdFormat(fingerId);
      if (!fmt.valid) {
        return res.status(400).json({ success: false, message: fmt.message });
      }
      const [existingFinger, existingDeviceUser] = await Promise.all([
        prisma.employee.findFirst({ where: { fingerPrintId: fingerId }, select: { name: true, employeeCode: true } }),
        prisma.deviceUser.findFirst({ where: { acNo: fingerId }, include: { employee: { select: { name: true, employeeCode: true } } } })
      ]);
      if (existingFinger) {
        return res.status(400).json({ success: false, message: `ID Sidik Jari ${fingerId} sudah digunakan oleh karyawan: ${existingFinger.name} (${existingFinger.employeeCode}).` });
      }
      if (existingDeviceUser) {
        return res.status(400).json({ success: false, message: `ID Sidik Jari ${fingerId} sudah terdaftar di mesin milik ${existingDeviceUser.employee?.name || 'karyawan lain'}.` });
      }
    } else if (!isHarian(rest.employmentStatus, rest.salaryCategory)) {
      // Auto-assign Finger ID unik berikutnya (scan Employee.fingerPrintId & DeviceUser.acNo)
      const [allFpEmps, allDu] = await Promise.all([
        prisma.employee.findMany({
          where: { NOT: [{ fingerPrintId: null }, { fingerPrintId: '' }] },
          select: { fingerPrintId: true }
        }),
        prisma.deviceUser.findMany({ select: { acNo: true } })
      ]);
      let maxFp = 0;
      for (const e of allFpEmps) {
        const n = parseInt(String(e.fingerPrintId || '').trim(), 10);
        if (!isNaN(n) && n > maxFp && String(n).length <= 9) maxFp = n;
      }
      for (const d of allDu) {
        const n = parseInt(String(d.acNo || '').trim(), 10);
        if (!isNaN(n) && n > maxFp && String(n).length <= 9) maxFp = n;
      }
      fingerId = String(maxFp > 0 ? maxFp + 1 : 10001);
    }

    const defaultShift = await prisma.shift.findFirst();

    let profilePhotoUrl = rest.profilePhoto || null;
    if (rest.profilePhoto && rest.profilePhoto.startsWith('data:image')) {
      const base64Data = rest.profilePhoto.replace(/^data:image\/\w+;base64,/, "");
      const extMatch = rest.profilePhoto.split(';')[0].match(/jpeg|png|gif|webp/);
      const ext = extMatch ? extMatch[0] : 'jpg';
      const fs = require('fs');
      const path = require('path');
      const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'profiles');
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }
      const filename = `profile_${employeeCode}_${Date.now()}.${ext}`;
      const filepath = path.join(uploadDir, filename);
      fs.writeFileSync(filepath, base64Data, 'base64');
      profilePhotoUrl = `/uploads/profiles/${filename}`;
    }

    // Map string dates if present
    const dataObj = {
      employeeCode, name, email: email || null, phone: phone || null, position: position || null,
      fingerPrintId: fingerId || null,
      profilePhoto: profilePhotoUrl,
      departmentId: department.id,
      // Prioritize user-selected shift over system default
      shiftId: rest.shiftId ? parseInt(rest.shiftId) : (defaultShift?.id || null),
      division: rest.division, locationId: rest.locationId, idNumber: rest.idNumber, cardNo: rest.cardNo,
      contractDuration: rest.contractDuration, faceId: rest.faceId, facePhoto: rest.facePhoto,
      ...(rest.faceDescriptor ? { faceDescriptor: [JSON.parse(rest.faceDescriptor)] } : {}),
      faceStatus: rest.faceDescriptor ? 'ENROLLED' : 'PENDING',
      bpjsTk: rest.bpjsTk, bpjsKesehatan: rest.bpjsKesehatan, bpjsKesehatanFaskes: rest.bpjsKesehatanFaskes,
      npwp: rest.npwp, ptkpStatus: rest.ptkpStatus, maritalStatus: rest.maritalStatus, kkNumber: rest.kkNumber, birthPlace: rest.birthPlace,
      address: rest.address, education: rest.education, major: rest.major, religion: rest.religion,
      numberOfChildren: rest.numberOfChildren ? parseInt(rest.numberOfChildren) : null,
      fatherName: rest.fatherName, motherName: rest.motherName, spouseName: rest.spouseName,
      emergencyContact: rest.emergencyContact, notes: rest.notes, 
      salaryCategory: rest.salaryCategory ? String(rest.salaryCategory).trim().toUpperCase() : 'UMK/UMR',
      employmentStatus: rest.employmentStatus ? String(rest.employmentStatus).trim().toUpperCase() : 'TETAP',
      gender: rest.gender || null,
      bankName: rest.bankName || null,
      bankAccountNumber: rest.bankAccountNumber || null,
      joinDate: rest.joinDate ? new Date(rest.joinDate) : null,
      contractEnd: rest.contractEnd ? new Date(rest.contractEnd) : null,
      birthDate: rest.birthDate ? new Date(rest.birthDate) : null,
      terminationDate: rest.terminationDate ? new Date(rest.terminationDate) : null,
      terminationReason: rest.terminationReason || null,
      leaveQuota: rest.leaveQuota ? parseInt(rest.leaveQuota) : 12,
      remainingLeave: rest.remainingLeave ? parseInt(rest.remainingLeave) : 12,
      status: rest.status ? (rest.status.toUpperCase() === 'TERMINATED' ? 'TERMINATED' : rest.status.toUpperCase() === 'ON_LEAVE' ? 'ON_LEAVE' : 'ACTIVE') : 'ACTIVE',
    };

    const employee = await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.create({ data: dataObj, include: { department: true } });
      if (!isHarian(rest.employmentStatus, rest.salaryCategory)) {
        const hashedPassword = await bcrypt.hash('password123', 10);
        await tx.user.create({ data: { username: employeeCode, password: hashedPassword, role: 'EMPLOYEE', employeeId: emp.id, mustChangePassword: true } });
      }
      return emp;
    });

    res.status(201).json({ success: true, message: 'Employee created successfully', data: employee });

    // Update face cache if face is enrolled
    if (employee.faceStatus === 'ENROLLED' && employee.faceDescriptor) {
      prisma.employee.findUnique({
        where: { id: employee.id },
        include: { department: true, shift: true, user: true }
      }).then(freshEmp => {
        if (freshEmp && freshEmp.user) {
          const { updateCachedFace } = require('../utils/faceCache');
          updateCachedFace(freshEmp.id, freshEmp.faceDescriptor, freshEmp);
        }
      }).catch(cacheErr => {
        console.error('Failed to update face cache on employee create:', cacheErr.message);
      });
    }

    // Audit log (fire-and-forget)
    if (req.user) {
      recordAuditLog({ userId: req.user.id, username: req.user.username, role: req.user.role, action: 'CREATE', entity: 'Employee', entityId: employee.id, details: { name, employeeCode, dept }, ipAddress: req.ip });
    }
  } catch (err) {
    if (err.code === 'P2002') return res.status(400).json({ success: false, message: 'Email or ID already exists' });
    handleControllerError(res, err, 'employeeController');
  }
};

const update = async (req, res) => {
  try {
    const { name, email, dept, phone, position, status, faceStatus, faceDescriptor, ...rest } = req.body;
    const empId = parseInt(req.params.id);

    // Snapshot kontrak SEBELUM update (untuk mencatat riwayat perpanjangan kontrak).
    const prevContract = await prisma.employee.findUnique({
      where: { id: empId },
      select: { contractEnd: true, contractDuration: true, joinDate: true, employeeCode: true, fingerPrintId: true, user: { select: { id: true, username: true } } }
    });
    if (!prevContract) return res.status(404).json({ success: false, message: 'Karyawan tidak ditemukan.' });

    // ── Perubahan NIK (opsional) ──
    // NIK boleh diubah oleh ADMIN/SUPER_ADMIN dengan cek ketersediaan. Username login ikut berubah,
    // dan NIK lama disalin ke fingerPrintId (jika kosong) agar pencocokan PIN mesin finger tidak putus.
    const requestedCode = typeof rest.employeeCode === 'string' ? rest.employeeCode.trim() : '';
    const oldCode = prevContract.employeeCode;
    const nikChanged = !!requestedCode && requestedCode !== oldCode;
    if (nikChanged) {
      if (!['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Hanya Admin yang dapat mengubah NIK.' });
      }
      const [empClash, userClash] = await Promise.all([
        prisma.employee.findFirst({ where: { employeeCode: requestedCode, NOT: { id: empId } }, select: { name: true } }),
        prisma.user.findFirst({ where: { username: requestedCode, OR: [{ employeeId: null }, { employeeId: { not: empId } }] }, select: { username: true } }),
      ]);
      if (empClash) {
        return res.status(400).json({ success: false, message: `NIK ${requestedCode} sudah dipakai oleh karyawan: ${empClash.name}.` });
      }
      if (userClash) {
        return res.status(400).json({ success: false, message: `NIK ${requestedCode} sudah dipakai sebagai username login akun lain.` });
      }
    }

    // ── Perubahan Finger ID / No. AC (opsional, khusus ADMIN/SUPER_ADMIN) ──
    const { validateFingerIdFormat, syncEmployeeFingerIdToDevices } = require('../utils/deviceSync');
    const fingerIdProvided = Object.prototype.hasOwnProperty.call(rest, 'fingerPrintId');
    const oldFingerId = (prevContract.fingerPrintId || '').trim();
    const rawRequestedFingerId = fingerIdProvided ? String(rest.fingerPrintId || '').trim() : oldFingerId;
    const fingerIdChanged = fingerIdProvided && rawRequestedFingerId !== oldFingerId;
    const syncToDevices = rest.syncToDevices !== false;

    if (fingerIdChanged) {
      if (!['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Hanya Admin yang dapat mengubah ID Sidik Jari (No. AC).' });
      }
      if (rawRequestedFingerId) {
        const fmt = validateFingerIdFormat(rawRequestedFingerId);
        if (!fmt.valid) {
          return res.status(400).json({ success: false, message: fmt.message });
        }
        const [fpEmpClash, fpDeviceClash] = await Promise.all([
          prisma.employee.findFirst({
            where: { fingerPrintId: rawRequestedFingerId, NOT: { id: empId } },
            select: { name: true, employeeCode: true }
          }),
          prisma.deviceUser.findFirst({
            where: { acNo: rawRequestedFingerId, NOT: { employeeId: empId } },
            include: { employee: { select: { name: true, employeeCode: true } }, device: { select: { name: true } } }
          })
        ]);
        if (fpEmpClash) {
          return res.status(400).json({
            success: false,
            message: `ID Sidik Jari ${rawRequestedFingerId} sudah dipakai oleh karyawan: ${fpEmpClash.name} (${fpEmpClash.employeeCode}).`
          });
        }
        if (fpDeviceClash) {
          return res.status(400).json({
            success: false,
            message: `ID Sidik Jari ${rawRequestedFingerId} sudah terdaftar di mesin ${fpDeviceClash.device?.name || ''} milik ${fpDeviceClash.employee?.name || 'karyawan lain'}.`
          });
        }
      }
    }

    // Explicit whitelist of editable Employee scalar columns (prevents Prisma validation errors
    // from relation objects like `salary`, `department`, `shift`, Json null `faceEmbeddingV2`,
    // or frontend helper keys like `originalEmployeeCode`, `syncToDevices`, `dailyRate`, etc.)
    const STRING_FIELDS = [
      'phone', 'position', 'division', 'locationId', 'idNumber', 'cardNo', 'verifyCode',
      'grade', 'section', 'contractDuration', 'faceId', 'facePhoto',
      'bpjsTk', 'bpjsKesehatan', 'bpjsKesehatanFaskes', 'npwp', 'ptkpStatus',
      'maritalStatus', 'kkNumber', 'birthPlace', 'address', 'education', 'major',
      'religion', 'fatherName', 'motherName', 'spouseName', 'emergencyContact',
      'notes', 'gender', 'bankName', 'bankAccountNumber', 'terminationReason', 'profilePhoto'
    ];

    const data = {};
    for (const key of STRING_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(rest, key)) {
        const val = rest[key];
        data[key] = val === undefined ? undefined : (val === '' ? null : val);
      }
    }

    if (fingerIdChanged) {
      data.fingerPrintId = rawRequestedFingerId || null;
    }
    if (name !== undefined && String(name).trim()) data.name = String(name).trim();
    if (email !== undefined) {
      const trimmedEmail = typeof email === 'string' ? email.trim() : '';
      data.email = trimmedEmail || null;
    }
    if (phone !== undefined) data.phone = phone === '' ? null : phone;
    if (position !== undefined) data.position = position === '' ? null : position;

    if (status) {
      const upStatus = String(status).trim().toUpperCase();
      if (upStatus === 'ACTIVE') data.status = 'ACTIVE';
      else if (upStatus === 'ON_LEAVE' || upStatus === 'ON LEAVE') data.status = 'ON_LEAVE';
      else if (upStatus === 'TERMINATED') data.status = 'TERMINATED';
    }
    if (faceStatus) {
      const upFace = String(faceStatus).trim().toUpperCase();
      if (upFace === 'ENROLLED') data.faceStatus = 'ENROLLED';
      else if (upFace === 'PENDING') data.faceStatus = 'PENDING';
    }

    if (Object.prototype.hasOwnProperty.call(rest, 'numberOfChildren')) {
      const rawChildren = rest.numberOfChildren;
      if (rawChildren === '' || rawChildren === null || rawChildren === undefined) {
        data.numberOfChildren = null;
      } else {
        const parsed = parseInt(rawChildren, 10);
        if (!Number.isNaN(parsed)) data.numberOfChildren = parsed;
      }
    }

    const parseOptionalDate = (val) => {
      if (!val) return null;
      const d = new Date(val);
      return Number.isNaN(d.getTime()) ? null : d;
    };

    if (Object.prototype.hasOwnProperty.call(rest, 'joinDate')) data.joinDate = parseOptionalDate(rest.joinDate);
    if (Object.prototype.hasOwnProperty.call(rest, 'contractEnd')) data.contractEnd = parseOptionalDate(rest.contractEnd);
    if (Object.prototype.hasOwnProperty.call(rest, 'birthDate')) data.birthDate = parseOptionalDate(rest.birthDate);

    if (rest.employmentStatus !== undefined && rest.employmentStatus !== null && String(rest.employmentStatus).trim() !== '') {
      data.employmentStatus = String(rest.employmentStatus).trim().toUpperCase();
      if (data.employmentStatus.includes('KELUAR') || data.employmentStatus.includes('OUT')) {
        data.status = 'TERMINATED';
      }
    } else if (Object.prototype.hasOwnProperty.call(rest, 'employmentStatus') && rest.employmentStatus === '') {
      data.employmentStatus = null;
    }

    if (rest.salaryCategory !== undefined && rest.salaryCategory !== null && String(rest.salaryCategory).trim() !== '') {
      data.salaryCategory = String(rest.salaryCategory).trim().toUpperCase();
    }

    if (Object.prototype.hasOwnProperty.call(rest, 'terminationDate')) {
      data.terminationDate = parseOptionalDate(rest.terminationDate);
      if (data.terminationDate && data.status !== 'ACTIVE') {
        data.status = 'TERMINATED';
      }
    }
    if (data.status === 'ACTIVE' && !data.terminationDate) {
      data.terminationDate = null;
      if (!('terminationReason' in data) || !data.terminationReason) {
        data.terminationReason = null;
      }
    }

    if (faceDescriptor && typeof faceDescriptor === 'string') {
      data.faceDescriptor = [JSON.parse(faceDescriptor)];
      data.faceStatus = 'ENROLLED';
    } else if (Array.isArray(faceDescriptor) && faceDescriptor.length > 0) {
      data.faceDescriptor = faceDescriptor;
      data.faceStatus = 'ENROLLED';
    }

    if (Object.prototype.hasOwnProperty.call(rest, 'shiftId')) {
      const parsedShift = rest.shiftId ? parseInt(rest.shiftId, 10) : null;
      data.shiftId = parsedShift && !Number.isNaN(parsedShift) ? parsedShift : null;
    }
    if (rest.leaveQuota !== undefined && rest.leaveQuota !== '' && rest.leaveQuota !== null) {
      const parsedQuota = parseInt(rest.leaveQuota, 10);
      if (!Number.isNaN(parsedQuota)) data.leaveQuota = parsedQuota;
    }
    if (rest.remainingLeave !== undefined && rest.remainingLeave !== '' && rest.remainingLeave !== null) {
      const parsedRem = parseInt(rest.remainingLeave, 10);
      if (!Number.isNaN(parsedRem)) data.remainingLeave = parsedRem;
    }

    if (data.profilePhoto && data.profilePhoto.startsWith('data:image')) {
      const base64Data = data.profilePhoto.replace(/^data:image\/\w+;base64,/, "");
      const extMatch = data.profilePhoto.split(';')[0].match(/jpeg|png|gif|webp/);
      const ext = extMatch ? extMatch[0] : 'jpg';
      const fs = require('fs');
      const path = require('path');
      const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'profiles');
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }
      const filename = `profile_upd_${req.params.id}_${Date.now()}.${ext}`;
      const filepath = path.join(uploadDir, filename);
      fs.writeFileSync(filepath, base64Data, 'base64');
      data.profilePhoto = `/uploads/profiles/${filename}`;
    }

    if (dept) {
      let department = await prisma.department.findUnique({ where: { name: dept } });
      if (!department) department = await prisma.department.create({ data: { name: dept } });
      data.departmentId = department.id;
    }

    let employee;
    if (nikChanged) {
      const empData = { ...data, employeeCode: requestedCode };
      if (!fingerIdChanged && (!prevContract.fingerPrintId || !String(prevContract.fingerPrintId).trim())) {
        empData.fingerPrintId = oldCode; // pertahankan pencocokan PIN mesin lama
      }
      const ops = [
        prisma.employee.update({ where: { id: empId }, data: empData, include: { department: true } }),
      ];
      if (prevContract.user?.id) {
        ops.push(prisma.user.update({ where: { id: prevContract.user.id }, data: { username: requestedCode } }));
      }
      [employee] = await prisma.$transaction(ops);

      if (req.user) {
        recordAuditLog({ userId: req.user.id, username: req.user.username, role: req.user.role, action: 'UPDATE', entity: 'Employee', entityId: empId, details: { change: 'NIK', oldNik: oldCode, newNik: requestedCode, loginUsernameUpdated: !!prevContract.user?.id, fingerPrintIdPreserved: empData.fingerPrintId === oldCode }, ipAddress: req.ip });
      }
    } else {
      employee = await prisma.employee.update({
        where: { id: empId },
        data,
        include: { department: true },
      });
    }
    
    // Jika Finger ID diubah, bersihkan baris DeviceUser basi milik karyawan lain yang masih memegang PIN baru ini,
    // lalu sinkronkan ke mesin-mesin sebelumnya (Opsi A) dan catat AuditLog.
    let deviceSyncSummary = null;
    if (fingerIdChanged) {
      if (rawRequestedFingerId) {
        await prisma.deviceUser.deleteMany({
          where: { acNo: rawRequestedFingerId, NOT: { employeeId: empId } }
        }).catch(() => {});
      }
      if (rawRequestedFingerId && syncToDevices) {
        try {
          deviceSyncSummary = await syncEmployeeFingerIdToDevices(employee, oldFingerId, rawRequestedFingerId);
        } catch (syncErr) {
          console.error('[Employee Update] Device Finger ID sync error:', syncErr.message);
          deviceSyncSummary = { error: syncErr.message, results: [] };
        }
      } else if (rawRequestedFingerId && !syncToDevices) {
        // Perbarui acNo pada baris DeviceUser milik karyawan ini agar tidak tetap menunjuk PIN lama
        await prisma.deviceUser.updateMany({
          where: { employeeId: empId },
          data: { acNo: rawRequestedFingerId, syncedAt: new Date() }
        }).catch(() => {});
      } else if (!rawRequestedFingerId) {
        // Jika Finger ID dikosongkan, bersihkan tautan DeviceUser di DB (tanpa hapus di mesin fisik)
        await prisma.deviceUser.deleteMany({ where: { employeeId: empId } }).catch(() => {});
      }

      if (req.user) {
        recordAuditLog({
          userId: req.user.id,
          username: req.user.username,
          role: req.user.role,
          action: 'UPDATE',
          entity: 'Employee',
          entityId: empId,
          details: JSON.stringify({
            change: 'FINGER_ID',
            employeeName: employee.name,
            oldFingerId: oldFingerId || null,
            newFingerId: rawRequestedFingerId || null,
            syncToDevices,
            deviceSyncSummary
          }),
          ipAddress: req.ip
        }).catch(() => {});
      }
    }

    // Broadcast cache invalidation to AI Engine if face embedding was updated
    if (data.faceEmbeddingV2 || data.faceDescriptor || faceDescriptor) {
      const aiHost = process.env.AI_ENGINE_URL || 'http://sa_ai_engine:8001';
      fetch(`${aiHost}/cache/reload`, { method: 'POST' }).catch(err => {
         // Silently fallback to localhost just in case they're on simple baremetal config
         if(aiHost === 'http://sa_ai_engine:8001') {
            fetch(`http://127.0.0.1:8001/cache/reload`, { method: 'POST' }).catch(() => {});
         }
      });
    }

    res.json({ success: true, message: 'Employee updated', data: employee, deviceSyncSummary });

    // Catat riwayat kontrak bila tanggal akhir kontrak berubah (fire-and-forget).
    if ('contractEnd' in data) {
      const prevEnd = prevContract?.contractEnd ? new Date(prevContract.contractEnd).getTime() : null;
      const newEnd = data.contractEnd ? new Date(data.contractEnd).getTime() : null;
      if (prevEnd !== newEnd && newEnd) {
        prisma.contractHistory.create({
          data: {
            employeeId: empId,
            action: prevEnd ? 'RENEW' : 'NEW',
            contractNumber: rest.contractNumber || null,
            duration: ('contractDuration' in data ? data.contractDuration : prevContract?.contractDuration) || null,
            startDate: ('joinDate' in data ? data.joinDate : prevContract?.joinDate) || null,
            previousEndDate: prevContract?.contractEnd || null,
            endDate: data.contractEnd,
            createdBy: req.user?.username || null,
          }
        }).catch(e => console.error('Failed to record contract history:', e.message));
      }
    }

    // Update face cache if face is enrolled or removed
    if (employee.faceStatus === 'ENROLLED' && employee.faceDescriptor) {
      prisma.employee.findUnique({
        where: { id: employee.id },
        include: { department: true, shift: true, user: true }
      }).then(freshEmp => {
        if (freshEmp && freshEmp.user) {
          const { updateCachedFace } = require('../utils/faceCache');
          updateCachedFace(freshEmp.id, freshEmp.faceDescriptor, freshEmp);
        }
      }).catch(cacheErr => {
        console.error('Failed to update face cache on employee update:', cacheErr.message);
      });
    } else {
      const { removeCachedFace } = require('../utils/faceCache');
      removeCachedFace(employee.id);
    }

    // Audit log (fire-and-forget)
    if (req.user) {
      recordAuditLog({ userId: req.user.id, username: req.user.username, role: req.user.role, action: 'UPDATE', entity: 'Employee', entityId: employee.id, details: { name: employee.name, updatedFields: Object.keys(data) }, ipAddress: req.ip });
    }
  } catch (err) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : (err.meta?.target || 'data');
      return res.status(400).json({ success: false, message: `Data duplikat pada kolom (${target}). Gunakan nilai lain.` });
    }
    handleControllerError(res, err, 'employeeController');
  }
};

const remove = async (req, res) => {
  try {
    await prisma.employee.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true, message: 'Employee deleted' });

    const { removeCachedFace } = require('../utils/faceCache');
    removeCachedFace(parseInt(req.params.id));

    // Audit log (fire-and-forget)
    if (req.user) {
      recordAuditLog({ userId: req.user.id, username: req.user.username, role: req.user.role, action: 'DELETE', entity: 'Employee', entityId: parseInt(req.params.id), details: null, ipAddress: req.ip });
    }
  } catch (err) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : (err.meta?.target || 'data');
      return res.status(400).json({ success: false, message: `Data duplikat pada kolom (${target}). Gunakan nilai lain.` });
    }
    handleControllerError(res, err, 'employeeController');
  }
};

global.importProgress = global.importProgress || {};

const importExcel = async (req, res) => {
  try {
    const jobId = req.query.jobId;
    if (!req.file) return res.status(400).json({ success: false, message: 'No file uploaded' });
    
    if (jobId) global.importProgress[jobId] = 0;

    // Gunakan dense: true & matikan style/formula agar file besar seperti form.xlsx (A1:WLL2511) terbaca dalam ~1 detik
    const workbook = xlsx.read(req.file.buffer, {
      type: 'buffer',
      dense: true,
      cellStyles: false,
      cellHTML: false,
      cellFormula: false
    });

    // Normalisasi nama header (hapus prefix CJK seperti "序 ", "工號 ", "姓名 ", trim, lowercase, rapikan spasi)
    const normalizeHeader = (h) => String(h || '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

    const isNikHeader = (nh) =>
      nh === 'nik' || nh === 'no.' || nh === 'employee id' || nh === 'employee code' || nh === 'id karyawan';
    const isNameHeader = (nh) =>
      nh === 'nama' || nh === 'nama lengkap' || nh === 'name' || nh === 'full name';

    const findHeaderRowInRows = (rows) => {
      const scanLimit = Math.min(rows.length, 20);
      for (let r = 0; r < scanLimit; r++) {
        const row = rows[r];
        if (!Array.isArray(row)) continue;
        let hasNik = false;
        let hasName = false;
        const colLimit = Math.min(row.length, 60);
        for (let c = 0; c < colLimit; c++) {
          const nh = normalizeHeader(row[c]);
          if (isNikHeader(nh)) hasNik = true;
          if (isNameHeader(nh)) hasName = true;
        }
        if (hasNik && hasName) return r;
      }
      return -1;
    };

    // Pilih sheet paling relevan: prioritaskan sheet bernama MASTER / Master_Template / Karyawan / Template BHL,
    // lalu sheet visible pertama yang punya header NIK & NAMA (menghindari sheet hidden seperti "Sheet2 (2)" di form.xlsx).
    const sheetMeta = workbook.Workbook?.Sheets || [];
    const preferredNames = ['master', 'master_template', 'karyawan', 'template bhl', 'data karyawan'];
    const orderedCandidates = [
      ...workbook.SheetNames.filter(n => preferredNames.includes(n.trim().toLowerCase())),
      ...workbook.SheetNames.filter((n, idx) => !preferredNames.includes(n.trim().toLowerCase()) && !(sheetMeta[idx]?.Hidden)),
      ...workbook.SheetNames.filter((n, idx) => !preferredNames.includes(n.trim().toLowerCase()) && !!(sheetMeta[idx]?.Hidden)),
    ];

    let selectedSheetName = workbook.SheetNames[0];
    let fmtRows = [];
    let rawRows = [];
    let headerRowIdx = -1;

    for (const candidate of orderedCandidates) {
      const ws = workbook.Sheets[candidate];
      if (!ws) continue;
      const testFmt = xlsx.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
      const idx = findHeaderRowInRows(testFmt);
      if (idx !== -1) {
        selectedSheetName = candidate;
        fmtRows = testFmt;
        rawRows = xlsx.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
        headerRowIdx = idx;
        break;
      }
    }

    if (headerRowIdx === -1) {
      const ws = workbook.Sheets[selectedSheetName];
      fmtRows = xlsx.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
      rawRows = xlsx.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
      headerRowIdx = 0;
    }

    const headerRow = (fmtRows[headerRowIdx] || []).slice(0, 60);
    const colIndex = {};
    let inferredBankName = null;

    const matchColumn = (nh, rawHeader) => {
      if (!nh) return null;
      if (isNikHeader(nh)) return 'nik';
      if (isNameHeader(nh)) return 'name';
      if (nh === 'jabatan' || nh === 'position') return 'position';
      if (nh === 'bagian' || nh === 'section' || nh === 'bagian / section') return 'section';
      if (nh === 'departement' || nh === 'departemen' || nh === 'department' || nh === 'dept') return 'dept';
      if (nh === 'grade' || nh === 'golongan' || nh === 'golongan / grade') return 'grade';
      if (nh === 'status kerja' || nh === 'status karyawan' || nh === 'employment status') return 'employmentStatus';
      if (nh === 'kontrak awal' || nh === 'awal kontrak' || nh === 'contract start') return 'contractStart';
      if (nh === 'kontrak akhir' || nh === 'akhir kontrak' || nh === 'sisa tanggal kontrak' || nh === 'tanggal selesai kontrak' || nh === 'contract end') return 'contractEnd';
      if (nh === 'lama kontrak' || nh === 'durasi kontrak' || nh === 'contract duration') return 'contractDuration';
      if (nh === 'tanggal masuk' || nh === 'tgl masuk' || nh === 'tanggal bergabung' || nh === 'join date') return 'joinDate';
      if (nh === 'id finger print' || nh === 'id fingerprint' || nh === 'finger print id' || nh === 'fingerprint id' || nh === 'finger id' || nh === 'id sidik jari' || nh === 'no. ac' || nh === 'no ac') return 'fingerPrintId';
      if (nh === 'bpjs tk (kpj)' || nh === 'bpjs tk' || nh === 'bpjs ketenagakerjaan' || nh === 'kpj') return 'bpjsTk';
      if (nh === 'bpjs kesehatan' || nh === 'bpjs kes') return 'bpjsKesehatan';
      if (nh === 'npwp') return 'npwp';
      if (nh === 'nama bank' || nh === 'bank') return 'bankName';
      if (nh.startsWith('norek') || nh === 'nomor rekening' || nh === 'no rekening' || nh === 'rekening' || nh === 'bank account') {
        const bankMatch = String(rawHeader || '').trim().match(/^(?:norek|no\.?\s*rekening|rekening)\s+(.+)$/i);
        if (bankMatch && bankMatch[1]) {
          inferredBankName = bankMatch[1].trim().toUpperCase();
        }
        return 'bankAccountNumber';
      }
      if (nh === 'no kartu keluarga' || nh === 'nomor kartu keluarga' || nh === 'no kk' || nh === 'nomor kk' || nh === 'kk') return 'kkNumber';
      if (nh === 'no ktp' || nh === 'nik ktp' || nh === 'nomor ktp' || nh === 'ktp' || nh === 'id number' || nh === 'no ktp / nik') return 'idNumber';
      if (nh === 'tanggal lahir' || nh === 'tgl lahir' || nh === 'birth date') return 'birthDate';
      if (nh === 'tempat lahir' || nh === 'birth place') return 'birthPlace';
      if (nh === 'alamat' || nh === 'alamat tinggal' || nh === 'address') return 'address';
      if (nh.startsWith('status pernikahan') || nh === 'marital status') return 'maritalStatus';
      if (nh === 'tk/k' || nh === 'k/tk' || nh === 'status ptkp (pajak)' || nh === 'status ptkp' || nh === 'ptkp') return 'ptkpStatus';
      if (nh.startsWith('jenis kelamin') || nh === 'gender') return 'gender';
      if (nh === 'agama' || nh === 'religion') return 'religion';
      if (nh === 'pendidikan terakhir' || nh === 'pendidikan' || nh === 'education') return 'education';
      if (nh === 'jurusan' || nh === 'major') return 'major';
      if (nh === 'no hp' || nh === 'nomor hp' || nh === 'no. hp' || nh === 'no telepon' || nh === 'no telp' || nh === 'phone') return 'phone';
      if (nh === 'jumlah anak' || nh === 'anak') return 'numberOfChildren';
      if (nh === 'nama ayah kandung' || nh === 'nama ayah' || nh === 'ayah') return 'fatherName';
      if (nh === 'nama ibu kandung' || nh === 'nama ibu' || nh === 'ibu') return 'motherName';
      if (nh === 'nama suami/istri' || nh === 'nama pasangan' || nh === 'suami/istri') return 'spouseName';
      if (nh === 'kontak darurat' || nh === 'emergency contact') return 'emergencyContact';
      if (nh === 'email' || nh === 'alamat email') return 'email';
      if (nh === 'keterangan' || nh === 'catatan' || nh === 'notes') return 'notes';
      if (nh === 'tanggal keluar' || nh === 'tgl keluar' || nh === 'termination date') return 'terminationDate';
      if (nh === 'kategori gaji' || nh === 'tipe gaji' || nh === 'salary category') return 'salaryCategory';
      if (nh === 'upah harian' || nh === 'gaji harian' || nh === 'daily rate' || nh === 'daily wage' || nh === 'upah') return 'dailyWage';
      return null;
    };

    headerRow.forEach((h, idx) => {
      const key = matchColumn(normalizeHeader(h), h);
      if (key && colIndex[key] === undefined) {
        colIndex[key] = idx;
      }
    });

    const dataStartIdx = headerRowIdx + 1;
    const totalRows = Math.max(0, fmtRows.length - dataStartIdx);

    if (colIndex.nik === undefined || colIndex.name === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Kolom wajib NIK dan NAMA tidak ditemukan pada file Excel. Gunakan template resmi atau sheet MASTER.'
      });
    }

    let employeesImported = 0;
    let employeesUpdated = 0;

    // PRE-FETCH DATA: Optimization to avoid N+1 Query problem (O(1) lookups)
    const existingEmployees = await prisma.employee.findMany({
      select: { id: true, employeeCode: true, email: true, fingerPrintId: true, status: true }
    });
    const existingNikMap = new Map(existingEmployees.map(e => [e.employeeCode.trim(), e.id]));
    const existingEmpFpMap = new Map(existingEmployees.map(e => [e.id, String(e.fingerPrintId || '').trim()]));
    const activeFpOwnerMap = new Map();
    const existingEmailMap = new Map();
    existingEmployees.forEach(e => {
      if (e.email) existingEmailMap.set(e.email.trim().toLowerCase(), e.id);
      const fp = String(e.fingerPrintId || '').trim();
      if (fp && e.status !== 'TERMINATED') {
        activeFpOwnerMap.set(fp, e.id);
      }
    });
    let skippedDuplicateFingerIds = 0;

    // Pre-fetch existing usernames to prevent unique constraint violations
    const existingUsers = await prisma.user.findMany({ select: { username: true } });
    const existingUsernameSet = new Set(existingUsers.map(u => u.username.trim()));

    // Track NIK yang sudah diproses dalam file ini (mencegah duplikat dalam 1 file)
    const processedInFile = new Set();

    const existingDepts = await prisma.department.findMany();
    const deptMap = new Map();
    existingDepts.forEach(d => deptMap.set(d.name.toLowerCase().trim(), d.id));

    const bhlWageSetting = await prisma.settings.findUnique({ where: { key: 'bhlDefaultDailyWage' } });
    const defaultBhlWage = bhlWageSetting ? parseFloat(bhlWageSetting.value) || 150000 : 150000;

    const errors = [];

    // Helper: parse tanggal Excel (serial number, DD/MM/YYYY, YYYY-MM-DD, maupun bulan Indonesia/Inggris)
    const MONTH_MAP = {
      januari: 1, january: 1, jan: 1,
      februari: 2, february: 2, feb: 2, pebruari: 2,
      maret: 3, march: 3, mar: 3,
      april: 4, apr: 4,
      mei: 5, may: 5,
      juni: 6, june: 6, jun: 6,
      juli: 7, july: 7, jul: 7,
      agustus: 8, august: 8, agu: 8, ags: 8, aug: 8,
      september: 9, sep: 9, sept: 9,
      oktober: 10, october: 10, okt: 10, oct: 10,
      november: 11, nov: 11, nopember: 11, nop: 11,
      desember: 12, december: 12, des: 12, dec: 12
    };

    const makeSafeUtcDate = (year, month, day) => {
      if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
      // Clamp day jika ada typo seperti 31-11-2026 -> 30-11-2026
      const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const clampedDay = Math.min(day, maxDay);
      const d = new Date(Date.UTC(year, month - 1, clampedDay));
      return isNaN(d.getTime()) ? null : d;
    };

    const parseExcelDate = (rawVal, fmtVal, preferSecondInRange = false) => {
      if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 1000 && rawVal < 100000) {
        const ms = Math.round((rawVal - 25569) * 86400000);
        const jsDate = new Date(ms);
        return isNaN(jsDate.getTime()) ? null : jsDate;
      }
      if (rawVal instanceof Date && !isNaN(rawVal.getTime())) return rawVal;

      let str = String(fmtVal !== undefined && fmtVal !== '' ? fmtVal : (rawVal || '')).trim();
      if (!str || str === '-') return null;

      // Tangani format rentang seperti "2025-05-09/2025-08-08"
      const rangeMatch = str.match(/^(\d{4}-\d{2}-\d{2})\s*\/\s*(\d{4}-\d{2}-\d{2})$/);
      if (rangeMatch) {
        str = preferSecondInRange ? rangeMatch[2] : rangeMatch[1];
      }

      // YYYY-MM-DD atau YYYY/MM/DD
      const ymd = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
      if (ymd) return makeSafeUtcDate(parseInt(ymd[1], 10), parseInt(ymd[2], 10), parseInt(ymd[3], 10));

      // DD/MM/YYYY atau DD-MM-YYYY
      const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
      if (dmy) return makeSafeUtcDate(parseInt(dmy[3], 10), parseInt(dmy[2], 10), parseInt(dmy[1], 10));

      // DD MMMM YYYY (Indonesia & Inggris, mis. "04 November 2024", "27 Februari 1992")
      const dMonY = str.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
      if (dMonY) {
        const m = MONTH_MAP[dMonY[2].toLowerCase()];
        if (m) return makeSafeUtcDate(parseInt(dMonY[3], 10), m, parseInt(dMonY[1], 10));
      }

      const d = new Date(str);
      return isNaN(d.getTime()) ? null : d;
    };

    const computeContractDuration = (startDate, endDate) => {
      if (!startDate || !endDate) return null;
      const diffDays = Math.round((endDate.getTime() - startDate.getTime()) / 86400000);
      if (diffDays <= 0) return null;
      const months = Math.round(diffDays / 30);
      if (months >= 12 && months % 12 === 0) return `${months / 12} Tahun`;
      if (months >= 1) return `${months} Bulan`;
      return `${diffDays} Hari`;
    };

    const hasCol = (key) => colIndex[key] !== undefined;
    const getFmt = (row, key) => (hasCol(key) ? row[colIndex[key]] : undefined);
    const getRaw = (row, key) => (hasCol(key) ? row[colIndex[key]] : undefined);
    const ns = (val) => {
      const s = String(val ?? '').trim();
      return !s || s === '-' ? null : s;
    };

    for (let i = 0; i < totalRows; i++) {
      const excelRowNum = dataStartIdx + i + 1; // 1-based Excel row number
      const fRow = fmtRows[dataStartIdx + i] || [];
      const rRow = rawRows[dataStartIdx + i] || [];

      if (jobId && i % 5 === 0) {
        global.importProgress[jobId] = Math.round((i / Math.max(totalRows, 1)) * 100);
      }

      const empCode = String(getFmt(fRow, 'nik') ?? '').trim();
      const name = String(getFmt(fRow, 'name') ?? '').trim();
      
      if (!empCode || !name) continue;

      // Cegah duplikat dalam 1 file
      if (processedInFile.has(empCode)) continue;
      processedInFile.add(empCode);

      try {
        // Resolve department
        const rawDept = hasCol('dept') ? String(getFmt(fRow, 'dept') || '').trim() : '';
        let deptName = rawDept || 'General';
        let deptKey = deptName.toLowerCase();
        let departmentId = deptMap.get(deptKey);
        if (!departmentId) {
          const newDept = await prisma.department.create({ data: { name: deptName } });
          departmentId = newDept.id;
          deptMap.set(deptKey, departmentId);
        }

        const rawStatus = hasCol('employmentStatus') ? ns(getFmt(fRow, 'employmentStatus')) : null;
        const empStatusStr = rawStatus ? rawStatus.toUpperCase() : null;
        const isHarianRow = ['HARIAN', 'BHL', 'DAILY'].includes(empStatusStr);
        const isOutStatus = !!(empStatusStr && (empStatusStr.includes('OUT') || empStatusStr.includes('KELUAR')));

        const existingId = existingNikMap.get(empCode);

        // Bangun data hanya untuk kolom yang tersedia di file (agar import parsial seperti BHL tidak menimpa data lama jadi null)
        const empData = { name };
        if (hasCol('dept') || !existingId) empData.departmentId = departmentId;
        if (hasCol('grade')) empData.grade = ns(getFmt(fRow, 'grade'));
        if (hasCol('position')) empData.position = ns(getFmt(fRow, 'position'));
        if (hasCol('section')) empData.section = ns(getFmt(fRow, 'section'));
        if (hasCol('employmentStatus')) empData.employmentStatus = empStatusStr;
        if (hasCol('bpjsTk')) empData.bpjsTk = ns(getFmt(fRow, 'bpjsTk'));
        if (hasCol('bpjsKesehatan')) empData.bpjsKesehatan = ns(getFmt(fRow, 'bpjsKesehatan'));
        if (hasCol('npwp')) empData.npwp = ns(getFmt(fRow, 'npwp'));
        if (hasCol('ptkpStatus')) empData.ptkpStatus = ns(getFmt(fRow, 'ptkpStatus'));
        if (hasCol('maritalStatus')) empData.maritalStatus = ns(getFmt(fRow, 'maritalStatus'));
        if (hasCol('kkNumber')) empData.kkNumber = ns(getFmt(fRow, 'kkNumber'));
        if (hasCol('idNumber')) empData.idNumber = ns(getFmt(fRow, 'idNumber'));
        if (hasCol('birthPlace')) empData.birthPlace = ns(getFmt(fRow, 'birthPlace'));
        if (hasCol('address')) empData.address = ns(getFmt(fRow, 'address'));
        if (hasCol('education')) empData.education = ns(getFmt(fRow, 'education'));
        if (hasCol('major')) empData.major = ns(getFmt(fRow, 'major'));
        if (hasCol('religion')) empData.religion = ns(getFmt(fRow, 'religion'));
        if (hasCol('phone')) empData.phone = ns(getFmt(fRow, 'phone'));
        if (hasCol('numberOfChildren')) {
          const childStr = String(getFmt(fRow, 'numberOfChildren') ?? '').trim();
          const parsedChild = parseInt(childStr, 10);
          empData.numberOfChildren = Number.isFinite(parsedChild) ? parsedChild : null;
        }
        if (hasCol('fatherName')) empData.fatherName = ns(getFmt(fRow, 'fatherName'));
        if (hasCol('motherName')) empData.motherName = ns(getFmt(fRow, 'motherName'));
        if (hasCol('spouseName')) empData.spouseName = ns(getFmt(fRow, 'spouseName'));
        if (hasCol('emergencyContact')) empData.emergencyContact = ns(getFmt(fRow, 'emergencyContact'));
        if (hasCol('notes')) empData.notes = ns(getFmt(fRow, 'notes'));
        if (hasCol('gender')) empData.gender = ns(getFmt(fRow, 'gender'));

        if (hasCol('bankAccountNumber')) {
          const acct = ns(getFmt(fRow, 'bankAccountNumber'));
          empData.bankAccountNumber = acct;
          if (hasCol('bankName')) {
            empData.bankName = ns(getFmt(fRow, 'bankName'));
          } else if (acct && inferredBankName) {
            empData.bankName = inferredBankName;
          }
        } else if (hasCol('bankName')) {
          empData.bankName = ns(getFmt(fRow, 'bankName'));
        }

        const joinDate = hasCol('joinDate') ? parseExcelDate(getRaw(rRow, 'joinDate'), getFmt(fRow, 'joinDate')) : null;
        const contractStart = hasCol('contractStart') ? parseExcelDate(getRaw(rRow, 'contractStart'), getFmt(fRow, 'contractStart'), false) : null;
        const contractEnd = hasCol('contractEnd') ? parseExcelDate(getRaw(rRow, 'contractEnd'), getFmt(fRow, 'contractEnd'), true) : null;
        const birthDate = hasCol('birthDate') ? parseExcelDate(getRaw(rRow, 'birthDate'), getFmt(fRow, 'birthDate')) : null;
        const terminationDate = hasCol('terminationDate') ? parseExcelDate(getRaw(rRow, 'terminationDate'), getFmt(fRow, 'terminationDate')) : null;

        if (hasCol('fingerPrintId')) {
          const fpVal = ns(getFmt(fRow, 'fingerPrintId'));
          const isRowTerminated = !!(terminationDate || isOutStatus);
          if (existingId) {
            // PROTEKSI: Jangan menimpa fingerPrintId karyawan lama yang sudah terisi (sumber kebenaran adalah mesin fingerprint).
            // Hanya isi jika di DB masih kosong dan tidak bentrok dengan karyawan aktif lain.
            const currentDbFp = existingEmpFpMap.get(existingId) || '';
            if (!currentDbFp && fpVal) {
              const fpOwner = activeFpOwnerMap.get(fpVal);
              if (!isRowTerminated && fpOwner && fpOwner !== existingId) {
                skippedDuplicateFingerIds++;
              } else {
                empData.fingerPrintId = fpVal;
                existingEmpFpMap.set(existingId, fpVal);
                if (!isRowTerminated) activeFpOwnerMap.set(fpVal, existingId);
              }
            }
          } else {
            // Karyawan baru: tolak/kosongkan fingerPrintId jika duplikat dengan karyawan aktif lain
            if (fpVal) {
              const fpOwner = activeFpOwnerMap.get(fpVal);
              if (!isRowTerminated && fpOwner) {
                empData.fingerPrintId = null;
                skippedDuplicateFingerIds++;
              } else {
                empData.fingerPrintId = fpVal;
              }
            } else {
              empData.fingerPrintId = null;
            }
          }
        }

        if (isHarianRow) {
          empData.salaryCategory = 'HARIAN';
        } else if (hasCol('salaryCategory')) {
          empData.salaryCategory = ns(getFmt(fRow, 'salaryCategory')) || 'UMK/UMR';
        } else if (!existingId) {
          empData.salaryCategory = 'UMK/UMR';
        }

        if (joinDate) empData.joinDate = joinDate;
        if (contractEnd) empData.contractEnd = contractEnd;
        if (birthDate) empData.birthDate = birthDate;
        if (terminationDate) empData.terminationDate = terminationDate;

        if (hasCol('contractDuration')) {
          empData.contractDuration = ns(getFmt(fRow, 'contractDuration'));
        } else if (contractStart && contractEnd) {
          const autoDur = computeContractDuration(contractStart, contractEnd);
          if (autoDur) empData.contractDuration = autoDur;
        }

        // Sinkronkan status ACTIVE vs TERMINATED dari Tanggal Keluar / STATUS KERJA ("OUT...")
        if (terminationDate || isOutStatus) {
          empData.status = 'TERMINATED';
        } else if (hasCol('employmentStatus') && empStatusStr && !isOutStatus) {
          empData.status = 'ACTIVE';
        }

        // Email unik (abaikan bila kosong, tidak valid, atau sudah dipakai karyawan lain agar baris tidak gagal P2002)
        if (hasCol('email')) {
          const rawEmail = ns(getFmt(fRow, 'email'));
          const cleanEmail = rawEmail && rawEmail.includes('@') ? rawEmail.toLowerCase() : null;
          if (cleanEmail) {
            const ownerId = existingEmailMap.get(cleanEmail);
            if (!ownerId || ownerId === existingId) {
              empData.email = rawEmail.trim();
            }
          } else if (!existingId) {
            empData.email = null;
          }
        }

        // ── CHECK: NIK sudah ada di database? ──
        if (existingId) {
          // ═══ UPDATE existing employee ═══
          await prisma.employee.update({
            where: { id: existingId },
            data: empData
          });
          if (empData.email) existingEmailMap.set(empData.email.toLowerCase(), existingId);
          employeesUpdated++;
        } else {
          // ═══ CREATE new employee ═══
          empData.employeeCode = empCode;
          if (empData.email === undefined) empData.email = null;
          if (empData.fingerPrintId === undefined) empData.fingerPrintId = null;

          const newEmployee = await prisma.employee.create({ data: empData });
          existingNikMap.set(empCode, newEmployee.id);
          if (empData.fingerPrintId) {
            existingEmpFpMap.set(newEmployee.id, empData.fingerPrintId);
            if (empData.status !== 'TERMINATED') activeFpOwnerMap.set(empData.fingerPrintId, newEmployee.id);
          }
          if (empData.email) existingEmailMap.set(empData.email.toLowerCase(), newEmployee.id);
          
          if (isHarianRow) {
            const rawWage = hasCol('dailyWage') ? getFmt(fRow, 'dailyWage') : null;
            const dailyRateVal = rawWage ? parseFloat(String(rawWage).replace(/[^\d]/g, '')) || defaultBhlWage : defaultBhlWage;
            await prisma.employeeSalary.create({
              data: {
                employeeId: newEmployee.id,
                employmentType: 'HARIAN',
                salaryType: 'DAILY',
                dailyRate: dailyRateVal,
                baseSalary: dailyRateVal
              }
            });
          } else {
            if (!existingUsernameSet.has(empCode)) {
              const hashedPassword = await bcrypt.hash('password123', 10);
              await prisma.user.create({
                data: { username: empCode, password: hashedPassword, role: 'EMPLOYEE', employeeId: newEmployee.id, mustChangePassword: true }
              });
              existingUsernameSet.add(empCode);
            }
          }
          
          employeesImported++;
        }
      } catch (rowErr) {
        console.error(`[Import] Error on row ${excelRowNum} (NIK: ${empCode}):`, rowErr.message);
        errors.push({ row: excelRowNum, nik: empCode, name, error: rowErr.message });
        continue;
      }
    }

    if (jobId) {
      global.importProgress[jobId] = 100;
      setTimeout(() => delete global.importProgress[jobId], 10000);
    }

    const parts = [];
    if (employeesImported > 0) parts.push(`${employeesImported} karyawan baru ditambahkan`);
    if (employeesUpdated > 0) parts.push(`${employeesUpdated} karyawan diperbarui`);
    if (skippedDuplicateFingerIds > 0) parts.push(`${skippedDuplicateFingerIds} ID Finger duplikat diabaikan`);
    if (errors.length > 0) parts.push(`${errors.length} baris gagal`);
    res.json({ 
      success: true, 
      message: `Import selesai (sheet "${selectedSheetName}"): ${parts.join(', ')}.`,
      data: {
        sheet: selectedSheetName,
        imported: employeesImported,
        updated: employeesUpdated,
        skippedDuplicateFingerIds,
        total: totalRows,
        errors: errors.slice(0, 20)
      }
    });
  } catch (err) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : (err.meta?.target || 'data');
      return res.status(400).json({ success: false, message: `Data duplikat pada kolom (${target}). Gunakan nilai lain.` });
    }
    handleControllerError(res, err, 'employeeController');
  }
};

const getProgress = (req, res) => {
  const jobId = req.query.jobId;
  const progress = global.importProgress[jobId] || 0;
  res.json({ success: true, progress });
};

const getMasterOptions = async (req, res) => {
  try {
    const { dept } = req.query;
    const where = {};
    if (dept && dept !== 'All') {
      where.department = { name: { equals: dept, mode: 'insensitive' } };
    }

    const [grades, positions, sections, statuses, durations, departments] = await Promise.all([
      prisma.employee.findMany({ where, select: { grade: true }, distinct: ['grade'] }),
      prisma.employee.findMany({ where, select: { position: true }, distinct: ['position'] }),
      prisma.employee.findMany({ where, select: { section: true }, distinct: ['section'] }),
      prisma.employee.findMany({ where, select: { employmentStatus: true }, distinct: ['employmentStatus'] }),
      prisma.employee.findMany({ where, select: { contractDuration: true }, distinct: ['contractDuration'] }),
      prisma.department.findMany({ select: { id: true, name: true } })
    ]);

    res.json({
      success: true,
      data: {
        grades: grades.map(g => g.grade).filter(Boolean),
        positions: positions.map(p => p.position).filter(Boolean),
        sections: sections.map(s => s.section).filter(Boolean),
        employmentStatuses: statuses.map(s => s.employmentStatus).filter(Boolean),
        contractDurations: durations.map(d => d.contractDuration).filter(Boolean),
        departments: departments.filter(d => d.name)
      }
    });
  } catch (err) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : (err.meta?.target || 'data');
      return res.status(400).json({ success: false, message: `Data duplikat pada kolom (${target}). Gunakan nilai lain.` });
    }
    handleControllerError(res, err, 'employeeController');
  }
};

/**
 * PUT /api/employees/batch-shift
 * Update shift for all employees in a department
 */
const batchUpdateShift = async (req, res) => {
  try {
    const { departmentId, departmentIds, shiftId } = req.body;
    
    if (!shiftId) {
      return res.status(400).json({ success: false, message: 'Shift is required' });
    }

    const where = {};
    if (departmentIds && Array.isArray(departmentIds) && departmentIds.length > 0) {
      where.departmentId = { in: departmentIds.map(id => parseInt(id)) };
    } else if (departmentId && parseInt(departmentId) !== 0) {
      where.departmentId = parseInt(departmentId);
    }

    const result = await prisma.employee.updateMany({
      where,
      data: { shiftId: parseInt(shiftId) },
    });

    const isFiltered = (departmentIds && departmentIds.length > 0) || (departmentId && parseInt(departmentId) !== 0);

    res.json({ 
      success: true, 
      message: isFiltered
        ? `Updated shift for ${result.count} employees in the selected departments`
        : `Updated shift for all ${result.count} employees across all departments`,
      data: result 
    });
  } catch (err) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : (err.meta?.target || 'data');
      return res.status(400).json({ success: false, message: `Data duplikat pada kolom (${target}). Gunakan nilai lain.` });
    }
    handleControllerError(res, err, 'employeeController');
  }
};

const checkDuplicate = async (req, res) => {
  try {
    const { nik, excludeId } = req.query;
    if (!nik) return res.json({ success: true, isDuplicate: false });
    const code = String(nik).trim();
    const exId = excludeId ? parseInt(excludeId) : null;

    const [emp, usr] = await Promise.all([
      prisma.employee.findFirst({
        where: { employeeCode: code, ...(exId ? { NOT: { id: exId } } : {}) },
        select: { name: true, department: { select: { name: true } } },
      }),
      prisma.user.findFirst({
        where: { username: code, ...(exId ? { OR: [{ employeeId: null }, { employeeId: { not: exId } }] } : {}) },
        select: { username: true },
      }),
    ]);
    res.json({
      success: true,
      isDuplicate: !!(emp || usr),
      usedBy: emp ? `${emp.name}${emp.department?.name ? ` (${emp.department.name})` : ''}` : (usr ? 'akun login lain' : null),
    });
  } catch (err) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : (err.meta?.target || 'data');
      return res.status(400).json({ success: false, message: `Data duplikat pada kolom (${target}). Gunakan nilai lain.` });
    }
    handleControllerError(res, err, 'employeeController');
  }
};

const checkFingerIdDuplicate = async (req, res) => {
  try {
    const { validateFingerIdFormat } = require('../utils/deviceSync');
    const raw = String(req.query.fingerPrintId || '').trim();
    const exId = req.query.excludeId ? parseInt(req.query.excludeId, 10) : null;

    if (!raw) {
      return res.json({ success: true, validFormat: true, isDuplicate: false, usedBy: null });
    }

    const fmt = validateFingerIdFormat(raw);
    if (!fmt.valid) {
      return res.json({ success: true, validFormat: false, isDuplicate: false, message: fmt.message, usedBy: null });
    }

    const [emp, du] = await Promise.all([
      prisma.employee.findFirst({
        where: { fingerPrintId: raw, ...(exId ? { NOT: { id: exId } } : {}) },
        select: { name: true, employeeCode: true, department: { select: { name: true } } },
      }),
      prisma.deviceUser.findFirst({
        where: { acNo: raw, ...(exId ? { NOT: { employeeId: exId } } : {}) },
        include: {
          employee: { select: { name: true, employeeCode: true, department: { select: { name: true } } } },
          device: { select: { name: true } }
        }
      })
    ]);

    if (emp) {
      return res.json({
        success: true,
        validFormat: true,
        isDuplicate: true,
        usedBy: `${emp.name} (${emp.employeeCode})${emp.department?.name ? ` - ${emp.department.name}` : ''}`,
        usedByEmployeeCode: emp.employeeCode
      });
    }

    if (du) {
      return res.json({
        success: true,
        validFormat: true,
        isDuplicate: true,
        usedBy: `${du.employee?.name || 'Karyawan lain'} (${du.employee?.employeeCode || '-'}) di mesin ${du.device?.name || ''}`,
        usedByEmployeeCode: du.employee?.employeeCode || null
      });
    }

    res.json({ success: true, validFormat: true, isDuplicate: false, usedBy: null });
  } catch (err) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : (err.meta?.target || 'data');
      return res.status(400).json({ success: false, message: `Data duplikat pada kolom (${target}). Gunakan nilai lain.` });
    }
    handleControllerError(res, err, 'employeeController');
  }
};

const getNextFingerId = async (req, res) => {
  try {
    const employees = await prisma.employee.findMany({
      where: {
        NOT: [
          { fingerPrintId: null },
          { fingerPrintId: '' }
        ]
      },
      select: {
        fingerPrintId: true
      }
    });

    let maxId = 0;
    for (const emp of employees) {
      const num = parseInt(emp.fingerPrintId, 10);
      if (!isNaN(num)) {
        if (num > maxId) {
          maxId = num;
        }
      }
    }

    const nextId = maxId > 0 ? maxId + 1 : 10001;
    res.json({ success: true, nextFingerId: String(nextId) });
  } catch (err) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : (err.meta?.target || 'data');
      return res.status(400).json({ success: false, message: `Data duplikat pada kolom (${target}). Gunakan nilai lain.` });
    }
    handleControllerError(res, err, 'employeeController');
  }
};

const getNextNik = async (req, res) => {
  try {
    const { isBhl } = req.query;
    let employeeCode = '';

    if (isBhl === 'true') {
      const allBhl = await prisma.employee.findMany({ 
        where: { OR: [{ employmentStatus: 'HARIAN' }, { salaryCategory: 'HARIAN' }] }, 
        select: { employeeCode: true } 
      });
      const allBhlUsers = await prisma.user.findMany({
        where: { username: { startsWith: 'BHL-' } },
        select: { username: true }
      });
      
      let maxNum = 0;
      allBhl.forEach(emp => {
        const num = parseInt(emp.employeeCode.replace(/\D/g, ''));
        if (!isNaN(num) && num > maxNum) maxNum = num;
      });
      allBhlUsers.forEach(u => {
        const num = parseInt(u.username.replace(/\D/g, ''));
        if (!isNaN(num) && num > maxNum) maxNum = num;
      });
      
      employeeCode = `BHL-${String(maxNum + 1).padStart(4, '0')}`;
    } else {
      const allEmployees = await prisma.employee.findMany({ 
        where: { AND: [{ employmentStatus: { not: 'HARIAN' } }, { salaryCategory: { not: 'HARIAN' } }] },
        select: { employeeCode: true } 
      });
      const allUsers = await prisma.user.findMany({
        where: { NOT: { username: { startsWith: 'BHL-' } } },
        select: { username: true }
      });

      let maxNum = 0;
      allEmployees.forEach(emp => {
        const num = parseInt(emp.employeeCode.replace(/\D/g, ''));
        if (!isNaN(num) && num > maxNum) maxNum = num;
      });
      allUsers.forEach(u => {
        const num = parseInt(u.username.replace(/\D/g, ''));
        if (!isNaN(num) && num > maxNum) maxNum = num;
      });
      
      employeeCode = String(maxNum + 1);
    }
    res.json({ success: true, nextNik: employeeCode });
  } catch (err) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : (err.meta?.target || 'data');
      return res.status(400).json({ success: false, message: `Data duplikat pada kolom (${target}). Gunakan nilai lain.` });
    }
    handleControllerError(res, err, 'employeeController');
  }
};

const batchUpdateSalaryCategory = async (req, res) => {
  try {
    const { employeeIds, salaryCategory } = req.body;
    
    if (!employeeIds || !Array.isArray(employeeIds) || employeeIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Employee IDs are required' });
    }

    if (!salaryCategory) {
      return res.status(400).json({ success: false, message: 'Salary Category is required' });
    }

    const result = await prisma.employee.updateMany({
      where: {
        id: { in: employeeIds.map(id => parseInt(id)) }
      },
      data: { salaryCategory },
    });

    res.json({ 
      success: true, 
      message: `Updated salary category for ${result.count} employees`,
      data: result 
    });
  } catch (err) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : (err.meta?.target || 'data');
      return res.status(400).json({ success: false, message: `Data duplikat pada kolom (${target}). Gunakan nilai lain.` });
    }
    handleControllerError(res, err, 'employeeController');
  }
};

/**
 * Helper scope departemen untuk endpoint ringkasan (Contracts / Training)
 * agar DIREKTUR & ADMIN melihat semua departemen, sementara MANAGER tetap
 * dibatasi ke departemen yang dikelolanya (jika tidak manageAllDepts).
 */
const resolveSummaryDeptFilter = async (req) => {
  if (req.user?.role !== 'MANAGER') {
    return { allowed: true, departmentId: null };
  }
  const ma = await prisma.managerAccess.findUnique({ where: { userId: req.user.id } });
  if (!ma) return { allowed: false, departmentId: null };
  if (ma.manageAllDepts) return { allowed: true, departmentId: null };
  if (!ma.managedDeptId) return { allowed: false, departmentId: null };
  return { allowed: true, departmentId: ma.managedDeptId };
};

/**
 * GET /api/employees/contracts-summary
 * Daftar karyawan KONTRAK/PKWT (non-terminated) + statistik kontrak, dihitung di server.
 */
const getContractsSummary = async (req, res) => {
  try {
    const scope = await resolveSummaryDeptFilter(req);
    if (!scope.allowed) {
      return res.json({
        success: true,
        data: [],
        stats: { total: 0, expired: 0, critical: 0, active: 0, unknown: 0 },
      });
    }

    const { getUTCToday } = require('../utils/dateHelper');
    const { nonBhlWhere } = require('../utils/deviceSync');
    const whereClause = {
      status: { in: ['ACTIVE', 'ON_LEAVE'] },
      terminationDate: null,
      AND: [
        nonBhlWhere(),
        {
          OR: [
            { employmentStatus: { contains: 'PKWT', mode: 'insensitive' } },
            { employmentStatus: { contains: 'KONTRAK', mode: 'insensitive' } },
          ],
        },
      ],
    };
    if (scope.departmentId) whereClause.departmentId = scope.departmentId;

    const emps = await prisma.employee.findMany({
      where: whereClause,
      include: { department: true },
      orderBy: { contractEnd: 'asc' },
    });

    const today = getUTCToday();

    const data = emps.map(e => {
      let daysLeft = null;
      if (e.contractEnd) {
        const end = new Date(Date.UTC(e.contractEnd.getUTCFullYear(), e.contractEnd.getUTCMonth(), e.contractEnd.getUTCDate()));
        daysLeft = Math.ceil((end - today) / (1000 * 60 * 60 * 24));
      }
      return {
        dbId: e.id,
        employeeCode: e.employeeCode,
        name: e.name,
        email: e.email,
        status: e.status,
        dept: e.department?.name || null,
        position: e.position,
        employmentStatus: e.employmentStatus,
        contractDuration: e.contractDuration,
        joinDate: e.joinDate,
        contractEnd: e.contractEnd,
        daysLeft,
      };
    });

    const stats = {
      total: data.length,
      expired: data.filter(d => d.daysLeft !== null && d.daysLeft <= 0).length,
      critical: data.filter(d => d.daysLeft !== null && d.daysLeft > 0 && d.daysLeft <= 30).length,
      active: data.filter(d => d.daysLeft !== null && d.daysLeft > 30).length,
      unknown: data.filter(d => d.daysLeft === null).length,
    };

    res.json({ success: true, data, stats });
  } catch (err) {
    handleControllerError(res, err, 'employeeController.getContractsSummary');
  }
};

/**
 * GET /api/employees/training-summary
 * Daftar karyawan TRAINING (non-terminated) + statistik, dihitung di server.
 */
const getTrainingSummary = async (req, res) => {
  try {
    const scope = await resolveSummaryDeptFilter(req);
    if (!scope.allowed) {
      return res.json({
        success: true,
        data: [],
        stats: { total: 0, expired: 0, critical: 0, active: 0, unknown: 0 },
      });
    }

    const { getUTCToday } = require('../utils/dateHelper');
    const { nonBhlWhere } = require('../utils/deviceSync');
    const whereClause = {
      status: { in: ['ACTIVE', 'ON_LEAVE'] },
      terminationDate: null,
      AND: [
        nonBhlWhere(),
        { employmentStatus: { contains: 'TRAINING', mode: 'insensitive' } },
      ],
    };
    if (scope.departmentId) whereClause.departmentId = scope.departmentId;

    const emps = await prisma.employee.findMany({
      where: whereClause,
      include: { department: true },
      orderBy: { contractEnd: 'asc' },
    });

    const today = getUTCToday();

    const data = emps.map(e => {
      let daysLeft = null;
      if (e.contractEnd) {
        const end = new Date(Date.UTC(e.contractEnd.getUTCFullYear(), e.contractEnd.getUTCMonth(), e.contractEnd.getUTCDate()));
        daysLeft = Math.ceil((end - today) / (1000 * 60 * 60 * 24));
      }
      return {
        dbId: e.id,
        employeeCode: e.employeeCode,
        name: e.name,
        email: e.email,
        status: e.status,
        dept: e.department?.name || null,
        position: e.position,
        employmentStatus: e.employmentStatus,
        contractDuration: e.contractDuration,
        joinDate: e.joinDate,
        contractEnd: e.contractEnd,
        daysLeft,
      };
    });

    const stats = {
      total: data.length,
      expired: data.filter(d => d.daysLeft !== null && d.daysLeft <= 0).length,
      critical: data.filter(d => d.daysLeft !== null && d.daysLeft > 0 && d.daysLeft <= 30).length,
      active: data.filter(d => d.daysLeft !== null && d.daysLeft > 30).length,
      unknown: data.filter(d => d.daysLeft === null).length,
    };

    res.json({ success: true, data, stats });
  } catch (err) {
    handleControllerError(res, err, 'employeeController.getTrainingSummary');
  }
};

/**
 * GET /api/employees/:id/contract-history
 * Riwayat perpanjangan kontrak seorang karyawan.
 */
const getContractHistory = async (req, res) => {
  try {
    const employeeId = parseInt(req.params.id);
    const history = await prisma.contractHistory.findMany({
      where: { employeeId },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ success: true, data: history });
  } catch (err) {
    handleControllerError(res, err, 'employeeController.getContractHistory');
  }
};

module.exports = { getAll, getById, create, update, remove, importExcel, getProgress, getMasterOptions, batchUpdateShift, batchUpdateSalaryCategory, checkDuplicate, checkFingerIdDuplicate, getNextFingerId, getNextNik, getContractsSummary, getContractHistory, getTrainingSummary };
