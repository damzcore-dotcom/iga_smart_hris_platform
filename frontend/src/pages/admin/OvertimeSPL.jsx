import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { employeeAPI, attendanceAPI, settingsAPI, getFileUrl } from '../../services/api';
import { 
  Users, Save, Calendar, Search, Filter, Loader2, AlertCircle, Clock, FileDown, History, BarChart3, Wallet
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { writeFileWithDemo } from '../../utils/xlsxExport';

const OvertimeSPL = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('INPUT'); // INPUT or HISTORY
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [sectionFilter, setSectionFilter] = useState('');
  const [rankFilter, setRankFilter] = useState('');
  const [onlyPresent, setOnlyPresent] = useState(true);
  
  const [overtimeInputs, setOvertimeInputs] = useState({}); // { empId: "2.5" }
  const [reasonInputs, setReasonInputs] = useState({}); // { empId: "Alasan lembur" }
  const [settings, setSettings] = useState({ overtimeMaxPerDay: 4, overtimeMaxPerMonth: 40 });
  
  const [bulkHours, setBulkHours] = useState('');
  const [bulkReason, setBulkReason] = useState('');
  const [splFileBase64, setSplFileBase64] = useState(null);
  const [splFileName, setSplFileName] = useState('');

  const handleApplyBulk = () => {
    if (!bulkHours && !bulkReason) {
      alert("Harap isi jam lembur atau alasan yang ingin diterapkan massal.");
      return;
    }
    
    const newHours = { ...overtimeInputs };
    const newReasons = { ...reasonInputs };
    
    filteredEmployees.forEach(emp => {
      if (bulkHours) newHours[emp.dbId] = bulkHours;
      if (bulkReason) newReasons[emp.dbId] = bulkReason;
    });
    
    setOvertimeInputs(newHours);
    setReasonInputs(newReasons);
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) { // 10MB limit
      alert("Ukuran berkas maksimal 10MB");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setSplFileBase64(reader.result);
      setSplFileName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleClearFile = () => {
    setSplFileBase64(null);
    setSplFileName('');
  };

  const { data: settingsData } = useQuery({
    queryKey: ['settings'],
    queryFn: () => settingsAPI.getAll()
  });

  useEffect(() => {
    if (settingsData?.data) {
      setSettings(prev => ({
        ...prev,
        overtimeMaxPerDay: parseFloat(settingsData.data.overtimeMaxPerDay || 4),
        overtimeMaxPerMonth: parseFloat(settingsData.data.overtimeMaxPerMonth || 40)
      }));
    }
  }, [settingsData]);

  const { data: employeesData, isLoading: empLoading } = useQuery({
    queryKey: ['employees-for-spl'],
    queryFn: () => employeeAPI.getAll({ limit: 1000, status: 'ACTIVE', light: true, excludeBhl: true }),
  });

  const { data: attendanceData, isLoading: attLoading } = useQuery({
    queryKey: ['attendance-for-spl', selectedDate],
    queryFn: () => attendanceAPI.getAll({ date: selectedDate, limit: 1000 }),
  });

  // Extract Month from selectedDate for history
  const selectedMonth = selectedDate.substring(0, 7);
  const getDaysInMonth = (yearMonthStr) => {
    if (!yearMonthStr) return [];
    const [year, month] = yearMonthStr.split('-').map(Number);
    const numDays = new Date(year, month, 0).getDate();
    const days = [];
    for (let i = 1; i <= numDays; i++) {
      days.push(i);
    }
    return days;
  };

  const getDayOvertimeRecord = (emp, dayNumber, yearMonthStr) => {
    if (!emp.records) return null;
    const [year, month] = yearMonthStr.split('-');
    const targetDateStr = `${year}-${month}-${String(dayNumber).padStart(2, '0')}`;
    return emp.records.find(r => r.date === targetDateStr) || null;
  };

  const days = getDaysInMonth(selectedMonth);

  const { data: historyData, isLoading: historyLoading } = useQuery({
    queryKey: ['overtime-history', selectedMonth],
    queryFn: () => attendanceAPI.getOvertimeSummary(selectedMonth),
  });

  // Pre-fill inputs when attendance data loads
  useEffect(() => {
    if (attendanceData?.data && employeesData?.data) {
      const initialHours = {};
      const initialReasons = {};
      attendanceData.data.forEach(r => {
        if (r.overtimeHours) {
          // Bug Fix: Match using employeeId, fallback to others if needed but employeeId is safest
          const emp = employeesData.data.find(e => e.dbId === r.employeeId || e.id === r.employeeCode);
          if (emp) {
            initialHours[emp.dbId] = r.overtimeHours.toString();
            if (r.notes) initialReasons[emp.dbId] = r.notes;
          }
        }
      });
      setOvertimeInputs(initialHours);
      setReasonInputs(initialReasons);
    }
  }, [attendanceData, employeesData]);

  const handleInputChange = (empId, val) => {
    setOvertimeInputs(prev => ({ ...prev, [empId]: val }));
  };

  const handleReasonChange = (empId, val) => {
    setReasonInputs(prev => ({ ...prev, [empId]: val }));
  };

  const saveMutation = useMutation({
    mutationFn: (payload) => attendanceAPI.bulkOvertime(payload),
    onSuccess: (res) => {
      alert(res.message);
      setSplFileBase64(null);
      setSplFileName('');
      setBulkHours('');
      setBulkReason('');
      queryClient.invalidateQueries({ queryKey: ['attendance'] });
      queryClient.invalidateQueries({ queryKey: ['attendance-for-spl'] });
      queryClient.invalidateQueries({ queryKey: ['overtime-history'] });
    },
    onError: (err) => {
      alert(`${t('overtimeSpl.alerts.saveFailed')}${err.message}`);
    }
  });

  const handleSaveAll = () => {
    const records = [];
    let hasExceededLimit = false;

    Object.keys(overtimeInputs).forEach(empId => {
      const eId = parseInt(empId);
      if (isNaN(eId)) return; // safeguard

      const val = overtimeInputs[empId];
      if (val !== undefined && val !== null && val !== '') {
        const hours = parseFloat(val);
        if (hours > settings.overtimeMaxPerDay) {
          hasExceededLimit = true;
        }
        records.push({
          employeeId: eId,
          overtimeHours: hours,
          reason: reasonInputs[empId] || ''
        });
      }
    });

    if (records.length === 0) {
      alert(t("overtimeSpl.alerts.noInput"));
      return;
    }

    if (hasExceededLimit) {
      if (!window.confirm(t('overtimeSpl.alerts.overLimitConfirm', { limit: settings.overtimeMaxPerDay }))) {
        return;
      }
    } else {
      if (!window.confirm(t('overtimeSpl.alerts.saveConfirm', { count: records.length, date: selectedDate }))) {
        return;
      }
    }

    saveMutation.mutate({
      date: selectedDate,
      records,
      overtimeAttachment: splFileBase64 || null
    });
  };

  const handleExportHistory = () => {
    if (!historyData?.data || historyData.data.length === 0) {
      alert(t("overtimeSpl.alerts.noHistoryExport"));
      return;
    }

    const lang = i18n.language || 'id';
    const isIndo = lang.startsWith('id');
    const isKo = lang.startsWith('ko');
    const isZh = lang.startsWith('zh');

    const headers = {
      no: isIndo ? 'No' : isKo ? '번호' : isZh ? '序号' : 'No',
      nik: 'NIK',
      name: isIndo ? 'Nama Karyawan' : isKo ? '사원명' : isZh ? '员工姓名' : 'Employee Name',
      dept: isIndo ? 'Departemen' : isKo ? '부서' : isZh ? '部门' : 'Department',
      hours: isIndo ? 'Total Jam Lembur' : isKo ? '총 연장근로 시간' : isZh ? '总加班时长' : 'Total Overtime Hours',
      cost: isIndo ? 'Estimasi Upah' : isKo ? '추정 수당' : isZh ? '预计加班费' : 'Estimated Cost'
    };

    const exportData = historyData.data.map((item, idx) => ({
      [headers.no]: idx + 1,
      [headers.nik]: item.employeeCode,
      [headers.name]: item.name,
      [headers.dept]: item.department,
      [headers.hours]: item.totalOvertimeHours,
      [headers.cost]: item.totalCost
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, isIndo ? "Rekap Lembur" : isKo ? "연장근로 요약" : isZh ? "加班费汇总" : "Overtime Summary");
    
    // Auto size columns
    const wscols = [
      {wch:5}, {wch:15}, {wch:25}, {wch:20}, {wch:15}, {wch:15}
    ];
    ws['!cols'] = wscols;

    const filePrefix = isIndo ? 'Rekap_Lembur' : isKo ? '연장근로_요약' : isZh ? '加班费汇总' : 'Overtime_Summary';
    writeFileWithDemo(wb, `${filePrefix}_${selectedMonth}.xlsx`);
  };

  const baseEmployeesForDate = (employeesData?.data || []).filter(e => {
    if (!onlyPresent) return true;
    // Only show employees that have some form of attendance (checkIn, checkOut, or present/late status) on this date
    return attendanceData?.data?.some(att => 
      (att.employeeId === e.dbId || att.employeeCode === e.id) && 
      (att.checkIn || att.checkOut || ['PRESENT', 'LATE'].includes(att.status))
    );
  });

  const filteredEmployees = baseEmployeesForDate.filter(e => {
    if (deptFilter && (e.department?.name !== deptFilter && e.dept !== deptFilter)) return false;
    if (sectionFilter && e.section !== sectionFilter) return false;
    if (rankFilter && e.position !== rankFilter) return false;
    if (search) {
      const lower = search.toLowerCase();
      if (!e.name.toLowerCase().includes(lower) && !e.employeeCode.toLowerCase().includes(lower)) {
        return false;
      }
    }
    return true;
  });

  const filteredHistory = (historyData?.data || []).filter(emp => {
    if (deptFilter && emp.department !== deptFilter) return false;
    if (sectionFilter && emp.section !== sectionFilter) return false;
    if (rankFilter && emp.position !== rankFilter) return false;
    if (search) {
      const lower = search.toLowerCase();
      if (!emp.name.toLowerCase().includes(lower) && !emp.employeeCode.toLowerCase().includes(lower)) {
        return false;
      }
    }
    return true;
  });

  const isLoading = empLoading || attLoading;

  // Calculate stats for current input view
  const currentInputStats = {
    totalEmployees: Object.keys(overtimeInputs).filter(k => overtimeInputs[k] !== '' && parseFloat(overtimeInputs[k]) > 0).length,
    totalHours: Object.values(overtimeInputs).reduce((acc, val) => acc + (parseFloat(val) || 0), 0)
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      
      {/* Header */}
      <div className="px-1 space-y-3">
        <div className="flex items-center gap-3 text-foreground/70">
          <div className="w-6 h-6 rounded-md bg-card border border-border flex items-center justify-center">
            <Clock className="w-3 h-3 text-foreground/50" />
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wider">{t('overtimeSpl.categoryAdmin')}</span>
          <div className="w-1 h-1 rounded-full bg-slate-300" />
          <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider">{t('overtimeSpl.categoryTitle')}</span>
        </div>
        
        <div className="flex flex-col md:flex-row md:items-center justify-between w-full gap-4">
          <div>
            <h1 className="text-2xl xl:text-3xl font-bold text-foreground tracking-tight flex items-center gap-3">
              {t('overtimeSpl.title')}
            </h1>
            <p className="text-xs text-foreground/70 mt-1">{t('overtimeSpl.titleDesc')}</p>
          </div>
          
          <div className="flex items-center bg-secondary p-1 rounded-xl">
            <button 
              onClick={() => setActiveTab('INPUT')}
              className={`px-6 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${
                activeTab === 'INPUT' ? 'bg-card text-indigo-600 shadow-sm' : 'text-foreground/70 hover:text-foreground'
              }`}
            >
              {t('overtimeSpl.tabs.input')}
            </button>
            <button 
              onClick={() => setActiveTab('HISTORY')}
              className={`px-6 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 ${
                activeTab === 'HISTORY' ? 'bg-card text-indigo-600 shadow-sm' : 'text-foreground/70 hover:text-foreground'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              {t('overtimeSpl.tabs.history', { month: selectedMonth })}
            </button>
          </div>
        </div>
      </div>

      {activeTab === 'HISTORY' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-card p-6 rounded-2xl border border-border flex items-center gap-4 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-indigo-50 flex items-center justify-center text-indigo-600">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('overtimeSpl.stats.totalEmployees')}</p>
              <h3 className="text-2xl font-black text-foreground">{historyData?.totals?.totalEmployees || 0}</h3>
            </div>
          </div>
          <div className="bg-card p-6 rounded-2xl border border-border flex items-center gap-4 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-600">
              <BarChart3 className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('overtimeSpl.stats.totalHours')}</p>
              <h3 className="text-2xl font-black text-foreground">{historyData?.totals?.totalHours || 0} <span className="text-sm font-medium text-foreground/50">{t('overtimeSpl.stats.hours')}</span></h3>
            </div>
          </div>
          <div className="bg-card p-6 rounded-2xl border border-border flex items-center gap-4 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-amber-50 flex items-center justify-center text-amber-600">
              <Wallet className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('overtimeSpl.stats.estimatedCost')}</p>
              <h3 className="text-2xl font-black text-foreground">
                Rp {(historyData?.totals?.estimatedCost || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 })}
              </h3>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'INPUT' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-card p-6 rounded-2xl border border-border flex items-center gap-4 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-indigo-50 flex items-center justify-center text-indigo-600">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('overtimeSpl.stats.activeInput')}</p>
              <h3 className="text-2xl font-black text-foreground">{currentInputStats.totalEmployees}</h3>
            </div>
          </div>
          <div className="bg-card p-6 rounded-2xl border border-border flex items-center gap-4 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-600">
              <BarChart3 className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('overtimeSpl.stats.activeHours')}</p>
              <h3 className="text-2xl font-black text-foreground">{currentInputStats.totalHours} <span className="text-sm font-medium text-foreground/50">jam</span></h3>
            </div>
          </div>
        </div>
      )}

      {/* Advanced Filter Bar */}
      <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex flex-wrap items-center gap-6">
            <div className="flex items-center gap-3 min-w-max">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center">
                <Calendar className="w-4 h-4 text-indigo-600" />
              </div>
              <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('overtimeSpl.filters.date')}</label>
            </div>
            <div className="flex items-center bg-secondary p-1.5 rounded-xl border border-border">
              <input 
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent px-4 py-2 text-sm font-bold text-foreground outline-none uppercase tracking-wider"
              />
            </div>

            {activeTab === 'INPUT' && (
              <div className="flex items-center gap-2 border-t sm:border-t-0 sm:border-l border-border pt-2 sm:pt-0 sm:pl-6">
                <button
                  type="button"
                  onClick={() => setOnlyPresent(prev => !prev)}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    onlyPresent ? 'bg-indigo-600' : 'bg-border'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-card shadow ring-0 transition duration-200 ease-in-out ${
                      onlyPresent ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
                <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider cursor-pointer select-none" onClick={() => setOnlyPresent(prev => !prev)}>
                  {onlyPresent ? t('overtimeSpl.filters.onlyPresent') : t('overtimeSpl.filters.allActive')}
                </span>
              </div>
            )}
          </div>

          {activeTab === 'HISTORY' && (
            <button
              onClick={handleExportHistory}
              className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 px-6 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-2 transition-all"
            >
              <FileDown className="w-4 h-4" /> {t('overtimeSpl.filters.excel')}
            </button>
          )}
        </div>

        {(() => {
          // Source filter options based on the active tab context
          const filterSource = activeTab === 'INPUT' 
            ? baseEmployeesForDate.map(e => ({ dept: e.department?.name || e.dept, section: e.section, position: e.position }))
            : (historyData?.data || []).map(e => ({ dept: e.department, section: e.section, position: e.position }));
          
          return (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-6 items-end bg-secondary/50 p-5 rounded-2xl border border-border">
            <div className="space-y-2">
              <label className="text-[9px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('overtimeSpl.filters.search')}</label>
              <div className="relative group">
                <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-foreground/50 group-focus-within:text-indigo-500 transition-colors" />
                <input 
                  type="text" 
                  placeholder={t('overtimeSpl.filters.searchPlaceholder')} 
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full bg-card border border-border rounded-xl pl-11 pr-4 py-3 text-[10px] font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-indigo-500 placeholder:text-foreground/50 shadow-sm transition-all uppercase tracking-wider"
                />
              </div>
            </div>

            {[
              { 
                label: t('overtimeSpl.filters.dept'), 
                val: deptFilter, 
                setter: (val) => { setDeptFilter(val); setSectionFilter(''); setRankFilter(''); }, 
                opts: [...new Set(filterSource.map(e => e.dept).filter(Boolean))] 
              },
              { 
                label: t('overtimeSpl.filters.section'), 
                val: sectionFilter, 
                setter: (val) => { setSectionFilter(val); setRankFilter(''); }, 
                opts: [...new Set(filterSource
                  .filter(e => !deptFilter || e.dept === deptFilter)
                  .map(e => e.section).filter(Boolean))] 
              },
              { 
                label: t('overtimeSpl.filters.rank'), 
                val: rankFilter, 
                setter: setRankFilter, 
                opts: [...new Set(filterSource
                  .filter(e => !deptFilter || e.dept === deptFilter)
                  .filter(e => !sectionFilter || e.section === sectionFilter)
                  .map(e => e.position).filter(Boolean))] 
              }
            ].map((field, idx) => (
              <div key={idx} className="space-y-2">
                <label className="text-[9px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{field.label}</label>
                <div className="relative">
                  <select 
                    value={field.val}
                    onChange={(e) => field.setter(e.target.value)}
                    className="w-full bg-card border border-border rounded-xl pl-4 pr-10 py-3 text-[10px] font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer appearance-none uppercase tracking-wider shadow-sm truncate transition-all"
                  >
                    <option value="">{t('overtimeSpl.filters.all')}</option>
                    {field.opts.map((o, i) => <option key={i} value={o}>{o}</option>)}
                  </select>
                  <Filter className="w-3.5 h-3.5 text-foreground/50 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            ))}
          </div>
          );
        })()}

        {activeTab === 'INPUT' && (
          <div className="mt-6 border-t border-border pt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-end bg-indigo-50/10 p-5 rounded-2xl border border-indigo-100/50">
            {/* Auto-Fill Section */}
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              <div className="sm:col-span-3 pb-2 border-b border-indigo-100/30 flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-indigo-600 animate-pulse" />
                <span className="text-[10px] font-bold text-indigo-900 uppercase tracking-wider">Isian Massal (Auto-Fill Karyawan Terfilter)</span>
              </div>
              <div className="space-y-2">
                <label className="text-[9px] font-bold text-foreground/70 uppercase tracking-wider ml-1">Jam Lembur Massal</label>
                <input 
                  type="number" 
                  step="0.5"
                  min="0"
                  max="24"
                  placeholder="Contoh: 2" 
                  value={bulkHours}
                  onChange={(e) => setBulkHours(e.target.value)}
                  className="w-full bg-card border border-border rounded-xl px-4 py-3 text-[10px] font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-indigo-500 placeholder:text-foreground/40 shadow-sm"
                />
              </div>
              <div className="space-y-2">
                <label className="text-[9px] font-bold text-foreground/70 uppercase tracking-wider ml-1">Alasan Lembur Massal</label>
                <input 
                  type="text" 
                  placeholder="Contoh: Kejar Target Produksi" 
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                  className="w-full bg-card border border-border rounded-xl px-4 py-3 text-[10px] font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-indigo-500 placeholder:text-foreground/40 shadow-sm"
                />
              </div>
              <button
                type="button"
                onClick={handleApplyBulk}
                className="w-full bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 px-6 py-3 rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all h-[42px] cursor-pointer"
              >
                Terapkan Massal
              </button>
            </div>

            {/* Document Upload Section */}
            <div className="lg:col-span-4 space-y-2">
              <div className="pb-2 border-b border-indigo-100/30 flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-indigo-600" />
                <span className="text-[10px] font-bold text-indigo-900 uppercase tracking-wider">Dokumen Lampiran SPL</span>
              </div>
              <div className="flex items-center gap-3">
                {splFileName ? (
                  <div className="flex-1 flex items-center justify-between bg-card border border-indigo-200 rounded-xl px-4 py-2.5 shadow-sm">
                    <span className="text-[10px] font-bold text-indigo-700 truncate max-w-[150px]">{splFileName}</span>
                    <button 
                      type="button" 
                      onClick={handleClearFile}
                      className="text-xs text-red-500 hover:text-red-750 font-bold ml-2 cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <label className="flex-1 flex items-center justify-center gap-2 bg-card border border-border border-dashed hover:border-indigo-400 hover:bg-indigo-50/10 rounded-xl px-4 py-2.5 cursor-pointer shadow-sm transition-all h-[42px]">
                    <FileDown className="w-4 h-4 text-foreground/50" />
                    <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">Pilih Berkas SPL</span>
                    <input 
                      type="file" 
                      accept="image/*,application/pdf" 
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Content Grid */}
      <div className="bg-card border border-border shadow-sm overflow-hidden rounded-2xl relative">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-secondary/50">
          <div className="flex items-center gap-3">
            <div className="w-2 h-2 rounded-full bg-indigo-600 animate-pulse" />
            <p className="text-[10px] font-bold text-foreground/70 uppercase tracking-widest">
              {activeTab === 'INPUT' 
                ? t('overtimeSpl.table.titleInput', { count: filteredEmployees.length })
                : t('overtimeSpl.table.titleHistory', { month: selectedMonth, count: (historyData?.data || []).length })
              }
            </p>
          </div>
        </div>

        <div className="overflow-x-auto min-h-[400px]">
           <table className="w-full text-left whitespace-nowrap">
             <thead className="bg-secondary border-b border-border">
               <tr className="text-foreground/70 text-[10px] font-bold uppercase tracking-wider">
                 <th className="px-6 py-4 w-12 text-center">{t('overtimeSpl.table.no')}</th>
                 <th className="px-6 py-4">{t('overtimeSpl.table.employee')}</th>
                 <th className="px-4 py-4">{t('overtimeSpl.table.dept')}</th>
                 
                 {activeTab === 'INPUT' ? (
                   <>
                     <th className="px-6 py-4 text-center bg-indigo-50/50 text-indigo-700">{t('overtimeSpl.table.hoursInput')}</th>
                     <th className="px-6 py-4 bg-secondary/50">{t('overtimeSpl.table.reasonInput')}</th>
                   </>
                 ) : (
                   <>
                     {days.map(day => (
                       <th key={day} className="px-1 py-3 text-center border-r border-border min-w-[28px] max-w-[28px]">{day}</th>
                     ))}
                     <th className="px-3 py-4 text-center border-l bg-indigo-50 text-indigo-800 font-bold min-w-[50px]">{t('overtimeSpl.table.totalHours')}</th>
                     <th className="px-4 py-4 text-left bg-secondary text-foreground font-bold min-w-[120px]">{t('overtimeSpl.table.estimatedCost')}</th>
                   </>
                 )}
               </tr>
             </thead>
             <tbody className="divide-y divide-border">
                {(activeTab === 'INPUT' ? isLoading : historyLoading) ? (
                  <tr>
                    <td colSpan={activeTab === 'INPUT' ? 5 : (days.length + 5)} className="text-center py-20">
                      <div className="flex flex-col items-center gap-3">
                        <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
                        <p className="text-xs font-bold text-foreground/50">{t('overtimeSpl.table.loading')}</p>
                      </div>
                    </td>
                  </tr>
                ) : activeTab === 'INPUT' ? (
                  filteredEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center py-20 text-foreground/50">
                        {t('overtimeSpl.table.noEmployees')}
                      </td>
                    </tr>
                  ) : (
                    filteredEmployees.map((emp, index) => {
                      const inputHours = parseFloat(overtimeInputs[emp.dbId]) || 0;
                      const isOverLimit = inputHours > settings.overtimeMaxPerDay;

                      return (
                        <tr key={emp.dbId} className="hover:bg-secondary transition-colors group">
                          <td className="px-6 py-4 text-center text-xs text-foreground/50 font-medium">{index + 1}</td>
                          <td className="px-6 py-4">
                            <div className="flex flex-col">
                              <span className="text-xs font-bold text-foreground uppercase">{emp.name}</span>
                              <span className="text-[10px] text-foreground/70">{emp.employeeCode || emp.id}</span>
                            </div>
                          </td>
                          <td className="px-4 py-4 text-xs font-medium text-foreground/80">
                            {emp.department?.name || emp.dept || 'UMUM'}
                          </td>
                          <td className="px-6 py-2 text-center bg-indigo-50/10 group-hover:bg-indigo-50/50 transition-colors">
                            <div className="flex flex-col items-center">
                              <input
                                 type="number"
                                 step="0.5"
                                 min="0"
                                 max="24"
                                 placeholder="0"
                                 value={overtimeInputs[emp.dbId] || ''}
                                 onChange={(e) => handleInputChange(emp.dbId, e.target.value)}
                                 className={`w-24 text-center bg-card border rounded-lg py-1.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all shadow-inner ${
                                   isOverLimit ? 'border-red-400 text-red-600' : 'border-border text-indigo-700'
                                 }`}
                              />
                              {isOverLimit && <span className="text-[9px] text-red-500 mt-1">{t('overtimeSpl.table.overLimit', { limit: settings.overtimeMaxPerDay })}</span>}
                            </div>
                          </td>
                          <td className="px-6 py-2">
                            <input
                              type="text"
                              placeholder={t('overtimeSpl.table.reasonPlaceholder')}
                              value={reasonInputs[emp.dbId] || ''}
                              onChange={(e) => handleReasonChange(emp.dbId, e.target.value)}
                              className="w-full min-w-[200px] bg-card border border-border rounded-lg px-4 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                            />
                          </td>
                        </tr>
                      );
                    })
                  )
                ) : (
                  filteredHistory.length === 0 ? (
                    <tr>
                      <td colSpan={days.length + 5} className="text-center py-20 text-foreground/50">
                        {t('overtimeSpl.table.noHistory')}
                      </td>
                    </tr>
                  ) : (
                    filteredHistory.map((emp, index) => (
                      <tr key={emp.employeeId} className="hover:bg-secondary transition-colors">
                        <td className="px-6 py-4 text-center text-xs text-foreground/50 font-medium">{index + 1}</td>
                        <td className="px-6 py-4">
                          <div className="flex flex-col">
                            <span className="text-xs font-bold text-foreground uppercase">{emp.name}</span>
                            <span className="text-[10px] text-foreground/70">{emp.employeeCode}</span>
                          </div>
                        </td>
                        <td className="px-4 py-4 text-xs font-medium text-foreground/80">
                          {emp.department}
                        </td>
                        {days.map(day => {
                           const rec = getDayOvertimeRecord(emp, day, selectedMonth);
                           const hours = rec ? rec.hours : null;
                           const attachment = rec ? rec.overtimeAttachment : null;
                           return (
                             <td key={day} className="p-1 border-r border-border text-center align-middle text-[11px] font-bold text-foreground">
                               {hours !== null && hours > 0 ? (
                                 <div className="flex flex-col items-center gap-0.5">
                                   <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-black border border-indigo-100">
                                     {hours}
                                   </span>
                                   {attachment && (
                                     <a 
                                       href={getFileUrl(attachment)} 
                                       target="_blank" 
                                       rel="noopener noreferrer"
                                       title="Lihat Berkas SPL"
                                       className="text-[9px] text-indigo-500 hover:text-indigo-750 underline flex items-center justify-center gap-0.5 scale-90"
                                     >
                                       SPL
                                     </a>
                                   )}
                                 </div>
                               ) : (
                                 <span className="text-foreground/40 font-normal">-</span>
                               )}
                             </td>
                           );
                         })}
                        <td className="px-3 py-4 text-center text-sm font-black text-indigo-600 border-l bg-indigo-50/20">
                          {emp.totalOvertimeHours}
                        </td>
                        <td className="px-4 py-4 text-sm font-bold text-foreground bg-secondary/50">
                          {emp.totalCost > 0 ? (
                             `Rp ${emp.totalCost.toLocaleString('id-ID', { maximumFractionDigits: 0 })}`
                           ) : (
                             <span className="text-foreground/50 font-normal">{t('overtimeSpl.table.wageZero')}</span>
                           )}
                        </td>
                      </tr>
                    ))
                  )
                )}
             </tbody>
           </table>
        </div>
      </div>

      {/* Floating Save Bar - Only in INPUT mode */}
      {activeTab === 'INPUT' && (
        <div className="fixed bottom-0 left-0 lg:left-64 right-0 bg-card border-t border-border shadow-[0_-10px_40px_rgba(0,0,0,0.05)] p-4 px-6 flex items-center justify-between z-40 floating-save-bar">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-indigo-100 flex items-center justify-center">
               <AlertCircle className="w-5 h-5 text-indigo-600" />
            </div>
            <div>
              <p className="text-[10px] font-bold text-foreground/70 uppercase">{t('overtimeSpl.floating.status')}</p>
              <p className="text-sm font-bold text-foreground">
                {t('overtimeSpl.floating.willUpdate', { count: Object.keys(overtimeInputs).filter(k => overtimeInputs[k] !== '' && parseFloat(overtimeInputs[k]) > 0).length })}
              </p>
            </div>
          </div>
          
          <button
            onClick={handleSaveAll}
            disabled={saveMutation.isPending}
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-8 py-3 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-2 shadow-lg hover:shadow-xl hover:shadow-indigo-500/20 active:scale-95 transition-all outline-none"
          >
            {saveMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{t('overtimeSpl.floating.saveBtn')}</span>
          </button>
        </div>
      )}

    </div>
  );
};

export default OvertimeSPL;
