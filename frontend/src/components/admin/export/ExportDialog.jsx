import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { 
  X, Download, FileSpreadsheet, FileText, Archive, 
  Settings, ChevronRight, ChevronDown, AlertTriangle, 
  CheckCircle2, Loader2, Sparkles, Calendar, Layers, ShieldCheck
} from 'lucide-react';
import ColumnPicker, { DEFAULT_COLUMNS } from './ColumnPicker';
import ExportPresetMenu from './ExportPresetMenu';
import { exportAPI } from '../../../services/api';
import { getJakartaTodayString } from '../../../utils/dateUtils';

const REPORT_TYPES = [
  { id: 'DAILY_DETAIL', label: 'Detail Harian', desc: 'Rincian absensi harian per baris scan' },
  { id: 'EMPLOYEE_SUMMARY', label: 'Rekap per Karyawan', desc: 'Total kehadiran, telat, & alpa per orang' },
  { id: 'DEPARTMENT_SUMMARY', label: 'Rekap per Departemen', desc: 'Total kehadiran & rasio per divisi' },
  { id: 'MONTHLY_MATRIX', label: 'Matriks Bulanan', desc: 'Grid tanggal 1 s/d akhir bulan per karyawan' },
  { id: 'LATE_LIST', label: 'Daftar Terlambat', desc: 'Hanya karyawan yang terlambat' },
  { id: 'ABSENT_LIST', label: 'Daftar Alpa', desc: 'Hanya ketidakhadiran tanpa keterangan' },
  { id: 'OVERTIME', label: 'Lembur', desc: 'Daftar jam lembur karyawan' },
];

const PERIOD_PRESETS = [
  { id: 'TODAY', label: 'Hari Ini' },
  { id: 'THIS_WEEK', label: 'Minggu Ini' },
  { id: 'THIS_MONTH', label: 'Bulan Ini' },
  { id: 'LAST_MONTH', label: 'Bulan Lalu' },
  { id: 'CUSTOM', label: 'Kustom' },
];

