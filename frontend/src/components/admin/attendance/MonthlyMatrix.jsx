import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { 
  ChevronLeft, ChevronRight, Calendar, Search, 
  Download, Loader2, AlertCircle, Sparkles, Filter, X
} from 'lucide-react';
import { attendanceAPI } from '../../../services/api';
import { STATUS_CATEGORY } from '../../../utils/statusUtils';
import StatusLegend, { LEGEND_ITEMS } from './StatusLegend';
import MatrixCellPopover from './MatrixCellPopover';

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

export default function MonthlyMatrix({
  onOpenExportDialog,
  onOpenCorrection,
  availableDepartments = [],
  initialDept = ''
}) {
  const { t, i18n } = useTranslation();
  const LOCALE_MAP = { id: 'id-ID', en: 'en-US', ko: 'ko-KR', zh: 'zh-CN' };
  const activeLocale = LOCALE_MAP[(i18n.language || 'id').slice(0, 2)] || 'id-ID';
  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1); // 1-12
  const [selectedDept, setSelectedDept] = useState(initialDept || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Active status filter from legend (TC-35)
  const [activeLegendCode, setActiveLegendCode] = useState(null);

  // Active cell popover state
  const [popoverData, setPopoverData] = useState(null);
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);

  // Active focused cell for keyboard navigation (TC-37)
  const [focusedCell, setFocusedCell] = useState({ rowIdx: 0, dateIdx: 0 });

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Query Monthly Matrix from Backend (Calculated on server, TC-14, TC-23)
  const { data: matrixResponse, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['attendance-monthly-matrix', selectedYear, selectedMonth, selectedDept, debouncedSearch],
    queryFn: () => attendanceAPI.getMonthlyMatrix({
      year: selectedYear,
      month: selectedMonth,
      dept: selectedDept,
      search: debouncedSearch
    }),
    staleTime: 30000
  });

  const matrixData = matrixResponse?.data || { dates: [], rows: [], dailyTotals: {} };
  const dates = matrixData.dates || [];
  const rows = matrixData.rows || [];
  const dailyTotals = matrixData.dailyTotals || {};

  // Month navigation
  const handlePrevMonth = () => {
    if (selectedMonth === 1) {
      setSelectedMonth(12);
      setSelectedYear(prev => prev - 1);
    } else {
      setSelectedMonth(prev => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 12) {
      setSelectedMonth(1);
      setSelectedYear(prev => prev + 1);
    } else {
      setSelectedMonth(prev => prev + 1);
    }
  };

  const handleCurrentMonth = () => {
    const d = new Date();
    setSelectedYear(d.getFullYear());
    setSelectedMonth(d.getMonth() + 1);
  };

  // Find day with highest alpa (U.1 principle: instant answer for HRD)
  const highestAlpaDate = useMemo(() => {
    let maxAlpa = 0;
    let targetDate = null;
    dates.forEach(d => {
      const tot = dailyTotals[d.dateStr];
      if (tot && tot.alpa > maxAlpa) {
        maxAlpa = tot.alpa;
        targetDate = d;
      }
    });
    return maxAlpa > 0 ? { ...targetDate, count: maxAlpa } : null;
  }, [dates, dailyTotals]);

  // Cell Click -> Open Popover
  const handleCellClick = (employee, dateInfo, cellData) => {
    setPopoverData({
      employee,
      dateInfo,
      cellData
    });
    setIsPopoverOpen(true);
  };

  // Keyboard navigation handler (TC-37)
  const handleGridKeyDown = (e, rowIdx, dateIdx, employee, dateInfo, cellData) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleCellClick(employee, dateInfo, cellData);
    } else if (e.key === 'ArrowRight' && dateIdx < dates.length - 1) {
      e.preventDefault();
      setFocusedCell({ rowIdx, dateIdx: dateIdx + 1 });
      const nextEl = document.getElementById(`cell-${rowIdx}-${dateIdx + 1}`);
      nextEl?.focus();
    } else if (e.key === 'ArrowLeft' && dateIdx > 0) {
      e.preventDefault();
      setFocusedCell({ rowIdx, dateIdx: dateIdx - 1 });
      const prevEl = document.getElementById(`cell-${rowIdx}-${dateIdx - 1}`);
      prevEl?.focus();
    } else if (e.key === 'ArrowDown' && rowIdx < rows.length - 1) {
      e.preventDefault();
      setFocusedCell({ rowIdx: rowIdx + 1, dateIdx });
      const downEl = document.getElementById(`cell-${rowIdx + 1}-${dateIdx}`);
      downEl?.focus();
    } else if (e.key === 'ArrowUp' && rowIdx > 0) {
      e.preventDefault();
      setFocusedCell({ rowIdx: rowIdx - 1, dateIdx });
      const upEl = document.getElementById(`cell-${rowIdx - 1}-${dateIdx}`);
      upEl?.focus();
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Controls Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-card border border-border p-3 sm:p-4 rounded-2xl shadow-xs">
        
        {/* Month Navigator */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-secondary rounded-xl p-1 border border-border">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-foreground/70 hover:text-foreground hover:bg-card transition-all"
              title={t('attendancePage.prevMonth', 'Bulan Sebelumnya')}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="px-3 py-1 text-xs font-bold text-foreground whitespace-nowrap min-w-[130px] text-center capitalize">
              {new Date(Date.UTC(selectedYear, selectedMonth - 1, 1)).toLocaleDateString(activeLocale, { month: 'long', year: 'numeric', timeZone: 'UTC' })}
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-foreground/70 hover:text-foreground hover:bg-card transition-all"
              title={t('attendancePage.nextMonth', 'Bulan Berikutnya')}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleCurrentMonth}
            className="px-3 py-2 bg-secondary hover:bg-accent text-foreground/80 hover:text-foreground text-xs font-semibold rounded-xl border border-border transition-all"
          >
            {t('attendancePage.filterThisMonth', 'Bulan Ini')}
          </button>
        </div>

        {/* Filter Department & Search */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Department dropdown */}
          <div className="relative min-w-[160px]">
            <select
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              className="w-full text-xs font-semibold px-3 py-2 bg-secondary border border-border rounded-xl appearance-none pr-8 cursor-pointer focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="">-- {t('employees.filters.allDepts', 'Semua Departemen')} --</option>
              {availableDepartments.map(d => (
                <option key={d.id || d.name} value={d.name}>{d.name}</option>
              ))}
            </select>
            <Filter className="w-3.5 h-3.5 text-muted-foreground absolute right-2.5 top-2.5 pointer-events-none" />
          </div>

          {/* Search NIK / Name */}
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('attendancePage.placeholderSearch', 'Cari NIK / Nama...')}
              className="w-full text-xs pl-8 pr-7 py-2 bg-secondary border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Export Matriks Button — kirim rentang persis bulan terpilih (bukan selalu Bulan Ini) */}
          {onOpenExportDialog && (
            <button
              type="button"
              onClick={() => {
                const startDate = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-01`;
                const lastDay = new Date(Date.UTC(selectedYear, selectedMonth, 0)).getUTCDate();
                const endDate = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
                onOpenExportDialog({
                  reportType: 'MONTHLY_MATRIX',
                  period: 'Custom',
                  startDate,
                  endDate,
                  dept: selectedDept,
                  search: debouncedSearch
                });
              }}
              className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs active:scale-95 transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('attendancePage.exportMatrix', 'Export Matriks')}</span>
            </button>
          )}
        </div>

      </div>

      {/* Status Legend Component (with interactive highlight, TC-35) */}
      <StatusLegend
        activeCode={activeLegendCode}
        onSelectCode={setActiveLegendCode}
      />

      {/* Highest Alpa Quick Insight banner */}
      {highestAlpaDate && (
        <div className="flex items-center justify-between px-4 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-xs text-rose-900 dark:text-rose-200 animate-in fade-in">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              {t('attendancePage.highestAbsentDay', {
                day: `${highestAlpaDate.dayName}, ${highestAlpaDate.dateStr}`,
                count: highestAlpaDate.count,
                defaultValue: `Hari dengan alpa terbanyak bulan ini: ${highestAlpaDate.dayName}, ${highestAlpaDate.dateStr} (${highestAlpaDate.count} orang tidak hadir).`
              })}
            </span>
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 bg-rose-100 dark:bg-rose-900/60 px-2 py-0.5 rounded-md">
            {t('attendancePage.peakAbsent', 'Puncak Alpa')}
          </span>
        </div>
      )}

      {/* Main Grid Card */}
      <div className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-muted-foreground">
            <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
            <p className="text-xs font-medium">{t('attendancePage.matrixLoading', { days: dates.length || 31, defaultValue: `Menghitung matriks absensi ${dates.length || 31} hari...` })}</p>
          </div>
        ) : isError ? (
          <div className="py-16 text-center space-y-2">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
            <p className="text-xs font-bold text-foreground">{t('attendancePage.matrixError', 'Gagal memuat matriks absensi')}</p>
            <p className="text-[11px] text-muted-foreground">{error?.message || t('common.systemError', 'Terjadi kesalahan sistem')}</p>
            <button
              type="button"
              onClick={() => refetch()}
              className="mt-2 px-3 py-1.5 text-xs bg-blue-600 text-white rounded-lg font-semibold"
            >
              {t('common.retry', 'Coba Lagi')}
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="py-16 text-center text-muted-foreground space-y-1">
            <p className="text-xs font-bold text-foreground">{t('attendancePage.matrixEmpty', 'Tidak ada data absensi untuk filter ini')}</p>
            <p className="text-[11px]">{t('attendancePage.matrixEmptyHint', 'Coba pilih departemen lain atau kosongkan pencarian.')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[72vh] relative">
            <table className="w-full border-collapse text-xs select-none">
              
              {/* Sticky Table Header */}
              <thead className="sticky top-0 z-30 bg-secondary border-b border-border text-[11px]">
                <tr>
                  {/* Sticky NIK */}
                  <th className="sticky left-0 z-40 bg-secondary px-3 py-2 text-left font-bold text-foreground/80 w-24 border-r border-border shadow-xs">
                    NIK
                  </th>
                  {/* Sticky Nama */}
                  <th className="sticky left-24 z-40 bg-secondary px-3 py-2 text-left font-bold text-foreground/80 w-44 border-r border-border shadow-xs">
                    {t('printReport.employeeName', 'Nama Karyawan')}
                  </th>

                  {/* Date Columns 1..28/29/30/31 (TC-23) */}
                  {dates.map((d) => (
                    <th
                      key={d.dateStr}
                      className={`px-1 py-1.5 text-center min-w-[34px] border-r border-border/60 transition-colors ${
                        d.isToday
                          ? 'bg-blue-100/70 dark:bg-blue-900/40 text-blue-900 font-extrabold ring-1 ring-blue-500'
                          : d.isWeekend
                          ? 'bg-muted/70 text-muted-foreground font-semibold'
                          : 'text-foreground/80'
                      }`}
                      title={`${d.dayName}, ${d.dateStr} ${d.isToday ? `(${t('attendancePage.filterToday', 'Hari Ini')})` : ''}`}
                    >
                      <div className="text-[11px] leading-tight font-bold">{d.day}</div>
                      <div className="text-[9px] uppercase tracking-tighter opacity-70">{d.dayName}</div>
                    </th>
                  ))}

                  {/* Sticky Summary Columns on Right */}
                  <th className="sticky right-[230px] z-30 bg-secondary px-2 py-2 text-center font-bold text-emerald-700 w-12 border-l border-border">
                    ΣH
                  </th>
                  <th className="sticky right-[180px] z-30 bg-secondary px-2 py-2 text-center font-bold text-amber-700 w-12 border-r border-border">
                    ΣT
                  </th>
                  <th className="sticky right-[130px] z-30 bg-secondary px-2 py-2 text-center font-bold text-rose-700 w-12 border-r border-border">
                    ΣA
                  </th>
                  <th className="sticky right-[80px] z-30 bg-secondary px-2 py-2 text-center font-bold text-purple-700 w-12 border-r border-border">
                    ΣS/I/C
                  </th>
                  <th className="sticky right-[35px] z-30 bg-secondary px-2 py-2 text-center font-bold text-foreground/80 w-12 border-r border-border">
                    {t('attendancePage.late', 'Telat')}
                  </th>
                  <th className="sticky right-0 z-30 bg-secondary px-2 py-2 text-center font-bold text-blue-700 w-14 shadow-xs">
                    {t('attendancePage.presentPctShort', '% Hadir')}
                  </th>
                </tr>
              </thead>

              {/* Table Body */}
              <tbody className="divide-y divide-border/60">
                {rows.map((row, rowIdx) => (
                  <tr key={row.employeeId} className="hover:bg-accent/40 transition-colors group">
                    
                    {/* Sticky NIK */}
                    <td className="sticky left-0 z-20 bg-card group-hover:bg-accent/40 px-3 py-1.5 font-mono text-[11px] text-foreground/70 font-semibold border-r border-border shadow-xs">
                      {row.nik}
                    </td>

                    {/* Sticky Nama */}
                    <td className="sticky left-24 z-20 bg-card group-hover:bg-accent/40 px-3 py-1.5 font-medium text-foreground truncate max-w-[176px] border-r border-border shadow-xs">
                      <div className="truncate font-semibold text-xs">{row.name}</div>
                      <div className="text-[10px] text-muted-foreground truncate">{row.department}</div>
                    </td>

                    {/* Date Cells */}
                    {dates.map((d, dateIdx) => {
                      const dayCell = row.days[d.dateStr];
                      const code = dayCell ? dayCell.code : '-';
                      const legendItem = LEGEND_ITEMS.find(l => l.code === code);
                      
                      // Check if highlighted or dimmed by active legend filter (TC-35)
                      const isHighlighted = activeLegendCode && activeLegendCode === code;
                      const isDimmed = activeLegendCode && activeLegendCode !== code;

                      return (
                        <td
                          key={d.dateStr}
                          id={`cell-${rowIdx}-${dateIdx}`}
                          tabIndex={0}
                          onClick={() => handleCellClick(row, d, dayCell)}
                          onKeyDown={(e) => handleGridKeyDown(e, rowIdx, dateIdx, row, d, dayCell)}
                          className={`p-0 text-center border-r border-border/40 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all ${
                            d.isToday ? 'bg-blue-50/20' : d.isWeekend ? 'bg-muted/20' : ''
                          }`}
                          title={`${row.name} · ${d.dayName}, ${d.dateStr}: [${code}] ${legendItem?.label || ''}`}
                        >
                          <div className="w-full h-8 flex items-center justify-center p-0.5">
                            <span 
                              className={`w-6 h-6 rounded flex items-center justify-center font-bold text-[11px] transition-all ${
                                legendItem ? `${legendItem.bg} ${legendItem.text}` : 'text-muted-foreground'
                              } ${
                                isHighlighted
                                  ? 'ring-2 ring-blue-600 scale-110 font-black shadow-xs z-10'
                                  : isDimmed
                                  ? 'opacity-20 grayscale'
                                  : 'hover:scale-105'
                              }`}
                            >
                              {code}
                            </span>
                          </div>
                        </td>
                      );
                    })}

                    {/* Sticky Summary Columns on Right */}
                    <td className="sticky right-[230px] z-10 bg-card group-hover:bg-accent/40 px-2 py-1.5 text-center font-bold text-emerald-700 text-xs border-l border-border">
                      {row.summary.hadir}
                    </td>
                    <td className="sticky right-[180px] z-10 bg-card group-hover:bg-accent/40 px-2 py-1.5 text-center font-bold text-amber-700 text-xs border-r border-border">
                      {row.summary.telat}
                    </td>
                    <td className="sticky right-[130px] z-10 bg-card group-hover:bg-accent/40 px-2 py-1.5 text-center font-bold text-rose-700 text-xs border-r border-border">
                      {row.summary.alpa}
                    </td>
                    <td className="sticky right-[80px] z-10 bg-card group-hover:bg-accent/40 px-2 py-1.5 text-center font-bold text-purple-700 text-xs border-r border-border">
                      {row.summary.cutiIzin + row.summary.sakit}
                    </td>
                    <td className="sticky right-[35px] z-10 bg-card group-hover:bg-accent/40 px-2 py-1.5 text-center font-medium text-foreground/70 text-[11px] border-r border-border">
                      {row.summary.totalMenitTelat || 0}m
                    </td>
                    <td className="sticky right-0 z-10 bg-card group-hover:bg-accent/40 px-2 py-1.5 text-center font-bold text-xs shadow-xs">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        row.summary.rate >= 0.95
                          ? 'bg-emerald-100 text-emerald-800'
                          : row.summary.rate >= 0.85
                          ? 'bg-blue-100 text-blue-800'
                          : row.summary.rate >= 0.70
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}>
                        {(row.summary.rate * 100).toFixed(0)}%
                      </span>
                    </td>

                  </tr>
                ))}
              </tbody>

              {/* Bottom Daily Totals Row */}
              <tfoot className="sticky bottom-0 z-30 bg-secondary border-t-2 border-border text-[11px] font-bold">
                <tr>
                  <td colSpan={2} className="sticky left-0 z-40 bg-secondary px-3 py-2 text-right uppercase tracking-wider text-foreground/80 border-r border-border shadow-xs">
                    {t('attendancePage.totalDailyPresent', 'Total Hadir Harian')}:
                  </td>

                  {dates.map((d) => {
                    const tot = dailyTotals[d.dateStr] || { hadir: 0, alpa: 0 };
                    return (
                      <td
                        key={d.dateStr}
                        className={`px-1 py-1 text-center border-r border-border/40 ${
                          d.isToday ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-900' : ''
                        }`}
                      >
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-300">
                          {tot.hadir}
                        </span>
                        {tot.alpa > 0 && (
                          <span className="block text-[9px] text-rose-600 font-bold">
                            {tot.alpa}A
                          </span>
                        )}
                      </td>
                    );
                  })}

                  <td colSpan={6} className="bg-secondary px-3 py-2 text-center text-muted-foreground">
                    —
                  </td>
                </tr>
              </tfoot>

            </table>
          </div>
        )}
      </div>

      {/* Detail Popover Modal */}
      <MatrixCellPopover
        isOpen={isPopoverOpen}
        onClose={() => setIsPopoverOpen(false)}
        data={popoverData}
        onCorrect={onOpenCorrection}
      />
    </div>
  );
}
