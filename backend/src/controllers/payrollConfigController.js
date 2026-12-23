const prisma = require('../prismaClient');
const { recordAuditLog } = require('./auditLogController');
const { handleControllerError } = require('../middleware/validate');
const { nonBhlWhere, BHL_TOKENS } = require('../utils/deviceSync');
const { getUTCToday } = require('../utils/dateHelper');

// Default konfigurasi payroll & BHL — agar UI selalu menampilkan semua opsi walau belum pernah disimpan.
const PAYROLL_CONFIG_DEFAULTS = {
  umkSalary: '0',
  overtimeEnabled: 'false',
  overtimeMode: 'AUTO',              // AUTO (hitung dari jam pulang) | MANUAL (input SPL)
  overtimeFlatMode: 'false',         // true = samaratakan satu multiplier; false = beda per jenis hari
  overtimeFlatMultiplier: '1.5',
  overtimeHourlyDivisor: '173',
  attendancePenaltyEnabled: 'true',
  penaltyPerMinute: '0',
  pph21Enabled: 'true',
  bpjsApplyMode: 'BY_NUMBER',        // BY_NUMBER (hanya yg punya nomor) | ALL (semua karyawan)
  bpjsKesMaxSalary: '12000000',
  jpMaxSalary: '10022900',
  biayaJabatanRate: '0.05',
  biayaJabatanMaxMonthly: '500000',
  // Kebijakan Upah BHL Harian Flat (dapat disesuaikan di menu Pengaturan BHL)
  bhlStandardHours: '8',             // Jam kerja normal per hari (mis. 8 jam)
  bhlBreakMinutes: '60',             // Durasi istirahat yang dipotong dari jam kerja bruto (mis. 60 menit)
  bhlOvertimeEnabled: 'false',       // Jika true, kelebihan jam kerja di atas bhlStandardHours dihitung lembur per jam
};

