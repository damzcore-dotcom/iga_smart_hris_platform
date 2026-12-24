import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useLocation } from 'react-router-dom';
import { employeeAPI } from '../../services/api';
import {
  FileText, Search, Filter, ShieldCheck, ChevronLeft, ChevronRight, Loader2, Calendar, AlertCircle, Clock, Users, ArrowUpRight, Fingerprint, History, X
} from 'lucide-react';

const EmployeeContracts = ({ isReadOnly = false }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState(() => {
    return location.state?.filter || '';
  });
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;

  useEffect(() => {
    if (location.state?.filter) {
      // Clear state so reload/re-nav doesn't freeze the filter
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, navigate]);

  // Endpoint ringan khusus kontrak (PKWT/KONTRAK non-terminated) — payload jauh lebih kecil
  // daripada menarik seluruh karyawan lalu memfilter di browser.
  const { data: contractsData, isLoading } = useQuery({
    queryKey: ['contracts-summary'],
    queryFn: () => employeeAPI.getContractsSummary(),
    retry: 1,
  });
  const allEmployees = contractsData?.data || [];

  // Load master options for department filter
  const { data: optionsData } = useQuery({
    queryKey: ['master-options'],
    queryFn: () => employeeAPI.getMasterOptions()
  });
  const departments = optionsData?.data?.departments || [];

  // Filter only contract employees (KONTRAK or PKWT) who are not terminated
  const contractEmployees = allEmployees.filter(e => {
    const empStatus = (e.employmentStatus || '').toUpperCase();
    const s = (e.status || '').toUpperCase();
    const isContract = empStatus.includes('KONTRAK') || empStatus.includes('PKWT');
    const isOut = s === 'TERMINATED' || !!e.terminationDate || empStatus.includes('KELUAR') || empStatus.includes('OUT');
    return isContract && !isOut;
  });

  const now = new Date();
  now.setHours(0, 0, 0, 0);

  // Compute days left and alert level for each contract
  const employeesWithContractInfo = contractEmployees.map(emp => {
    let daysLeft = null;
    let alertLevel = 'unknown';

    if (emp.contractEnd) {
      const end = new Date(emp.contractEnd);
      end.setHours(0, 0, 0, 0);
      daysLeft = Math.ceil((end - now) / (1000 * 60 * 60 * 24));
      
      if (daysLeft <= 0) alertLevel = 'expired';
      else if (daysLeft <= 7) alertLevel = 'critical';
      else if (daysLeft <= 14) alertLevel = 'warning';
      else if (daysLeft <= 30) alertLevel = 'attention';
      else alertLevel = 'normal';
    }

    return {
      ...emp,
      daysLeft,
      alertLevel
    };
  });

  // Klasifikasi tunggal — dipakai sama persis oleh kartu statistik DAN filter agar tidak ada selisih.
  const isExpired = (e) => e.daysLeft !== null && e.daysLeft <= 0;
  const isCritical = (e) => e.daysLeft !== null && e.daysLeft > 0 && e.daysLeft <= 30;
  const isActive = (e) => e.daysLeft !== null && e.daysLeft > 30;
  const isUnknown = (e) => e.daysLeft === null; // kontrak tanpa tanggal akhir

  // Calculate statistics
  const totalContracts = employeesWithContractInfo.length;
  const expiredCount = employeesWithContractInfo.filter(isExpired).length;
  const criticalCount = employeesWithContractInfo.filter(isCritical).length;
  const activeCount = employeesWithContractInfo.filter(isActive).length;
  const unknownCount = employeesWithContractInfo.filter(isUnknown).length;

  // Filter logic
  const filtered = employeesWithContractInfo.filter(emp => {
    const matchesSearch = emp.name?.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          emp.employeeCode?.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesDept = !deptFilter || emp.dept === deptFilter;
    
    let matchesStatus = true;
    if (statusFilter === 'expired') {
      matchesStatus = isExpired(emp);
    } else if (statusFilter === 'critical') {
      matchesStatus = isCritical(emp);
    } else if (statusFilter === 'active') {
      matchesStatus = isActive(emp);
    } else if (statusFilter === 'unknown') {
      matchesStatus = isUnknown(emp);
    }

    return matchesSearch && matchesDept && matchesStatus;
  });

  // Pagination calculations
  const totalItems = filtered.length;
  const totalPages = Math.ceil(totalItems / PAGE_SIZE) || 1;
  const startIndex = (page - 1) * PAGE_SIZE;
  const paginatedEmployees = filtered.slice(startIndex, startIndex + PAGE_SIZE);

  // Clamp halaman bila filter mengecilkan hasil agar tidak menampilkan halaman kosong.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [totalPages, page]);

  const handleNavigateToEdit = (employeeCode) => {
    // Navigate to Employees page with state to auto-trigger the edit modal
    navigate('/admin/employees', { state: { editEmployeeCode: employeeCode, cameFrom: '/admin/contracts' } });
  };

  // ── Riwayat kontrak ──
  const [historyEmp, setHistoryEmp] = useState(null);
  const [historyData, setHistoryData] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const openHistory = async (emp) => {
    setHistoryEmp(emp);
    setHistoryLoading(true);
    setHistoryData([]);
    try {
      const res = await employeeAPI.getContractHistory(emp.dbId);
      if (res.success) setHistoryData(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      setHistoryLoading(false);
    }
  };
  const fmtDate = (d) => d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-';

  const getAlertBadgeStyles = (level) => {
    switch (level) {
      case 'expired':
        return 'bg-rose-50 border-rose-200 text-rose-600';
      case 'critical':
        return 'bg-rose-50/50 border-rose-100 text-rose-500 animate-pulse';
      case 'warning':
      case 'attention':
        return 'bg-amber-50 border-amber-200 text-amber-600';
      case 'unknown':
        return 'bg-secondary border-border text-foreground/70';
      default:
        return 'bg-emerald-50 border-emerald-200 text-emerald-600';
    }
  };

  const getAlertStatusLabel = (level, daysLeft) => {
    if (level === 'expired') return t('contracts.statusExpired');
    if (level === 'unknown' || daysLeft === null) return t('contracts.noEndDate', 'Belum Diatur');
    if (daysLeft <= 7) return `${t('contracts.statusCritical')} (${daysLeft} ${t('contracts.days')})`;
    if (daysLeft <= 30) return `${t('contracts.statusApproachingEnd')} (${daysLeft} ${t('contracts.days')})`;
    return `${t('contracts.statusActive')} (${daysLeft} ${t('contracts.days')})`;
  };

  return (
    <div className="space-y-8 pb-12 animate-in fade-in duration-500">
      <div className="print:hidden space-y-8">
        
        {/* 1. Page Header */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6 px-1">
          <div className="space-y-1">
            <div className="flex items-center gap-3 text-foreground/70">
              <div className="w-6 h-6 rounded-md bg-card border border-border flex items-center justify-center">
                <ShieldCheck className="w-3 h-3 text-foreground/50" />
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider">{t('employees.adminOversight')}</span>
              <div className="w-1 h-1 rounded-full bg-slate-300" />
              <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">{t('contracts.subtitle')}</span>
            </div>
            <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-4">
              {t('contracts.title')}
              <div className="px-3 py-1 rounded-lg bg-orange-50 border border-orange-100 text-orange-600 text-[10px] font-bold uppercase tracking-wider shadow-sm flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-pulse" />
                {t('contracts.monitoringSystem')}
              </div>
            </h1>
          </div>
          
          {!isReadOnly && (
            <button 
              type="button"
              onClick={() => navigate('/admin/employees')}
              className="inline-flex items-center gap-1.5 bg-card hover:bg-secondary px-4 py-2 rounded-xl text-xs font-semibold text-foreground/80 hover:text-foreground transition-all border border-border shadow-2xs active:scale-95 group cursor-pointer self-start xl:self-auto"
            >
              <ChevronLeft className="w-4 h-4 text-foreground/55 group-hover:-translate-x-0.5 transition-transform" />
              {t('contracts.backToEmployees')}
            </button>
          )}
        </div>

        {/* 2. Stats Dashboard */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 px-1">
          {/* Card 1: Total Kontrak */}
          <div 
            onClick={() => { setStatusFilter(''); setPage(1); }}
            className={`p-5 border rounded-2xl shadow-sm flex items-center justify-between transition-all group cursor-pointer active:scale-[0.98] ${
              statusFilter === '' 
                ? 'border-blue-500 bg-blue-50/20 ring-2 ring-blue-500/20' 
                : 'bg-card border-border hover:border-blue-300'
            }`}
          >
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('contracts.totalContractEmployees')}</span>
              <div className="text-2xl font-bold text-foreground tracking-tight">
                {totalContracts} <span className="text-xs text-foreground/70 font-medium">{t('employees.stats.people')}</span>
              </div>
              <p className="text-[10px] text-foreground/70 font-semibold uppercase tracking-wider">
                {t('contracts.pkwtStatus')}
              </p>
            </div>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center border transition-all shadow-sm ${
              statusFilter === ''
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-blue-50 text-blue-600 border-blue-100 group-hover:bg-blue-600 group-hover:text-white'
            }`}>
              <Users className="w-5 h-5" />
            </div>
          </div>

          {/* Card 2: Kontrak Aktif */}
          <div 
            onClick={() => { setStatusFilter(statusFilter === 'active' ? '' : 'active'); setPage(1); }}
            className={`p-5 border rounded-2xl shadow-sm flex items-center justify-between transition-all group cursor-pointer active:scale-[0.98] ${
              statusFilter === 'active' 
                ? 'border-emerald-500 bg-emerald-50/20 ring-2 ring-emerald-500/20' 
                : 'bg-card border-border hover:border-emerald-300'
            }`}
          >
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('contracts.activeSecure')}</span>
              <div className="text-2xl font-bold text-emerald-600 tracking-tight">
                {activeCount} <span className="text-xs text-foreground/70 font-medium">{t('employees.stats.people')}</span>
              </div>
              <p className="text-[10px] text-emerald-500 font-semibold uppercase tracking-wider">
                {t('contracts.expiresMore30Days')}
              </p>
            </div>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center border transition-all shadow-sm ${
              statusFilter === 'active'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-emerald-50 text-emerald-600 border-emerald-100 group-hover:bg-emerald-600 group-hover:text-white'
            }`}>
              <ShieldCheck className="w-5 h-5" />
            </div>
          </div>

          {/* Card 3: Hampir Habis */}
          <div 
            onClick={() => { setStatusFilter(statusFilter === 'critical' ? '' : 'critical'); setPage(1); }}
            className={`p-5 border rounded-2xl shadow-sm flex items-center justify-between transition-all group cursor-pointer active:scale-[0.98] ${
              statusFilter === 'critical' 
                ? 'border-orange-500 bg-orange-50/20 ring-2 ring-orange-500/20' 
                : 'bg-card border-border hover:border-orange-300'
            }`}
          >
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('contracts.expiringSoon')}</span>
              <div className="text-2xl font-bold text-orange-600 tracking-tight">
                {criticalCount} <span className="text-xs text-foreground/70 font-medium">{t('employees.stats.people')}</span>
              </div>
              <p className="text-[10px] text-orange-500 font-semibold uppercase tracking-wider">
                {t('contracts.expires30Days')}
              </p>
            </div>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center border transition-all shadow-sm ${
              statusFilter === 'critical'
                ? 'bg-orange-600 text-white border-orange-600'
                : 'bg-orange-50 text-orange-600 border-orange-100 group-hover:bg-orange-600 group-hover:text-white'
            }`}>
              <Clock className="w-5 h-5" />
            </div>
          </div>

          {/* Card 4: Expired */}
          <div 
            onClick={() => { setStatusFilter(statusFilter === 'expired' ? '' : 'expired'); setPage(1); }}
            className={`p-5 border rounded-2xl shadow-sm flex items-center justify-between transition-all group cursor-pointer active:scale-[0.98] ${
              statusFilter === 'expired' 
                ? 'border-rose-500 bg-rose-50/20 ring-2 ring-rose-500/20' 
                : 'bg-card border-border hover:border-rose-300'
            }`}
          >
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('contracts.expired')}</span>
              <div className="text-2xl font-bold text-rose-600 tracking-tight">
                {expiredCount} <span className="text-xs text-foreground/70 font-medium">{t('employees.stats.people')}</span>
              </div>
              <p className="text-[10px] text-rose-500 font-semibold uppercase tracking-wider">
                {t('contracts.mustRenew')}
              </p>
            </div>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center border transition-all shadow-sm ${
              statusFilter === 'expired'
                ? 'bg-rose-600 text-white border-rose-600'
                : 'bg-rose-50 text-rose-600 border-rose-100 group-hover:bg-rose-600 group-hover:text-white'
            }`}>
              <AlertCircle className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* 3. Filters */}
        <div className="bg-card p-6 border border-border rounded-2xl shadow-sm mb-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="space-y-2">
              <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('employees.filters.search')}</label>
              <div className="relative group">
                <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-foreground/50 group-focus-within:text-blue-500 transition-colors" />
                <input 
                  type="text" 
                  placeholder={t('contracts.searchPlaceholder')} 
                  className="w-full bg-secondary border border-border rounded-xl pl-11 pr-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 transition-all placeholder:text-foreground/50"
                  value={searchTerm}
                  onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('employees.filters.department')}</label>
              <div className="relative">
                <select 
                  value={deptFilter} 
                  onChange={e => { setDeptFilter(e.target.value); setPage(1); }} 
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 cursor-pointer appearance-none transition-all"
                >
                  <option value="">{t('employees.filters.allDepts')}</option>
                  {departments.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
                </select>
                <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
                  <Filter className="w-4 h-4 text-foreground/50" />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('contracts.alertStatus')}</label>
              <div className="relative">
                <select 
                  value={statusFilter} 
                  onChange={e => { setStatusFilter(e.target.value); setPage(1); }} 
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 cursor-pointer appearance-none transition-all"
                >
                  <option value="">{t('employees.filters.allStatus')}</option>
                  <option value="active">{t('contracts.statusActive')} (&gt; 30 {t('contracts.days')})</option>
                  <option value="critical">{t('contracts.expiringSoon')} (&lt;= 30 {t('contracts.days')})</option>
                  <option value="expired">{t('contracts.statusExpired')}</option>
                  {unknownCount > 0 && <option value="unknown">{t('contracts.noEndDate', 'Tanpa tanggal akhir')} ({unknownCount})</option>}
                </select>
                <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
                  <Filter className="w-4 h-4 text-foreground/50" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 4. Contracts Table */}
        <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
          <div className="overflow-auto min-h-[300px]">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-secondary border-b border-border text-[10px] font-bold text-foreground/70 uppercase tracking-wider">
                  {!isReadOnly && <th className="px-6 py-4 w-28 text-center">{t('employees.table.actions')}</th>}
                  <th className="px-6 py-4">{t('employees.table.nik')}</th>
                  <th className="px-6 py-4">{t('employees.table.name')}</th>
                  <th className="px-6 py-4">{t('employees.filters.department')}</th>
                  <th className="px-6 py-4">{t('employees.filters.position')}</th>
                  <th className="px-6 py-4">{t('contracts.contractDuration')}</th>
                  <th className="px-6 py-4 text-center">{t('contracts.startContract')}</th>
                  <th className="px-6 py-4 text-center">{t('contracts.endContract')}</th>
                  <th className="px-6 py-4 text-center">{t('contracts.daysLeft')}</th>
                  <th className="px-6 py-4">{t('contracts.alertStatus')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading ? (
                  <tr>
                    <td colSpan="10" className="text-center py-24">
                      <div className="flex flex-col items-center gap-4">
                        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                        <p className="text-xs text-foreground/70 font-semibold uppercase tracking-wider">{t('common.loading')}</p>
                      </div>
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan="10" className="text-center py-20 text-foreground/50 font-medium">
                      {t('contracts.noData', 'Tidak ada data kontrak yang cocok dengan filter.')}
                    </td>
                  </tr>
                ) : (
                  paginatedEmployees.map((emp) => (
                    <tr key={emp.dbId} className="hover:bg-secondary/50 transition-colors duration-200">
                      {!isReadOnly && (
                        <td className="px-6 py-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => handleNavigateToEdit(emp.employeeCode)}
                              className="px-3.5 py-1.5 bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white border border-blue-100 hover:border-blue-600 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
                            >
                              {t('contracts.editContractBtn')}
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => openHistory(emp)}
                              title={t('contracts.history', 'Riwayat kontrak')}
                              className="p-1.5 bg-card hover:bg-secondary text-foreground/50 hover:text-foreground border border-border rounded-lg transition-all shadow-sm cursor-pointer"
                            >
                              <History className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                      <td className="px-6 py-3 font-semibold text-xs text-foreground">
                        {!isReadOnly ? (
                          <span 
                            onClick={() => handleNavigateToEdit(emp.employeeCode)}
                            className="hover:text-blue-600 hover:underline cursor-pointer"
                          >
                            {emp.employeeCode}
                          </span>
                        ) : (
                          <span>{emp.employeeCode}</span>
                        )}
                      </td>
                      <td className="px-6 py-3 font-bold text-foreground">
                        {!isReadOnly ? (
                          <span 
                            onClick={() => handleNavigateToEdit(emp.employeeCode)}
                            className="hover:text-blue-600 hover:underline cursor-pointer"
                          >
                            {emp.name}
                          </span>
                        ) : (
                          <span>{emp.name}</span>
                        )}
                        <div className="text-[10px] text-foreground/50 font-medium normal-case">{emp.email || 'No Email'}</div>
                      </td>
                      <td className="px-6 py-3 text-xs text-foreground/80">{emp.dept || '-'}</td>
                      <td className="px-6 py-3 text-xs text-foreground/80">{emp.position || '-'}</td>
                      <td className="px-6 py-3 text-xs text-foreground/80">{emp.contractDuration || '-'}</td>
                      <td className="px-6 py-3 text-xs text-foreground/80 text-center font-medium font-mono">
                        {emp.joinDate ? new Date(emp.joinDate).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-'}
                      </td>
                      <td className="px-6 py-3 text-xs text-foreground/80 text-center font-medium font-mono">
                        {emp.contractEnd ? new Date(emp.contractEnd).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-'}
                      </td>
                      <td className="px-6 py-3 text-center">
                        <span className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] ${emp.daysLeft === null ? 'text-foreground/50 bg-secondary' : emp.daysLeft <= 0 ? 'text-rose-600 bg-rose-50' : emp.daysLeft <= 30 ? 'text-amber-600 bg-amber-50' : 'text-foreground/80 bg-secondary'}`}>
                          {emp.daysLeft !== null ? (emp.daysLeft <= 0 ? t('contracts.statusExpired') : `${emp.daysLeft} ${t('contracts.days')}`) : t('contracts.noEndDate', 'Tanpa tanggal')}
                        </span>
                      </td>
                      <td className="px-6 py-3">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-md border ${getAlertBadgeStyles(emp.alertLevel)}`}>
                          <Clock className="w-3 h-3" />
                          {getAlertStatusLabel(emp.alertLevel, emp.daysLeft)}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="px-6 py-4 border-t border-border bg-secondary flex items-center justify-between">
            <p className="text-xs text-foreground/70 font-medium">
              {t('contracts.showing')} <span className="font-bold text-foreground">{paginatedEmployees.length}</span> {t('contracts.of')} <span className="font-bold text-foreground">{totalItems}</span> {t('contracts.data')} | {t('contracts.page')} <span className="font-bold text-foreground">{page}</span> {t('contracts.of')} <span className="font-bold text-foreground">{totalPages}</span>
            </p>
            <div className="flex gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-border bg-card text-foreground/50 hover:text-foreground hover:bg-secondary disabled:opacity-30 transition-all cursor-pointer"
              >
                <ChevronRight className="w-4 h-4 rotate-180" />
              </button>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(p => p + 1)}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-border bg-card text-foreground/50 hover:text-foreground hover:bg-secondary disabled:opacity-30 transition-all cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

      </div>

      {/* Modal Riwayat Kontrak */}
      {historyEmp && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => setHistoryEmp(null)} />
          <div className="bg-card rounded-3xl w-full max-w-lg relative z-10 shadow-2xl animate-in fade-in zoom-in-95 duration-300 flex flex-col max-h-[80vh]">
            <div className="p-5 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <History className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground">{t('contracts.historyModal.title', 'Riwayat Kontrak')}</h3>
                  <p className="text-[11px] text-foreground/50">{historyEmp.name} · {historyEmp.employeeCode}</p>
                </div>
              </div>
              <button type="button" onClick={() => setHistoryEmp(null)} className="p-2 rounded-lg text-foreground/50 hover:bg-secondary transition-all">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {historyLoading ? (
                <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 animate-spin text-blue-600" /></div>
              ) : historyData.length === 0 ? (
                <div className="text-center py-10 space-y-2">
                  <FileText className="w-8 h-8 text-foreground/40 mx-auto" />
                  <p className="text-sm text-foreground/50">{t('contracts.historyModal.empty', 'Belum ada riwayat perpanjangan tercatat.')}</p>
                  <p className="text-[11px] text-foreground/50">{t('contracts.historyModal.emptyHint', 'Riwayat akan terisi otomatis saat tanggal akhir kontrak diubah lewat "Ubah Kontrak".')}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {historyData.map((h, idx) => (
                    <div key={h.id} className="relative pl-6 pb-3 border-l-2 border-border last:border-transparent">
                      <div className={`absolute -left-[7px] top-1 w-3 h-3 rounded-full border-2 border-white ${idx === 0 ? 'bg-primary' : 'bg-slate-300'}`} />
                      <div className="bg-secondary border border-border rounded-xl p-3">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className={`px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider ${h.action === 'NEW' ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-blue-50 text-blue-600 border border-blue-100'}`}>
                            {h.action === 'NEW' ? t('contracts.historyModal.newContract', 'Kontrak Baru') : t('contracts.historyModal.renewal', 'Perpanjangan')}
                          </span>
                          <span className="text-[10px] text-foreground/50">{new Date(h.createdAt).toLocaleString('id-ID')}</span>
                        </div>
                        <div className="text-xs text-foreground/80 grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono">
                          <span className="text-foreground/50">{t('contracts.historyModal.start', 'Mulai')}</span><span>{fmtDate(h.startDate)}</span>
                          {h.previousEndDate && (<><span className="text-foreground/50">{t('contracts.historyModal.oldEnd', 'Akhir lama')}</span><span className="line-through text-foreground/50">{fmtDate(h.previousEndDate)}</span></>)}
                          <span className="text-foreground/50">{t('contracts.historyModal.newEnd', 'Akhir baru')}</span><span className="font-bold text-foreground">{fmtDate(h.endDate)}</span>
                          {h.duration && (<><span className="text-foreground/50">{t('contracts.historyModal.duration', 'Durasi')}</span><span>{h.duration}</span></>)}
                        </div>
                        {h.createdBy && <p className="text-[10px] text-foreground/50 mt-1.5">Oleh: {h.createdBy}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EmployeeContracts;
