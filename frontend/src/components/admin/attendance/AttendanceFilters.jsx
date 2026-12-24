import { useState, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { 
  Calendar, ArrowRight, Search, Loader2, RefreshCw, X, SlidersHorizontal, ChevronDown, ChevronUp
} from 'lucide-react';
import { attendanceAPI, settingsAPI } from '../../../services/api';
import MultiSelectFilter from '../../common/MultiSelectFilter';
import FilterChips from '../../common/FilterChips';

const toArray = (val) => {
  if (!val || val === 'All') return [];
  if (Array.isArray(val)) return val.map(s => String(s).trim()).filter(Boolean);
  return String(val).split(',').map(s => s.trim()).filter(Boolean);
};

const toCommaString = (arr) => {
  if (!arr || arr.length === 0) return '';
  return arr.join(',');
};

const AttendanceFilters = ({ onApply, isLoading, currentSearch, initialFilters }) => {
  const { t } = useTranslation();

  const ATTENDANCE_STATUS_OPTIONS = useMemo(() => [
    { value: 'HADIR', label: t('attendanceStatuses.HADIR.label', 'Hadir') },
    { value: 'TERLAMBAT', label: t('attendanceStatuses.TERLAMBAT.label', 'Terlambat') },
    { value: 'ALPA', label: t('attendanceStatuses.ALPA.filterLabel', 'Alpa / Tidak Hadir') },
    { value: 'TIDAK_LENGKAP', label: t('attendanceStatuses.TIDAK_LENGKAP.filterLabel', 'Tidak Lengkap (Lupa Finger Masuk/Keluar)') },
    { value: 'SAKIT', label: t('attendanceStatuses.SAKIT.label', 'Sakit') },
    { value: 'IZIN', label: t('attendanceStatuses.IZIN.label', 'Izin') },
    { value: 'CUTI', label: t('attendanceStatuses.CUTI.label', 'Cuti') },
    { value: 'DINAS', label: t('attendanceStatuses.DINAS.label', 'Dinas') },
    { value: 'LIBUR', label: t('attendanceStatuses.LIBUR.label', 'Libur') },
    { value: 'BELUM_ABSEN', label: t('attendanceStatuses.BELUM_ABSEN.label', 'Belum Absen') }
  ], [t]);

  const EMPLOYEE_STATUS_OPTIONS = useMemo(() => [
    { value: 'ACTIVE', label: t('attendancePage.empStatusActive', 'Karyawan Aktif') },
    { value: 'ON_LEAVE', label: t('attendancePage.empStatusOnLeave', 'Sedang Cuti') },
    { value: 'TERMINATED', label: t('attendancePage.empStatusTerminated', 'Sudah Keluar') }
  ], [t]);
  
  const [filterDate, setFilterDate] = useState(initialFilters?.period || 'Today');
  const [customStart, setCustomStart] = useState(initialFilters?.startDate || '');
  const [customEnd, setCustomEnd] = useState(initialFilters?.endDate || '');
  
  const [selectedDepts, setSelectedDepts] = useState(toArray(initialFilters?.dept));
  const [selectedSections, setSelectedSections] = useState(toArray(initialFilters?.section));
  const [selectedPositions, setSelectedPositions] = useState(toArray(initialFilters?.position));
  const [selectedStatuses, setSelectedStatuses] = useState(toArray(initialFilters?.status));
  const [selectedEmpStatuses, setSelectedEmpStatuses] = useState(toArray(initialFilters?.employeeStatus));
  const [selectedLocations, setSelectedLocations] = useState(toArray(initialFilters?.locationId));
  
  const [includeAbsent, setIncludeAbsent] = useState(initialFilters?.includeAbsent !== false);
  const [searchQuery, setSearchQuery] = useState(currentSearch || initialFilters?.search || '');

  const isFirstSearchMount = useRef(true);
  useEffect(() => {
    if (isFirstSearchMount.current) {
      isFirstSearchMount.current = false;
      return;
    }
    const timer = setTimeout(() => {
      if (searchQuery !== (initialFilters?.search || '')) {
        triggerApply({ search: searchQuery });
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Master options reactive params
  const [appliedOptionsParams, setAppliedOptionsParams] = useState({
    period: initialFilters?.period || 'Today',
    startDate: initialFilters?.startDate || '',
    endDate: initialFilters?.endDate || '',
    dept: toCommaString(selectedDepts),
    search: searchQuery,
  });

  useEffect(() => {
    if (initialFilters) {
      setFilterDate(initialFilters.period || 'Today');
      setCustomStart(initialFilters.startDate || '');
      setCustomEnd(initialFilters.endDate || '');
      setSelectedDepts(toArray(initialFilters.dept));
      setSelectedSections(toArray(initialFilters.section));
      setSelectedPositions(toArray(initialFilters.position));
      setSelectedStatuses(toArray(initialFilters.status));
      setSelectedEmpStatuses(toArray(initialFilters.employeeStatus));
      setSelectedLocations(toArray(initialFilters.locationId));
      setIncludeAbsent(initialFilters.includeAbsent !== false);
      if (initialFilters.search !== undefined) {
        setSearchQuery(initialFilters.search || '');
      }
      setAppliedOptionsParams({
        period: initialFilters.period || 'Today',
        startDate: initialFilters.startDate || '',
        endDate: initialFilters.endDate || '',
        dept: toCommaString(toArray(initialFilters.dept)),
        search: initialFilters.search || '',
      });
    }
  }, [initialFilters]);

  // Master options queries
  const { data: optionsData } = useQuery({
    queryKey: ['attendance-options-reactive', appliedOptionsParams],
    queryFn: () => attendanceAPI.getMasterOptions(appliedOptionsParams),
    staleTime: 30000,
  });

  const { data: locationsData } = useQuery({
    queryKey: ['locations'],
    queryFn: () => settingsAPI.getLocations(),
    staleTime: 60000,
  });

  const masterOptions = optionsData?.data || { departments: [], sections: [], positions: [], statuses: [] };
  const locations = locationsData?.data || [];

  // Options mapping
  const departmentOptions = useMemo(() => {
    return (masterOptions.departments || []).map(d => ({
      value: d.name,
      label: d.name
    }));
  }, [masterOptions.departments]);

  const sectionOptions = useMemo(() => {
    return (masterOptions.sections || []).map(s => ({
      value: s,
      label: s
    }));
  }, [masterOptions.sections]);

  const positionOptions = useMemo(() => {
    return (masterOptions.positions || []).map(p => ({
      value: p,
      label: p
    }));
  }, [masterOptions.positions]);

  const locationOptions = useMemo(() => {
    return (locations || []).map(l => ({
      value: String(l.id),
      label: l.name
    }));
  }, [locations]);

  // Handle trigger apply
  const triggerApply = (overrideObj = {}) => {
    const nextFilters = {
      page: 1,
      period: overrideObj.period !== undefined ? overrideObj.period : filterDate,
      startDate: overrideObj.startDate !== undefined ? overrideObj.startDate : customStart,
      endDate: overrideObj.endDate !== undefined ? overrideObj.endDate : customEnd,
      dept: toCommaString(overrideObj.depts !== undefined ? overrideObj.depts : selectedDepts),
      section: toCommaString(overrideObj.sections !== undefined ? overrideObj.sections : selectedSections),
      position: toCommaString(overrideObj.positions !== undefined ? overrideObj.positions : selectedPositions),
      status: toCommaString(overrideObj.statuses !== undefined ? overrideObj.statuses : selectedStatuses),
      employeeStatus: toCommaString(overrideObj.empStatuses !== undefined ? overrideObj.empStatuses : selectedEmpStatuses),
      locationId: toCommaString(overrideObj.locations !== undefined ? overrideObj.locations : selectedLocations),
      includeAbsent: overrideObj.includeAbsent !== undefined ? overrideObj.includeAbsent : includeAbsent,
      search: overrideObj.search !== undefined ? overrideObj.search : searchQuery
    };

    setAppliedOptionsParams({
      period: nextFilters.period,
      startDate: nextFilters.startDate,
      endDate: nextFilters.endDate,
      dept: nextFilters.dept,
      search: nextFilters.search
    });

    onApply(nextFilters);
  };

  // Periode Cepat & Auto-Trigger (Fase 3.1, TC-11)
  const handlePeriodChange = (period) => {
    setFilterDate(period);
    if (period !== 'Custom') {
      triggerApply({
        period,
        startDate: '',
        endDate: ''
      });
    }
  };

  // Handle Dept changes
  const handleDeptChange = (depts) => {
    setSelectedDepts(depts);
    triggerApply({ depts });
  };

  // Handle Section changes
  const handleSectionChange = (sections) => {
    setSelectedSections(sections);
    triggerApply({ sections });
  };

  // Handle Position changes
  const handlePositionChange = (positions) => {
    setSelectedPositions(positions);
    triggerApply({ positions });
  };

  // Handle Attendance Status changes
  const handleStatusChange = (statuses) => {
    setSelectedStatuses(statuses);
    triggerApply({ statuses });
  };

  // Handle Employee Status changes
  const handleEmpStatusChange = (empStatuses) => {
    setSelectedEmpStatuses(empStatuses);
    triggerApply({ empStatuses });
  };

  // Handle Location changes
  const handleLocationChange = (locations) => {
    setSelectedLocations(locations);
    triggerApply({ locations });
  };

  // Handle toggle include absent
  const handleToggleIncludeAbsent = (e) => {
    const newVal = e.target.checked;
    setIncludeAbsent(newVal);
    triggerApply({ includeAbsent: newVal });
  };

  // Handle Reset All
  const handleResetAll = () => {
    setFilterDate('Today');
    setCustomStart('');
    setCustomEnd('');
    setSelectedDepts([]);
    setSelectedSections([]);
    setSelectedPositions([]);
    setSelectedStatuses([]);
    setSelectedEmpStatuses([]);
    setSelectedLocations([]);
    setSearchQuery('');
    setIncludeAbsent(true);
    triggerApply({
      period: 'Today',
      startDate: '',
      endDate: '',
      depts: [],
      sections: [],
      positions: [],
      statuses: [],
      empStatuses: [],
      locations: [],
      search: '',
      includeAbsent: true
    });
  };

  // Build active chips list for FilterChips
  const activeChips = useMemo(() => {
    const chips = [];

    // Departemen chips
    selectedDepts.forEach(d => {
      chips.push({
        id: `dept-${d}`,
        label: `${t('attendancePage.department')}: ${d}`,
        onRemove: () => {
          const next = selectedDepts.filter(item => item !== d);
          setSelectedDepts(next);
          triggerApply({ depts: next });
        }
      });
    });

    // Section chips
    selectedSections.forEach(s => {
      chips.push({
        id: `sec-${s}`,
        label: `${t('attendancePage.section')}: ${s}`,
        onRemove: () => {
          const next = selectedSections.filter(item => item !== s);
          setSelectedSections(next);
          triggerApply({ sections: next });
        }
      });
    });

    // Position chips
    selectedPositions.forEach(p => {
      chips.push({
        id: `pos-${p}`,
        label: `${t('attendancePage.position')}: ${p}`,
        onRemove: () => {
          const next = selectedPositions.filter(item => item !== p);
          setSelectedPositions(next);
          triggerApply({ positions: next });
        }
      });
    });

    // Status chips
    selectedStatuses.forEach(st => {
      const match = ATTENDANCE_STATUS_OPTIONS.find(o => o.value === st);
      chips.push({
        id: `st-${st}`,
        label: `${t('attendancePage.status')}: ${match ? match.label : st}`,
        onRemove: () => {
          const next = selectedStatuses.filter(item => item !== st);
          setSelectedStatuses(next);
          triggerApply({ statuses: next });
        }
      });
    });

    // Employee Status chips
    selectedEmpStatuses.forEach(es => {
      const match = EMPLOYEE_STATUS_OPTIONS.find(o => o.value === es);
      chips.push({
        id: `es-${es}`,
        label: `${t('attendancePage.employeeStatusLabel', 'Status Karyawan')}: ${match ? match.label : es}`,
        onRemove: () => {
          const next = selectedEmpStatuses.filter(item => item !== es);
          setSelectedEmpStatuses(next);
          triggerApply({ empStatuses: next });
        }
      });
    });

    // Location chips
    selectedLocations.forEach(locId => {
      const match = locationOptions.find(o => o.value === locId);
      chips.push({
        id: `loc-${locId}`,
        label: `${t('attendancePage.branchLabel', 'Cabang')}: ${match ? match.label : locId}`,
        onRemove: () => {
          const next = selectedLocations.filter(item => item !== locId);
          setSelectedLocations(next);
          triggerApply({ locations: next });
        }
      });
    });

    // Search query chip
    if (searchQuery.trim()) {
      chips.push({
        id: `search-${searchQuery}`,
        label: `${t('common.search', 'Cari')}: "${searchQuery}"`,
        onRemove: () => {
          setSearchQuery('');
          triggerApply({ search: '' });
        }
      });
    }

    return chips;
  }, [
    selectedDepts, selectedSections, selectedPositions,
    selectedStatuses, selectedEmpStatuses, selectedLocations,
    locationOptions, searchQuery
  ]);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const advancedFilterCount =
    selectedSections.length +
    selectedPositions.length +
    selectedEmpStatuses.length +
    selectedLocations.length;

  return (
    <div className="bg-card p-3.5 border border-border shadow-2xs rounded-2xl space-y-3">
      {/* 1. Quick Period Row & Include Absent */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 min-w-max">
            <div className="w-7 h-7 rounded-lg bg-primary-soft flex items-center justify-center text-primary">
              <Calendar className="w-3.5 h-3.5" />
            </div>
            <label className="text-[10px] font-bold text-foreground/65 uppercase tracking-wider hidden sm:inline">
              {t('attendancePage.filterTimeRange')}:
            </label>
          </div>

          {/* Quick period buttons */}
          <div className="flex flex-wrap bg-secondary p-1 rounded-xl border border-border">
            {[
              { id: 'Today', label: t('attendancePage.filterToday', 'Hari Ini') },
              { id: '7 days', label: t('attendancePage.filterLast7Days', '7 Hari Terakhir') },
              { id: 'This Week', label: t('attendancePage.filterThisWeek', 'Minggu Ini') },
              { id: 'This Month', label: t('attendancePage.filterThisMonth', 'Bulan Ini') },
              { id: 'Last Month', label: t('attendancePage.filterLastMonth', 'Bulan Lalu') },
              { id: 'Custom', label: t('attendancePage.filterSelectDate', 'Pilih Tanggal') },
            ].map((period) => (
              <button
                key={period.id}
                type="button"
                onClick={() => handlePeriodChange(period.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                  filterDate === period.id 
                    ? 'bg-card text-primary shadow-2xs border border-border relative z-10' 
                    : 'text-foreground/65 hover:text-foreground hover:bg-card/50'
                }`}
              >
                {period.label}
              </button>
            ))}
          </div>

          {/* Custom Date Range Picker */}
          {filterDate === 'Custom' && (
            <div className="flex items-center gap-1.5 animate-in slide-in-from-left-4 duration-200">
              <input 
                type="date" 
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="bg-card border border-border rounded-xl px-2.5 py-1.5 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-primary shadow-2xs"
              />
              <ArrowRight className="w-3.5 h-3.5 text-foreground/40" />
              <input 
                type="date" 
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="bg-card border border-border rounded-xl px-2.5 py-1.5 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-primary shadow-2xs"
              />
              <button
                type="button"
                onClick={() => triggerApply()}
                className="px-3 py-1.5 bg-primary hover:bg-primary-dark text-primary-foreground text-xs font-bold rounded-xl transition-all shadow-2xs cursor-pointer"
              >
                {t('common.apply', 'Terapkan')}
              </button>
            </div>
          )}
        </div>

        {/* Toggle Show Absent */}
        <label className="inline-flex items-center gap-2 bg-secondary/70 hover:bg-secondary py-1.5 px-3 rounded-xl border border-border cursor-pointer select-none transition-all self-start lg:self-auto">
          <input 
            type="checkbox" 
            checked={includeAbsent}
            onChange={handleToggleIncludeAbsent}
            className="w-3.5 h-3.5 rounded text-primary focus:ring-primary border-border cursor-pointer"
          />
          <span className="text-[11px] font-semibold text-foreground/80">
            {t('attendancePage.showAbsentEmployees', 'Tampilkan Karyawan Belum/Tidak Absen')}
          </span>
        </label>
      </div>

      {/* 2. Tier 1 Core Filters (Search + Dept + Status + Advanced Toggle) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end bg-secondary/40 p-3 rounded-xl border border-border">
        {/* Search */}
        <div className="space-y-1 lg:col-span-4">
          <label className="text-[10px] font-bold text-foreground/65 uppercase tracking-wider ml-0.5">
            {t('attendancePage.filterSearch', 'Cari Karyawan')}
          </label>
          <div className="relative group">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-foreground/45 group-focus-within:text-primary transition-colors" />
            <input 
              type="text" 
              placeholder={t('attendancePage.placeholderSearch', 'Nama / NIK...')} 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && triggerApply({ search: searchQuery })}
              className="w-full bg-card border border-border rounded-xl pl-9 pr-7 py-2 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-primary transition-all placeholder:text-foreground/40 shadow-2xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  triggerApply({ search: '' });
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground p-0.5 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Departemen */}
        <div className="space-y-1 lg:col-span-3">
          <label className="text-[10px] font-bold text-foreground/65 uppercase tracking-wider ml-0.5">
            {t('attendancePage.department', 'Departemen')}
          </label>
          <MultiSelectFilter
            label={t('attendancePage.department', 'Departemen')}
            placeholder={t('attendancePage.searchDeptPlaceholder', 'Cari departemen...')}
            options={departmentOptions}
            selectedValues={selectedDepts}
            onChange={handleDeptChange}
          />
        </div>

        {/* Status Kehadiran */}
        <div className="space-y-1 lg:col-span-3">
          <label className="text-[10px] font-bold text-foreground/65 uppercase tracking-wider ml-0.5">
            {t('attendancePage.filterStatus', 'Status Kehadiran')}
          </label>
          <MultiSelectFilter
            label={t('attendancePage.attendanceLabel', 'Kehadiran')}
            placeholder={t('attendancePage.searchStatusPlaceholder', 'Cari status...')}
            options={ATTENDANCE_STATUS_OPTIONS}
            selectedValues={selectedStatuses}
            onChange={handleStatusChange}
          />
        </div>

        {/* Advanced Filter Toggle */}
        <div className="lg:col-span-2 flex items-end">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
              showAdvanced || advancedFilterCount > 0
                ? 'bg-primary-soft text-primary-soft-text border-primary-soft-border'
                : 'bg-card text-foreground/80 border-border hover:bg-secondary'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t('common.moreFilters', 'Filter Lain')}</span>
            {advancedFilterCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold leading-none">
                {advancedFilterCount}
              </span>
            )}
            {showAdvanced ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
          </button>
        </div>
      </div>

      {/* 2B. Tier 2 Collapsible Advanced Filters */}
      {showAdvanced && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end bg-secondary/25 p-3 rounded-xl border border-border/80 animate-in fade-in slide-in-from-top-1 duration-150">
          {/* Bagian */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-foreground/65 uppercase tracking-wider ml-0.5">
              {t('attendancePage.section', 'Bagian')}
            </label>
            <MultiSelectFilter
              label={t('attendancePage.section', 'Bagian')}
              placeholder={t('attendancePage.searchSectionPlaceholder', 'Cari bagian...')}
              options={sectionOptions}
              selectedValues={selectedSections}
              onChange={handleSectionChange}
            />
          </div>

          {/* Jabatan */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-foreground/65 uppercase tracking-wider ml-0.5">
              {t('attendancePage.position', 'Jabatan')}
            </label>
            <MultiSelectFilter
              label={t('attendancePage.position', 'Jabatan')}
              placeholder={t('attendancePage.searchPositionPlaceholder', 'Cari jabatan...')}
              options={positionOptions}
              selectedValues={selectedPositions}
              onChange={handlePositionChange}
            />
          </div>

          {/* Status Karyawan */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-foreground/65 uppercase tracking-wider ml-0.5">
              {t('attendancePage.employeeStatusLabel', 'Status Karyawan')}
            </label>
            <MultiSelectFilter
              label={t('attendancePage.employeeStatusLabel', 'Status Karyawan')}
              placeholder={t('attendancePage.selectStatusPlaceholder', 'Pilih status...')}
              options={EMPLOYEE_STATUS_OPTIONS}
              selectedValues={selectedEmpStatuses}
              onChange={handleEmpStatusChange}
            />
          </div>

          {/* Cabang / Lokasi */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-foreground/65 uppercase tracking-wider ml-0.5">
              {t('attendancePage.branchLocationLabel', 'Cabang / Lokasi')}
            </label>
            <MultiSelectFilter
              label={t('attendancePage.branchLabel', 'Cabang')}
              placeholder={t('attendancePage.searchBranchPlaceholder', 'Cari cabang...')}
              options={locationOptions}
              selectedValues={selectedLocations}
              onChange={handleLocationChange}
            />
          </div>
        </div>
      )}

      {/* 3. Filter Chips Bar (U.3) */}
      <FilterChips
        chips={activeChips}
        onResetAll={activeChips.length > 0 ? handleResetAll : null}
      />
    </div>
  );
};

export default AttendanceFilters;
