const prisma = require('../prismaClient');
const { handleControllerError } = require('../middleware/validate');
const { getUTCToday, getUTCYesterday, getUTCStartOfMonth, toJakartaDateString } = require('../utils/dateHelper');
const { nonBhlWhere, BHL_TOKENS } = require('../utils/deviceSync');

const OUT_TOKENS = ['KELUAR', 'Keluar', 'keluar', 'OUT', 'Out', 'out'];
const ACTIVE_REGULAR_EMP = {
  status: 'ACTIVE',
  terminationDate: null,
  AND: [
    nonBhlWhere(),
    { OR: [{ employmentStatus: null }, { employmentStatus: { notIn: OUT_TOKENS } }] },
  ],
};

/**
 * GET /api/dashboard/stats
 */
const getStats = async (req, res) => {
  try {
    const today = getUTCToday();
    const tomorrow = new Date(today);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const yesterday = getUTCYesterday();

    const [totalEmployees, prevTotal, todayRecords, yesterdayRecords] = await Promise.all([
      prisma.employee.count({ where: ACTIVE_REGULAR_EMP }),
      prisma.employee.count({ where: { ...ACTIVE_REGULAR_EMP, createdAt: { lt: today } } }),
      prisma.attendance.findMany({
        where: { date: { gte: today, lt: tomorrow }, employee: ACTIVE_REGULAR_EMP },
      }),
      prisma.attendance.findMany({
        where: { date: { gte: yesterday, lt: today }, employee: ACTIVE_REGULAR_EMP },
      }),
    ]);

    const present = todayRecords.filter(r => ['PRESENT', 'EARLY_DEPARTURE', 'HALF_DAY'].includes(r.status)).length;
    const lateRecords = todayRecords.filter(r => r.status === 'LATE');
    const late = lateRecords.length;
    const onLeave = todayRecords.filter(r => ['IZIN', 'SAKIT', 'CUTI'].includes(r.status)).length;
    const presentToday = present + late;

    const prevPresent = yesterdayRecords.filter(r => ['PRESENT', 'LATE', 'EARLY_DEPARTURE', 'HALF_DAY'].includes(r.status)).length;
    const prevLateRecords = yesterdayRecords.filter(r => r.status === 'LATE');
    const prevLate = prevLateRecords.length;
    const prevAvgLate = prevLate > 0
      ? Math.round(prevLateRecords.reduce((s, r) => s + (r.lateMinutes || 0), 0) / prevLate)
      : 0;

    const avgLate = late > 0
      ? Math.round(lateRecords.reduce((s, r) => s + (r.lateMinutes || 0), 0) / late)
      : 0;

    const empChange = totalEmployees - prevTotal;
    const presentChange = prevPresent === 0 ? 0 : Math.round(((presentToday - prevPresent) / prevPresent) * 100);
    const lateDiff = late - prevLate;
    const avgLateDiff = avgLate - prevAvgLate;

    res.json({
      success: true,
      data: {
        totalEmployees,
        totalEmployeesChange: empChange >= 0 ? `+${empChange}` : `${empChange}`,
        presentToday,
        presentTodayChange: prevPresent === 0 ? '0%' : (presentChange >= 0 ? `+${presentChange}%` : `${presentChange}%`),
        lateArrivals: late,
        lateArrivalsChange: lateDiff >= 0 ? `+${lateDiff}` : `${lateDiff}`,
        onLeave,
        avgLateTime: `${avgLate}m`,
        avgLateTimeChange: avgLateDiff >= 0 ? `+${avgLateDiff}m` : `${avgLateDiff}m`,
        absent: Math.max(0, totalEmployees - (presentToday + onLeave)),
      },
    });
  } catch (err) {
    handleControllerError(res, err, 'dashboardController');
  }
};

/**
 * GET /api/dashboard/weekly-trends
 */
const getWeeklyTrends = async (req, res) => {
  try {
    const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const todayUtc = getUTCToday();
    const weekStart = new Date(todayUtc);
    weekStart.setUTCDate(weekStart.getUTCDate() - 6);
    const weekEnd = new Date(todayUtc);
    weekEnd.setUTCDate(weekEnd.getUTCDate() + 1);

    const records = await prisma.attendance.findMany({
      where: {
        date: { gte: weekStart, lt: weekEnd },
        employee: ACTIVE_REGULAR_EMP,
      },
      select: { date: true, status: true },
    });

    const dayMap = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(todayUtc);
      d.setUTCDate(d.getUTCDate() - i);
      const key = toJakartaDateString(d);
      dayMap[key] = { name: dayLabels[d.getUTCDay()], present: 0, late: 0, leave: 0 };
    }

    records.forEach(r => {
      const key = toJakartaDateString(r.date);
      if (dayMap[key]) {
        if (['PRESENT', 'EARLY_DEPARTURE', 'HALF_DAY'].includes(r.status)) dayMap[key].present++;
        else if (r.status === 'LATE') dayMap[key].late++;
        else if (['IZIN', 'SAKIT', 'CUTI'].includes(r.status)) dayMap[key].leave++;
      }
    });

    res.json({ success: true, data: Object.values(dayMap) });
  } catch (err) {
    handleControllerError(res, err, 'dashboardController');
  }
};

