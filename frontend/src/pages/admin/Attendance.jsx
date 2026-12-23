import { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { attendanceAPI, employeeAPI, settingsAPI, calendarAPI, getFileUrl } from '../../services/api';
import PrintableAttendanceReport from '../../components/payroll/PrintableAttendanceReport';
import { 
  Edit2, LayoutDashboard, Clock, RefreshCw, Upload, 
  FileSpreadsheet, Printer, FileText, Calendar 
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { writeFileWithDemo } from '../../utils/xlsxExport';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { isPresent, isAbsent, STATUS_CATEGORY, normalizeStatusCategory, getStatusLabel } from '../../utils/statusUtils';
import { toJakartaDateString, getJakartaTodayString, startOfMonthJakarta, endOfMonthJakarta, eachDateInRange } from '../../utils/dateUtils';

// Import our modular sub-components
import AttendanceSummary from '../../components/admin/attendance/AttendanceSummary';
import AttendanceFilters from '../../components/admin/attendance/AttendanceFilters';
import AttendanceTable from '../../components/admin/attendance/AttendanceTable';
import AttendanceModals from '../../components/admin/attendance/AttendanceModals';
import DepartmentSummaryTable from '../../components/admin/attendance/DepartmentSummaryTable';
import ExportDialog from '../../components/admin/export/ExportDialog';
import MonthlyMatrix from '../../components/admin/attendance/MonthlyMatrix';

const formatDuration = (minutes, lang = 'id') => {
  const isIndo = lang.startsWith('id');
  const isKo = lang.startsWith('ko');
  const isZh = lang.startsWith('zh');
  
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  
  const hrStr = isIndo ? 'jam' : isKo ? '시간' : isZh ? '小时' : 'hr';
  const minStr = isIndo ? 'menit' : isKo ? '분' : isZh ? '分钟' : 'min';
  
  if (h === 0) return `${m} ${minStr}`;
  if (m === 0) return `${h} ${hrStr}`;
  return `${h} ${hrStr} ${m} ${minStr}`;
};

const getReportPeriodLabel = (filters, lang = 'id') => {
  const isIndo = lang.startsWith('id');
  const isKo = lang.startsWith('ko');
  const isZh = lang.startsWith('zh');

  const monthsIndo = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];
  const monthsEng = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  let dateObj = new Date();
  if (filters.period === 'Last Month' || filters.period === 'LastMonth') {
    // "Bulan Lalu" tidak punya startDate/endDate → label harus bulan sebelumnya, bukan bulan berjalan
    dateObj = new Date(dateObj.getFullYear(), dateObj.getMonth() - 1, 1);
  } else if (filters.startDate) {
    const parsed = new Date(filters.startDate);
    if (!isNaN(parsed.getTime())) {
      dateObj = parsed;
    }
  } else if (filters.endDate) {
    const parsed = new Date(filters.endDate);
    if (!isNaN(parsed.getTime())) {
      dateObj = parsed;
    }
  }

  const y = dateObj.getFullYear();
  const m = dateObj.getMonth();

  if (isIndo) {
    return `${monthsIndo[m]} ${y}`;
  } else if (isKo) {
    return `${y}년 ${m + 1}월`;
  } else if (isZh) {
    return `${y}年 ${m + 1}月`;
  } else {
    return `${monthsEng[m]} ${y}`;
  }
};

const translateStatus = (status, lang) => {
  const isIndo = lang.startsWith('id');
  const isKo = lang.startsWith('ko');
  const isZh = lang.startsWith('zh');
  const normalized = (status || '').toUpperCase();
  
  const map = {
    'PRESENT': isIndo ? 'Hadir' : isKo ? '출석' : isZh ? '出勤' : 'Present',
    'HADIR': isIndo ? 'Hadir' : isKo ? '출석' : isZh ? '出勤' : 'Present',
    'LATE': isIndo ? 'Terlambat' : isKo ? '지각' : isZh ? '迟到' : 'Late',
    'TERLAMBAT': isIndo ? 'Terlambat' : isKo ? '지각' : isZh ? '迟到' : 'Late',
    'MANGKIR': isIndo ? 'Mangkir' : isKo ? '무단결근' : isZh ? '旷工' : 'Unexcused',
    'MISSING': isIndo ? 'Mangkir' : isKo ? '무단결근' : isZh ? '旷工' : 'Unexcused',
    'HOLIDAY': isIndo ? 'Libur' : isKo ? '공휴일' : isZh ? '节假日' : 'Holiday',
    'LIBUR': isIndo ? 'Libur' : isKo ? '공휴일' : isZh ? '节假日' : 'Holiday',
    'CUTI': isIndo ? 'Cuti' : isKo ? '휴가' : isZh ? '请假' : 'Leave',
    'LEAVE': isIndo ? 'Cuti' : isKo ? '휴가' : isZh ? '请假' : 'Leave',
    'SAKIT': isIndo ? 'Sakit' : isKo ? '병가' : isZh ? '病假' : 'Medical',
    'MEDICAL': isIndo ? 'Sakit' : isKo ? '병가' : isZh ? '病假' : 'Medical',
    'IZIN': isIndo ? 'Izin' : isKo ? '외출/조退' : isZh ? '事假' : 'Permit',
    'PERMIT': isIndo ? 'Izin' : isKo ? '외출/조退' : isZh ? '事假' : 'Permit',
    'ABSENT': isIndo ? 'Alpa' : isKo ? '결근' : isZh ? '缺勤' : 'Absent',
    'ALPA': isIndo ? 'Alpa' : isKo ? '결근' : isZh ? '缺勤' : 'Absent',
    'ALPHA': isIndo ? 'Alpa' : isKo ? '결근' : isZh ? '缺勤' : 'Absent',
    'EARLY_DEPARTURE': isIndo ? 'Pulang Cepat' : isKo ? '조기 퇴근' : isZh ? '早退' : 'Early Departure',
    'PULANG CEPAT': isIndo ? 'Pulang Cepat' : isKo ? '조기 퇴근' : isZh ? '早退' : 'Early Departure',
    'BELUM_ABSEN': isIndo ? 'Belum Absen' : isKo ? '미출석' : isZh ? '未打卡' : 'Not Clocked In',
    'TIDAK_HADIR': isIndo ? 'Tidak Hadir' : isKo ? '결근' : isZh ? '未出勤' : 'Absent',
  };
  return map[normalized] || status;
};

const translateMethod = (method, lang) => {
  const isIndo = lang.startsWith('id');
  const isKo = lang.startsWith('ko');
  const isZh = lang.startsWith('zh');
  
  const map = {
    'Face CCTV': isIndo ? 'Face CCTV' : isKo ? '페이스 CCTV' : isZh ? '人脸CCTV' : 'Face CCTV',
    'Face HP': isIndo ? 'Face HP' : isKo ? '페이스 HP' : isZh ? '手机人脸' : 'Face HP',
    'Pinned': isIndo ? 'Pinned' : isKo ? 'PIN 입력' : isZh ? 'PIN密码' : 'Pinned',
    'Fingered': isIndo ? 'Fingered' : isKo ? '지문 인식' : isZh ? '指纹打卡' : 'Fingered',
    'Manual': isIndo ? 'Manual' : isKo ? '수동 입력' : isZh ? '手工录入' : 'Manual',
    '-': '-'
  };
  return map[method] || method;
};

const getRecordTimestamp = (r) => {
  if (!r) return 0;
  const iso = toJakartaDateString(r.rawDate || r.date);
  if (iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  }
  const fallback = new Date(r.rawDate || r.date).getTime();
  return isNaN(fallback) ? 0 : fallback;
};

const parseLocalDateInput = (str) => {
  const iso = toJakartaDateString(str);
  if (iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(str);
};

const getPaddedRecords = (rawRecords, summary, appliedFilters, sortConfig) => {
  if (!rawRecords || rawRecords.length === 0) return [];
  const safeSort = (records = rawRecords) => {
    const dir = sortConfig?.order === 'desc' ? -1 : 1;
    return [...records].sort((a, b) => {
      if (sortConfig?.key === 'status') {
        return (a.status || '').localeCompare(b.status || '') * dir;
      }
      if (sortConfig?.key === 'name') {
        return (a.name || '').localeCompare(b.name || '') * dir;
      }
      if (sortConfig?.key === 'dept') {
        return (a.dept || '').localeCompare(b.dept || '') * dir;
      }
      return (getRecordTimestamp(a) - getRecordTimestamp(b)) * dir;
    });
  };
  try {
    // Jika backend sudah mengembalikan data lengkap (termasuk virtual rows dari includeAbsent=true)
    // atau jika user memfilter status tertentu / menonaktifkan includeAbsent, jangan timpa dengan dummy row frontend
    if (
      appliedFilters?.includeAbsent === false ||
      (appliedFilters?.status && appliedFilters.status !== 'All') ||
      rawRecords.some(r => r && r.isVirtual !== undefined)
    ) {
      return safeSort(rawRecords);
    }

    const uniqueEmployeeCount = summary?.uniqueEmployeeCount || 1;

    if (uniqueEmployeeCount === 1 && appliedFilters.search) {
      let startDate, endDate;
      const now = new Date();
      const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      
      if (appliedFilters.period === 'This Month') {
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      } else if (appliedFilters.period === 'Last Month' || appliedFilters.period === 'LastMonth') {
        startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        endDate = new Date(now.getFullYear(), now.getMonth(), 0);
      } else if (appliedFilters.period === 'This Week') {
        const day = now.getDay();
        const diff = now.getDate() - (day === 0 ? 6 : day - 1);
        startDate = new Date(now.getFullYear(), now.getMonth(), diff);
        endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      } else if (appliedFilters.period === '7 days') {
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
        endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      } else if (appliedFilters.period === 'Custom' && appliedFilters.startDate && appliedFilters.endDate) {
        startDate = parseLocalDateInput(appliedFilters.startDate);
        endDate = parseLocalDateInput(appliedFilters.endDate);
        if (endDate > todayEnd) endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      } else {
        return safeSort(rawRecords);
      }

      const padData = [];
      const dataMap = {};
      // Pembatas aman: gunakan rawDate atau parser tanggal Indonesia agar bulan Mei/Agu/Okt/Des tidak hilang
      rawRecords.slice(0, 20000).forEach(r => {
        const isoMatch = toJakartaDateString(r.rawDate || r.date);
        if (isoMatch) {
          dataMap[isoMatch] = r;
        }
      });

      const empRef = rawRecords[0];
      const overrides = summary?.calendarOverrides || [];
      const overrideMap = {};
      overrides.forEach(c => {
        if (!c || !c.date) return;
        const dStr = String(c.date).split('T')[0];
        overrideMap[dStr] = c.type;
      });
      const workingDays = summary?.workingDays || [1,2,3,4,5];

      const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
      const end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
      // Pembatas aman: tanggal tak valid / terbalik → jangan padding (cegah freeze)
      if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
        return safeSort(rawRecords);
      }
      const MAX_PAD_DAYS = 400; // batas keras iterasi (mis. ±13 bulan) agar tak pernah membeku

      for (let d = new Date(start), guardCount = 0; d <= end && guardCount < MAX_PAD_DAYS; d.setDate(d.getDate() + 1), guardCount++) {
        const isoKey = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
        const displayDate = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
        
        if (dataMap[isoKey]) {
          padData.push(dataMap[isoKey]);
        } else {
          const rawUtc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
          const isoDate = toJakartaDateString(rawUtc);
          const dayOfWeek = d.getDay();
          const overrideType = overrideMap[isoDate];
          
          let isLibur = false;
          if (overrideType) {
            isLibur = overrideType === 'HOLIDAY';
          } else {
            isLibur = !workingDays.includes(dayOfWeek);
          }

          padData.push({
            id: `pad-${d.getTime()}`,
            name: empRef.name,
            employeeCode: empRef.employeeCode,
            dept: empRef.dept,
            section: empRef.section,
            position: empRef.position,
            date: displayDate,
            rawDate: rawUtc.toISOString(),
            checkIn: '--:--',
            checkOut: '--:--',
            status: isLibur ? 'Libur' : 'Alpa',
            statusCategory: isLibur ? STATUS_CATEGORY.LIBUR : STATUS_CATEGORY.ALPA,
            lateMinutes: 0,
            overtimeHours: 0,
            mode: '-',
            isVirtual: true,
          });
        }
      }
      
      return safeSort(padData);
    }

    return safeSort(rawRecords);
  } catch (e) {
    console.error('getPaddedRecords gagal, fallback ke data apa adanya:', e);
    return safeSort(rawRecords);
  }
};

const getPrintPaddedLogs = (rawLogs, emp, selectedMonth, summary) => {
  const year = parseInt(selectedMonth.split('-')[0], 10);
  const month = parseInt(selectedMonth.split('-')[1], 10);

  const startDate = startOfMonthJakarta(year, month);
  let endDate = endOfMonthJakarta(year, month);
  const todayStr = getJakartaTodayString();
  if (selectedMonth === todayStr.slice(0, 7) && endDate > todayStr) {
    endDate = todayStr;
  }

  const dataMap = {};
  (rawLogs || []).forEach(r => {
    const dStr = toJakartaDateString(r.rawDate || r.date);
    if (dStr) {
      dataMap[dStr] = r;
    }
  });

  const overrides = summary?.calendarOverrides || [];
  const overrideMap = {};
  overrides.forEach(c => {
    if (!c || !c.date) return;
    const dStr = toJakartaDateString(c.date);
    overrideMap[dStr] = c.type;
  });
  const workingDays = summary?.workingDays || [1, 2, 3, 4, 5];

  const dateList = eachDateInRange(startDate, endDate);
  const padData = [];

  for (const dStr of dateList) {
    if (dataMap[dStr]) {
      padData.push(dataMap[dStr]);
    } else {
      const [y, m, d] = dStr.split('-').map(Number);
      const utcDate = new Date(Date.UTC(y, m - 1, d));
      const dayOfWeek = utcDate.getUTCDay();
      const overrideType = overrideMap[dStr];

      let isLibur = false;
      if (overrideType) {
        isLibur = overrideType === 'HOLIDAY';
      } else {
        isLibur = !workingDays.includes(dayOfWeek);
      }

      // Check joinDate and terminationDate
      const joinStr = emp?.joinDate ? toJakartaDateString(emp.joinDate) : null;
      const termStr = emp?.terminationDate ? toJakartaDateString(emp.terminationDate) : null;

      let status = isLibur ? 'Libur' : 'Alpa';
      let statusCategory = isLibur ? STATUS_CATEGORY.LIBUR : STATUS_CATEGORY.ALPA;

      if (joinStr && dStr < joinStr) {
        status = '-';
        statusCategory = STATUS_CATEGORY.BELUM_JOIN;
      } else if (termStr && dStr > termStr) {
        status = '-';
        statusCategory = STATUS_CATEGORY.SUDAH_KELUAR;
      }

      const displayDate = utcDate.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

      padData.push({
        id: `pad-${dStr}`,
        name: emp.name,
        employeeCode: emp.id || emp.employeeCode,
        dept: emp.dept || 'UMUM',
        section: emp.section || '—',
        position: emp.position || '—',
        date: displayDate,
        rawDate: utcDate,
        checkIn: '--:--',
        checkOut: '--:--',
        status,
        statusCategory,
        lateMinutes: 0,
        overtimeHours: 0,
        mode: '-',
      });
    }
  }

  return padData.sort((a, b) => {
    const aTime = a.rawDate ? new Date(a.rawDate).getTime() : 0;
    const bTime = b.rawDate ? new Date(b.rawDate).getTime() : 0;
    return aTime - bTime;
  });
};

const Attendance = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const [isImportOpen, setImportOpen] = useState(false);
  const [isRecalcModalOpen, setRecalcModalOpen] = useState(false);
  const [isSwapModalOpen, setSwapModalOpen] = useState(false);
  
  const [recalcRange, setRecalcRange] = useState({ start: '', end: '' });
  const [swapRange, setSwapRange] = useState({ sourceDate: '', targetDate: '' });
  const [isUploading, setIsUploading] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [sortConfig, setSortConfig] = useState({ key: 'date', order: 'desc' });
  const [correctionModal, setCorrectionModal] = useState({ isOpen: false, recordId: null, employeeName: '', currentStatus: '', newStatus: 'CUTI', notes: '', overtimeHours: 0, checkInTime: '', checkOutTime: '', lateMinutes: 0, attachment: '' });
  
  const [photoModal, setPhotoModal] = useState({
    isOpen: false,
    photoUrl: '',
    employeeName: '',
    date: '',
    type: '',
    similarity: null,
    cameraId: ''
  });

  const parseTimeForInput = (timeStr) => {
    if (!timeStr || timeStr.includes('--')) return '';
    const [time, modifier] = timeStr.split(' ');
    if (!time || !modifier) return timeStr;
    let [hours, minutes] = time.split(':');
    if (hours === '12') hours = '00';
    if (modifier === 'PM') hours = String(parseInt(hours, 10) + 12);
    return `${hours.padStart(2, '0')}:${minutes}`;
  };

  const [isCorrecting, setIsCorrecting] = useState(false);
  const [anomalyFilter, setAnomalyFilter] = useState('ALL');
  const [importProgress, setImportProgress] = useState({ percent: 0, phase: '', detail: '' });
  const [appliedFilters, setAppliedFilters] = useState(() => {
    return {
      page: parseInt(searchParams.get('page')) || 1,
      period: searchParams.get('period') || 'Today',
      startDate: searchParams.get('startDate') || '',
      endDate: searchParams.get('endDate') || '',
      dept: searchParams.get('dept') || '',
      section: searchParams.get('section') || '',
      position: searchParams.get('position') || '',
      status: searchParams.get('status') || '',
      employeeStatus: searchParams.get('employeeStatus') || '',
      search: searchParams.get('search') || '',
      locationId: searchParams.get('locationId') || '',
      sortBy: searchParams.get('sortBy') || 'date',
      order: searchParams.get('order') || 'desc',
      excludeBhl: searchParams.get('excludeBhl') !== 'false',
      includeAbsent: searchParams.get('includeAbsent') !== 'false'
    };
  });

  // Sync appliedFilters to URL query string (TC-34)
  useEffect(() => {
    const params = new URLSearchParams();
    if (appliedFilters.page > 1) params.set('page', appliedFilters.page);
    if (appliedFilters.period && appliedFilters.period !== 'Today') params.set('period', appliedFilters.period);
    if (appliedFilters.startDate) params.set('startDate', appliedFilters.startDate);
    if (appliedFilters.endDate) params.set('endDate', appliedFilters.endDate);
    if (appliedFilters.dept) params.set('dept', appliedFilters.dept);
    if (appliedFilters.section) params.set('section', appliedFilters.section);
    if (appliedFilters.position) params.set('position', appliedFilters.position);
    if (appliedFilters.status) params.set('status', appliedFilters.status);
    if (appliedFilters.employeeStatus) params.set('employeeStatus', appliedFilters.employeeStatus);
    if (appliedFilters.search) params.set('search', appliedFilters.search);
    if (appliedFilters.locationId) params.set('locationId', appliedFilters.locationId);
    if (appliedFilters.sortBy && appliedFilters.sortBy !== 'date') params.set('sortBy', appliedFilters.sortBy);
    if (appliedFilters.order && appliedFilters.order !== 'desc') params.set('order', appliedFilters.order);
    if (!appliedFilters.includeAbsent) params.set('includeAbsent', 'false');

    setSearchParams(params, { replace: true });
  }, [appliedFilters, setSearchParams]);

  useEffect(() => {
    if (location.state) {
      const { date, search, status, viewTab } = location.state;
      setAppliedFilters(prev => {
        const updated = { ...prev };
        if (date) {
          updated.period = 'Custom';
          updated.startDate = date;
          updated.endDate = date;
        }
        if (search !== undefined) updated.search = search;
        if (status !== undefined) updated.status = status;
        return updated;
      });
      if (viewTab) setActiveViewTab(viewTab);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, navigate]);

  const [isReportModalOpen, setReportModalOpen] = useState(false);
  const [isExportDialogOpen, setIsExportDialogOpen] = useState(false);
  const [exportDialogConfig, setExportDialogConfig] = useState(null);
  const [reportEmployees, setReportEmployees] = useState(null);
  const [reportSearch, setReportSearch] = useState('');
  const [reportDept, setReportDept] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(() => getJakartaTodayString().slice(0, 7));
  const [companySettings, setCompanySettings] = useState({});
  const [attendanceReportConfig, setAttendanceReportConfig] = useState(null);
  const [printReports, setPrintReports] = useState([]);

  const { data: masterOptionsData } = useQuery({
    queryKey: ['attendance-master-options-export'],
    queryFn: () => attendanceAPI.getMasterOptions({}),
    staleTime: 60000,
  });
  const availableDepartments = masterOptionsData?.data?.departments || [];

  const fetchReportSettings = async () => {
    try {
      const res = await settingsAPI.getAll();
      setCompanySettings(res.data);
      if (res.data.attendanceReportConfig) {
        setAttendanceReportConfig(JSON.parse(res.data.attendanceReportConfig));
      } else if (res.data.slipConfig) {
        setAttendanceReportConfig(JSON.parse(res.data.slipConfig));
      }
    } catch (err) {
      console.error(err);
    }
  };

  const openReportModal = async () => {
    setReportModalOpen(true);
    setReportEmployees(null);
    setReportSearch('');
    setReportDept('');
    fetchReportSettings();
    try {
      const res = await employeeAPI.getAll({ limit: 10000, excludeBhl: true, status: 'ACTIVE' });
      setReportEmployees(res.data || []);
    } catch (err) {
      console.error(err);
      setReportEmployees([]);
    }
  };

  const handlePrintAllReports = async () => {
    try {
      const filteredEmps = reportEmployees.filter(emp => {
        const searchLower = reportSearch.toLowerCase();
        const matchSearch = emp.name.toLowerCase().includes(searchLower) || 
                            (emp.id || '').toLowerCase().includes(searchLower);
        const matchDept = reportDept ? (emp.dept || 'UMUM') === reportDept : true;
        return matchSearch && matchDept;
      });

      if (filteredEmps.length === 0) {
        alert('Tidak ada data karyawan yang sesuai filter.');
        return;
      }
      
      if (filteredEmps.length > 50) {
         if(!window.confirm(`Anda akan mencetak ${filteredEmps.length} laporan sekaligus. Proses ini mungkin memakan waktu. Lanjutkan?`)) return;
      }

      const year = parseInt(selectedMonth.split('-')[0], 10);
      const month = parseInt(selectedMonth.split('-')[1], 10);
      const startDate = startOfMonthJakarta(year, month);
      const endDate = endOfMonthJakarta(year, month);
      const monthNames = ["JANUARI", "FEBRUARI", "MARET", "APRIL", "MEI", "JUNI", "JULI", "AGUSTUS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DESEMBER"];
      const periodName = `${monthNames[month - 1]} ${year}`;

      // Fetch company calendar for that month so holiday overrides are 100% accurate (Bug A3)
      let calOverrides = data?.summary?.calendarOverrides || [];
      try {
        const calRes = await calendarAPI.getAll({ year, month });
        if (calRes?.data) calOverrides = calRes.data;
      } catch (e) {
        console.warn('Failed to fetch calendar overrides for month:', e);
      }
      const printSummary = { ...data?.summary, calendarOverrides: calOverrides };

      const reportsArray = [];
      for(const emp of filteredEmps) {
        const res = await attendanceAPI.getHistory(emp.dbId, { startDate, endDate });
        const rawLogs = res.data || [];
        const logs = getPrintPaddedLogs(rawLogs, emp, selectedMonth, printSummary);
        
        let daysPresent = 0;
        let daysLate = 0;
        let daysAbsent = 0;
        let totalLateMinutes = 0;
        logs.forEach(log => {
          const cat = normalizeStatusCategory(log);
          if (cat === STATUS_CATEGORY.HADIR || cat === STATUS_CATEGORY.TERLAMBAT) {
            daysPresent++;
            if (cat === STATUS_CATEGORY.TERLAMBAT) daysLate++;
            totalLateMinutes += (log.lateMinutes || 0);
          } else if (cat === STATUS_CATEGORY.TIDAK_LENGKAP) {
            const hasLate = (log.lateMinutes || 0) > 0;
            const penalty = !hasLate ? (parseInt(companySettings?.mangkirPenaltyMinutes) || 30) : 0;
            totalLateMinutes += (log.lateMinutes || 0) + penalty;
          } else if (cat === STATUS_CATEGORY.ALPA) {
            daysAbsent++;
          }
        });
        
        reportsArray.push({
          detail: {
            employeeId: emp.dbId,
            employeeName: emp.name,
            employeeCode: emp.id,
            department: emp.dept || 'UMUM',
            employmentType: emp.employmentStatus || 'TETAP',
            workingDays: logs.filter(l => normalizeStatusCategory(l) !== STATUS_CATEGORY.LIBUR && normalizeStatusCategory(l) !== STATUS_CATEGORY.BELUM_JOIN && normalizeStatusCategory(l) !== STATUS_CATEGORY.SUDAH_KELUAR).length,
            daysPresent,
            daysLate,
            daysAbsent,
            totalLateMinutes,
            payroll: { periodName }
          },
          logs
        });
      }
      
      setPrintReports(reportsArray);
      setTimeout(() => {
        window.print();
        setTimeout(() => { setPrintReports([]); }, 1000);
      }, 1000);
    } catch (err) {
      console.error(err);
      alert('Gagal mengambil rincian absensi masal');
    }
  };

  const handlePrintReport = async (emp) => {
    try {
      const year = parseInt(selectedMonth.split('-')[0], 10);
      const month = parseInt(selectedMonth.split('-')[1], 10);
      
      const startDate = startOfMonthJakarta(year, month);
      const endDate = endOfMonthJakarta(year, month);
      
      let calOverrides = data?.summary?.calendarOverrides || [];
      try {
        const calRes = await calendarAPI.getAll({ year, month });
        if (calRes?.data) calOverrides = calRes.data;
      } catch (e) {
        console.warn('Failed to fetch calendar overrides for month:', e);
      }
      const printSummary = { ...data?.summary, calendarOverrides: calOverrides };

      const res = await attendanceAPI.getHistory(emp.dbId, { startDate, endDate });
      const rawLogs = res.data || [];
      const logs = getPrintPaddedLogs(rawLogs, emp, selectedMonth, printSummary);
      
      let daysPresent = 0;
      let totalLateMinutes = 0;
      
      logs.forEach(log => {
        const cat = normalizeStatusCategory(log);
        if (cat === STATUS_CATEGORY.HADIR || cat === STATUS_CATEGORY.TERLAMBAT) {
          daysPresent++;
        }
        if (cat === STATUS_CATEGORY.TERLAMBAT) {
          totalLateMinutes += (log.lateMinutes || 0);
        }
        if (cat === STATUS_CATEGORY.TIDAK_LENGKAP) {
          const hasLate = (log.lateMinutes || 0) > 0;
          const penalty = !hasLate ? (parseInt(companySettings?.mangkirPenaltyMinutes) || 30) : 0;
          totalLateMinutes += (log.lateMinutes || 0) + penalty;
        }
      });
      
      const monthNames = ["JANUARI", "FEBRUARI", "MARET", "APRIL", "MEI", "JUNI", "JULI", "AGUSTUS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DESEMBER"];
      const periodName = `${monthNames[month - 1]} ${year}`;

      const detail = {
        employeeId: emp.dbId,
        employeeName: emp.name,
        employeeCode: emp.id,
        department: emp.dept || 'UMUM',
        employmentType: emp.employmentStatus || 'TETAP',
        daysPresent,
        totalLateMinutes,
        payroll: { periodName }
      };
      
      setPrintReports([{ detail, logs }]);
      setTimeout(() => {
        window.print();
        setTimeout(() => { setPrintReports([]); }, 1000);
      }, 500);
    } catch (err) {
      console.error(err);
      alert('Gagal mengambil rincian absensi');
    }
  };

  const { data, isLoading } = useQuery({
    queryKey: ['attendance', appliedFilters],
    queryFn: () => attendanceAPI.getAll(appliedFilters),
  });

  const [activeViewTab, setActiveViewTab] = useState('DETAIL');

  const { data: fullDataForRekap, isLoading: isRekapLoading } = useQuery({
    queryKey: ['attendance-full-rekap', { ...appliedFilters, limit: 99999, page: 1 }],
    queryFn: () => attendanceAPI.getAll({ ...appliedFilters, limit: 99999, page: 1 }),
    enabled: activeViewTab === 'REKAPITULASI'
  });

  const rekapData = useMemo(() => {
    const rawLogs = fullDataForRekap?.data || [];
    const groups = {};

    // Pembatas aman: batasi jumlah record yang diproses agar rekap tak pernah membeku
    rawLogs.slice(0, 50000).forEach(row => {
      const empCode = row.employeeCode || 'SYS_ID_ERR';
      const name = row.name || '—';
      const dept = row.dept || 'UMUM';
      const sec = row.section || '—';
      const pos = row.position || '—';
      const key = empCode;

      if (!groups[key]) {
        groups[key] = {
          employeeCode: empCode,
          name,
          dept,
          section: sec,
          position: pos,
          total: 0,
          present: 0,
          late: 0,
          pulangCepat: 0,
          mangkir: 0,
          absent: 0,
          sakit: 0,
          izin: 0,
          cuti: 0,
          holiday: 0,
          other: 0,
          totalLateMinutes: 0,
          effectiveDays: 0,
          rate: 100,
          mangkirDetails: [],
          absentDetails: [],
          otherDetails: [],
          lateDetails: [],
          pulangCepatDetails: []
        };
      }

      const g = groups[key];
      g.total++;
      
      const cat = normalizeStatusCategory(row);
      const rawStatus = row.status;

      if (cat === STATUS_CATEGORY.HADIR) {
        g.present++;
        if (rawStatus === 'EARLY_DEPARTURE' || rawStatus === 'Pulang Cepat') {
          g.pulangCepat++;
          const shiftEnd = row.shiftTime ? row.shiftTime.split(' - ')[1] : '17:00';
          g.pulangCepatDetails.push({ date: row.date, checkIn: row.checkIn, checkOut: row.checkOut, shiftEnd });
        }
      } else if (cat === STATUS_CATEGORY.TERLAMBAT) {
        g.present++;
        g.late++;
        g.totalLateMinutes += (row.lateMinutes || 0);
        g.lateDetails.push({ date: row.date, checkIn: row.checkIn, lateMinutes: row.lateMinutes || 0 });
        if (rawStatus === 'EARLY_DEPARTURE' || rawStatus === 'Pulang Cepat') {
          g.pulangCepat++;
          const shiftEnd = row.shiftTime ? row.shiftTime.split(' - ')[1] : '17:00';
          g.pulangCepatDetails.push({ date: row.date, checkIn: row.checkIn, checkOut: row.checkOut, shiftEnd });
        }
      } else if (cat === STATUS_CATEGORY.TIDAK_LENGKAP) {
        g.mangkir++;
        const rule1Enabled = companySettings?.penaltyRule1Enabled !== 'false';
        const rule3Enabled = companySettings?.penaltyRule3Enabled !== 'false';
        const rule1Mins = parseInt(companySettings?.penaltyRule1Minutes || '30', 10);
        const rule3Mins = parseInt(companySettings?.penaltyRule3Minutes || '30', 10);
        const hasInTime = Boolean(row.checkIn && row.checkIn !== '-- : --' && row.checkIn !== '--:--' && row.checkIn !== '-');
        const penaltyVal = !hasInTime ? (rule1Enabled ? rule1Mins : 0) : (rule3Enabled ? rule3Mins : 0);
        const penalty = (row.lateMinutes || 0) === 0 ? penaltyVal : 0;
        g.totalLateMinutes += (row.lateMinutes || 0) + penalty;
        g.mangkirDetails.push({ date: row.date, checkIn: row.checkIn, checkOut: row.checkOut });
      } else if (cat === STATUS_CATEGORY.ALPA) {
        g.absent++;
        g.absentDetails.push({ date: row.date, checkIn: row.checkIn, checkOut: row.checkOut });
      } else if (cat === STATUS_CATEGORY.SAKIT) {
        g.sakit++;
        g.other++;
        g.otherDetails.push({ date: row.date, status: row.status || 'SAKIT' });
      } else if (cat === STATUS_CATEGORY.IZIN) {
        g.izin++;
        g.other++;
        g.otherDetails.push({ date: row.date, status: row.status || 'IZIN' });
      } else if (cat === STATUS_CATEGORY.CUTI) {
        g.cuti++;
        g.other++;
        g.otherDetails.push({ date: row.date, status: row.status || 'CUTI' });
      } else if (cat === STATUS_CATEGORY.DINAS) {
        g.present++;
      } else if (cat === STATUS_CATEGORY.LIBUR) {
        g.holiday++;
      } else if (cat === STATUS_CATEGORY.BELUM_ABSEN) {
        // Today or future date yet to happen
      } else if (cat === STATUS_CATEGORY.BELUM_JOIN || cat === STATUS_CATEGORY.SUDAH_KELUAR) {
        // Outside tenure
      } else {
        if (rawStatus === 'ABSENT' || rawStatus === 'Alpa' || rawStatus === 'TIDAK_HADIR' || rawStatus === 'MISSING') {
          g.absent++;
          g.absentDetails.push({ date: row.date, checkIn: row.checkIn, checkOut: row.checkOut });
        } else {
          g.other++;
          g.otherDetails.push({ date: row.date, status: row.status });
        }
      }
    });

    Object.values(groups).forEach(g => {
      const effectiveDays = g.present + g.mangkir + g.absent + g.sakit + g.izin + g.cuti;
      g.effectiveDays = effectiveDays;
      if (effectiveDays > 0) {
        g.rate = Math.round((g.present / effectiveDays) * 100);
      } else {
        g.rate = (g.total > 0 && g.present === 0 && (g.absent > 0 || g.mangkir > 0)) ? 0 : 100;
      }
    });

    return Object.values(groups).sort((a, b) => a.dept.localeCompare(b.dept) || a.name.localeCompare(b.name));
  }, [fullDataForRekap, companySettings]);

  const isAnomaly = (row) => {
    const hasIn = row.checkIn && row.checkIn !== '-- : --' && row.checkIn !== '--:--' && row.checkIn !== '-';
    const hasOut = row.checkOut && row.checkOut !== '-- : --' && row.checkOut !== '--:--' && row.checkOut !== '-';
    
    if ((row.status === 'MANGKIR' || row.status === 'ABSENT' || row.status === 'Alpa') && hasOut) return true;
    if (hasIn && !hasOut && !['SAKIT', 'IZIN', 'CUTI', 'HOLIDAY', 'Libur', 'Holiday'].includes(row.status)) return true;
    if (!hasIn && hasOut && !['SAKIT', 'IZIN', 'CUTI', 'HOLIDAY', 'Libur', 'Holiday'].includes(row.status)) return true;
    return false;
  };

  let filteredData = data?.data || [];
  let displaySummary = data?.summary ? {
    ...data.summary,
    pulangCepat: data.summary.pulangCepat ?? data.summary.earlyDeparture ?? 0
  } : null;

  if (anomalyFilter === 'ANOMALY') {
    filteredData = filteredData.filter(isAnomaly);
  }

  if (!isLoading && data?.summary?.uniqueEmployeeCount === 1 && appliedFilters.search && filteredData.length > 0) {
    filteredData = getPaddedRecords(filteredData, data?.summary, appliedFilters, sortConfig);

    const hasFrontendPaddedRows = filteredData.some(d => String(d?.id || '').startsWith('pad-'));
    if (anomalyFilter === 'ANOMALY' || hasFrontendPaddedRows || !displaySummary) {
      displaySummary = {
        ...(displaySummary || {}),
        total: filteredData.length,
        hadir: filteredData.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.HADIR).length,
        telat: filteredData.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.TERLAMBAT).length,
        pulangCepat: filteredData.filter(d => d.status === 'Pulang Cepat' || d.status === 'EARLY_DEPARTURE').length,
        mangkir: filteredData.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.TIDAK_LENGKAP).length,
        absen: filteredData.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.ALPA).length,
        holiday: filteredData.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.LIBUR).length,
        cuti: filteredData.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.CUTI).length,
        sakit: filteredData.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.SAKIT).length,
        izin: filteredData.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.IZIN).length,
        totalLate: filteredData.reduce((sum, d) => {
          const hasLate = (d.lateMinutes || 0) > 0;
          const isMangkir = d.status === 'Mangkir' || d.status === 'MANGKIR' || d.status === 'MISSING';
          let penaltyVal = 30;
          if (isMangkir) {
            const rule1Enabled = companySettings?.penaltyRule1Enabled !== 'false';
            const rule3Enabled = companySettings?.penaltyRule3Enabled !== 'false';
            const rule1Mins = parseInt(companySettings?.penaltyRule1Minutes || '30', 10);
            const rule3Mins = parseInt(companySettings?.penaltyRule3Minutes || '30', 10);
            const hasInTime = Boolean(d.checkIn && d.checkIn !== '-- : --' && d.checkIn !== '--:--' && d.checkIn !== '-');
            penaltyVal = !hasInTime ? (rule1Enabled ? rule1Mins : 0) : (rule3Enabled ? rule3Mins : 0);
          }
          const penalty = (isMangkir && !hasLate) ? penaltyVal : 0;
          return sum + (d.lateMinutes || 0) + penalty;
        }, 0),
        uniqueEmployeeCount: 1
      };
    }
  }

  const handleCardClick = (label) => {
    let targetStatus = '';
    if (label === 'Hadir') targetStatus = 'PRESENT';
    else if (label === 'Terlambat') targetStatus = 'LATE';
    else if (label === 'Total Terlambat') targetStatus = 'LATE,MANGKIR';
    else if (label === 'Pulang Cepat') targetStatus = 'EARLY_DEPARTURE';
    else if (label === 'Mangkir') targetStatus = 'MANGKIR';
    else if (label === 'Alpa') targetStatus = 'ABSENT,TIDAK_HADIR,ALPA';
    else if (label === 'Belum Absen') targetStatus = 'BELUM_ABSEN';
    else if (label === 'Lainnya') targetStatus = 'SAKIT,IZIN,CUTI,HOLIDAY';
    
    setAppliedFilters(prev => ({ ...prev, status: targetStatus, page: 1 }));
    setActiveViewTab('DETAIL');
    setAnomalyFilter('ALL');
  };

  const handleSort = (key) => {
    const newOrder = sortConfig.key === key && sortConfig.order === 'asc' ? 'desc' : 'asc';
    setSortConfig({ key, order: newOrder });
    setAppliedFilters(prev => ({ ...prev, sortBy: key, order: newOrder, page: 1 }));
  };

  const handleCorrectionSubmit = async (e) => {
    e.preventDefault();
    setIsCorrecting(true);
    try {
      const payload = { 
        status: correctionModal.newStatus, 
        notes: correctionModal.notes, 
        overtimeHours: correctionModal.overtimeHours,
        checkInTime: correctionModal.checkInTime,
        checkOutTime: correctionModal.checkOutTime,
        lateMinutes: correctionModal.lateMinutes,
        attachment: correctionModal.attachment
      };
      const recordIdStr = String(correctionModal.recordId || '');
      const isPadded = recordIdStr.startsWith('pad-') || recordIdStr.startsWith('virtual_');
      if (isPadded && correctionModal.employeeCode && correctionModal.rawDate) {
        payload.employeeCode = correctionModal.employeeCode;
        const isoDate = toJakartaDateString(correctionModal.rawDate);
        if (isoDate) {
          payload.date = isoDate;
        }
      }
      await attendanceAPI.update(correctionModal.recordId, payload);
      setCorrectionModal({ isOpen: false, recordId: null, employeeName: '', employeeCode: '', rawDate: '', currentStatus: '', newStatus: 'CUTI', notes: '', overtimeHours: 0, checkInTime: '', checkOutTime: '', lateMinutes: 0, attachment: '' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['attendance'] }),
        queryClient.invalidateQueries({ queryKey: ['attendance-monthly-matrix'] }),
        queryClient.invalidateQueries({ queryKey: ['attendance-full-rekap'] }),
      ]);
      alert('Status absensi berhasil dikoreksi!');
    } catch (err) {
      alert(`Gagal koreksi data: ${err.message}`);
    } finally {
      setIsCorrecting(false);
    }
  };

  const handleQuickWaiver = async (row) => {
    if (!window.confirm(`Berikan dispensasi keterlambatan untuk ${row.name} pada tanggal ${row.date}? Status akan diset menjadi Hadir Normal dan penalti menit akan dinolkan.`)) {
      return;
    }
    
    setIsCorrecting(true);
    try {
      const payload = { 
        status: 'PRESENT', 
        notes: 'Dispensasi keterlambatan oleh HRD', 
        overtimeHours: row.overtimeHours || 0,
        checkInTime: parseTimeForInput(row.checkIn),
        checkOutTime: parseTimeForInput(row.checkOut),
        lateMinutes: 0,
        attachment: ''
      };
      
      const isPadded = String(row.id || '').startsWith('pad-') || String(row.id || '').startsWith('virtual_');
      if (isPadded) {
        payload.employeeCode = row.employeeCode;
        const isoDate = toJakartaDateString(row.rawDate || row.date);
        if (isoDate) {
          payload.date = isoDate;
        }
      }

      await attendanceAPI.update(row.id, payload);
      await queryClient.invalidateQueries({ queryKey: ['attendance'] });
      alert('Dispensasi keterlambatan berhasil diberikan!');
    } catch (err) {
      alert(`Gagal memberikan dispensasi: ${err.message}`);
    } finally {
      setIsCorrecting(false);
    }
  };

  const handleRecalculate = async () => {
    if (!recalcRange.start || !recalcRange.end) {
      alert('Pilih rentang tanggal terlebih dahulu.');
      return;
    }
    setIsRecalculating(true);
    try {
      const res = await attendanceAPI.recalculate(recalcRange.start, recalcRange.end);
      alert(res.message);
      setRecalcModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['attendance'] });
    } catch (err) {
      alert(`Error: ${err.message}`);
    } finally {
      setIsRecalculating(false);
    }
  };

  const handleSwapDays = async () => {
    if (!swapRange.sourceDate || !swapRange.targetDate) {
      alert('Pilih Tanggal Sumber dan Tanggal Tujuan');
      return;
    }
    if (swapRange.sourceDate === swapRange.targetDate) {
      alert('Tanggal Sumber dan Tujuan tidak boleh sama');
      return;
    }

    if (!window.confirm(`Peringatan: Aksi ini akan MEMINDAHKAN SELURUH DATA ABSENSI dari ${swapRange.sourceDate} ke ${swapRange.targetDate} secara permanen. Lanjutkan?`)) {
      return;
    }

    setIsRecalculating(true);
    try {
      const res = await attendanceAPI.swapDays(swapRange.sourceDate, swapRange.targetDate);
      alert(res.message || 'Berhasil menukar data absensi');
      setSwapModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['attendance'] });
    } catch (err) {
      alert(`Gagal menukar data absensi: ${err.message}`);
    } finally {
      setIsRecalculating(false);
    }
  };

  const handleImport = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const jobId = `att_${Date.now()}`;
    setIsUploading(true);
    setImportResult(null);
    setImportProgress({ percent: 0, phase: 'initializing', detail: 'Menyiapkan upload...' });

    const pollInterval = setInterval(async () => {
      try {
        const progressRes = await attendanceAPI.getImportProgress(jobId);
        if (progressRes.success) {
          setImportProgress({
            percent: progressRes.progress,
            phase: progressRes.phase,
            detail: progressRes.detail
          });
        }
      } catch (err) {
        console.error('Progress polling error:', err);
      }
    }, 800);

    try {
      const res = await attendanceAPI.importExcel(file, jobId);
      setImportResult(res);
      await queryClient.resetQueries({ queryKey: ['attendance'] });
      await queryClient.invalidateQueries({ queryKey: ['attendance'] });
    } catch (err) {
      setImportResult({ success: false, message: err.message });
    } finally {
      clearInterval(pollInterval);
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleExportExcel = async () => {
    try {
      const lang = i18n.language || 'id';
      const isIndo = lang.startsWith('id');
      const isKo = lang.startsWith('ko');
      const isZh = lang.startsWith('zh');

      if (activeViewTab === 'REKAPITULASI') {
        const headers = {
          no: isIndo ? 'No' : isKo ? '번호' : isZh ? '序号' : 'No',
          nik: isIndo ? 'NIK' : isKo ? '사원번호' : isZh ? '工号' : 'Employee ID',
          name: isIndo ? 'Nama Karyawan' : isKo ? '사원명' : isZh ? '员工姓名' : 'Employee Name',
          dept: isIndo ? 'Departemen' : isKo ? '부서' : isZh ? '部门' : 'Department',
          section: isIndo ? 'Bagian / Seksi' : isKo ? '파트' : isZh ? '班组' : 'Section',
          total: isIndo ? 'Total Jadwal (Hari-Karyawan)' : isKo ? '총 일정 (일-사원)' : isZh ? '总计划 (工日)' : 'Total Schedule (Day-Employee)',
          present: isIndo ? 'Kehadiran (Hadir/Telat)' : isKo ? '출석 (출석/지각)' : isZh ? '出勤 (出勤/迟到)' : 'Presence (Present/Late)',
          late: isIndo ? 'Terlambat (Hari)' : isKo ? '지각 (일)' : isZh ? '迟到 (天)' : 'Lateness (Days)',
          early: isIndo ? 'Pulang Cepat (Hari)' : isKo ? '조기 퇴근 (일)' : isZh ? '早退 (天)' : 'Early Leave (Days)',
          mangkir: isIndo ? 'Mangkir (Hari)' : isKo ? '무단결근 (일)' : isZh ? '旷工 (天)' : 'Unexcused (Days)',
          absent: isIndo ? 'Alpa (Hari)' : isKo ? '결근 (일)' : isZh ? '缺勤 (天)' : 'Absent (Days)',
          other: isIndo ? 'Lainnya (Libur/Cuti/Sakit)' : isKo ? '기타 (공휴일/휴가/병가)' : isZh ? '其他 (节假日/休假/病假)' : 'Others (Holiday/Leave/Medical)',
          rate: isIndo ? 'Persentase Kehadiran (%)' : isKo ? '출석률 (%)' : isZh ? '出勤率 (%)' : 'Presence Rate (%)',
          totalLate: isIndo ? 'Akumulasi Keterlambatan' : isKo ? '누적 지각 시간' : isZh ? '累计迟到时长' : 'Accumulated Lateness',
        };

        const exportData = rekapData.map((g, idx) => {
          const totalExcludeOff = g.total - g.other;
          const rate = g.rate !== undefined ? `${g.rate}%` : (totalExcludeOff > 0 ? `${Math.round((g.present / totalExcludeOff) * 100)}%` : '-');
          return {
            [headers.no]: idx + 1,
            [headers.nik]: g.employeeCode || '-',
            [headers.name]: g.name || '-',
            [headers.dept]: g.dept,
            [headers.section]: g.section,
            [headers.total]: g.total,
            [headers.present]: g.present,
            [headers.late]: g.late,
            [headers.early]: g.pulangCepat || 0,
            [headers.mangkir]: g.mangkir,
            [headers.absent]: g.absent,
            [headers.other]: g.other,
            [headers.rate]: rate,
            [headers.totalLate]: formatDuration(g.totalLateMinutes, lang)
          };
        });

        const ws = XLSX.utils.json_to_sheet(exportData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, isIndo ? 'Rekapitulasi' : isKo ? '부서별 요약' : isZh ? '部门汇总' : 'Recapitulation');
        writeFileWithDemo(wb, `${isIndo ? 'Rekap_Absensi_Per_Dept' : isKo ? '부서별_근태_요약' : isZh ? '部门考勤汇总' : 'Attendance_Recapitulation'}_${appliedFilters.period}_${getJakartaTodayString()}.xlsx`);
        return;
      }

      const allParams = { ...appliedFilters, page: 1, limit: 99999 };
      const allDataResponse = await attendanceAPI.getAll(allParams);
      let allRecords = allDataResponse?.data || filteredData;

      if (allDataResponse?.summary?.uniqueEmployeeCount === 1 && appliedFilters.search && allRecords.length > 0) {
        allRecords = getPaddedRecords(allRecords, allDataResponse?.summary, appliedFilters, { order: 'asc' });
      }

      const sortedData = [...allRecords].sort((a, b) => getRecordTimestamp(a) - getRecordTimestamp(b));

      const headers = {
        nik: isIndo ? 'NIK' : isKo ? '사원번호' : isZh ? '工号' : 'Employee ID',
        name: isIndo ? 'Nama Karyawan' : isKo ? '사원명' : isZh ? '员工姓名' : 'Employee Name',
        dept: isIndo ? 'Departemen' : isKo ? '부서' : isZh ? '部门' : 'Department',
        section: isIndo ? 'Bagian' : isKo ? '파트' : isZh ? '班组' : 'Section',
        position: isIndo ? 'Jabatan' : isKo ? '직급' : isZh ? '职位' : 'Position',
        date: isIndo ? 'Tanggal' : isKo ? '날짜' : isZh ? '日期' : 'Date',
        checkIn: isIndo ? 'Jam Masuk' : isKo ? '출근 시간' : isZh ? '签到时间' : 'Check In',
        checkOut: isIndo ? 'Jam Keluar' : isKo ? '퇴근 시간' : isZh ? '签退时间' : 'Check Out',
        lateness: isIndo ? 'Menit Terlambat' : isKo ? '지각 (분)' : isZh ? '迟到 (分钟)' : 'Lateness (min)',
        status: isIndo ? 'Status' : isKo ? '상태' : isZh ? '状态' : 'Status',
        method: isIndo ? 'Metode' : isKo ? '인증 방식' : isZh ? '打卡方式' : 'Method',
      };

      const exportData = sortedData.map(row => {
        const isMangkir = (row.status === 'MANGKIR' || row.status === 'MISSING' || row.status === 'Mangkir');
        const penalty = (isMangkir && (row.lateMinutes || 0) === 0) ? (allDataResponse?.summary?.mangkirPenalty || 30) : 0;
        
        let rawMethod = 'Manual';
        const modeUpper = (row.mode || '').toUpperCase();
        const srcUpper = (row.source || '').toUpperCase();

        if (modeUpper === 'FACE CCTV' || srcUpper === 'FACE_CCTV') {
          rawMethod = 'Face CCTV';
        } else if (modeUpper === 'FACE ID' || modeUpper === 'FACE HP' || srcUpper === 'FACE_WEB') {
          rawMethod = 'Face HP';
        } else if (modeUpper === 'PINNED' || modeUpper === 'PIN') {
          rawMethod = 'Pinned';
        } else if (modeUpper === 'FINGERED' || modeUpper === 'FINGERPRINT' || modeUpper === 'FINGER' || srcUpper === 'FINGERPRINT') {
          rawMethod = 'Fingered';
        } else if (row.mode === '-') {
          rawMethod = '-';
        }

        const transStatus = translateStatus(row.status, lang);
        const transMethod = translateMethod(rawMethod, lang);

        return {
          [headers.nik]: row.employeeCode || row.nik || '-',
          [headers.name]: row.name,
          [headers.dept]: row.dept,
          [headers.section]: row.section,
          [headers.position]: row.position,
          [headers.date]: row.date,
          [headers.checkIn]: row.checkIn,
          [headers.checkOut]: row.checkOut,
          [headers.lateness]: (row.lateMinutes || 0) + penalty,
          [headers.status]: transStatus,
          [headers.method]: transMethod
        };
      });

      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, isIndo ? 'Kehadiran' : isKo ? '일별 근태' : isZh ? '每日考勤' : 'Attendance');
      const filePrefix = isIndo ? 'Laporan_Absensi' : isKo ? '근태_보고서' : isZh ? '考勤报告' : 'Attendance_Report';
      writeFileWithDemo(wb, `${filePrefix}_${appliedFilters.period}_${getJakartaTodayString()}.xlsx`);
    } catch (err) {
      console.error('Export error:', err);
      alert('Gagal export data: ' + err.message);
    }
  };

  const handleExportPDF = async () => {
    const drawKpiBlock = (doc, x, y, width, height, label, value, theme) => {
      doc.setDrawColor(theme.stroke[0], theme.stroke[1], theme.stroke[2]);
      doc.setFillColor(theme.fill[0], theme.fill[1], theme.fill[2]);
      doc.roundedRect(x, y, width, height, 1.5, 1.5, 'FD');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(label.toUpperCase(), x + 3, y + 4.5);
      doc.setFontSize(10);
      doc.setTextColor(theme.text[0], theme.text[1], theme.text[2]);
      doc.setFont('helvetica', 'bold');
      doc.text(String(value), x + 3, y + 10.5);
      doc.setFont('helvetica', 'normal');
    };

    const themes = {
      emerald: { fill: [240, 253, 244], stroke: [187, 247, 208], text: [21, 128, 61] },
      blue: { fill: [239, 246, 255], stroke: [191, 219, 254], text: [29, 78, 216] },
      sky: { fill: [240, 249, 255], stroke: [186, 230, 253], text: [3, 105, 161] },
      violet: { fill: [250, 245, 255], stroke: [233, 213, 255], text: [109, 40, 217] },
      amber: { fill: [255, 251, 235], stroke: [254, 243, 199], text: [180, 83, 9] },
      rose: { fill: [254, 242, 242], stroke: [254, 202, 202], text: [185, 28, 28] },
      fuchsia: { fill: [253, 242, 248], stroke: [251, 207, 232], text: [190, 24, 93] }
    };

    try {
      const lang = i18n.language || 'id';
      const isIndo = lang.startsWith('id');
      const isKo = lang.startsWith('ko');
      const isZh = lang.startsWith('zh');
      const minStr = isIndo ? 'menit' : isKo ? '분' : isZh ? '分钟' : 'min';

      const labels = {
        titleRekap: isIndo ? 'REKAPITULASI ABSENSI' : isKo ? '부서별 근태 요약' : isZh ? '部门考勤汇总' : 'ATTENDANCE RECAPITULATION',
        titleDetail: isIndo ? 'LAPORAN ABSENSI' : isKo ? '근태 보고서' : isZh ? '考勤报告' : 'ATTENDANCE REPORT',
        period: isIndo ? 'Periode' : isKo ? '기간' : isZh ? '期间' : 'Period',
        printed: isIndo ? 'Dicetak' : isKo ? '인쇄일' : isZh ? '打印时间' : 'Printed',
        kpis: {
          hadir: isIndo ? 'Hadir' : isKo ? '출석' : isZh ? '出勤' : 'Present',
          sakit: isIndo ? 'Sakit' : isKo ? '병가' : isZh ? '病假' : 'Medical',
          izin: isIndo ? 'Izin' : isKo ? '외출/조퇴' : isZh ? '事假' : 'Permit',
          cuti: isIndo ? 'Cuti' : isKo ? '휴가' : isZh ? '请假' : 'Leave',
          mangkir: isIndo ? 'Mangkir' : isKo ? '무단결근' : isZh ? '旷工' : 'Unexcused',
          alpa: isIndo ? 'Alpa' : isKo ? '결근' : isZh ? '缺勤' : 'Absent',
          totalLate: isIndo ? 'Total Jam Terlambat' : isKo ? '총 지각 시간' : isZh ? '累计迟到时长' : 'Total Lateness',
        }
      };

      const allParams = { ...appliedFilters, page: 1, limit: 99999 };
      const allDataResponse = await attendanceAPI.getAll(allParams);
      let rawLogs = allDataResponse?.data || filteredData;

      if (anomalyFilter === 'ANOMALY') {
        rawLogs = rawLogs.filter(isAnomaly);
      }

      if (allDataResponse?.summary?.uniqueEmployeeCount === 1 && appliedFilters.search && rawLogs.length > 0) {
        rawLogs = getPaddedRecords(rawLogs, allDataResponse?.summary, appliedFilters, { order: 'asc' });
      }

      const doc = new jsPDF('l', 'mm', 'a4');
      doc.setFontSize(20);
      doc.setTextColor(37, 99, 235);
      
      let titleStr = activeViewTab === 'REKAPITULASI' ? labels.titleRekap : labels.titleDetail;
      if (activeViewTab === 'REKAPITULASI') {
        if (appliedFilters.dept) {
          titleStr = isIndo 
            ? `REKAP ABSENSI DEPARTEMENT ${appliedFilters.dept.toUpperCase()}` 
            : `${appliedFilters.dept.toUpperCase()} DEPARTMENT RECAPITULATION`;
        }
      } else {
        const isSingleEmployee = allDataResponse?.summary?.uniqueEmployeeCount === 1 && rawLogs.length > 0;
        if (isSingleEmployee) {
          const empName = rawLogs[0].name.toUpperCase();
          titleStr = isIndo ? `LAPORAN ABSENSI ${empName}` : `${empName} ATTENDANCE REPORT`;
        } else if (appliedFilters.dept) {
          titleStr = isIndo 
            ? `LAPORAN ABSENSI DEPARTEMENT ${appliedFilters.dept.toUpperCase()}` 
            : `${appliedFilters.dept.toUpperCase()} DEPARTMENT ATTENDANCE REPORT`;
        }
      }
      doc.text(titleStr, 14, 20);
      
      doc.setFontSize(10);
      doc.setTextColor(100);
      doc.text(`${labels.period}: ${getReportPeriodLabel(appliedFilters, lang)}`, 14, 28);
      
      const localeStr = isIndo ? 'id-ID' : 'en-US';
      doc.text(`${labels.printed}: ${new Date().toLocaleString(localeStr)}`, 14, 33);

      const logsForKpis = activeViewTab === 'REKAPITULASI' ? (fullDataForRekap?.data || []) : rawLogs;
      const totalHadir = logsForKpis.filter(d => {
        const cat = normalizeStatusCategory(d);
        return cat === STATUS_CATEGORY.HADIR || cat === STATUS_CATEGORY.TERLAMBAT;
      }).length;
      const totalSakit = logsForKpis.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.SAKIT).length;
      const totalIzin = logsForKpis.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.IZIN).length;
      const totalCuti = logsForKpis.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.CUTI).length;
      const totalMangkir = logsForKpis.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.TIDAK_LENGKAP).length;
      const totalAlpa = logsForKpis.filter(d => normalizeStatusCategory(d) === STATUS_CATEGORY.ALPA).length;

      const totalLateMinutes = logsForKpis.reduce((sum, d) => {
        const isMangkir = (d.status === 'Mangkir' || d.status === 'MANGKIR' || d.status === 'MISSING');
        const hasLate = (d.lateMinutes || 0) > 0;
        const penalty = (isMangkir && !hasLate) ? (allDataResponse?.summary?.mangkirPenalty || displaySummary?.mangkirPenalty || 30) : 0;
        return sum + (d.lateMinutes || 0) + penalty;
      }, 0);

      const blockWidth = 35;
      const blockHeight = 14;
      const gap = 4.0;

      drawKpiBlock(doc, 14, 37, blockWidth, blockHeight, labels.kpis.hadir, totalHadir, themes.emerald);
      drawKpiBlock(doc, 14 + 1 * (blockWidth + gap), 37, blockWidth, blockHeight, labels.kpis.sakit, totalSakit, themes.blue);
      drawKpiBlock(doc, 14 + 2 * (blockWidth + gap), 37, blockWidth, blockHeight, labels.kpis.izin, totalIzin, themes.sky);
      drawKpiBlock(doc, 14 + 3 * (blockWidth + gap), 37, blockWidth, blockHeight, labels.kpis.cuti, totalCuti, themes.violet);
      drawKpiBlock(doc, 14 + 4 * (blockWidth + gap), 37, blockWidth, blockHeight, labels.kpis.mangkir, totalMangkir, themes.amber);
      drawKpiBlock(doc, 14 + 5 * (blockWidth + gap), 37, blockWidth, blockHeight, labels.kpis.alpa, totalAlpa, themes.rose);
      drawKpiBlock(doc, 14 + 6 * (blockWidth + gap), 37, blockWidth, blockHeight, labels.kpis.totalLate, formatDuration(totalLateMinutes, lang), themes.fuchsia);

      if (activeViewTab === 'REKAPITULASI') {
        const tableData = rekapData.map((g, idx) => {
          const totalExcludeOff = g.total - g.other;
          const rate = g.rate !== undefined ? `${g.rate}%` : (totalExcludeOff > 0 ? `${Math.round((g.present / totalExcludeOff) * 100)}%` : '-');
          return [
            g.employeeCode || '-',
            g.name,
            g.dept,
            g.section,
            g.total,
            g.present,
            g.late,
            g.pulangCepat || 0,
            g.mangkir,
            g.absent,
            g.other,
            rate,
            formatDuration(g.totalLateMinutes, lang)
          ];
        });

        const rekapHead = isIndo 
          ? [['NIK', 'Nama Karyawan', 'Departemen', 'Bagian / Seksi', 'Total', 'Hadir', 'Terlambat', 'P. Cepat', 'Mangkir', 'Alpa', 'Lainnya', 'Rasio %', 'Durasi Telat']]
          : [['NIK', 'Employee Name', 'Department', 'Section', 'Total', 'Present', 'Late', 'Early Leave', 'Unexcused', 'Absent', 'Others', 'Rate %', 'Late Duration']];

        autoTable(doc, {
          startY: 56,
          head: rekapHead,
          body: tableData,
          theme: 'grid',
          headStyles: { fillColor: [248, 250, 252], textColor: [15, 23, 42], fontSize: 8, halign: 'center' },
          styles: { fontSize: 8, cellPadding: 2.5, fillColor: [255, 255, 255], textColor: [51, 65, 85] }
        });

        const filePrefix = isIndo ? 'Rekap_Absensi_Per_Dept' : 'Attendance_Recapitulation';
        doc.save(`${filePrefix}_${new Date().getTime()}.pdf`);
        return;
      }

      const sortedData = [...rawLogs].sort((a, b) => getRecordTimestamp(a) - getRecordTimestamp(b));
      const tableData = sortedData.map(row => {
        const isMangkir = (row.status === 'MANGKIR' || row.status === 'MISSING' || row.status === 'Mangkir');
        const penalty = (isMangkir && (row.lateMinutes || 0) === 0) ? (allDataResponse?.summary?.mangkirPenalty || displaySummary?.mangkirPenalty || 30) : 0;
        const transStatus = translateStatus(row.status, lang);
        
        let rawMethod = 'Manual';
        const modeUpper = (row.mode || '').toUpperCase();
        const srcUpper = (row.source || '').toUpperCase();

        if (modeUpper === 'FACE CCTV' || srcUpper === 'FACE_CCTV') {
          rawMethod = 'Face CCTV';
        } else if (modeUpper === 'FACE ID' || modeUpper === 'FACE HP' || srcUpper === 'FACE_WEB') {
          rawMethod = 'Face HP';
        } else if (modeUpper === 'PINNED' || modeUpper === 'PIN') {
          rawMethod = 'Pinned';
        } else if (modeUpper === 'FINGERED' || modeUpper === 'FINGERPRINT' || modeUpper === 'FINGER' || srcUpper === 'FINGERPRINT') {
          rawMethod = 'Fingered';
        } else if (row.mode === '-') {
          rawMethod = '-';
        }

        const transMethod = translateMethod(rawMethod, lang);
        
        return [
          row.name,
          row.dept,
          row.section,
          row.position,
          row.date,
          row.checkIn,
          row.checkOut,
          `${(row.lateMinutes || 0) + penalty} ${minStr}`,
          transStatus,
          transMethod
        ];
      });

      const detailHead = isIndo
        ? [['Karyawan', 'Dept', 'Bagian', 'Jabatan', 'Tanggal', 'Masuk', 'Keluar', 'Telat', 'Status', 'Metode']]
        : [['Employee', 'Dept', 'Section', 'Position', 'Date', 'Check In', 'Check Out', 'Lateness', 'Status', 'Method']];

      autoTable(doc, {
        startY: 56,
        head: detailHead,
        body: tableData,
        theme: 'grid',
        headStyles: { fillColor: [248, 250, 252], textColor: [15, 23, 42], fontSize: 8, halign: 'center' },
        styles: { fontSize: 7, cellPadding: 2, fillColor: [255, 255, 255], textColor: [51, 65, 85] },
        columnStyles: {
          7: { halign: 'center', fontStyle: 'bold' },
          8: { halign: 'center' },
          9: { halign: 'center' }
        }
      });

      const filePrefix = isIndo ? 'Laporan_Absensi' : 'Attendance_Report';
      doc.save(`${filePrefix}_${new Date().getTime()}.pdf`);
    } catch (err) {
      console.error('Export error:', err);
      alert('Gagal export PDF: ' + err.message);
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      const response = await attendanceAPI.getTemplate();
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'attendance_template.xlsx');
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      console.error('Download error:', err);
      alert('Gagal mengunduh template');
    }
  };

  return (
    <div className="space-y-5 pb-10 animate-in fade-in duration-500">
      <div className="print:hidden space-y-5">
        {/* Header */}
        <div className="px-1 space-y-2.5">
          <div className="flex items-center gap-3 text-foreground/70">
            <div className="w-6 h-6 rounded-md bg-card border border-border flex items-center justify-center">
              <LayoutDashboard className="w-3 h-3 text-foreground/50" />
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider">{t('attendancePage.categoryTitle')}</span>
            <div className="w-1 h-1 rounded-full bg-slate-300" />
            <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">{t('attendancePage.syncCenter')}</span>
          </div>
          
          <div className="flex flex-col xl:flex-row xl:items-center justify-between w-full gap-3">
            <h1 className="text-2xl font-bold text-foreground tracking-tight flex flex-wrap items-center gap-2.5">
              <span>{t('attendancePage.title')}</span>
              <div className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-100 text-blue-600 text-[10px] font-bold uppercase tracking-widest flex items-center gap-1.5">
                <div className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse" />
                {t('attendancePage.realtimeData')}
              </div>
            </h1>

            {/* Right Actions — selalu wrap rapi, tidak pernah terpotong ke kanan */}
            <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
              <div className="flex flex-wrap items-center gap-1.5 bg-secondary p-1 rounded-2xl border border-border shadow-sm">
                <button 
                  onClick={() => setRecalcModalOpen(true)}
                  disabled={isRecalculating}
                  className="group flex items-center gap-1.5 bg-card px-3 py-1.5 rounded-xl text-[11px] font-bold text-foreground/80 hover:text-blue-600 hover:border-blue-200 transition-all border border-border shadow-sm active:scale-95 uppercase tracking-wider whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRecalculating ? 'animate-spin' : 'group-hover:rotate-180 transition-transform duration-500'}`} /> 
                  <span>{t('attendancePage.btnSync')}</span>
                </button>
                <button 
                  onClick={() => setSwapModalOpen(true)}
                  className="group flex items-center gap-1.5 bg-card px-3 py-1.5 rounded-xl text-[11px] font-bold text-foreground/80 hover:text-indigo-600 hover:border-indigo-200 transition-all border border-border shadow-sm active:scale-95 uppercase tracking-wider whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 group-hover:rotate-90 transition-transform duration-500" /> 
                  <span>{t('attendancePage.btnShift')}</span>
                </button>
                <button 
                  onClick={() => setImportOpen(true)}
                  className="group flex items-center gap-1.5 bg-card px-3 py-1.5 rounded-xl text-[11px] font-bold text-foreground/80 hover:text-emerald-600 hover:border-emerald-200 transition-all border border-border shadow-sm active:scale-95 uppercase tracking-wider whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5 group-hover:-translate-y-0.5 transition-transform" /> 
                  <span>{t('attendancePage.btnUpload')}</span>
                </button>
              </div>
              
              <div className="flex flex-wrap items-center gap-1.5 bg-secondary p-1 rounded-2xl border border-border shadow-sm">
                <button 
                  onClick={openReportModal}
                  className="w-8 h-8 flex items-center justify-center rounded-xl bg-card border border-border hover:bg-emerald-50 hover:border-emerald-200 hover:text-emerald-600 transition-all group shadow-sm"
                  title={t('attendancePage.tooltipPrintDetail')}
                >
                  <Printer className="w-3.5 h-3.5 text-foreground/70 group-hover:text-emerald-600 transition-all" />
                </button>
                <button 
                  onClick={handleExportPDF}
                  className="w-8 h-8 flex items-center justify-center rounded-xl bg-card border border-border hover:bg-rose-50 hover:border-rose-200 hover:text-rose-600 transition-all group shadow-sm"
                  title={t('attendancePage.tooltipExportPDF')}
                >
                  <FileText className="w-3.5 h-3.5 text-foreground/70 group-hover:text-rose-600 transition-all" />
                </button>
                <button 
                  onClick={() => {
                    if (activeViewTab === 'MATRIKS_BULANAN') {
                      setExportDialogConfig({ ...appliedFilters, reportType: 'MONTHLY_MATRIX', period: 'THIS_MONTH' });
                    } else {
                      setExportDialogConfig(null);
                    }
                    setIsExportDialogOpen(true);
                  }}
                  className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 rounded-xl text-[11px] font-bold uppercase tracking-wider transition-all shadow-sm active:scale-95 group whitespace-nowrap"
                  title={t('attendancePage.openExportDialogTooltip', 'Buka dialog Export lengkap')}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 group-hover:rotate-12 transition-transform" /> 
                  <span>{t('attendancePage.btnExportExcel')}</span>
                </button>
                
                <button 
                  onClick={() => {
                    let activeDate = getJakartaTodayString();
                    if (appliedFilters.period !== 'Today' && appliedFilters.startDate) {
                      activeDate = appliedFilters.startDate;
                    }
                    navigate('/admin/manual-correction', { state: { date: activeDate } });
                  }}
                  className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-1.5 rounded-xl text-[11px] font-bold uppercase tracking-wider transition-all shadow-sm active:scale-95 group cursor-pointer whitespace-nowrap"
                >
                  <Edit2 className="w-3.5 h-3.5 group-hover:scale-110 transition-transform" /> 
                  <span>{t('attendancePage.btnBulkCorrection')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Filter Controls Component */}
        <AttendanceFilters 
          onApply={(newFilters) => setAppliedFilters(prev => ({ ...prev, ...newFilters }))}
          isLoading={isLoading}
          currentSearch={appliedFilters.search}
          initialFilters={appliedFilters}
        />

        {/* Summary Statistics Cards Component */}
        <AttendanceSummary 
          displaySummary={displaySummary}
          isLoading={isLoading}
          appliedFilters={appliedFilters}
          handleCardClick={handleCardClick}
          setAnomalyFilter={setAnomalyFilter}
          employeeName={appliedFilters.search && data?.data?.[0]?.name}
          dataList={data?.data}
        />

        {/* Department Summary Table Component (Fase 3.4 & U.3) */}
        <DepartmentSummaryTable 
          deptSummary={data?.summary?.deptSummary}
          selectedDepts={appliedFilters.dept}
          onSelectDept={(deptName) => {
            const currentList = (appliedFilters.dept || '').split(',').map(s => s.trim()).filter(Boolean);
            let nextList;
            if (currentList.includes(deptName)) {
              nextList = currentList.filter(d => d !== deptName);
            } else {
              nextList = [...currentList, deptName];
            }
            setAppliedFilters(prev => ({ ...prev, dept: nextList.join(','), page: 1 }));
          }}
          isLoading={isLoading}
        />

        {/* Navigation Tabs (Detail / Recap / Monthly Matrix) */}
        <div className="flex border-b border-border">
          <button
            onClick={() => setActiveViewTab('DETAIL')}
            className={`flex-1 sm:flex-initial px-6 py-3.5 transition-all text-center border-b-2 font-bold text-xs uppercase tracking-wider ${
              activeViewTab === 'DETAIL'
                ? 'border-blue-600 text-blue-600 bg-card'
                : 'border-transparent text-foreground/70 hover:text-foreground'
            }`}
          >
            {t('attendancePage.tabDetail')}
          </button>
          <button
            onClick={() => setActiveViewTab('REKAPITULASI')}
            className={`flex-1 sm:flex-initial px-6 py-3.5 transition-all text-center border-b-2 font-bold text-xs uppercase tracking-wider ${
              activeViewTab === 'REKAPITULASI'
                ? 'border-blue-600 text-blue-600 bg-card'
                : 'border-transparent text-foreground/70 hover:text-foreground'
            }`}
          >
            {t('attendancePage.tabDeptRecap')}
          </button>
          <button
            onClick={() => setActiveViewTab('MATRIKS_BULANAN')}
            className={`flex-1 sm:flex-initial px-6 py-3.5 transition-all text-center border-b-2 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 ${
              activeViewTab === 'MATRIKS_BULANAN'
                ? 'border-blue-600 text-blue-600 bg-card'
                : 'border-transparent text-foreground/70 hover:text-foreground'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>{t('attendancePage.tabMonthlyMatrix', 'Matriks Bulanan')}</span>
          </button>
        </div>

        {/* View Switcher: Monthly Matrix or Table */}
        {activeViewTab === 'MATRIKS_BULANAN' ? (
          <div className="p-4 sm:p-5">
            <MonthlyMatrix 
              availableDepartments={availableDepartments}
              initialDept={appliedFilters.dept}
              onOpenExportDialog={({ reportType, period, scope }) => {
                setExportDialogConfig({
                  ...appliedFilters,
                  reportType: reportType || 'MONTHLY_MATRIX',
                  dept: scope?.dept !== undefined ? scope.dept : appliedFilters.dept,
                  search: scope?.search !== undefined ? scope.search : appliedFilters.search,
                  period: period?.preset || 'THIS_MONTH',
                  startDate: period?.startDate || appliedFilters.startDate,
                  endDate: period?.endDate || appliedFilters.endDate
                });
                setIsExportDialogOpen(true);
              }}
              onOpenCorrection={(employee, dateInfo, cellData) => {
                setCorrectionModal({
                  isOpen: true,
                  recordId: cellData?.recordId || `pad-${employee.nik}-${dateInfo.dateStr}`,
                  employeeName: employee.name,
                  employeeCode: employee.nik,
                  rawDate: dateInfo.dateStr,
                  currentStatus: cellData?.rawStatus || cellData?.statusCategory || 'ABSENT',
                  newStatus: 'CUTI',
                  notes: cellData?.notes || '',
                  overtimeHours: 0,
                  checkInTime: cellData?.checkIn ? parseTimeForInput(cellData.checkIn) : '',
                  checkOutTime: cellData?.checkOut ? parseTimeForInput(cellData.checkOut) : '',
                  lateMinutes: cellData?.lateMinutes || 0,
                  attachment: ''
                });
              }}
            />
          </div>
        ) : (
          <AttendanceTable 
            activeViewTab={activeViewTab}
            anomalyFilter={anomalyFilter}
            setAnomalyFilter={setAnomalyFilter}
            isLoading={isLoading}
            isRekapLoading={isRekapLoading}
            filteredData={filteredData}
            rekapData={rekapData}
            appliedFilters={appliedFilters}
            setAppliedFilters={setAppliedFilters}
            displaySummary={displaySummary}
            dataTotal={data?.total}
            dataTotalPages={data?.totalPages}
            companySettings={companySettings}
            sortConfig={sortConfig}
            handleSort={handleSort}
            handleQuickWaiver={handleQuickWaiver}
            setCorrectionModal={setCorrectionModal}
            setPhotoModal={setPhotoModal}
          />
        )}
      </div>

      {/* Modular Modals Coordinator */}
      <AttendanceModals 
        isImportOpen={isImportOpen}
        setImportOpen={setImportOpen}
        handleImport={handleImport}
        isUploading={isUploading}
        importProgress={importProgress}
        importResult={importResult}
        setImportResult={setImportResult}

        isRecalcOpen={isRecalcModalOpen}
        setRecalcOpen={setRecalcModalOpen}
        recalcRange={recalcRange}
        setRecalcRange={setRecalcRange}
        isRecalculating={isRecalculating}
        handleRecalculate={handleRecalculate}

        isSwapOpen={isSwapModalOpen}
        setSwapOpen={setSwapModalOpen}
        swapRange={swapRange}
        setSwapRange={setSwapRange}
        handleSwapDays={handleSwapDays}

        correctionModal={correctionModal}
        setCorrectionModal={setCorrectionModal}
        handleCorrectionSubmit={handleCorrectionSubmit}
        isCorrecting={isCorrecting}

        isReportOpen={isReportModalOpen}
        setReportOpen={setReportModalOpen}
        selectedMonth={selectedMonth}
        setSelectedMonth={setSelectedMonth}
        reportSearch={reportSearch}
        setReportSearch={setReportSearch}
        reportDept={reportDept}
        setReportDept={setReportDept}
        reportEmployees={reportEmployees}
        handlePrintAllReports={handlePrintAllReports}
        handlePrintReport={handlePrintReport}

        photoModal={photoModal}
        setPhotoModal={setPhotoModal}
        getFileUrl={getFileUrl}
      />

      {/* Hidden Print Container for Attendance Report */}
      {printReports && printReports.length > 0 && (
        <div className="hidden print:block fixed inset-0 bg-card z-[9999]">
          {printReports.map((report, idx) => (
            <div key={idx} style={{ pageBreakAfter: idx < printReports.length - 1 ? 'always' : 'auto' }}>
              <PrintableAttendanceReport 
                detail={report.detail} 
                logs={report.logs}
                company={companySettings} 
                config={attendanceReportConfig} 
              />
            </div>
          ))}
        </div>
      )}

      {/* Export Dialog (Fase 4: Export Engine Fleksibel) */}
      <ExportDialog
        isOpen={isExportDialogOpen}
        onClose={() => {
          setIsExportDialogOpen(false);
          setExportDialogConfig(null);
        }}
        initialFilters={exportDialogConfig || appliedFilters}
        availableDepartments={availableDepartments}
      />
    </div>
  );
};

export default Attendance;
