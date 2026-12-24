import { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { 
  Calendar, Clock, Edit2, Camera, Smartphone, Key, Fingerprint, 
  ShieldCheck, ArrowRight, ArrowUpDown, ArrowUp, ArrowDown, 
  ChevronLeft, ChevronRight, Loader2, AlertTriangle, XCircle,
  Copy, Check, PanelRightOpen
} from 'lucide-react';
import { getStatusColor } from '../../../utils/statusUtils';
import StatusBadge from '../../common/StatusBadge';
import { useTheme } from '../../../contexts/ThemeContext';
import { useEditorialInspector } from '../../../contexts/EditorialInspectorContext';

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
    'IZIN': isIndo ? 'Izin' : isKo ? '외출/조퇴' : isZh ? '事假' : 'Permit',
    'PERMIT': isIndo ? 'Izin' : isKo ? '외출/조퇴' : isZh ? '事假' : 'Permit',
    'ABSENT': isIndo ? 'Alpa' : isKo ? '결근' : isZh ? '缺勤' : 'Absent',
    'ALPA': isIndo ? 'Alpa' : isKo ? '결근' : isZh ? '缺勤' : 'Absent',
    'ALPHA': isIndo ? 'Alpa' : isKo ? '결근' : isZh ? '缺勤' : 'Absent',
    'EARLY_DEPARTURE': isIndo ? 'Pulang Cepat' : isKo ? '조기 퇴근' : isZh ? '早退' : 'Early Departure',
    'PULANG CEPAT': isIndo ? 'Pulang Cepat' : isKo ? '조기 퇴근' : isZh ? '早退' : 'Early Departure',
    'BELUM_ABSEN': isIndo ? 'Belum Absen' : isKo ? '미출석' : isZh ? '未打卡' : 'Not Clocked In',
    'TIDAK_HADIR': isIndo ? 'Tidak Hadir' : isKo ? '결근' : isZh ? '未出勤' : 'Absent',
    'TIDAK_LENGKAP': isIndo ? 'Tidak Lengkap' : isKo ? '불완전' : isZh ? '不完整' : 'Incomplete',
    'DINAS': isIndo ? 'Dinas' : isKo ? '출장' : isZh ? '出差' : 'Business Trip',
    'BELUM_JOIN': isIndo ? 'Belum Bergabung' : isKo ? '입사 전' : isZh ? '入职前' : 'Not Joined',
    'SUDAH_KELUAR': isIndo ? 'Sudah Keluar' : isKo ? '퇴사' : isZh ? '离职' : 'Terminated',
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

const parseTimeForInput = (timeStr) => {
  if (!timeStr || timeStr.includes('--') || timeStr === '-') return '';
  const trimmed = timeStr.trim();
  const parts = trimmed.split(' ');
  if (parts.length === 1) {
    const timeParts = parts[0].split(':');
    return `${timeParts[0].padStart(2, '0')}:${timeParts[1] || '00'}`;
  }
  const [time, modifier] = parts;
  let [hours, minutes] = time.split(':');
  if (hours === '12') hours = '00';
  if (modifier === 'PM') hours = String(parseInt(hours, 10) + 12);
  return `${hours.padStart(2, '0')}:${minutes}`;
};

const AttendanceTable = ({
  activeViewTab,
  anomalyFilter,
  setAnomalyFilter,
  isLoading,
  isRekapLoading,
  filteredData = [],
  rekapData = [],
  appliedFilters,
  setAppliedFilters,
  displaySummary,
  dataTotal,
  dataTotalPages,
  companySettings,
  sortConfig,
  handleSort,
  handleQuickWaiver,
  setCorrectionModal,
  setPhotoModal
}) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { isEditorial } = useTheme();
  const { inspectedEmployee, openInspector, autoOpenInspector } = useEditorialInspector();

  // Auto-open the first row in the 3rd-column Employee Inspector on wide desktops (Finalis A Split-View)
  useEffect(() => {
    if (isEditorial && activeViewTab === 'DETAIL' && filteredData.length > 0 && !inspectedEmployee) {
      autoOpenInspector(filteredData[0]);
    }
  }, [isEditorial, activeViewTab, filteredData, inspectedEmployee, autoOpenInspector]);

  const [copiedNik, setCopiedNik] = useState(null);
  const [selectedRowIds, setSelectedRowIds] = useState(new Set());
  const tableScrollRef = useRef(null);
  const rekapScrollRef = useRef(null);

  const handleHorizontalScroll = (dir) => {
    const el = activeViewTab === 'DETAIL' ? tableScrollRef.current : rekapScrollRef.current;
    if (el) {
      el.scrollBy({ left: dir * 320, behavior: 'smooth' });
    }
  };

  const handleCopyNik = (e, nik) => {
    e.stopPropagation();
    if (!nik) return;
    navigator.clipboard.writeText(nik);
    setCopiedNik(nik);
    setTimeout(() => setCopiedNik(null), 2000);
  };

  const isMidnightCrossing = (shiftTime) => {
    if (!shiftTime || !shiftTime.includes('-')) return false;
    const parts = shiftTime.split('-').map(s => s.trim());
    if (parts.length < 2) return false;
    return parts[0] > parts[1];
  };

  const isAllSelected = filteredData.length > 0 && selectedRowIds.size === filteredData.length;

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedRowIds(new Set());
    } else {
      setSelectedRowIds(new Set(filteredData.map(r => r.id)));
    }
  };

  const toggleSelectRow = (e, id) => {
    e.stopPropagation();
    setSelectedRowIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const SortIcon = ({ column }) => {
    if (sortConfig.key !== column) return <ArrowUpDown className="w-3 h-3 text-foreground/40" />;
    return sortConfig.order === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-500" /> : <ArrowDown className="w-3 h-3 text-blue-500" />;
  };

  return (
    <div className="bg-card border border-border shadow-sm rounded-2xl overflow-hidden min-w-0">
      <div className="px-6 py-4 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-secondary/50">
        <div className="flex items-center gap-3">
          <div className="w-2 h-2 rounded-full bg-blue-600 animate-pulse shadow-[0_0_5px_rgba(37,99,235,0.5)]" />
          <p className="text-[10px] font-bold text-foreground/70 uppercase tracking-widest">
            {activeViewTab === 'DETAIL' ? t('navigation.attendanceData') : t('attendancePage.tabDeptRecap')} <span className="text-foreground/40 mx-2">|</span> 
            Total: <span className="text-foreground ml-1">{activeViewTab === 'DETAIL' ? `${displaySummary?.total || 0} ${t('attendancePage.rows')}` : `${rekapData.length} ${t('attendancePage.records')}`}</span>
          </p>
        </div>
        
        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Horizontal Scroll Controls */}
          <div className="flex items-center bg-secondary p-0.5 rounded-lg border border-border">
            <button
              type="button"
              onClick={() => handleHorizontalScroll(-1)}
              className="px-2 py-1.5 rounded-md text-foreground/70 hover:text-blue-600 hover:bg-card transition-all flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider cursor-pointer"
              title={t('attendancePage.scrollLeft', 'Geser Tabel ke Kiri')}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t('attendancePage.scrollBtn', 'Geser')}</span>
            </button>
            <div className="w-px h-3.5 bg-border mx-0.5" />
            <button
              type="button"
              onClick={() => handleHorizontalScroll(1)}
              className="px-2 py-1.5 rounded-md text-foreground/70 hover:text-blue-600 hover:bg-card transition-all flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider cursor-pointer"
              title={t('attendancePage.scrollRight', 'Geser Tabel ke Kanan')}
            >
              <span className="hidden md:inline">{t('attendancePage.scrollBtn', 'Geser')}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Anomaly filter selector tabs */}
          {activeViewTab === 'DETAIL' && (
            <div className="flex bg-secondary p-0.5 rounded-lg border border-border text-[9px] font-bold tracking-wider uppercase">
               <button 
                 type="button"
                 onClick={() => setAnomalyFilter('ALL')}
                 className={`px-3 py-1.5 rounded-md transition-all ${
                   anomalyFilter === 'ALL' 
                     ? 'bg-card text-blue-600 shadow-sm' 
                     : 'text-foreground/70 hover:text-foreground'
                 }`}
               >
                 {t('attendancePage.semua')}
               </button>
               <button 
                 type="button"
                 onClick={() => setAnomalyFilter('ANOMALY')}
                 className={`px-3 py-1.5 rounded-md transition-all flex items-center gap-1.5 ${
                   anomalyFilter === 'ANOMALY' 
                     ? 'bg-amber-500 text-white shadow-sm' 
                     : 'text-foreground/70 hover:text-foreground'
                 }`}
               >
                 <AlertTriangle className="w-3.5 h-3.5" />
                 {t('attendancePage.hanyaAnomali')}
               </button>
            </div>
          )}
        </div>
      </div>
      
      {activeViewTab === 'DETAIL' ? (
        <>
          {selectedRowIds.size > 0 && (
            <div className="flex items-center justify-between bg-blue-50/90 dark:bg-blue-950/60 border-b border-blue-200 dark:border-blue-900 px-6 py-2.5 animate-in fade-in duration-200">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-700 dark:text-blue-300">
                <Check className="w-4 h-4 stroke-[3]" />
                <span>{t('common.rowsSelected', { count: selectedRowIds.size, defaultValue: `${selectedRowIds.size} baris dipilih` })}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const selectedNiks = filteredData
                      .filter(r => selectedRowIds.has(r.id))
                      .map(r => r.employeeCode)
                      .filter(Boolean)
                      .join(', ');
                    navigator.clipboard.writeText(selectedNiks);
                    alert(t('attendancePage.copiedNikCount', { count: selectedRowIds.size, defaultValue: `Disalin ${selectedRowIds.size} NIK ke clipboard!` }));
                  }}
                  className="px-3 py-1 bg-card hover:bg-secondary border border-border text-foreground rounded-lg text-xs font-bold transition-all shadow-2xs"
                >
                  {t('attendancePage.copySelectedNik', 'Salin NIK Terpilih')}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRowIds(new Set())}
                  className="px-3 py-1 text-foreground/60 hover:text-foreground text-xs font-bold transition-all"
                >
                  {t('common.cancel', 'Batal')}
                </button>
              </div>
            </div>
          )}
          <div ref={tableScrollRef} className="relative w-full overflow-x-auto overflow-y-auto max-h-[68vh] custom-scrollbar">
            <table className="w-full min-w-[1380px] text-left whitespace-nowrap">
              <thead className="sticky top-0 z-30 bg-secondary border-b border-border shadow-sm">
                <tr className="text-foreground/70 text-[10px] font-bold uppercase tracking-wider">
                  <th className="px-4 py-4 text-center w-10">
                    <input 
                      type="checkbox" 
                      checked={isAllSelected}
                      onChange={toggleSelectAll}
                      className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-border cursor-pointer transition-all"
                      title={t('common.selectAll', 'Pilih Semua')}
                    />
                  </th>
                  <th className="px-6 py-4">
                    <button type="button" onClick={() => handleSort('name')} className="flex items-center gap-2 group/btn">
                      {t('attendancePage.employeeName')}
                      <SortIcon column="name" />
                    </button>
                  </th>
                  <th className="px-4 py-4">
                    <button type="button" onClick={() => handleSort('date')} className="flex items-center gap-2 group/btn">
                      {t('attendancePage.date')}
                      <SortIcon column="date" />
                    </button>
                  </th>
                  <th className="px-4 py-4 text-center">{t('attendancePage.method')}</th>
                  <th className="px-4 py-4 text-center">{t('attendancePage.checkIn')}</th>
                  <th className="px-4 py-4 text-center">{t('attendancePage.checkOut')}</th>
                  <th className="px-6 py-4">
                    <button type="button" onClick={() => handleSort('status')} className="flex items-center gap-2 mx-auto group/btn">
                      {t('attendancePage.status')}
                      <SortIcon column="status" />
                    </button>
                  </th>
                  <th className="px-4 py-4 text-center">{t('attendancePage.late')}</th>
                  <th className="px-4 py-4 text-center">{t('attendancePage.overtime')}</th>
                  <th className="px-4 py-4">
                    <button type="button" onClick={() => handleSort('dept')} className="flex items-center gap-2 group/btn">
                      {t('attendancePage.department')}
                      <SortIcon column="dept" />
                    </button>
                  </th>
                  <th className="px-4 py-4">{t('attendancePage.section')}</th>
                  <th className="px-4 py-4">{t('attendancePage.position')}</th>
                  <th className="px-4 py-4 text-center">{t('attendancePage.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading ? (
                  <tr>
                    <td colSpan="13" className="text-center py-24">
                      <div className="flex flex-col items-center gap-4">
                        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                        <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-widest animate-pulse">{t('attendancePage.msgLoading')}</p>
                      </div>
                    </td>
                  </tr>
                ) : (!filteredData || filteredData.length === 0) ? (
                  <tr>
                    <td colSpan="13" className="text-center py-24">
                      <div className="flex flex-col items-center gap-4 opacity-70">
                        <div className="w-16 h-16 rounded-2xl bg-secondary flex items-center justify-center border border-border">
                          <Calendar className="w-8 h-8 text-foreground/50" />
                        </div>
                        <p className="text-[10px] font-bold text-foreground/70 uppercase tracking-widest">{t('attendancePage.msgEmpty')}</p>
                        <p className="text-[9px] text-foreground/50 uppercase font-medium">{t('attendancePage.msgNoData')}</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredData.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => {
                        if (isEditorial) openInspector(row);
                      }}
                      className={`group transition-all duration-200 ${
                        isEditorial ? 'cursor-pointer hover:bg-secondary/60' : 'hover:bg-blue-50/50'
                      } ${
                        isEditorial && inspectedEmployee && inspectedEmployee.employeeCode && inspectedEmployee.employeeCode === row.employeeCode
                          ? 'editorial-row-selected'
                          : ''
                      }`}
                    >
                      <td className="px-4 py-4 text-center w-10" onClick={(e) => e.stopPropagation()}>
                        <input 
                          type="checkbox" 
                          checked={selectedRowIds.has(row.id)}
                          onChange={(e) => toggleSelectRow(e, row.id)}
                          className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-border cursor-pointer transition-all"
                        />
                      </td>
                      <td 
                        className="px-6 py-4 cursor-pointer group/name"
                        onClick={(e) => {
                          e.stopPropagation();
                          // Filter pakai NIK (unik & persis) agar tidak salah-cocok nama yang jadi sub-string nama lain
                          setAppliedFilters(prev => ({ ...prev, search: row.employeeCode || row.name, page: 1 }));
                          if (isEditorial) openInspector(row);
                        }}
                      >
                        <div className="flex items-center gap-3">
                          {isEditorial && (
                            <div className="w-8 h-8 rounded-full bg-primary-soft text-primary-soft-text border border-primary-soft-border font-bold text-[11px] flex items-center justify-center shrink-0">
                              {(row.name || 'K').split(' ').filter(Boolean).map(s => s[0]).join('').slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="flex flex-col min-w-0">
                            <span className={`${isEditorial ? 'text-[13px] font-semibold capitalize' : 'text-xs font-bold uppercase'} text-foreground tracking-tight group-hover/name:text-primary transition-colors truncate`}>
                              {isEditorial ? (row.name || '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : row.name}
                            </span>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="text-[10px] text-foreground/55 font-mono">{row.employeeCode || 'SYS_ID_ERR'}</span>
                              {row.employeeCode && (
                                <button
                                  type="button"
                                  onClick={(e) => handleCopyNik(e, row.employeeCode)}
                                  className="p-0.5 rounded hover:bg-secondary text-foreground/40 hover:text-primary transition-colors cursor-pointer"
                                  title={t('attendancePage.copyNik', 'Salin NIK')}
                                >
                                  {copiedNik === row.employeeCode ? (
                                    <Check className="w-3 h-3 text-emerald-600 stroke-[3]" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                              {isEditorial && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openInspector(row);
                                  }}
                                  className="p-0.5 rounded hover:bg-primary-soft text-foreground/40 hover:text-primary transition-colors cursor-pointer"
                                  title={t('inspector.open', 'Buka Inspektor Karyawan')}
                                >
                                  <PanelRightOpen className="w-3 h-3" />
                                </button>
                              )}
                              <span className="text-[8px] text-foreground/35">·</span>
                              <span 
                                className={isEditorial
                                  ? 'text-[10px] font-medium text-foreground/55 truncate max-w-[170px] cursor-help'
                                  : 'inline-flex items-center gap-1 text-[8px] font-black bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-300 px-1.5 py-0.5 rounded border border-blue-100 dark:border-blue-900 uppercase tracking-widest shadow-2xs cursor-help hover:bg-blue-100 transition-all'
                                }
                                title={`${t('attendancePage.workHoursLabel', 'Jam Kerja')}: ${row.shiftTime || '08:00 - 17:00'}${isMidnightCrossing(row.shiftTime) ? ` (${t('attendancePage.overnightShift', 'Lintas Tengah Malam')})` : ''}`}
                              >
                                <span>{row.shiftName || 'Default Shift'}</span>
                                {row.shiftTime && <span className="opacity-75"> ({row.shiftTime}{isMidnightCrossing(row.shiftTime) ? ' ↦ +1' : ''})</span>}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-2">
                          <Calendar className="w-3.5 h-3.5 text-foreground/50" />
                          <span className="text-[10px] font-bold text-foreground/80 uppercase tracking-widest">{row.date}</span>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-center">
                        {(row.source === 'face_cctv' || row.mode === 'Face CCTV') ? (
                          <span className="inline-flex items-center gap-1.5 bg-indigo-50 text-indigo-700 px-2 py-1 rounded-lg text-[10px] font-bold border border-indigo-100 shadow-sm" title={t('attendancePage.methodTooltipCctv', 'Deteksi Wajah via CCTV')}>
                            <Camera className="w-3.5 h-3.5 text-indigo-500" />
                            {translateMethod('Face CCTV', i18n.language)}
                          </span>
                        ) : (row.source === 'face_web' || row.mode === 'Face ID' || row.mode === 'Face HP') ? (
                          <span className="inline-flex items-center gap-1.5 bg-teal-50 text-teal-700 px-2 py-1 rounded-lg text-[10px] font-bold border border-teal-100 shadow-sm" title={t('attendancePage.methodTooltipMobile', 'Deteksi Wajah via HP')}>
                            <Smartphone className="w-3.5 h-3.5 text-teal-500" />
                            {translateMethod('Face HP', i18n.language)}
                          </span>
                        ) : (row.mode === 'Fingered' || row.mode === 'Fingerprint' || row.mode === 'Pinned' || row.mode === 'Pin' || row.mode === 'Carded' || row.mode === 'Face Machine' || row.source === 'fingerprint') ? (
                          <span className={isEditorial
                            ? 'inline-flex items-center gap-1.5 bg-secondary text-foreground/80 px-2.5 py-1 rounded-md text-[11px] font-medium border border-border'
                            : 'inline-flex items-center gap-1.5 bg-sky-50 text-sky-700 px-2 py-1 rounded-lg text-[10px] font-bold border border-sky-100 shadow-sm'
                          } title={t('attendancePage.methodTooltipFinger', 'Menggunakan Sidik Jari (Fingerprint)')}>
                            <Fingerprint className={`w-3.5 h-3.5 ${isEditorial ? 'text-primary' : 'text-sky-500'}`} />
                            {translateMethod('Fingered', i18n.language)}
                          </span>
                        ) : (((!row.checkIn || row.checkIn === '--:--' || row.checkIn === '-- : --') && (!row.checkOut || row.checkOut === '--:--' || row.checkOut === '-- : --')) || row.isVirtual || row.mode === '-') ? (
                          <span className="text-foreground/50">—</span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 bg-secondary text-foreground/80 px-2 py-1 rounded-lg text-[10px] font-bold border border-border shadow-sm" title={t('attendancePage.methodTooltipManual', 'Manual / Koreksi HRD')}>
                            <Edit2 className="w-3.5 h-3.5 text-foreground/50" />
                            {translateMethod('Manual', i18n.language)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-2">
                          <Clock className="w-3.5 h-3.5 text-blue-500" />
                          <span className="text-xs font-bold text-foreground tracking-widest">{row.checkIn || '--:--'}</span>
                          {row.checkinPhotoUrl && (
                            <button
                              type="button"
                              onClick={() => setPhotoModal({
                                isOpen: true,
                                photoUrl: row.checkinPhotoUrl,
                                employeeName: row.name,
                                date: row.date,
                                type: 'Check-In',
                                similarity: row.checkinSimilarity,
                                cameraId: row.checkinCameraId,
                                lat: row.checkInLat,
                                lng: row.checkInLng,
                                accuracy: row.checkInAccuracy,
                                gpsFlag: row.gpsFlag,
                                source: row.source
                              })}
                              className="p-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 hover:text-indigo-700 text-indigo-500 border border-indigo-100 transition-all hover:scale-110 active:scale-95 ml-1"
                              title={t('attendancePage.viewCheckInCctv', 'Lihat Foto CCTV Masuk')}
                            >
                              <Camera className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-2">
                          <Clock className="w-3.5 h-3.5 text-rose-500" />
                          <span className="text-xs font-bold text-foreground tracking-widest">{row.checkOut || '--:--'}</span>
                          {row.checkoutPhotoUrl && (
                            <button
                              type="button"
                              onClick={() => setPhotoModal({
                                isOpen: true,
                                photoUrl: row.checkoutPhotoUrl,
                                employeeName: row.name,
                                date: row.date,
                                type: 'Check-Out',
                                similarity: row.checkoutSimilarity,
                                cameraId: row.checkoutCameraId,
                                lat: row.checkOutLat,
                                lng: row.checkOutLng,
                                accuracy: row.checkOutAccuracy,
                                gpsFlag: row.gpsFlag,
                                source: row.source
                              })}
                              className="p-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 hover:text-indigo-700 text-indigo-500 border border-indigo-100 transition-all hover:scale-110 active:scale-95 ml-1"
                              title={t('attendancePage.viewCheckOutCctv', 'Lihat Foto CCTV Pulang')}
                            >
                              <Camera className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-center">
                        <div className="flex flex-col items-center gap-1">
                          <StatusBadge row={row} />
                          {row.source === 'face_cctv' && (row.checkinSimilarity || row.checkoutSimilarity) && (
                            <div className="flex flex-col items-center gap-0.5 mt-0.5 text-[8px] font-black text-indigo-600 bg-indigo-50/50 border border-indigo-100/50 px-1.5 py-0.5 rounded uppercase tracking-wider">
                              {row.checkinSimilarity && (
                                <span>In: {Math.round(row.checkinSimilarity * 100)}%</span>
                              )}
                              {row.checkoutSimilarity && (
                                <span>Out: {Math.round(row.checkoutSimilarity * 100)}%</span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4 text-center">
                        {(row.status === 'Terlambat' || row.status === 'LATE') ? (
                          <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-100">+{row.lateMinutes}m</span>
                        ) : (row.status === 'Mangkir' || row.status === 'MANGKIR') ? (
                          <span className="text-[10px] font-bold text-foreground/70 bg-secondary px-2 py-0.5 rounded-full border border-border">
                            +{ (row.lateMinutes || 0) + ((row.lateMinutes || 0) === 0 ? (
                              !row.checkIn 
                                ? (companySettings?.penaltyRule1Enabled !== 'false' ? parseInt(companySettings?.penaltyRule1Minutes || '30', 10) : 0)
                                : (companySettings?.penaltyRule3Enabled !== 'false' ? parseInt(companySettings?.penaltyRule3Minutes || '30', 10) : 0)
                            ) : 0) }m
                          </span>
                        ) : (
                          <span className="text-foreground/50">—</span>
                        )}
                      </td>
                      <td className="px-4 py-4 text-center">
                        {row.overtimeHours > 0 ? (
                          <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100">{row.overtimeHours}h</span>
                        ) : (
                          <span className="text-foreground/50">—</span>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <button
                          type="button"
                          onClick={() => {
                            if (row.dept) {
                              setAppliedFilters(prev => ({ ...prev, dept: row.dept, section: '', page: 1 }));
                            }
                          }}
                          className="px-2.5 py-1 rounded-md bg-secondary text-foreground/80 text-[10px] font-bold border border-border uppercase tracking-widest hover:bg-blue-600 hover:text-white hover:border-blue-600 cursor-pointer transition-all hover:scale-105 active:scale-95 shadow-sm"
                        >
                          {row.dept || 'N/A'}
                        </button>
                      </td>
                      <td className="px-4 py-4">
                        {row.section ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAppliedFilters(prev => ({ ...prev, dept: row.dept || '', section: row.section, page: 1 }));
                            }}
                            className="text-[10px] font-bold text-foreground/80 hover:text-blue-600 hover:underline uppercase tracking-wider cursor-pointer transition-all hover:scale-105 active:scale-95"
                          >
                            {row.section}
                          </button>
                        ) : (
                          <span className="text-[10px] font-bold text-foreground/80 uppercase tracking-wider">—</span>
                        )}
                      </td>
                      <td className="px-4 py-4 text-[10px] font-bold text-foreground/80 uppercase tracking-wider">{row.position || '—'}</td>
                      <td className="px-4 py-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          {(row.status === 'Terlambat' || row.status === 'LATE') && (
                            <button
                              type="button"
                              onClick={() => handleQuickWaiver(row)}
                              className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-600 border border-emerald-200 hover:border-emerald-300 transition-all active:scale-95"
                              title={t('attendancePage.giveLatenessWaiver', 'Beri Dispensasi Keterlambatan')}
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button 
                            type="button"
                            onClick={() => setCorrectionModal({
                              isOpen: true,
                              recordId: row.id,
                              employeeName: row.name,
                              employeeCode: row.employeeCode,
                              rawDate: row.rawDate || row.date,
                              currentStatus: row.status,
                              newStatus: ['SAKIT', 'IZIN', 'CUTI', 'HOLIDAY'].includes((row.status || '').toUpperCase()) ? row.status.toUpperCase() : 'PRESENT',
                              notes: '',
                              overtimeHours: row.overtimeHours || 0,
                              checkInTime: parseTimeForInput(row.checkIn),
                              checkOutTime: parseTimeForInput(row.checkOut),
                              lateMinutes: row.lateMinutes || 0,
                              attachment: ''
                            })}
                            className="p-1.5 rounded-lg bg-secondary hover:bg-blue-50 text-foreground/50 hover:text-blue-600 border border-border hover:border-blue-200 transition-all active:scale-95"
                            title={t('attendancePage.correctStatusTooltip', 'Koreksi Status')}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          <button 
                            type="button"
                            onClick={() => navigate('/admin/manual-correction', { 
                              state: { 
                                date: row.date, 
                                search: row.employeeCode 
                              } 
                            })}
                            className="p-1.5 rounded-lg bg-secondary hover:bg-rose-50 text-foreground/50 hover:text-rose-600 border border-border hover:border-rose-200 transition-all active:scale-95 cursor-pointer"
                            title={t('attendancePage.btnBulkCorrection', 'Koreksi Massal HRD')}
                          >
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Table Pagination Controller */}
          {!isLoading && filteredData.length > 0 && (
            <div className="px-6 py-4 border-t border-border bg-secondary/50 flex items-center justify-between">
              <div className="flex items-center gap-4">
                <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-widest">
                  {t('attendancePage.page')} <span className="text-foreground mx-1">{appliedFilters.page}</span> / <span className="text-foreground/80 ml-1">{dataTotalPages || 1}</span>
                </p>
                <div className="w-1 h-1 rounded-full bg-slate-300" />
                <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-widest">
                  {t('attendancePage.kpiTotal')}: <span className="text-blue-600 font-bold">{dataTotal || 0}</span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={appliedFilters.page <= 1}
                  onClick={() => setAppliedFilters(prev => ({ ...prev, page: prev.page - 1 }))}
                  className="w-8 h-8 flex items-center justify-center rounded-lg bg-card border border-border hover:bg-secondary transition-all disabled:opacity-50 active:scale-95 text-foreground/80"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={appliedFilters.page >= (dataTotalPages || 1)}
                  onClick={() => setAppliedFilters(prev => ({ ...prev, page: prev.page + 1 }))}
                  className="w-8 h-8 flex items-center justify-center rounded-lg bg-card border border-border hover:bg-secondary transition-all disabled:opacity-50 active:scale-95 text-foreground/80"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div ref={rekapScrollRef} className="relative w-full overflow-x-auto overflow-y-visible pb-24 custom-scrollbar animate-in fade-in duration-300">
          <table className="w-full min-w-[1300px] text-left whitespace-nowrap">
            <thead className="sticky top-0 z-30 bg-secondary border-b border-border shadow-sm">
              <tr className="text-foreground/70 text-[10px] font-bold uppercase tracking-wider">
                <th className="px-6 py-4 text-center">{t('attendancePage.no', 'No')}</th>
                <th className="px-6 py-4">{t('attendancePage.employeeName')}</th>
                <th className="px-6 py-4">{t('attendancePage.department')}</th>
                <th className="px-4 py-4">{t('attendancePage.section')}</th>
                <th className="px-4 py-4 text-center">{t('attendancePage.kpiTotal')}</th>
                <th className="px-4 py-4 text-center">{t('attendancePage.kpiPresent')}</th>
                <th className="px-4 py-4 text-center">{t('attendancePage.kpiLate')}</th>
                <th className="px-4 py-4 text-center">{t('attendancePage.kpiEarlyDeparture')}</th>
                <th className="px-4 py-4 text-center">{t('attendancePage.kpiMangkir')}</th>
                <th className="px-4 py-4 text-center">{t('attendancePage.kpiAbsent')}</th>
                <th className="px-4 py-4 text-center">{t('attendancePage.kpiOther')}</th>
                <th className="px-6 py-4 text-center">{t('attendancePage.attendanceRate')}</th>
                <th className="px-6 py-4 text-center">{t('attendancePage.kpiTotalLate')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isRekapLoading ? (
                <tr>
                  <td colSpan="13" className="text-center py-24">
                    <div className="flex flex-col items-center gap-4">
                      <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                      <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-widest animate-pulse">{t('attendancePage.msgLoading')}</p>
                    </div>
                  </td>
                </tr>
              ) : (!rekapData || rekapData.length === 0) ? (
                <tr>
                  <td colSpan="13" className="text-center py-24">
                    <div className="flex flex-col items-center gap-4 opacity-70">
                      <Calendar className="w-16 h-16 text-foreground/40" />
                      <p className="text-[10px] font-bold text-foreground/70 uppercase tracking-widest">{t('attendancePage.msgNoData')}</p>
                    </div>
                  </td>
                </tr>
              ) : (
                rekapData.map((row, index) => {
                  const totalExcludeOff = row.total - row.other;
                  const rate = row.rate !== undefined ? row.rate : (totalExcludeOff > 0 ? Math.round((row.present / totalExcludeOff) * 100) : 100);
                  
                  return (
                    <tr key={index} className="group transition-all duration-300 hover:bg-blue-50/50 bg-card">
                      <td className="px-6 py-4 text-xs font-semibold text-foreground/70 text-center border-b border-border">{index + 1}</td>
                      <td className="px-6 py-4 border-b border-border">
                        <div className="flex flex-col">
                          <span className="text-xs font-bold text-foreground uppercase">{row.name}</span>
                          <span className="text-[9px] text-foreground/70 font-semibold uppercase mt-0.5">{row.employeeCode}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4 border-b border-border">
                        <button
                          type="button"
                          onClick={() => {
                            if (row.dept) {
                              setAppliedFilters(prev => ({ ...prev, dept: row.dept, section: '', page: 1 }));
                            }
                          }}
                          className="px-2.5 py-1 rounded-md bg-secondary text-foreground text-[10px] font-bold border border-border uppercase tracking-widest hover:bg-blue-600 hover:text-white hover:border-blue-600 cursor-pointer transition-all hover:scale-105 active:scale-95 shadow-sm"
                        >
                          {row.dept}
                        </button>
                      </td>
                      <td className="px-4 py-4 border-b border-border">
                        {row.section ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAppliedFilters(prev => ({ ...prev, dept: row.dept || '', section: row.section, page: 1 }));
                            }}
                            className="text-[10px] font-bold text-foreground hover:text-blue-600 hover:underline uppercase tracking-wider cursor-pointer transition-all hover:scale-105 active:scale-95"
                          >
                            {row.section}
                          </button>
                        ) : (
                          <span className="text-[10px] font-bold text-foreground uppercase tracking-wider">—</span>
                        )}
                      </td>
                      <td className="px-4 py-4 text-center text-xs font-bold text-foreground border-b border-border">{row.total}</td>
                      <td className="px-4 py-4 text-center text-xs font-bold text-emerald-600 border-b border-border">{row.present}</td>
                      
                      {/* Terlambat Column with Tooltip */}
                      <td className="relative group/tooltip px-4 py-4 text-center text-xs font-bold text-amber-600 cursor-help border-b border-border">
                        <span className={row.late > 0 ? "underline decoration-dotted decoration-amber-450" : ""}>{row.late}</span>
                        {row.late > 0 && (
                          <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 hidden group-hover/tooltip:block bg-slate-900/95 backdrop-blur text-white text-[10px] p-3 rounded-xl shadow-xl border border-slate-700 z-50 min-w-[220px] pointer-events-auto transition-all duration-200">
                            <p className="font-extrabold border-b border-slate-700 pb-1 mb-1.5 text-[9px] uppercase tracking-wider text-amber-400">{t('attendancePage.kpiLate')} (Detail)</p>
                            <div className="space-y-1 text-left max-h-[150px] overflow-y-auto custom-scrollbar">
                              {row.lateDetails.map((d, i) => (
                                <div key={i} className="flex items-center justify-between gap-3 py-0.5 border-b border-slate-800 last:border-0">
                                  <span className="font-bold text-slate-200">{d.date}</span>
                                  <span className="text-foreground/50 text-[9px]">IN {d.checkIn || '--:--'}</span>
                                  <span className="text-amber-400 font-extrabold text-[9px]">+{d.lateMinutes}m</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </td>
                      
                      {/* Pulang Cepat Column with Tooltip */}
                      <td className="relative group/tooltip px-4 py-4 text-center text-xs font-bold text-blue-600 cursor-help border-b border-border">
                        <span className={row.pulangCepat > 0 ? "underline decoration-dotted decoration-blue-400" : ""}>{row.pulangCepat || 0}</span>
                        {row.pulangCepat > 0 && (
                          <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 hidden group-hover/tooltip:block bg-slate-900/95 backdrop-blur text-white text-[10px] p-3 rounded-xl shadow-xl border border-slate-700 z-50 min-w-[220px] pointer-events-auto transition-all duration-200">
                            <p className="font-extrabold border-b border-slate-700 pb-1 mb-1.5 text-[9px] uppercase tracking-wider text-blue-400">{t('attendancePage.kpiEarlyDeparture')} (Detail)</p>
                            <div className="space-y-1 text-left max-h-[150px] overflow-y-auto custom-scrollbar">
                              {row.pulangCepatDetails.map((d, i) => (
                                <div key={i} className="flex justify-between gap-4 py-0.5 border-b border-slate-800 last:border-0">
                                  <span className="font-bold text-slate-200">{d.date}</span>
                                  <span className="text-foreground/50">({d.checkOut || '--:--'} / Jdwl: {d.shiftEnd || '17:00'})</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </td>
                      
                      {/* Mangkir Column with Tooltip */}
                      <td className="relative group/tooltip px-4 py-4 text-center text-xs font-bold text-orange-600 cursor-help border-b border-border">
                        <span className={row.mangkir > 0 ? "underline decoration-dotted decoration-orange-400" : ""}>{row.mangkir}</span>
                        {row.mangkir > 0 && (
                          <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 hidden group-hover/tooltip:block bg-slate-900/95 backdrop-blur text-white text-[10px] p-3 rounded-xl shadow-xl border border-slate-700 z-50 min-w-[220px] pointer-events-auto transition-all duration-200">
                            <p className="font-extrabold border-b border-slate-700 pb-1 mb-1.5 text-[9px] uppercase tracking-wider text-orange-400">{t('attendancePage.kpiMangkir')} (Detail)</p>
                            <div className="space-y-1 text-left max-h-[150px] overflow-y-auto custom-scrollbar">
                              {row.mangkirDetails.map((d, i) => (
                                <div key={i} className="flex justify-between gap-4 py-0.5 border-b border-slate-800 last:border-0">
                                  <span className="font-bold text-slate-200">{d.date}</span>
                                  <span className="text-foreground/50">({d.checkIn || '--:--'} - {d.checkOut || '--:--'})</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Alpa Column with Tooltip */}
                      <td className="relative group/tooltip px-4 py-4 text-center text-xs font-bold text-rose-600 cursor-help border-b border-border">
                        <span className={row.absent > 0 ? "underline decoration-dotted decoration-rose-400" : ""}>{row.absent}</span>
                        {row.absent > 0 && (
                          <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 hidden group-hover/tooltip:block bg-slate-900/95 backdrop-blur text-white text-[10px] p-3 rounded-xl shadow-xl border border-slate-700 z-50 min-w-[220px] pointer-events-auto transition-all duration-200">
                            <p className="font-extrabold border-b border-slate-700 pb-1 mb-1.5 text-[9px] uppercase tracking-wider text-rose-400">{t('attendancePage.kpiAbsent')} (Detail)</p>
                            <div className="space-y-1 text-left max-h-[150px] overflow-y-auto custom-scrollbar">
                              {row.absentDetails.map((d, i) => (
                                <div key={i} className="flex justify-between gap-4 py-0.5 border-b border-slate-800 last:border-0">
                                  <span className="font-bold text-slate-200">{d.date}</span>
                                  <span className="text-rose-400">{translateStatus('ABSENT', i18n.language)}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Cuti/Sakit/Izin Column with Tooltip */}
                      <td className="relative group/tooltip px-4 py-4 text-center text-xs font-bold text-foreground/70 cursor-help border-b border-border">
                        <span className={row.other > 0 ? "underline decoration-dotted decoration-slate-400" : ""}>{row.other}</span>
                        {row.other > 0 && (
                          <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 hidden group-hover/tooltip:block bg-slate-900/95 backdrop-blur text-white text-[10px] p-3 rounded-xl shadow-xl border border-slate-700 z-50 min-w-[220px] pointer-events-auto transition-all duration-200">
                            <p className="font-extrabold border-b border-slate-700 pb-1 mb-1.5 text-[9px] uppercase tracking-wider text-blue-400">{t('attendancePage.kpiOther')} (Detail)</p>
                            <div className="space-y-1 text-left max-h-[150px] overflow-y-auto custom-scrollbar">
                              {row.otherDetails.map((d, i) => (
                                <div key={i} className="flex justify-between gap-4 py-0.5 border-b border-slate-800 last:border-0">
                                  <span className="font-bold text-slate-200">{d.date}</span>
                                  <span className="text-blue-400 font-extrabold uppercase text-[8px] tracking-wider bg-blue-950 px-1.5 py-0.5 rounded border border-blue-900">{translateStatus(d.status, i18n.language)}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4 text-center border-b border-border">
                        <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                          rate >= 95 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                          rate >= 90 ? 'bg-blue-50 text-blue-700 border-blue-200' :
                          rate >= 80 ? 'bg-amber-50 text-amber-700 border-amber-200' :
                          'bg-rose-50 text-rose-700 border-rose-200'
                        }`}>
                          {rate}%
                        </span>
                      </td>
                      <td className="px-6 py-4 text-center text-xs font-bold text-rose-600 border-b border-border">
                        {row.totalLateMinutes > 0 ? formatDuration(row.totalLateMinutes, i18n.language) : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default AttendanceTable;