/**
 * GET /api/dashboard/dept-lateness
 */
const getDeptLateness = async (req, res) => {
  try {
    const startOfMonth = getUTCStartOfMonth();

    const departments = await prisma.department.findMany({ orderBy: { name: 'asc' } });
    const colors = ['#10b981', '#f59e0b', '#3b82f6', '#ef4444', '#8b5cf6', '#ec4899'];

    const data = await Promise.all(departments.map(async (dept, idx) => {
      const totalLate = await prisma.attendance.aggregate({
        where: {
          date: { gte: startOfMonth },
          status: 'LATE',
          employee: {
            ...ACTIVE_REGULAR_EMP,
            departmentId: dept.id,
          },
        },
        _sum: { lateMinutes: true },
      });

      return {
        dept: dept.name.length > 10 ? dept.name.substring(0, 10) : dept.name,
        fullName: dept.name,
        minutes: totalLate._sum.lateMinutes || 0,
        color: colors[idx % colors.length],
      };
    }));

    res.json({ success: true, data });
  } catch (err) {
    handleControllerError(res, err, 'dashboardController');
  }
};

/**
 * GET /api/dashboard/recent-late
 */
const getRecentLate = async (req, res) => {
  try {
    const records = await prisma.attendance.findMany({
      where: {
        status: 'LATE',
        employee: ACTIVE_REGULAR_EMP,
      },
      include: { employee: { include: { department: true } } },
      orderBy: { checkIn: 'desc' },
      take: 5,
    });

    res.json({
      success: true,
      data: records.map(r => ({
        name: r.employee.name,
        dept: r.employee.department?.name || '-',
        lateMinutes: r.lateMinutes,
        checkIn: r.checkIn ? r.checkIn.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta', hour12: false }) : '--:--',
        avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${r.employee.name}`,
      })),
    });
  } catch (err) {
    handleControllerError(res, err, 'dashboardController');
  }
};

/**
 * GET /api/dashboard/notifications
 */
const getAdminNotifications = async (req, res) => {
  try {
    const notifications = [];
    let idCounter = 1;

    // 1. Pending Face Enrollments (active non-BHL only)
    const pendingFaces = await prisma.employee.findMany({
      where: {
        ...ACTIVE_REGULAR_EMP,
        faceStatus: 'PENDING',
      },
      take: 5,
      orderBy: { createdAt: 'desc' }
    });

    pendingFaces.forEach(emp => {
      notifications.push({
        id: idCounter++,
        title: 'Pending Face Enrollment',
        desc: `${emp.name} needs face data enrollment`,
        time: 'Action Required',
        type: 'warning'
      });
    });

    // 2. Pending Leave Requests
    const pendingLeaves = await prisma.leaveRequest.findMany({
      where: { status: 'PENDING', employee: ACTIVE_REGULAR_EMP },
      include: { employee: true },
      take: 5,
      orderBy: { createdAt: 'desc' }
    });

    pendingLeaves.forEach(leave => {
      notifications.push({
        id: idCounter++,
        title: 'New Leave Request',
        desc: `${leave.employee.name} requested ${leave.type}`,
        time: new Date(leave.createdAt).toLocaleDateString('id-ID'),
        type: 'info'
      });
    });

    // 3. Pending Corrections
    const pendingCorrections = await prisma.correctionRequest.findMany({
      where: { status: 'PENDING', employee: ACTIVE_REGULAR_EMP },
      include: { employee: true },
      take: 5,
      orderBy: { createdAt: 'desc' }
    });

    pendingCorrections.forEach(corr => {
      notifications.push({
        id: idCounter++,
        title: 'Attendance Correction',
        desc: `${corr.employee.name} requested correction for ${toJakartaDateString(corr.date)}`,
        time: new Date(corr.createdAt).toLocaleDateString('id-ID'),
        type: 'info'
      });
    });

    // 4. Expiring PKWT Contracts (within 30 days, active non-BHL only)
    const today = getUTCToday();
    const limitDate = new Date(today);
    limitDate.setUTCDate(limitDate.getUTCDate() + 30);

    const expiringContracts = await prisma.employee.findMany({
      where: {
        ...ACTIVE_REGULAR_EMP,
        contractEnd: {
          not: null,
          gte: today,
          lte: limitDate
        },
        OR: [
          { employmentStatus: { contains: 'PKWT', mode: 'insensitive' } },
          { employmentStatus: { contains: 'KONTRAK', mode: 'insensitive' } }
        ]
      },
      take: 5,
      orderBy: { contractEnd: 'asc' }
    });

    expiringContracts.forEach(emp => {
      notifications.push({
        id: idCounter++,
        title: 'Kontrak PKWT Segera Berakhir',
        desc: `${emp.name} (PKWT) berakhir pada ${toJakartaDateString(emp.contractEnd)}`,
        time: 'Evaluasi Diperlukan',
        type: 'warning'
      });
    });

    res.json({ success: true, data: notifications });
  } catch (err) {
    handleControllerError(res, err, 'dashboardController');
  }
};

module.exports = { getStats, getWeeklyTrends, getDeptLateness, getRecentLate, getAdminNotifications };