const getConfig = async (req, res) => {
  try {
    const configs = await prisma.payrollConfig.findMany();
    const obj = { ...PAYROLL_CONFIG_DEFAULTS };
    configs.forEach(c => { obj[c.key] = c.value; });
    res.json({ success: true, data: obj });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const updateConfig = async (req, res) => {
  try {
    const entries = Object.entries(req.body);
    for (const [key, value] of entries) {
      await prisma.payrollConfig.upsert({
        where: { key },
        update: { value: String(value) },
        create: { key, value: String(value) },
      });
      // Sinkronkan overtimeMode ke tabel Settings agar checkOut/deviceSync/CCTV selalu selaras dengan Pengaturan Payroll
      if (key === 'overtimeMode') {
        await prisma.settings.upsert({
          where: { key: 'overtimeMode' },
          update: { value: String(value) },
          create: { key: 'overtimeMode', value: String(value) },
        });
      }
    }
    res.json({ success: true, message: 'Payroll config updated' });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

// ─── Salary Components ───────────────────────────

const getComponents = async (req, res) => {
  try {
    const components = await prisma.salaryComponent.findMany({
      orderBy: { sortOrder: 'asc' },
    });
    res.json({ success: true, data: components });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const createComponent = async (req, res) => {
  try {
    const { name, type, isFixed, defaultValue, sortOrder, calculationType, isTaxable } = req.body;
    if (!name || !type) return res.status(400).json({ success: false, message: 'Name and type are required' });

    const component = await prisma.salaryComponent.create({
      data: {
        name,
        type, // ALLOWANCE or DEDUCTION
        isFixed: isFixed !== false,
        defaultValue: parseFloat(defaultValue) || 0,
        sortOrder: parseInt(sortOrder) || 0,
        calculationType: calculationType || 'FIXED_MONTHLY',
        isTaxable: isTaxable === true,
      },
    });
    res.status(201).json({ success: true, data: component });
  } catch (err) {
    if (err.code === 'P2002') return res.status(400).json({ success: false, message: 'Component name already exists' });
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const updateComponent = async (req, res) => {
  try {
    const { name, type, isFixed, defaultValue, isActive, sortOrder, calculationType, isTaxable } = req.body;
    const data = {};
    if (name !== undefined) data.name = name;
    if (type !== undefined) data.type = type;
    if (isFixed !== undefined) data.isFixed = isFixed;
    if (defaultValue !== undefined) data.defaultValue = parseFloat(defaultValue);
    if (isActive !== undefined) data.isActive = isActive;
    if (sortOrder !== undefined) data.sortOrder = parseInt(sortOrder);
    if (calculationType !== undefined) data.calculationType = calculationType;
    if (isTaxable !== undefined) data.isTaxable = isTaxable;

    const component = await prisma.salaryComponent.update({
      where: { id: parseInt(req.params.id) },
      data,
    });
    res.json({ success: true, data: component });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const deleteComponent = async (req, res) => {
  try {
    await prisma.salaryComponent.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true, message: 'Component deleted' });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

// ─── Overtime Rules ──────────────────────────────

const getOvertimeRules = async (req, res) => {
  try {
    const rules = await prisma.overtimeRule.findMany({
      orderBy: [{ dayType: 'asc' }, { hourFrom: 'asc' }],
    });
    res.json({ success: true, data: rules });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const createOvertimeRule = async (req, res) => {
  try {
    const { name, dayType, hourFrom, hourTo, multiplier } = req.body;
    if (!name || !dayType) return res.status(400).json({ success: false, message: 'Name and dayType are required' });

    const rule = await prisma.overtimeRule.create({
      data: {
        name,
        dayType,
        hourFrom: parseFloat(hourFrom) || 0,
        hourTo: parseFloat(hourTo) || 1,
        multiplier: parseFloat(multiplier) || 1.5,
      },
    });
    res.status(201).json({ success: true, data: rule });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const updateOvertimeRule = async (req, res) => {
  try {
    const { name, dayType, hourFrom, hourTo, multiplier, isActive } = req.body;
    const data = {};
    if (name !== undefined) data.name = name;
    if (dayType !== undefined) data.dayType = dayType;
    if (hourFrom !== undefined) data.hourFrom = parseFloat(hourFrom);
    if (hourTo !== undefined) data.hourTo = parseFloat(hourTo);
    if (multiplier !== undefined) data.multiplier = parseFloat(multiplier);
    if (isActive !== undefined) data.isActive = isActive;

    const rule = await prisma.overtimeRule.update({
      where: { id: parseInt(req.params.id) },
      data,
    });
    res.json({ success: true, data: rule });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const deleteOvertimeRule = async (req, res) => {
  try {
    await prisma.overtimeRule.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true, message: 'Overtime rule deleted' });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

// ─── Employee Salary ─────────────────────────────

const getEmployeeSalaries = async (req, res) => {
  try {
    const { dept, type, search, page = 1, limit = 50 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const empWhere = {
      status: 'ACTIVE',
      terminationDate: null,
      AND: [
        nonBhlWhere(),
        { OR: [{ salary: null }, { salary: { employmentType: { notIn: BHL_TOKENS } } }] }
      ]
    };
    if (dept && dept !== 'All') empWhere.department = { name: dept };
    if (type && type !== 'All') {
      empWhere.salary = { employmentType: type };
    }
    if (search) {
      empWhere.AND.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { employeeCode: { contains: search, mode: 'insensitive' } },
        ]
      });
    }

    const [employees, total] = await Promise.all([
      prisma.employee.findMany({
        where: empWhere,
        include: {
          department: true,
          salary: true,
        },
        skip,
        take: parseInt(limit),
        orderBy: { name: 'asc' },
      }),
      prisma.employee.count({ where: empWhere }),
    ]);

    const result = employees.map(emp => ({
      id: emp.id,
      employeeCode: emp.employeeCode,
      name: emp.name,
      dept: emp.department?.name || '-',
      position: emp.position || '-',
      grade: emp.grade || '-',
      section: emp.section || '-',
      employmentStatus: emp.employmentStatus || '-',
      salaryCategory: emp.salaryCategory || 'UMK/UMR',
      salary: emp.salary ? {
        id: emp.salary.id,
        employmentType: emp.salary.employmentType,
        salaryType: emp.salary.salaryType,
        baseSalary: emp.salary.baseSalary,
        dailyRate: emp.salary.dailyRate,
        bhlType: emp.salary.bhlType,
        bhlJobRateId: emp.salary.bhlJobRateId,
        components: emp.salary.components,
        contractNumber: emp.salary.contractNumber,
        contractStart: emp.salary.contractStart,
        contractEnd: emp.salary.contractEnd,
        contractDuration: emp.salary.contractDuration,
        contractRenewalCount: emp.salary.contractRenewalCount,
        minWorkingDays: emp.salary.minWorkingDays,
      } : null,
    }));

    res.json({ success: true, data: result, total, page: parseInt(page), totalPages: Math.ceil(total / parseInt(limit)) });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const getEmployeeSalary = async (req, res) => {
  try {
    const empId = parseInt(req.params.empId);
    const salary = await prisma.employeeSalary.findUnique({
      where: { employeeId: empId },
      include: { employee: { include: { department: true } } },
    });

    if (!salary) {
      // Return employee info with no salary configured
      const emp = await prisma.employee.findUnique({
        where: { id: empId },
        include: { department: true },
      });
      if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
      return res.json({ success: true, data: { employee: emp, salary: null } });
    }

    res.json({ success: true, data: { employee: salary.employee, salary } });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const setEmployeeSalary = async (req, res) => {
  try {
    const empId = parseInt(req.params.empId);
    const {
      employmentType, salaryType, baseSalary, components,
      contractNumber, contractStart, contractEnd, contractDuration, contractRenewalCount,
      dailyRate, minWorkingDays, bhlType, bhlJobRateId
    } = req.body;

    const data = {
      employmentType: employmentType || 'TETAP',
      salaryType: salaryType || 'MONTHLY',
      baseSalary: parseFloat(baseSalary) || 0,
      components: components || null,
      contractNumber: contractNumber || null,
      contractStart: contractStart ? new Date(contractStart) : null,
      contractEnd: contractEnd ? new Date(contractEnd) : null,
      contractDuration: contractDuration || null,
      contractRenewalCount: parseInt(contractRenewalCount) || 0,
      dailyRate: dailyRate !== undefined && dailyRate !== null && dailyRate !== '' ? parseFloat(dailyRate) : null,
      minWorkingDays: minWorkingDays ? parseInt(minWorkingDays) : null,
    };

    if (bhlType !== undefined) {
      data.bhlType = bhlType === 'TARGET' ? 'TARGET' : 'FLAT';
    }
    if (bhlJobRateId !== undefined) {
      data.bhlJobRateId = bhlJobRateId ? parseInt(bhlJobRateId, 10) : null;
    }

    const salary = await prisma.employeeSalary.upsert({
      where: { employeeId: empId },
      update: data,
      create: { employeeId: empId, ...data },
    });

    // Hanya sinkronkan employmentStatus menjadi 'HARIAN' jika diset HARIAN (agar PKWT/Training tidak tertimpa jadi Tetap)
    if (data.employmentType === 'HARIAN') {
      await prisma.employee.update({
        where: { id: empId },
        data: { employmentStatus: 'HARIAN' }
      });
    } else {
      const empCur = await prisma.employee.findUnique({ where: { id: empId }, select: { employmentStatus: true } });
      if (!empCur?.employmentStatus) {
        const mappedStatus = data.employmentType === 'KONTRAK' ? 'Karyawan Kontrak' : 'Karyawan Tetap';
        await prisma.employee.update({ where: { id: empId }, data: { employmentStatus: mappedStatus } });
      }
    }

    res.json({ success: true, message: 'Employee salary saved', data: salary });

    if (req.user) {
      recordAuditLog({
        userId: req.user.id, username: req.user.username, role: req.user.role,
        action: 'UPDATE', entity: 'EmployeeSalary', entityId: empId,
        details: { baseSalary: data.baseSalary, employmentType: data.employmentType, bhlType: data.bhlType, bhlJobRateId: data.bhlJobRateId },
        ipAddress: req.ip,
      });
    }
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const batchSetSalary = async (req, res) => {
  try {
    const { employeeIds, employmentType, salaryType, baseSalary, components, dailyRate, minWorkingDays, bhlType, bhlJobRateId } = req.body;

    if (!employeeIds || !Array.isArray(employeeIds) || employeeIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Employee IDs are required' });
    }

    let updated = 0;
    for (const empId of employeeIds) {
      const parsedEmpId = parseInt(empId, 10);
      const data = {
        employmentType: employmentType || 'TETAP',
        salaryType: salaryType || 'MONTHLY',
        baseSalary: parseFloat(baseSalary) || 0,
        components: components || null,
        dailyRate: dailyRate !== undefined && dailyRate !== null && dailyRate !== '' ? parseFloat(dailyRate) : null,
        minWorkingDays: minWorkingDays ? parseInt(minWorkingDays) : null,
      };
      if (bhlType !== undefined) data.bhlType = bhlType === 'TARGET' ? 'TARGET' : 'FLAT';
      if (bhlJobRateId !== undefined) data.bhlJobRateId = bhlJobRateId ? parseInt(bhlJobRateId, 10) : null;

      await prisma.employeeSalary.upsert({
        where: { employeeId: parsedEmpId },
        update: data,
        create: { employeeId: parsedEmpId, ...data },
      });
      if (data.employmentType === 'HARIAN') {
        await prisma.employee.update({ where: { id: parsedEmpId }, data: { employmentStatus: 'HARIAN' } });
      }
      updated++;
    }

    res.json({ success: true, message: `Salary updated for ${updated} employees` });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

// ─── PKWT Alerts ─────────────────────────────────

const getPkwtAlerts = async (req, res) => {
  try {
    const employees = await prisma.employee.findMany({
      where: {
        status: 'ACTIVE',
        terminationDate: null,
        contractEnd: { not: null },
        AND: [
          nonBhlWhere(),
          {
            OR: [
              { employmentStatus: { contains: 'KONTRAK', mode: 'insensitive' } },
              { employmentStatus: { contains: 'PKWT', mode: 'insensitive' } },
            ],
          },
        ],
      },
      include: {
        department: true,
      },
      orderBy: { contractEnd: 'asc' },
    });

    const today = getUTCToday();
    const alerts = employees.map(emp => {
      const endUtc = new Date(Date.UTC(emp.contractEnd.getUTCFullYear(), emp.contractEnd.getUTCMonth(), emp.contractEnd.getUTCDate()));
      const daysLeft = Math.ceil((endUtc - today) / (1000 * 60 * 60 * 24));
      let alertLevel = 'normal';
      if (daysLeft <= 0) alertLevel = 'expired';
      else if (daysLeft <= 7) alertLevel = 'critical';
      else if (daysLeft <= 14) alertLevel = 'warning';
      else if (daysLeft <= 30) alertLevel = 'attention';

      return {
        id: emp.id,
        employeeId: emp.id,
        employeeName: emp.name,
        employeeCode: emp.employeeCode,
        department: emp.department?.name || '-',
        contractDuration: emp.contractDuration,
        contractEnd: emp.contractEnd,
        daysLeft,
        alertLevel,
        renewalCount: 0, // Simplified as it's no longer tracked in Employee model directly
      };
    });

    res.json({ success: true, data: alerts });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

// ─── Position Allowance Matrix ───────────────────

const getPositionAllowances = async (req, res) => {
  try {
    const { position } = req.query;
    const where = {};
    if (position) where.position = position;

    const data = await prisma.positionAllowance.findMany({
      where,
      include: { salaryComponent: true },
      orderBy: [{ position: 'asc' }, { salaryComponent: { sortOrder: 'asc' } }],
    });
    res.json({ success: true, data });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const getPositionAllowanceMatrix = async (req, res) => {
  try {
    // Get all unique positions from employees
    const positions = await prisma.employee.findMany({
      where: { status: 'ACTIVE' },
      select: { position: true },
      distinct: ['position'],
    });
    const uniquePositions = positions.map(p => p.position).filter(Boolean).sort();

    // Get all active ALLOWANCE components
    const components = await prisma.salaryComponent.findMany({
      where: { type: 'ALLOWANCE', isActive: true },
      orderBy: { sortOrder: 'asc' },
    });

    // Get all existing position allowances
    const existing = await prisma.positionAllowance.findMany({
      include: { salaryComponent: true },
    });

    // Build matrix: { position -> { componentId -> nominal } }
    const matrix = {};
    for (const pos of uniquePositions) {
      matrix[pos] = {};
      for (const comp of components) {
        const found = existing.find(e => e.position === pos && e.salaryComponentId === comp.id);
        matrix[pos][comp.id] = found ? found.nominal : 0;
      }
    }

    res.json({ success: true, data: { positions: uniquePositions, components, matrix, existing } });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const upsertPositionAllowance = async (req, res) => {
  try {
    const { position, salaryComponentId, nominal } = req.body;
    if (!position || !salaryComponentId) {
      return res.status(400).json({ success: false, message: 'Position and component are required' });
    }

    const data = await prisma.positionAllowance.upsert({
      where: {
        position_salaryComponentId: {
          position,
          salaryComponentId: parseInt(salaryComponentId),
        },
      },
      update: { nominal: parseFloat(nominal) || 0 },
      create: {
        position,
        salaryComponentId: parseInt(salaryComponentId),
        nominal: parseFloat(nominal) || 0,
      },
    });
    res.json({ success: true, data });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const batchUpsertPositionAllowances = async (req, res) => {
  try {
    const { entries } = req.body; // [{ position, salaryComponentId, nominal }]
    if (!entries || !Array.isArray(entries)) {
      return res.status(400).json({ success: false, message: 'Entries array is required' });
    }

    let count = 0;
    for (const entry of entries) {
      await prisma.positionAllowance.upsert({
        where: {
          position_salaryComponentId: {
            position: entry.position,
            salaryComponentId: parseInt(entry.salaryComponentId),
          },
        },
        update: { nominal: parseFloat(entry.nominal) || 0 },
        create: {
          position: entry.position,
          salaryComponentId: parseInt(entry.salaryComponentId),
          nominal: parseFloat(entry.nominal) || 0,
        },
      });
      count++;
    }

    res.json({ success: true, message: `Updated ${count} position allowances` });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

const deletePositionAllowance = async (req, res) => {
  try {
    await prisma.positionAllowance.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true, message: 'Position allowance deleted' });
  } catch (err) {
    handleControllerError(res, err, 'payrollConfigController');
  }
};

module.exports = {
  getConfig, updateConfig,
  getComponents, createComponent, updateComponent, deleteComponent,
  getOvertimeRules, createOvertimeRule, updateOvertimeRule, deleteOvertimeRule,
  getEmployeeSalaries, getEmployeeSalary, setEmployeeSalary, batchSetSalary,
  getPkwtAlerts,
  getPositionAllowances, getPositionAllowanceMatrix, upsertPositionAllowance, batchUpsertPositionAllowances, deletePositionAllowance,
};
