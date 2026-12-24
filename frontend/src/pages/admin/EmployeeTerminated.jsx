import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useLocation } from 'react-router-dom';
import { employeeAPI } from '../../services/api';
import { 
  UserMinus, Search, Filter, ChevronLeft, ChevronRight, Loader2, Calendar, AlertCircle, Clock, Users, ArrowUpRight, RotateCcw, AlertTriangle, FileSpreadsheet
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { writeFileWithDemo } from '../../utils/xlsxExport';
import { isTerminated, calculateTenure, categorizeTerminationReason } from '../../utils/statusUtils';
import { formatJakartaDate } from '../../utils/dateUtils';
import { toJakartaDateString, getJakartaTodayString } from '../../utils/dateUtils';

const EmployeeTerminated = ({ isReadOnly = false }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [page, setPage] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  const [rehireConfirmEmp, setRehireConfirmEmp] = useState(null);
  const PAGE_SIZE = 25;

  // Load all employees
  const { data: allEmployeesData, isLoading } = useQuery({
    queryKey: ['all-employees-terminated'],
    queryFn: () => employeeAPI.getAll({ limit: 10000, excludeBhl: true })
  });
  const allEmployees = allEmployeesData?.data || [];

  // Load master options for department filter
  const { data: optionsData } = useQuery({
    queryKey: ['master-options'],
    queryFn: () => employeeAPI.getMasterOptions()
  });
  const departments = optionsData?.data?.departments || [];

  // Filter only terminated employees (case-insensitive + terminationDate presence)
  const terminatedEmployees = allEmployees.filter(e => isTerminated(e));

  // Re-hire mutation
  const rehireMutation = useMutation({
    mutationFn: ({ id, data }) => employeeAPI.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['all-employees-terminated'] });
      queryClient.invalidateQueries({ queryKey: ['all-employees-biometrics'] });
      setRehireConfirmEmp(null);
      alert(t('terminatedPage.rehireSuccess'));
    },
    onError: (err) => {
      alert(err.message || t('terminatedPage.rehireError'));
    }
  });

  const handleRehire = (emp) => {
    const es = String(emp.employmentStatus || '').toUpperCase();
    const payload = {
      status: 'ACTIVE',
      terminationDate: null,
      terminationReason: null
    };
    if (es.includes('KELUAR') || es.includes('OUT')) {
      payload.employmentStatus = emp.contractEnd ? 'KONTRAK' : 'TETAP';
    }
    rehireMutation.mutate({ id: emp.dbId, data: payload });
  };

  // Calculate mutually-exclusive statistics via categorizeTerminationReason
  const totalOut = terminatedEmployees.length;
  const resignCount = terminatedEmployees.filter(e => categorizeTerminationReason(e.terminationReason) === 'Resign').length;
  const phkCount = terminatedEmployees.filter(e => categorizeTerminationReason(e.terminationReason) === 'PHK').length;
  const othersCount = Math.max(0, totalOut - resignCount - phkCount);

  // Filter logic
  const filtered = terminatedEmployees.filter(emp => {
    const matchesSearch = emp.name?.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          emp.employeeCode?.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesDept = !deptFilter || emp.dept === deptFilter;
    
    const cat = categorizeTerminationReason(emp.terminationReason);
    let matchesReason = true;
    if (reasonFilter === 'resign') {
      matchesReason = cat === 'Resign';
    } else if (reasonFilter === 'phk') {
      matchesReason = cat === 'PHK';
    } else if (reasonFilter === 'others') {
      matchesReason = cat !== 'Resign' && cat !== 'PHK';
    }

    return matchesSearch && matchesDept && matchesReason;
  });

  // Pagination calculations
  const totalItems = filtered.length;
  const totalPages = Math.ceil(totalItems / PAGE_SIZE) || 1;
  const startIndex = (page - 1) * PAGE_SIZE;
  const paginatedEmployees = filtered.slice(startIndex, startIndex + PAGE_SIZE);

  const handleExportToExcel = () => {
    setIsExporting(true);
    try {
      const lang = i18n.language || 'id';
      const isIndo = lang.startsWith('id');
      const isKo = lang.startsWith('ko');
      const isZh = lang.startsWith('zh');

      const headers = isIndo ? [
        'NIK', 'Nama Karyawan', 'Departemen', 'Jabatan', 'Bagian', 'Status',
        'Tanggal Masuk', 'Tanggal Keluar', 'Masa Kerja', 'Kategori Alasan', 'Alasan Keluar',
        'Keterangan', 'Email', 'No HP'
      ] : isKo ? [
        '사원번호', '사원명', '부서', '직급', '파트', '상태',
        '입사일', '퇴사일', '근속 기간', '퇴사 유형', '퇴사 사유',
        '비고', '이메일', '휴대폰 번호'
      ] : isZh ? [
        '工号', '员工姓名', '部门', '职位', '班组', '状态',
        '入职日期', '离职日期', '工龄', '原因分类', '离职原因',
        '备注', '邮箱', '手机号'
      ] : [
        'Employee ID', 'Employee Name', 'Department', 'Position', 'Section', 'Status',
        'Join Date', 'Termination Date', 'Tenure', 'Reason Category', 'Termination Reason',
        'Notes', 'Email', 'Phone Number'
      ];

      const terminatedLabel = isIndo ? 'Keluar' : isKo ? '퇴사' : isZh ? '离职' : 'Terminated';
      const rows = filtered.map(emp => [
        { t: 's', v: String(emp.employeeCode || emp.id || '') },
        emp.name || '',
        emp.dept || '',
        emp.position || '',
        emp.section || '',
        emp.status || terminatedLabel,
        emp.joinDate ? toJakartaDateString(new Date(emp.joinDate)) : '',
        emp.terminationDate ? toJakartaDateString(new Date(emp.terminationDate)) : '',
        calculateTenure(emp.joinDate, emp.terminationDate),
        categorizeTerminationReason(emp.terminationReason),
        emp.terminationReason || '',
        emp.notes || '',
        emp.email || '',
        emp.phone || ''
      ]);

      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      const wb = XLSX.utils.book_new();
      const sheetName = isIndo ? 'Karyawan_Keluar' : isKo ? '퇴사자_목록' : isZh ? '离职员工' : 'Terminated_Employees';
      const filePrefix = isIndo ? 'Data_Karyawan_Keluar' : isKo ? '퇴사자_데이터' : isZh ? '离职员工数据' : 'Terminated_Employees';
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
      writeFileWithDemo(wb, `${filePrefix}_${getJakartaTodayString()}.xlsx`);
    } catch (err) {
      alert(`${t('common.error', 'Gagal mengekspor data')}: ${err.message}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleNavigateToEdit = (employeeCode) => {
    navigate('/admin/employees', { state: { editEmployeeCode: employeeCode } });
  };

  return (
    <div className="space-y-8 pb-12 animate-in fade-in duration-500">
      <div className="print:hidden space-y-8">
        
        {/* 1. Page Header */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6 px-1">
          <div className="space-y-1">
            <div className="flex items-center gap-3 text-foreground/70">
              <div className="w-6 h-6 rounded-md bg-card border border-border flex items-center justify-center">
                <UserMinus className="w-3 h-3 text-foreground/50" />
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider">{t('employees.adminOversight')}</span>
              <div className="w-1 h-1 rounded-full bg-foreground/30" />
              <span className="text-[10px] font-bold text-rose-600 uppercase tracking-wider">{t('terminatedPage.subtitle')}</span>
            </div>
            <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-4">
              {t('terminatedPage.title')}
              <div className="px-3 py-1 rounded-lg bg-rose-50 border border-rose-100 text-rose-600 text-[10px] font-bold uppercase tracking-wider shadow-sm flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                {t('terminatedPage.monitoringSystem')}
              </div>
            </h1>
          </div>
          
          <div className="flex flex-wrap items-center gap-3">
            <button 
              onClick={handleExportToExcel}
              disabled={isExporting || filtered.length === 0}
              className="flex items-center gap-2 bg-card hover:bg-secondary px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider text-foreground/80 hover:text-foreground transition-all border border-border shadow-sm active:scale-95 disabled:opacity-50 group"
            >
              {isExporting ? (
                <Loader2 className="w-4 h-4 text-rose-600 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4 text-rose-600 group-hover:scale-110 transition-transform" />
              )}
              {t('employees.exportExcel')}
            </button>

            {!isReadOnly && (
              <button 
                type="button"
                onClick={() => navigate('/admin/employees')}
                className="inline-flex items-center gap-1.5 bg-card hover:bg-secondary px-4 py-2 rounded-xl text-xs font-semibold text-foreground/80 hover:text-foreground transition-all border border-border shadow-2xs active:scale-95 group cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4 text-foreground/55 group-hover:-translate-x-0.5 transition-transform" />
                {t('terminatedPage.backToEmployees')}
              </button>
            )}
          </div>
        </div>

        {/* 2. Stats Dashboard */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 px-1">
          {/* Card 1: Total Out */}
          <div 
            onClick={() => { setReasonFilter(''); setPage(1); }}
            className={`p-5 border rounded-2xl shadow-sm flex items-center justify-between transition-all group cursor-pointer active:scale-[0.98] ${
              reasonFilter === '' 
                ? 'border-rose-500 bg-rose-50/20 ring-2 ring-rose-500/20' 
                : 'bg-card border-border hover:border-rose-300'
            }`}
          >
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('terminatedPage.totalTerminated')}</span>
              <div className="text-2xl font-bold text-foreground tracking-tight">
                {totalOut} <span className="text-xs text-foreground/70 font-medium">{t('employees.stats.people')}</span>
              </div>
              <p className="text-[10px] text-foreground/70 font-semibold uppercase tracking-wider">
                {t('terminatedPage.descTotal')}
              </p>
            </div>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center border transition-all shadow-sm ${
              reasonFilter === ''
                ? 'bg-rose-600 text-white border-rose-600'
                : 'bg-rose-50 text-rose-600 border-rose-100 group-hover:bg-rose-600 group-hover:text-white'
            }`}>
              <Users className="w-5 h-5" />
            </div>
          </div>

          {/* Card 2: Resigned */}
          <div 
            onClick={() => { setReasonFilter(reasonFilter === 'resign' ? '' : 'resign'); setPage(1); }}
            className={`p-5 border rounded-2xl shadow-sm flex items-center justify-between transition-all group cursor-pointer active:scale-[0.98] ${
              reasonFilter === 'resign' 
                ? 'border-amber-500 bg-amber-50/20 ring-2 ring-amber-500/20' 
                : 'bg-card border-border hover:border-amber-300'
            }`}
          >
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('terminatedPage.resignedCount')}</span>
              <div className="text-2xl font-bold text-amber-600 tracking-tight">
                {resignCount} <span className="text-xs text-foreground/70 font-medium">{t('employees.stats.people')}</span>
              </div>
              <p className="text-[10px] text-amber-500 font-semibold uppercase tracking-wider">
                {t('terminatedPage.descResign')}
              </p>
            </div>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center border transition-all shadow-sm ${
              reasonFilter === 'resign'
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-amber-50 text-amber-600 border-amber-100 group-hover:bg-amber-600 group-hover:text-white'
            }`}>
              <UserMinus className="w-5 h-5" />
            </div>
          </div>

          {/* Card 3: PHK */}
          <div 
            onClick={() => { setReasonFilter(reasonFilter === 'phk' ? '' : 'phk'); setPage(1); }}
            className={`p-5 border rounded-2xl shadow-sm flex items-center justify-between transition-all group cursor-pointer active:scale-[0.98] ${
              reasonFilter === 'phk' 
                ? 'border-rose-500 bg-rose-50/20 ring-2 ring-rose-500/20' 
                : 'bg-card border-border hover:border-rose-300'
            }`}
          >
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('terminatedPage.firedCount')}</span>
              <div className="text-2xl font-bold text-rose-600 tracking-tight">
                {phkCount} <span className="text-xs text-foreground/70 font-medium">{t('employees.stats.people')}</span>
              </div>
              <p className="text-[10px] text-rose-500 font-semibold uppercase tracking-wider">
                {t('terminatedPage.descFired')}
              </p>
            </div>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center border transition-all shadow-sm ${
              reasonFilter === 'phk'
                ? 'bg-rose-600 text-white border-rose-600'
                : 'bg-rose-50 text-rose-600 border-rose-100 group-hover:bg-rose-600 group-hover:text-white'
            }`}>
              <AlertCircle className="w-5 h-5" />
            </div>
          </div>

          {/* Card 4: Selesai Kontrak/Training */}
          <div 
            onClick={() => { setReasonFilter(reasonFilter === 'others' ? '' : 'others'); setPage(1); }}
            className={`p-5 border rounded-2xl shadow-sm flex items-center justify-between transition-all group cursor-pointer active:scale-[0.98] ${
              reasonFilter === 'others' 
                ? 'border-primary bg-secondary/20 ring-2 ring-primary/20' 
                : 'bg-card border-border hover:border-border'
            }`}
          >
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider">{t('terminatedPage.othersCount')}</span>
              <div className="text-2xl font-bold text-foreground/80 tracking-tight">
                {othersCount} <span className="text-xs text-foreground/70 font-medium">{t('employees.stats.people')}</span>
              </div>
              <p className="text-[10px] text-foreground/70 font-semibold uppercase tracking-wider">
                {t('terminatedPage.descOthers')}
              </p>
            </div>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center border transition-all shadow-sm ${
              reasonFilter === 'others'
                ? 'bg-primary text-white border-primary'
                : 'bg-secondary text-foreground/70 border-border group-hover:bg-primary group-hover:text-white'
            }`}>
              <Clock className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* 3. Filters */}
        <div className="bg-card p-6 border border-border rounded-2xl shadow-sm mb-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="space-y-2">
              <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('employees.filters.search')}</label>
              <div className="relative group">
                <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-foreground/50 group-focus-within:text-rose-500 transition-colors" />
                <input 
                  type="text" 
                  placeholder={t('terminatedPage.searchPlaceholder')} 
                  className="w-full bg-secondary border border-border rounded-xl pl-11 pr-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-300 transition-all placeholder:text-foreground/50"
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
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-300 cursor-pointer appearance-none transition-all"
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
              <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('terminatedPage.reasonCategory')}</label>
              <div className="relative">
                <select 
                  value={reasonFilter} 
                  onChange={e => { setReasonFilter(e.target.value); setPage(1); }} 
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-300 cursor-pointer appearance-none transition-all"
                >
                  <option value="">{t('terminatedPage.allCategories')}</option>
                  <option value="resign">{t('terminatedPage.catResign')}</option>
                  <option value="phk">{t('terminatedPage.catFired')}</option>
                  <option value="others">{t('terminatedPage.catOthers')}</option>
                </select>
                <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
                  <Filter className="w-4 h-4 text-foreground/50" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 4. Terminated Table */}
        <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
          <div className="overflow-auto min-h-[300px]">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-secondary border-b border-border text-[10px] font-bold text-foreground/70 uppercase tracking-wider">
                  {!isReadOnly && <th className="px-6 py-4 w-44 text-center">{t('employees.table.actions')}</th>}
                  <th className="px-6 py-4">{t('employees.table.nik')}</th>
                  <th className="px-6 py-4">{t('employees.table.name')}</th>
                  <th className="px-6 py-4">{t('employees.filters.department')}</th>
                  <th className="px-6 py-4">{t('employees.filters.position')}</th>
                  <th className="px-6 py-4 text-center">{t('employees.table.joinDate')}</th>
                  <th className="px-6 py-4 text-center">{t('employees.table.terminationDate')}</th>
                  <th className="px-6 py-4 text-center">{t('employees.terminated.tenure', 'Masa Kerja')}</th>
                  <th className="px-6 py-4">{t('employees.table.terminationReason')}</th>
                  <th className="px-6 py-4">{t('employees.table.notes')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading ? (
                  <tr>
                    <td colSpan="10" className="text-center py-24">
                      <div className="flex flex-col items-center gap-4">
                        <Loader2 className="w-8 h-8 animate-spin text-rose-600" />
                        <p className="text-xs text-foreground/70 font-semibold uppercase tracking-wider">{t('common.loading')}</p>
                      </div>
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan="10" className="text-center py-20 text-foreground/50 font-medium">
                      {t('terminatedPage.noData')}
                    </td>
                  </tr>
                ) : (
                  paginatedEmployees.map((emp) => (
                    <tr key={emp.dbId} className="hover:bg-secondary/50 transition-colors duration-200">
                      {!isReadOnly && (
                        <td className="px-6 py-3 text-center">
                          <div className="flex items-center gap-2 justify-center">
                            <button 
                              onClick={() => handleNavigateToEdit(emp.employeeCode)} 
                              className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white border border-blue-100 hover:border-blue-600 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-all shadow-sm cursor-pointer"
                            >
                              {t('terminatedPage.editInfo')}
                            </button>
                            <button 
                              onClick={() => setRehireConfirmEmp(emp)}
                              className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-600 text-emerald-600 hover:text-white border border-emerald-100 hover:border-emerald-600 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-all shadow-sm flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              {t('terminatedPage.rehire')}
                            </button>
                          </div>
                        </td>
                      )}
                      <td className="px-6 py-3 font-semibold text-xs text-foreground">
                        {!isReadOnly ? (
                          <span 
                            onClick={() => handleNavigateToEdit(emp.employeeCode)}
                            className="hover:text-rose-600 hover:underline cursor-pointer"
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
                            className="hover:text-rose-600 hover:underline cursor-pointer"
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
                      <td className="px-6 py-3 text-xs text-foreground/80 text-center font-medium font-mono">
                        {emp.joinDate ? formatJakartaDate(emp.joinDate) : '-'}
                      </td>
                      <td className="px-6 py-3 text-xs text-rose-600 text-center font-bold font-mono">
                        {emp.terminationDate ? formatJakartaDate(emp.terminationDate) : '-'}
                      </td>
                      <td className="px-6 py-3 text-xs text-foreground/80 text-center font-medium">
                        {calculateTenure(emp.joinDate, emp.terminationDate)}
                      </td>
                      <td className="px-6 py-3 text-xs font-semibold text-foreground">
                        <span className="px-2.5 py-0.5 rounded font-bold text-[10px] text-rose-600 bg-rose-50 border border-rose-100">
                          {emp.terminationReason || t('terminatedPage.notSpecified')}
                        </span>
                      </td>
                      <td className="px-6 py-3 text-xs text-foreground/70 max-w-xs truncate">{emp.notes || '-'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="px-6 py-4 border-t border-border bg-secondary flex items-center justify-between">
            <p className="text-xs text-foreground/70 font-medium" dangerouslySetInnerHTML={{ __html: t('employees.table.showing', { count: totalItems, page, total: totalPages }) }} />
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

      {/* Confirmation Modal for Re-hire */}
      {rehireConfirmEmp && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card rounded-2xl max-w-md w-full p-6 shadow-xl border border-border animate-in zoom-in-95 duration-300">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6 text-emerald-600" />
              </div>
              <div className="space-y-2">
                <h3 className="text-lg font-bold text-foreground">{t('terminatedPage.rehireModalTitle')}</h3>
                <p className="text-sm text-foreground/70 leading-relaxed">
                  {t('terminatedPage.rehireConfirmText', { name: rehireConfirmEmp.name, nik: rehireConfirmEmp.employeeCode })}
                </p>
                <p className="text-xs text-foreground/50 leading-relaxed">
                  {t('terminatedPage.rehireWarningText')}
                </p>
              </div>
            </div>
            
            <div className="flex items-center justify-end gap-3 mt-6">
              <button 
                onClick={() => setRehireConfirmEmp(null)}
                className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-foreground/70 hover:text-foreground hover:bg-secondary border border-border rounded-xl transition-all cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button 
                onClick={() => handleRehire(rehireConfirmEmp)}
                disabled={rehireMutation.isPending}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all shadow-md hover:shadow-lg disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
              >
                {rehireMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                {t('terminatedPage.actionRehire')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EmployeeTerminated;