export default function ExportDialog({
  isOpen,
  onClose,
  initialFilters = {},
  availableDepartments = []
}) {
  const { t, i18n } = useTranslation();
  const translatedReportTypes = useMemo(() => [
    { id: 'DAILY_DETAIL', label: t('exportDialog.types.dailyDetail', 'Detail Harian'), desc: t('exportDialog.types.dailyDetailDesc', 'Rincian absensi harian per baris scan') },
    { id: 'EMPLOYEE_SUMMARY', label: t('exportDialog.types.empSummary', 'Rekap per Karyawan'), desc: t('exportDialog.types.empSummaryDesc', 'Total kehadiran, telat, & alpa per orang') },
    { id: 'DEPARTMENT_SUMMARY', label: t('exportDialog.types.deptSummary', 'Rekap per Departemen'), desc: t('exportDialog.types.deptSummaryDesc', 'Total kehadiran & rasio per divisi') },
    { id: 'MONTHLY_MATRIX', label: t('exportDialog.types.monthlyMatrix', 'Matriks Bulanan'), desc: t('exportDialog.types.monthlyMatrixDesc', 'Grid tanggal 1 s/d akhir bulan per karyawan') },
    { id: 'LATE_LIST', label: t('exportDialog.types.lateList', 'Daftar Terlambat'), desc: t('exportDialog.types.lateListDesc', 'Hanya karyawan yang terlambat') },
    { id: 'ABSENT_LIST', label: t('exportDialog.types.absentList', 'Daftar Alpa'), desc: t('exportDialog.types.absentListDesc', 'Hanya ketidakhadiran tanpa keterangan') },
    { id: 'OVERTIME', label: t('exportDialog.types.overtime', 'Lembur'), desc: t('exportDialog.types.overtimeDesc', 'Daftar jam lembur karyawan') },
  ], [t]);

  const translatedPeriodPresets = useMemo(() => [
    { id: 'TODAY', label: t('attendancePage.filterToday', 'Hari Ini') },
    { id: 'THIS_WEEK', label: t('attendancePage.filterThisWeek', 'Minggu Ini') },
    { id: 'THIS_MONTH', label: t('attendancePage.filterThisMonth', 'Bulan Ini') },
    { id: 'LAST_MONTH', label: t('attendancePage.filterLastMonth', 'Bulan Lalu') },
    { id: 'CUSTOM', label: t('attendancePage.filterSelectDate', 'Kustom') },
  ], [t]);
  // ─── Dialog State (semua hooks wajib dipanggil sebelum conditional return agar React tidak crash) ───
  const [reportType, setReportType] = useState(initialFilters.reportType || 'DAILY_DETAIL');
  
  // Period state
  const [periodPreset, setPeriodPreset] = useState(() => {
    if (initialFilters.startDate && initialFilters.endDate) return 'CUSTOM';
    if (initialFilters.reportType === 'MONTHLY_MATRIX') {
      return (initialFilters.period === 'Last Month' || initialFilters.period === 'LAST_MONTH') ? 'LAST_MONTH' : 'THIS_MONTH';
    }
    if (initialFilters.period === 'Today' || initialFilters.period === 'TODAY') return 'TODAY';
    if (initialFilters.period === 'This Week' || initialFilters.period === 'THIS_WEEK') return 'THIS_WEEK';
    if (initialFilters.period === 'This Month' || initialFilters.period === 'THIS_MONTH') return 'THIS_MONTH';
    if (initialFilters.period === 'Last Month' || initialFilters.period === 'LastMonth' || initialFilters.period === 'LAST_MONTH') return 'LAST_MONTH';
    return 'THIS_MONTH';
  });

  const [customStartDate, setCustomStartDate] = useState(
    initialFilters.startDate || getJakartaTodayString()
  );
  const [customEndDate, setCustomEndDate] = useState(
    initialFilters.endDate || getJakartaTodayString()
  );

  // Sync dialog state setiap kali dibuka dengan initialFilters terbaru (termasuk bulan historis MonthlyMatrix)
  useEffect(() => {
    if (!isOpen) return;
    if (initialFilters.reportType) setReportType(initialFilters.reportType);
    if (initialFilters.startDate && initialFilters.endDate) {
      setCustomStartDate(initialFilters.startDate);
      setCustomEndDate(initialFilters.endDate);
      setPeriodPreset('CUSTOM');
    } else if (initialFilters.period === 'Today' || initialFilters.period === 'TODAY') {
      setPeriodPreset('TODAY');
    } else if (initialFilters.period === 'This Week' || initialFilters.period === 'THIS_WEEK') {
      setPeriodPreset('THIS_WEEK');
    } else if (initialFilters.period === 'Last Month' || initialFilters.period === 'LastMonth' || initialFilters.period === 'LAST_MONTH') {
      setPeriodPreset('LAST_MONTH');
    } else if (initialFilters.period === 'This Month' || initialFilters.period === 'THIS_MONTH') {
      setPeriodPreset('THIS_MONTH');
    }
    if (initialFilters.dept !== undefined) setManualDept(initialFilters.dept || '');
  }, [isOpen, initialFilters.reportType, initialFilters.period, initialFilters.startDate, initialFilters.endDate, initialFilters.dept]);

  // Auto-switch away from daily/weekly preset if Monthly Matrix is chosen
  useEffect(() => {
    if (reportType === 'MONTHLY_MATRIX' && (periodPreset === 'TODAY' || periodPreset === 'THIS_WEEK')) {
      setPeriodPreset('THIS_MONTH');
    }
  }, [reportType, periodPreset]);

  // Scope state
  const [scopeMode, setScopeMode] = useState('SCREEN'); // 'SCREEN' | 'MANUAL'
  const [manualDept, setManualDept] = useState(initialFilters.dept || '');
  const [manualEmpStatus, setManualEmpStatus] = useState(['ACTIVE', 'ON_LEAVE']);
  const [includeTerminated, setIncludeTerminated] = useState(true);

  // Format & Grouping
  const [format, setFormat] = useState('xlsx'); // 'xlsx' | 'csv' | 'pdf'
  const [grouping, setGrouping] = useState('SINGLE_SHEET'); // 'SINGLE_SHEET' | 'SHEET_PER_DEPARTMENT' | 'ZIP_PER_DEPARTMENT'

  // Columns & Options
  const [columns, setColumns] = useState(DEFAULT_COLUMNS);
  const [options, setOptions] = useState({
    includeSummarySheet: true,
    useFormulas: true
  });

  // Accordion folds
  const [isColumnPickerOpen, setIsColumnPickerOpen] = useState(false);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [isPresetOpen, setIsPresetOpen] = useState(false);

  // Live preview state
  const [previewData, setPreviewData] = useState(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState(null);

  // Export submission state
  const [isExporting, setIsExporting] = useState(false);
  const [activeJob, setActiveJob] = useState(null);
  const [jobStatus, setJobStatus] = useState(null);
  const debounceTimerRef = useRef(null);

  // Keyboard navigation: Esc to close (TC-37)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Construct current request payload
  const currentPayload = useMemo(() => {
    const periodPayload = {
      preset: periodPreset,
      startDate: periodPreset === 'CUSTOM' ? customStartDate : undefined,
      endDate: periodPreset === 'CUSTOM' ? customEndDate : undefined
    };

    let scopePayload = {};
    if (scopeMode === 'SCREEN') {
      scopePayload = {
        useCurrentScreenFilter: true,
        dept: initialFilters.dept,
        section: initialFilters.section,
        position: initialFilters.position,
        locationId: initialFilters.locationId,
        status: initialFilters.status,
        search: initialFilters.search,
        employeeStatus: initialFilters.employeeStatus ? initialFilters.employeeStatus.split(',') : undefined
      };
    } else {
      scopePayload = {
        useCurrentScreenFilter: false,
        dept: manualDept || undefined,
        employeeStatus: includeTerminated ? undefined : manualEmpStatus
      };
    }

    const activeLang = i18n.language || 'id';

    return {
      reportType,
      period: periodPayload,
      scope: scopePayload,
      grouping,
      columns,
      format,
      lang: activeLang,
      options: {
        ...options,
        lang: activeLang,
        includeTerminatedInPeriod: includeTerminated,
      }
    };
  }, [
    reportType, periodPreset, customStartDate, customEndDate,
    scopeMode, initialFilters, manualDept, manualEmpStatus,
    includeTerminated, grouping, columns, format, options, i18n.language
  ]);

  // Fetch Live Preview with 400ms debounce (TC-33, wireframe U.6)
  useEffect(() => {
    if (!isOpen) return;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    setIsPreviewLoading(true);
    setPreviewError(null);

    debounceTimerRef.current = setTimeout(async () => {
      try {
        const res = await exportAPI.preview({
          reportType: currentPayload.reportType,
          period: currentPayload.period,
          scope: currentPayload.scope,
          options: currentPayload.options
        });
        if (res?.data) {
          setPreviewData(res.data);
        }
      } catch (err) {
        setPreviewError(err.message || 'Gagal memuat pratinjau');
      } finally {
        setIsPreviewLoading(false);
      }
    }, 400);

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [isOpen, currentPayload]);

  // Apply Preset
  const handleApplyPreset = (preset) => {
    if (preset.reportType) setReportType(preset.reportType);
    if (preset.period?.preset) setPeriodPreset(preset.period.preset);
    if (preset.grouping) setGrouping(preset.grouping);
    if (preset.format) setFormat(preset.format);
    if (Array.isArray(preset.columns)) setColumns(preset.columns);
    if (preset.options) setOptions(prev => ({ ...prev, ...preset.options }));
  };

  // Poll background job if created (> 5,000 rows)
  useEffect(() => {
    let pollInterval = null;
    if (activeJob && activeJob.jobId && jobStatus !== 'DONE' && jobStatus !== 'FAILED') {
      pollInterval = setInterval(async () => {
        try {
          const res = await exportAPI.getJobStatus(activeJob.jobId);
          if (res?.data) {
            setJobStatus(res.data.status);
            if (res.data.status === 'DONE') {
              clearInterval(pollInterval);
            } else if (res.data.status === 'FAILED') {
              clearInterval(pollInterval);
              alert(`${t('exportDialog.bgFailed', 'Proses background export gagal')}: ${res.data.error || t('common.error', 'Terjadi kesalahan sistem')}`);
            }
          }
        } catch (e) {
          console.warn('Polling job error:', e);
        }
      }, 2000);
    }

    return () => {
      if (pollInterval) clearInterval(pollInterval);
    };
  }, [activeJob, jobStatus]);

  // Trigger Export Action
  const handleExport = async () => {
    setIsExporting(true);
    try {
      const res = await exportAPI.exportAttendance(currentPayload);

      // Check if handled as 202 background job
      if (res && res.jobId) {
        setActiveJob(res);
        setJobStatus('PENDING');
      } else {
        // Direct download succeeded
        onClose();
      }
    } catch (err) {
      alert(`${t('exportDialog.exportFailed', 'Export gagal')}: ${err.message}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadJob = async () => {
    if (!activeJob?.jobId) return;
    try {
      await exportAPI.downloadJob(activeJob.jobId);
      onClose();
    } catch (err) {
      alert(`${t('exportDialog.downloadFailed', 'Gagal mengunduh file')}: ${err.message}`);
    }
  };

  const isZipDisabled = previewData && previewData.departmentCount <= 1;

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200"
    >
      <div 
        className="relative w-full max-w-4xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-gradient-to-r from-blue-600/10 via-background to-background">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-sm">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-foreground tracking-tight">
                {t('exportDialog.title', 'Export Laporan Absensi')}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                {t('exportDialog.subtitle', 'Mesin export terpusat dengan format Excel, CSV, multi-sheet, dan ZIP')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body: 2 Columns */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* LEFT COLUMN: Configuration Form */}
          <div className="lg:col-span-7 space-y-5">
            
            {/* 1. JENIS LAPORAN */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-foreground/80 uppercase tracking-wider flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-[10px]">1</span>
                {t('exportDialog.sectionReportType', 'Jenis Laporan')}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {translatedReportTypes.map((rt) => (
                  <button
                    key={rt.id}
                    type="button"
                    onClick={() => setReportType(rt.id)}
                    className={`text-left p-2.5 rounded-xl border transition-all text-xs flex flex-col justify-between ${
                      reportType === rt.id
                        ? 'bg-blue-50 border-blue-500 text-blue-900 font-bold shadow-xs'
                        : 'bg-background border-border text-foreground/80 hover:bg-accent'
                    }`}
                  >
                    <span>{rt.label}</span>
                    <span className="text-[10px] text-muted-foreground font-normal line-clamp-1 mt-0.5">
                      {rt.desc}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* 2. PERIODE */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-foreground/80 uppercase tracking-wider flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-[10px]">2</span>
                {t('exportDialog.sectionPeriod', 'Periode')}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {translatedPeriodPresets.map((p) => {
                  const isBlockedByMatrix = reportType === 'MONTHLY_MATRIX' && (p.id === 'TODAY' || p.id === 'THIS_WEEK');
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={isBlockedByMatrix}
                      onClick={() => setPeriodPreset(p.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        isBlockedByMatrix
                          ? 'opacity-40 cursor-not-allowed bg-secondary/50 text-foreground/40'
                          : periodPreset === p.id
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'bg-secondary text-foreground/70 hover:text-foreground hover:bg-accent'
                      }`}
                      title={isBlockedByMatrix ? t('exportDialog.matrixNeedsFullMonth', 'Matriks bulanan memerlukan rentang 1 bulan penuh') : ''}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              {periodPreset === 'CUSTOM' && (
                <div className="flex items-center gap-2 pt-1 animate-in fade-in duration-150">
                  <div className="flex-1">
                    <span className="text-[10px] text-muted-foreground block mb-0.5">{t('common.start', 'Mulai')}:</span>
                    <input
                      type="date"
                      value={customStartDate}
                      onChange={(e) => setCustomStartDate(e.target.value)}
                      className="w-full text-xs px-2.5 py-1.5 bg-background border border-border rounded-lg"
                    />
                  </div>
                  <span className="text-muted-foreground pt-4">→</span>
                  <div className="flex-1">
                    <span className="text-[10px] text-muted-foreground block mb-0.5">{t('common.until', 'Sampai')}:</span>
                    <input
                      type="date"
                      value={customEndDate}
                      onChange={(e) => setCustomEndDate(e.target.value)}
                      className="w-full text-xs px-2.5 py-1.5 bg-background border border-border rounded-lg"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 3. CAKUPAN */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-foreground/80 uppercase tracking-wider flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-[10px]">3</span>
                {t('exportDialog.sectionScope', 'Cakupan')}
              </label>
              <div className="space-y-2 bg-background border border-border rounded-xl p-3">
                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="radio"
                    name="scopeMode"
                    checked={scopeMode === 'SCREEN'}
                    onChange={() => setScopeMode('SCREEN')}
                    className="text-blue-600 focus:ring-blue-500"
                  />
                  <span>{t('exportDialog.scopeScreen', 'Sesuai filter di layar')} {initialFilters.dept ? `(${initialFilters.dept})` : `(${t('employees.filters.allDepts', 'Semua Departemen')})`}</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="radio"
                    name="scopeMode"
                    checked={scopeMode === 'MANUAL'}
                    onChange={() => setScopeMode('MANUAL')}
                    className="text-blue-600 focus:ring-blue-500"
                  />
                  <span>{t('exportDialog.scopeManual', 'Pilih manual departemen…')}</span>
                </label>

                {scopeMode === 'MANUAL' && (
                  <div className="pl-6 pt-1 space-y-2">
                    <select
                      value={manualDept}
                      onChange={(e) => setManualDept(e.target.value)}
                      className="w-full text-xs px-3 py-1.5 bg-card border border-border rounded-lg"
                    >
                      <option value="">-- {t('employees.filters.allDepts', 'Semua Departemen')} --</option>
                      {availableDepartments.map(d => (
                        <option key={d.id || d.name} value={d.name}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="pt-2 border-t border-border">
                  <label className="flex items-center gap-2 text-xs text-foreground/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeTerminated}
                      onChange={(e) => setIncludeTerminated(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-blue-500"
                    />
                    <span>{t('exportDialog.includeTerminated', 'Sertakan karyawan yang keluar di periode ini (hanya untuk tanggal sebelum keluar)')}</span>
                  </label>
                </div>
              </div>
            </div>

            {/* 4. FORMAT & PENGELOMPOKAN */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-foreground/80 uppercase tracking-wider flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-[10px]">4</span>
                {t('exportDialog.sectionFormat', 'Format & Susunan File')}
              </label>
              
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFormat('xlsx')}
                  className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 ${
                    format === 'xlsx'
                      ? 'bg-blue-50 border-blue-500 text-blue-800'
                      : 'bg-background border-border text-foreground/70'
                  }`}
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFormat('csv')}
                  className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 ${
                    format === 'csv'
                      ? 'bg-blue-50 border-blue-500 text-blue-800'
                      : 'bg-background border-border text-foreground/70'
                  }`}
                >
                  <FileText className="w-4 h-4 text-amber-600" />
                  <span>CSV (.csv)</span>
                </button>
              </div>

              {format === 'xlsx' && (
                <div className="space-y-1.5 pt-1">
                  <span className="text-[11px] font-medium text-foreground/70">{t('exportDialog.sheetLayout', 'Susunan sheet Excel')}:</span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label className={`flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer ${grouping === 'SINGLE_SHEET' ? 'bg-blue-50/50 border-blue-300 font-medium' : 'bg-background border-border text-foreground/70'}`}>
                      <input
                        type="radio"
                        name="grouping"
                        checked={grouping === 'SINGLE_SHEET'}
                        onChange={() => setGrouping('SINGLE_SHEET')}
                        className="text-blue-600"
                      />
                      <span>{t('exportDialog.singleSheet', 'Satu sheet gabungan')}</span>
                    </label>

                    <label className={`flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer ${grouping === 'SHEET_PER_DEPARTMENT' ? 'bg-blue-50/50 border-blue-300 font-medium' : 'bg-background border-border text-foreground/70'}`}>
                      <input
                        type="radio"
                        name="grouping"
                        checked={grouping === 'SHEET_PER_DEPARTMENT'}
                        onChange={() => setGrouping('SHEET_PER_DEPARTMENT')}
                        className="text-blue-600"
                      />
                      <span>{t('exportDialog.sheetPerDept', '1 sheet per departemen')}</span>
                    </label>

                    <label className={`flex items-center gap-2 p-2 rounded-lg border text-xs ${isZipDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} ${grouping === 'ZIP_PER_DEPARTMENT' ? 'bg-blue-50/50 border-blue-300 font-medium' : 'bg-background border-border text-foreground/70'}`}>
                      <input
                        type="radio"
                        name="grouping"
                        disabled={isZipDisabled}
                        checked={grouping === 'ZIP_PER_DEPARTMENT'}
                        onChange={() => setGrouping('ZIP_PER_DEPARTMENT')}
                        className="text-blue-600"
                      />
                      <span>{t('exportDialog.zipPerDept', 'File per dept (ZIP)')}</span>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* 5. KOLOM (Collapsible) */}
            <div className="border border-border rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setIsColumnPickerOpen(prev => !prev)}
                className="w-full flex items-center justify-between p-3 bg-secondary/50 hover:bg-secondary text-xs font-semibold text-foreground/80"
              >
                <div className="flex items-center gap-2">
                  <span className="w-4 h-4 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-[10px]">5</span>
                  <span>{t('exportDialog.columnsSelected', { count: columns.length, defaultValue: `Kolom (${columns.length} dipilih)` })}</span>
                </div>
                <div className="flex items-center gap-1 text-blue-600 font-medium">
                  <span>{isColumnPickerOpen ? t('common.close', 'Tutup') : t('common.configure', 'Atur')}</span>
                  {isColumnPickerOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </div>
              </button>
              {isColumnPickerOpen && (
                <div className="p-3 bg-background border-t border-border">
                  <ColumnPicker selectedColumns={columns} onChange={setColumns} />
                </div>
              )}
            </div>

            {/* 6. OPSI LANJUTAN (Collapsible) */}
            <div className="border border-border rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setIsAdvancedOpen(prev => !prev)}
                className="w-full flex items-center justify-between p-3 bg-secondary/50 hover:bg-secondary text-xs font-semibold text-foreground/80"
              >
                <div className="flex items-center gap-2">
                  <Settings className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>{t('exportDialog.advancedOptions', 'Opsi Lanjutan')}</span>
                </div>
                {isAdvancedOpen ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />}
              </button>
              {isAdvancedOpen && (
                <div className="p-3 bg-background border-t border-border space-y-2 text-xs">
                  <label className="flex items-center gap-2 text-foreground/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={options.includeSummarySheet}
                      onChange={(e) => setOptions(prev => ({ ...prev, includeSummarySheet: e.target.checked }))}
                      className="rounded text-blue-600"
                    />
                    <span>{t('exportDialog.includeSummarySheet', 'Sertakan sheet "Ringkasan" metadata (waktu cetak, filter, jumlah baris)')}</span>
                  </label>
                  <label className="flex items-center gap-2 text-foreground/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={options.useFormulas}
                      onChange={(e) => setOptions(prev => ({ ...prev, useFormulas: e.target.checked }))}
                      className="rounded text-blue-600"
                    />
                    <span>{t('exportDialog.useExcelFormulas', 'Gunakan rumus Excel asli (COUNTIF, SUM) untuk baris total')}</span>
                  </label>
                </div>
              )}
            </div>

            {/* 7. PRESET KONFIGURASI (Collapsible) */}
            <div className="border border-border rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setIsPresetOpen(prev => !prev)}
                className="w-full flex items-center justify-between p-3 bg-secondary/50 hover:bg-secondary text-xs font-semibold text-foreground/80"
              >
                <div className="flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>{t('exportDialog.presetConfig', 'Preset Konfigurasi')}</span>
                </div>
                {isPresetOpen ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />}
              </button>
              {isPresetOpen && (
                <div className="p-3 bg-background border-t border-border">
                  <ExportPresetMenu
                    currentConfig={currentPayload}
                    onApplyPreset={handleApplyPreset}
                  />
                </div>
              )}
            </div>

          </div>

          {/* RIGHT COLUMN: Live Summary ("RINGKASAN HIDUP") */}
          <div className="lg:col-span-5 flex flex-col justify-between bg-secondary/40 border border-border rounded-2xl p-4 sm:p-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-foreground/70">
                  {t('exportDialog.liveSummary', 'Ringkasan Hidup')}
                </span>
                {isPreviewLoading && (
                  <span className="flex items-center gap-1.5 text-[11px] text-blue-600 font-medium">
                    <Loader2 className="w-3 h-3 animate-spin" /> {t('exportDialog.calculating', 'Menghitung...')}
                  </span>
                )}
              </div>

              {previewError ? (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                  {previewError}
                </div>
              ) : (
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('exportDialog.reportLabel', 'Laporan')}:</span>
                    <span className="font-semibold text-foreground">
                      {translatedReportTypes.find(r => r.id === reportType)?.label || reportType}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('exportDialog.sectionPeriod', 'Periode')}:</span>
                    <span className="font-semibold text-foreground">
                      {previewData?.period?.label || t('common.loading', 'Memuat...')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('exportDialog.sectionScope', 'Cakupan')}:</span>
                    <span className="font-semibold text-foreground">
                      {previewData ? `${previewData.departmentCount} ${t('attendancePage.departmentsCount', 'departemen')}` : '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('common.employees', 'Karyawan')}:</span>
                    <span className="font-bold text-foreground">
                      {previewData ? `${previewData.employeeCount.toLocaleString()} ${t('employees.stats.people', 'orang')}` : '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('exportDialog.estimatedRows', 'Perkiraan baris')}:</span>
                    <span className="font-bold text-blue-600">
                      {previewData ? `± ${previewData.estimatedRows.toLocaleString()} ${t('exportDialog.rowsUnit', 'baris')}` : '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('exportDialog.formatLabel', 'Format')}:</span>
                    <span className="font-semibold text-foreground uppercase">
                      {format}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('exportDialog.layoutLabel', 'Susunan')}:</span>
                    <span className="font-semibold text-foreground">
                      {grouping === 'SHEET_PER_DEPARTMENT' ? t('exportDialog.sheetPerDept', '1 sheet per departemen') : (grouping === 'ZIP_PER_DEPARTMENT' ? t('exportDialog.zipPerDept', 'File ZIP per departemen') : t('exportDialog.singleSheet', 'Satu sheet gabungan'))}
                    </span>
                  </div>
                </div>
              )}

              {/* Warning for > 5,000 rows (TC-24) */}
              {previewData?.isLarge && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs animate-in fade-in">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold block">{t('exportDialog.largeReportTitle', 'Laporan Besar (> 5.000 baris)')}</span>
                    <span className="text-[11px] text-amber-800">
                      {t('exportDialog.largeReportDesc', 'Diproses di latar belakang agar sistem tidak membeku. Anda dapat terus bekerja dan mengunduh setelah selesai.')}
                    </span>
                  </div>
                </div>
              )}

              {/* Notice for 0 rows (TC-30) */}
              {previewData && previewData.estimatedRows === 0 && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{t('exportDialog.noDataInScope', 'Tidak ada data pada cakupan ini. Ubah filter atau periode.')}</span>
                </div>
              )}

              {/* Background Job Status Banner */}
              {activeJob && (
                <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-blue-900">{t('exportDialog.bgStatusTitle', 'Status Background Export')}:</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-200 text-blue-900">
                      {jobStatus || 'PENDING'}
                    </span>
                  </div>
                  {jobStatus === 'DONE' ? (
                    <button
                      type="button"
                      onClick={handleDownloadJob}
                      className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm"
                    >
                      <Download className="w-3.5 h-3.5" /> {t('exportDialog.downloadReady', 'Unduh File Siap')}
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 text-blue-700 text-[11px]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t('exportDialog.processingServer', 'Sedang memproses baris di server...')}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-border text-[11px] text-muted-foreground">
              💡 {t('exportDialog.nikTextTip', 'NIK otomatis diformat sebagai teks untuk menjaga angka 0 di depan.')}
            </div>
          </div>

        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between px-5 py-4 border-t border-border bg-secondary/30">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-foreground/70 hover:text-foreground rounded-xl hover:bg-accent transition-colors"
          >
            {t('common.cancel', 'Batal')}
          </button>

          <button
            type="button"
            onClick={handleExport}
            disabled={isExporting || isPreviewLoading || (previewData && previewData.estimatedRows === 0)}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed shadow-md hover:shadow-lg transition-all active:scale-95"
          >
            {isExporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t('exportDialog.creatingFile', 'Membuat file...')}</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>
                  {previewData && previewData.estimatedRows === 0
                    ? t('common.noData', 'Tidak ada data')
                    : t('exportDialog.exportEmployeesBtn', { count: previewData?.employeeCount || 0, defaultValue: `Export ${previewData?.employeeCount || 0} karyawan` })}
                </span>
              </>
            )}
          </button>
        </div>

      </div>
    </div>
  );
}
