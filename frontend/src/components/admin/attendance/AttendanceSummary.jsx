import { useTranslation } from 'react-i18next';
import { 
  Clock, TrendingUp, ShieldCheck, CheckCircle2, AlertTriangle, ShieldAlert, 
  Filter, Calendar, AlertCircle, XCircle 
} from 'lucide-react';
import { useTheme } from '../../../contexts/ThemeContext';

// Static color map agar Tailwind tidak mem-purge kelas warna dinamis saat build
const KPI_COLOR_STYLES = {
  blue:    { wrap: 'bg-blue-50 border-blue-100',       icon: 'text-blue-600' },
  emerald: { wrap: 'bg-emerald-50 border-emerald-100', icon: 'text-emerald-600' },
  amber:   { wrap: 'bg-amber-50 border-amber-100',     icon: 'text-amber-600' },
  purple:  { wrap: 'bg-purple-50 border-purple-100',   icon: 'text-purple-600' },
  rose:    { wrap: 'bg-rose-50 border-rose-100',       icon: 'text-rose-600' },
  red:     { wrap: 'bg-red-50 border-red-100',         icon: 'text-red-600' },
  slate:   { wrap: 'bg-slate-100 border-slate-200',    icon: 'text-slate-600' },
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

const AttendanceSummary = ({ 
  displaySummary, 
  isLoading, 
  appliedFilters, 
  handleCardClick, 
  setAnomalyFilter, 
  anomalyCount,
  employeeName,
  dataList = []
}) => {
  const { t, i18n } = useTranslation();
  const { isEditorial } = useTheme();

  if (isLoading || !displaySummary) return null;

  const isAnomaly = (row) => {
    const hasIn = row.checkIn && row.checkIn !== '-- : --' && row.checkIn !== '--:--' && row.checkIn !== '-';
    const hasOut = row.checkOut && row.checkOut !== '-- : --' && row.checkOut !== '--:--' && row.checkOut !== '-';
    
    if ((row.status === 'MANGKIR' || row.status === 'ABSENT' || row.status === 'Alpa') && hasOut) {
      return true;
    }
    if (hasIn && !hasOut && !['SAKIT', 'IZIN', 'CUTI', 'HOLIDAY', 'Libur', 'Holiday'].includes(row.status)) {
      return true;
    }
    if (!hasIn && hasOut && !['SAKIT', 'IZIN', 'CUTI', 'HOLIDAY', 'Libur', 'Holiday'].includes(row.status)) {
      return true;
    }
    return false;
  };

  const calculatedAnomalyCount = anomalyCount ?? dataList.filter(isAnomaly).length;

  // Standar Tunggal Tingkat Kehadiran (%) — Opsi A:
  // (Hadir + Terlambat + Dinas) / (Hari Kerja Efektif: Hadir + Terlambat + Dinas + Tdk Lengkap + Alpa + Sakit + Izin + Cuti)
  const totalHadir = (displaySummary.hadir || 0) + (displaySummary.telat || 0) + (displaySummary.dinas || 0);
  const effectiveDays = displaySummary.effectiveDays !== undefined
    ? displaySummary.effectiveDays
    : totalHadir + (displaySummary.mangkir || 0) + (displaySummary.absen || 0) + (displaySummary.sakit || 0) + (displaySummary.izin || 0) + (displaySummary.cuti || 0);
  const attendanceRatePct = effectiveDays > 0
    ? (displaySummary.attendanceRate !== undefined ? displaySummary.attendanceRate : Math.round((totalHadir / effectiveDays) * 100))
    : null;
  const lateRatePct = effectiveDays > 0 ? Math.round(((displaySummary.telat || 0) / effectiveDays) * 100) : 0;

  const otherLeaveTotal = (displaySummary.holiday || 0) + (displaySummary.cuti || 0) + (displaySummary.sakit || 0) + (displaySummary.izin || 0) + (displaySummary.dinas || 0);

  if (isEditorial) {
    const editorialStats = [
      {
        key: 'Total Data',
        label: t('attendancePage.attendanceRate', 'Tingkat Kehadiran'),
        value: attendanceRatePct === null ? '—' : `${attendanceRatePct}%`,
        sub: `${totalHadir}/${effectiveDays} ${t('attendancePage.semua', 'efektif')}`,
        active: !appliedFilters.status,
        accent: 'text-primary',
      },
      {
        key: 'Hadir',
        label: t('attendancePage.kpiPresent', 'Hadir Tepat'),
        value: displaySummary.hadir ?? 0,
        sub: t('attendancePage.presentOnTime', 'Tepat waktu'),
        active: appliedFilters.status === 'PRESENT',
        accent: 'text-foreground',
      },
      {
        key: 'Terlambat',
        label: t('attendancePage.kpiLate', 'Terlambat'),
        value: displaySummary.telat ?? 0,
        sub: `${lateRatePct}%`,
        active: appliedFilters.status === 'LATE',
        accent: (displaySummary.telat || 0) > 0 ? 'text-amber-600' : 'text-foreground',
      },
      {
        key: 'Mangkir',
        label: t('attendancePage.kpiIncomplete', 'Tdk Lengkap'),
        value: displaySummary.mangkir ?? 0,
        sub: calculatedAnomalyCount > 0 ? `${calculatedAnomalyCount} ${t('attendancePage.anomalies', 'anomali')}` : t('attendancePage.cleanValid', 'Valid'),
        active: appliedFilters.status === 'MANGKIR',
        accent: (displaySummary.mangkir || 0) > 0 ? 'text-orange-600' : 'text-foreground',
      },
      {
        key: 'Lainnya',
        label: t('attendancePage.kpiOther', 'Cuti / Izin / Sakit'),
        value: otherLeaveTotal,
        sub: t('attendancePage.kpiOtherDesc', 'Libur / Cuti / Sakit / Izin'),
        active: appliedFilters.status === 'SAKIT,IZIN,CUTI,HOLIDAY' || appliedFilters.status === 'HOLIDAY',
        accent: 'text-foreground',
      },
      {
        key: 'Alpa',
        label: t('attendancePage.kpiAbsent', 'Alpa'),
        value: displaySummary.absen ?? 0,
        sub: t('attendancePage.kpiAbsent', 'Tanpa keterangan'),
        active: appliedFilters.status === 'ABSENT',
        accent: (displaySummary.absen || 0) > 0 ? 'text-rose-600' : 'text-foreground',
      },
    ];

    return (
      <div className="space-y-4">
        {/* Finalis A — Clean Hairline KPI Strip */}
        <div className="bg-card border border-border rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-border">
          {editorialStats.map((st) => (
            <button
              key={st.key}
              type="button"
              onClick={() => handleCardClick(st.key)}
              className={`px-4 py-3.5 text-left transition-colors cursor-pointer ${
                st.active ? 'bg-primary-soft/60' : 'hover:bg-secondary/50'
              }`}
            >
              <div className="text-[11px] font-medium text-foreground/60 truncate">{st.label}</div>
              <div className={`text-2xl font-bold tracking-tight mt-1 leading-none ${st.accent}`}>{st.value}</div>
              <div className="text-[10px] text-foreground/45 mt-1.5 truncate">{st.sub}</div>
            </button>
          ))}
        </div>

        {/* Individual Employee Editorial Summary Bar */}
        {appliedFilters.search && displaySummary.uniqueEmployeeCount === 1 && (
          <div className="bg-card border border-primary/30 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-primary text-primary-foreground font-bold text-xs flex items-center justify-center shrink-0">
                {(employeeName || (dataList[0] && dataList[0].name) || 'K').charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-foreground truncate">
                  {employeeName || (dataList[0] && dataList[0].name)}
                </div>
                <div className="text-[11px] text-foreground/55 font-mono">
                  {dataList[0]?.employeeCode ? `NIK ${dataList[0].employeeCode}` : ''}{dataList[0]?.dept ? ` · ${dataList[0].dept}` : ''}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="text-foreground/65">{t('attendancePage.kpiTotalLate', 'Total Terlambat')}: <strong className="text-foreground">{formatDuration(displaySummary.totalLate || 0, i18n.language)}</strong></span>
              {calculatedAnomalyCount > 0 && (
                <button
                  type="button"
                  onClick={() => setAnomalyFilter('ANOMALY')}
                  className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-[11px] font-semibold hover:bg-amber-100 cursor-pointer"
                >
                  {calculatedAnomalyCount} {t('attendancePage.anomalies', 'Anomali')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Visual Analytics Widget Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Widget 1: Attendance Rate Gauge */}
        <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex items-center justify-between gap-6 hover:shadow-md transition-all">
          <div className="space-y-2">
            <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-widest block">
              {t('attendancePage.attendanceRate')}
            </span>
            <p className="text-3xl font-black text-foreground tracking-tight mt-1">
              {attendanceRatePct === null ? '—' : `${attendanceRatePct}%`}
            </p>
            <span className="text-[9px] font-bold text-emerald-600 uppercase flex items-center gap-1.5 mt-1">
              <ShieldCheck className="w-3.5 h-3.5" /> {attendanceRatePct === null ? t('attendancePage.semua') : t('attendancePage.presentOnTime')}
            </span>
          </div>
          
          <div className="relative w-20 h-20 flex items-center justify-center shrink-0">
            <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
              <path
                className="text-slate-100"
                strokeWidth="3.5"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
              <path
                className="text-emerald-500 transition-all duration-1000 ease-out"
                strokeDasharray={`${attendanceRatePct ?? 0}, 100`}
                strokeWidth="3.5"
                strokeLinecap="round"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
            </svg>
            <TrendingUp className="w-5 h-5 text-emerald-500 absolute" />
          </div>
        </div>

        {/* Widget 2: Lateness Rate Gauge */}
        <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex items-center justify-between gap-6 hover:shadow-md transition-all">
          <div className="space-y-2">
            <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-widest block">
              {t('attendancePage.lateRatio')}
            </span>
            <p className="text-3xl font-black text-foreground tracking-tight mt-1">
              {lateRatePct}%
            </p>
            <span className="text-[9px] font-bold text-amber-600 uppercase flex items-center gap-1.5 mt-1">
              <Clock className="w-3.5 h-3.5 animate-pulse" /> {t('attendancePage.lateArrival')}
            </span>
          </div>
          
          <div className="relative w-20 h-20 flex items-center justify-center shrink-0">
            <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
              <path
                className="text-slate-100"
                strokeWidth="3.5"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
              <path
                className="text-amber-500 transition-all duration-1000 ease-out"
                strokeDasharray={`${lateRatePct}, 100`}
                strokeWidth="3.5"
                strokeLinecap="round"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
            </svg>
            <Clock className="w-5 h-5 text-amber-500 absolute" />
          </div>
        </div>

        {/* Widget 3: Anomalies Alert Card */}
        <div className={`p-6 rounded-2xl border flex items-center justify-between gap-6 hover:shadow-md transition-all ${
          calculatedAnomalyCount > 0 
            ? 'bg-amber-50/50 border-amber-200 animate-pulse' 
            : 'bg-card border-border'
        }`}>
          <div className="space-y-2">
            <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-widest block">
              {t('attendancePage.anomalies')}
            </span>
            <p className="text-3xl font-black text-foreground tracking-tight mt-1">
              {calculatedAnomalyCount} {t('attendancePage.records', { count: calculatedAnomalyCount })}
            </p>
            {calculatedAnomalyCount > 0 ? (
              <button 
                onClick={() => setAnomalyFilter('ANOMALY')}
                className="text-[9px] font-bold text-amber-600 hover:text-amber-800 underline uppercase flex items-center gap-1.5 transition-colors cursor-pointer mt-1"
              >
                <AlertTriangle className="w-3.5 h-3.5" /> {t('attendancePage.tinjauAnomali')}
              </button>
            ) : (
              <span className="text-[9px] font-bold text-emerald-600 uppercase flex items-center gap-1.5 mt-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> {t('attendancePage.cleanValid')}
              </span>
            )}
          </div>
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center border transition-colors ${
            calculatedAnomalyCount > 0
              ? 'bg-amber-100 border-amber-200 text-amber-600'
              : 'bg-secondary border-border text-foreground/50'
          }`}>
            <ShieldAlert className="w-7 h-7" />
          </div>
        </div>
      </div>

      <div className={`grid grid-cols-2 sm:grid-cols-4 ${displaySummary.uniqueEmployeeCount === 1 ? 'xl:grid-cols-8' : 'xl:grid-cols-7'} gap-3`}>
        {[
          { key: 'Total Data', label: t('attendancePage.kpiTotal'), value: displaySummary.total, color: 'blue', icon: Filter, desc: t('attendancePage.semua') },
          { key: 'Hadir', label: t('attendancePage.kpiPresent'), value: displaySummary.hadir, color: 'emerald', icon: CheckCircle2, desc: t('attendancePage.presentOnTime') },
          { key: 'Terlambat', label: t('attendancePage.kpiLate'), value: displaySummary.telat, color: 'amber', icon: Clock, desc: t('attendancePage.lateArrival') },
          { key: 'Pulang Cepat', label: t('attendancePage.kpiEarlyDeparture'), value: displaySummary.earlyDeparture ?? displaySummary.pulangCepat ?? 0, color: 'purple', icon: Clock, desc: t('attendancePage.kpiEarlyDeparture') },
          { key: 'Mangkir', label: t('attendancePage.kpiIncomplete', 'Tdk Lengkap'), value: displaySummary.mangkir, color: 'rose', icon: AlertCircle, desc: t('attendancePage.kpiIncompleteDesc', 'Tanpa Masuk/Pulang') },
          { key: 'Alpa', label: t('attendancePage.kpiAbsent'), value: displaySummary.absen, color: 'red', icon: XCircle, desc: t('attendancePage.kpiAbsent') },
          displaySummary.uniqueEmployeeCount === 1 && { key: 'Total Terlambat', label: t('attendancePage.kpiTotalLate'), value: formatDuration(displaySummary.totalLate || 0, i18n.language), color: 'rose', icon: Clock, desc: t('attendancePage.kpiTotalLate') },
          { key: 'Lainnya', label: t('attendancePage.kpiOther'), value: (displaySummary.holiday || 0) + (displaySummary.cuti || 0) + (displaySummary.sakit || 0) + (displaySummary.izin || 0) + (displaySummary.dinas || 0), color: 'slate', icon: Calendar, desc: t('attendancePage.kpiOtherDesc', 'Libur / Cuti / Sakit / Izin') },
        ].filter(Boolean).map((item) => {
          const isActive = 
            (item.key === 'Total Data' && !appliedFilters.status) ||
            (item.key === 'Hadir' && appliedFilters.status === 'PRESENT') ||
            ((item.key === 'Terlambat' || item.key === 'Total Terlambat') && appliedFilters.status === 'LATE') ||
            (item.key === 'Pulang Cepat' && appliedFilters.status === 'EARLY_DEPARTURE') ||
            (item.key === 'Mangkir' && appliedFilters.status === 'MANGKIR') ||
            (item.key === 'Alpa' && appliedFilters.status === 'ABSENT') ||
            (item.key === 'Lainnya' && (appliedFilters.status === 'SAKIT,IZIN,CUTI,HOLIDAY' || appliedFilters.status === 'HOLIDAY'));
          const cs = KPI_COLOR_STYLES[item.color] || KPI_COLOR_STYLES.slate;

          return (
            <div 
              key={item.key} 
              onClick={() => handleCardClick(item.key)}
              className={`bg-card p-4 rounded-2xl border shadow-sm flex flex-col gap-3 hover:shadow-md hover:border-blue-300 hover:-translate-y-0.5 cursor-pointer active:scale-95 transition-all duration-200 group ${
                isActive 
                  ? 'ring-2 ring-blue-500/50 border-blue-400 bg-blue-50/10' 
                  : 'border-border'
              }`}
            >
              <div className="flex justify-between items-start">
                <div className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-transform group-hover:scale-110 group-hover:-rotate-3 ${cs.wrap}`}>
                  <item.icon className={`w-4 h-4 ${cs.icon}`} />
                </div>
                {isActive && (
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-ping shadow-[0_0_5px_rgba(37,99,235,0.5)]" />
                )}
              </div>
              <div>
                <p className="text-[9px] font-bold text-foreground/50 uppercase tracking-widest mb-1">{item.label}</p>
                <p className="text-lg font-bold text-foreground leading-tight">{item.value}</p>
              </div>
              <div className="pt-2 border-t border-slate-50">
                <p className="text-[8px] font-bold text-foreground/50 uppercase tracking-wider">{item.desc}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Individual Employee Executive Report Card (Tampil otomatis saat memeriksa 1 karyawan) */}
      {appliedFilters.search && displaySummary.uniqueEmployeeCount === 1 && (
        <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-slate-800 rounded-2xl p-0.5 shadow-md animate-in slide-in-from-top-4 duration-300">
          <div className="bg-card rounded-[14px] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-blue-50 flex items-center justify-center border border-blue-100 shrink-0 text-blue-600 font-black text-xl">
                {(employeeName || (dataList[0] && dataList[0].name) || 'K').charAt(0).toUpperCase()}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold text-blue-600 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-md uppercase tracking-widest">
                    {t('attendancePage.employeeReportCard', 'Rapor Kehadiran Karyawan')}
                  </span>
                  {dataList[0]?.employeeCode && (
                    <span className="text-[10px] font-mono font-bold text-foreground/60 bg-secondary px-2 py-0.5 rounded-md">
                      NIK: {dataList[0].employeeCode}
                    </span>
                  )}
                  {dataList[0]?.dept && (
                    <span className="text-[10px] font-bold text-foreground/70 bg-secondary px-2 py-0.5 rounded-md uppercase">
                      {dataList[0].dept}{dataList[0]?.position ? ` • ${dataList[0].position}` : ''}
                    </span>
                  )}
                </div>
                <p className="text-xl font-black text-foreground uppercase mt-1">
                  {employeeName || (dataList[0] && dataList[0].name) || '—'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
              <div className="bg-emerald-50/70 border border-emerald-100 rounded-xl px-3.5 py-2">
                <p className="text-[9px] font-bold text-emerald-700 uppercase">{t('attendancePage.attendanceLabel', 'Kehadiran')}</p>
                <p className="text-base font-black text-emerald-700">{attendanceRatePct === null ? '—' : `${attendanceRatePct}%`}</p>
              </div>
              <div className="bg-secondary/70 border border-border rounded-xl px-3.5 py-2">
                <p className="text-[9px] font-bold text-foreground/60 uppercase">{t('attendancePage.onTimeShort', 'Hadir Tepat')}</p>
                <p className="text-base font-black text-foreground">{displaySummary.hadir || 0} {t('common.daysShort', 'hr')}</p>
              </div>
              <div className="bg-amber-50/70 border border-amber-100 rounded-xl px-3.5 py-2">
                <p className="text-[9px] font-bold text-amber-700 uppercase">{t('attendancePage.kpiLate')}</p>
                <p className="text-base font-black text-amber-700">{displaySummary.telat || 0}x ({formatDuration(displaySummary.totalLate || 0, i18n.language)})</p>
              </div>
              <div className="bg-rose-50/70 border border-rose-100 rounded-xl px-3.5 py-2">
                <p className="text-[9px] font-bold text-rose-700 uppercase">{t('attendancePage.absentIncompleteShort', 'Alpa / Tdk Lengkap')}</p>
                <p className="text-base font-black text-rose-700">{(displaySummary.absen || 0) + (displaySummary.mangkir || 0)} {t('common.daysShort', 'hr')}</p>
              </div>
              <div className="bg-purple-50/70 border border-purple-100 rounded-xl px-3.5 py-2 col-span-2 sm:col-span-1">
                <p className="text-[9px] font-bold text-purple-700 uppercase">{t('attendancePage.leaveSickPermitShort', 'Cuti/Izin/Sakit')}</p>
                <p className="text-base font-black text-purple-700">{(displaySummary.cuti || 0) + (displaySummary.izin || 0) + (displaySummary.sakit || 0)} {t('common.daysShort', 'hr')}</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AttendanceSummary;
