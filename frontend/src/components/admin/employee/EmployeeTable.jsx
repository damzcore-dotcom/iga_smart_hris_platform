import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useLocation } from 'react-router-dom';
import { 
  ChevronUp, ChevronDown, Loader2, Printer, Trash2, Fingerprint, ScanFace, Clock, ChevronRight, Calendar, Eye, ListFilter, Edit3
} from 'lucide-react';
import ActionDropdown from '../../common/ActionDropdown';
import { getFileUrl } from '../../../services/api';
import { isTerminated } from '../../../utils/statusUtils';
import { formatJakartaDate } from '../../../utils/dateUtils';
import { useTheme } from '../../../contexts/ThemeContext';
import { useEditorialInspector } from '../../../contexts/EditorialInspectorContext';

const EmployeeTable = ({
  isReadOnly = false,
  isLoading,
  filteredEmployees = [],
  sortConfig,
  handleSort,
  handleEditEmployee,
  setPrintIDCardEmp,
  handleDeleteEmployee,
  deleteMutationPending = false,
  page,
  totalPages,
  totalEmployees,
  setPage
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { isEditorial } = useTheme();
  const { inspectedEmployee, openInspector, autoOpenInspector } = useEditorialInspector();

  useEffect(() => {
    if (isEditorial && filteredEmployees.length > 0 && !inspectedEmployee) {
      autoOpenInspector(filteredEmployees[0]);
    }
  }, [isEditorial, filteredEmployees, inspectedEmployee, autoOpenInspector]);
  // Mode tampilan: 'compact' (Ringkas untuk Atasan/Eksekutif) vs 'full' (Lengkap 39 kolom HRD)
  const [viewMode, setViewMode] = useState('compact');
  const isCompact = viewMode === 'compact';

  const handleViewAttendance = (emp) => {
    const code = emp.id || emp.employeeCode || emp.name;
    const basePath = location.pathname.startsWith('/director')
      ? '/director/attendance'
      : location.pathname.startsWith('/manager')
        ? '/manager/attendance'
        : '/admin/attendance';
    navigate(`${basePath}?search=${encodeURIComponent(code)}&period=This%20Month`);
  };

  return (
    <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
      {/* Bar Kontrol Tampilan Ringkas (Atasan) vs Lengkap (HRD) */}
      <div className="px-5 py-2.5 bg-secondary/60 border-b border-border flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground/70">
          <ListFilter className="w-4 h-4 text-primary" />
          <span>{t('employees.table.tableMode', 'Mode Tabel:')}</span>
          <span className="text-foreground">{isCompact ? t('employees.table.modeCompactDesc', 'Ringkas (Fokus Jabatan, Departemen & Kehadiran)') : t('employees.table.modeFullDesc', 'Lengkap (Seluruh Biodata & Dokumen HRD)')}</span>
        </div>
        <div className="flex bg-card p-1 rounded-xl border border-border text-[10px] font-bold uppercase tracking-wider">
          <button
            type="button"
            onClick={() => setViewMode('compact')}
            className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
              isCompact ? 'bg-primary text-primary-foreground shadow-2xs' : 'text-foreground/70 hover:text-foreground'
            }`}
          >
            {t('employees.table.compactBtn', 'Tampilan Ringkas (Atasan)')}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('full')}
            className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
              !isCompact ? 'bg-primary text-primary-foreground shadow-2xs' : 'text-foreground/70 hover:text-foreground'
            }`}
          >
            {t('employees.table.fullBtn', 'Tampilan Lengkap (HRD)')}
          </button>
        </div>
      </div>

      <div className="overflow-auto min-h-[400px] max-h-[65vh]">
        <table className={`w-full text-left whitespace-nowrap ${isCompact ? 'min-w-[1350px]' : 'min-w-[2800px]'} border-separate border-spacing-0`}>
          <thead className="sticky top-0 z-20 bg-secondary">
            <tr>
              <th 
                className="px-4 py-3.5 sticky left-0 z-30 w-[125px] min-w-[125px] bg-secondary border-b border-r border-border text-center cursor-pointer hover:bg-secondary transition-colors group"
                onClick={() => handleSort('employeeCode')}
              >
                <div className="flex items-center justify-center gap-1.5">
                  <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('employees.table.nik')}</span>
                  {sortConfig.key === 'employeeCode' ? (
                    sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3 text-primary" /> : <ChevronDown className="w-3 h-3 text-primary" />
                  ) : (
                    <ChevronDown className="w-3 h-3 text-foreground/40 opacity-0 group-hover:opacity-100 transition-opacity" />
                  )}
                </div>
              </th>
              <th 
                className="px-4 py-3.5 sticky left-[125px] z-30 min-w-[210px] bg-secondary border-b border-r border-border shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)] cursor-pointer hover:bg-secondary transition-colors group"
                onClick={() => handleSort('name')}
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('employees.table.name')}</span>
                  {sortConfig.key === 'name' ? (
                    sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3 text-primary" /> : <ChevronDown className="w-3 h-3 text-primary" />
                  ) : (
                    <ChevronDown className="w-3 h-3 text-foreground/40 opacity-0 group-hover:opacity-100 transition-opacity" />
                  )}
                </div>
              </th>
              <th className="px-4 py-3.5 border-b border-border">
                <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider text-center block">{t('employees.table.fingerprint')}</span>
              </th>
              <th className="px-6 py-4 border-b border-border">
                <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider text-center block">{t('employees.table.photo')}</span>
              </th>
              <th className="px-6 py-4 border-b border-border">
                <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('employees.table.status')}</span>
              </th>
              <th className="px-6 py-4 border-b border-border">
                <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('employees.table.leaveQuota')}</span>
              </th>
              <th className="px-6 py-4 border-b border-border">
                <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('employees.table.faceDetect')}</span>
              </th>
              <th className="px-6 py-4 border-b border-border">
                <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('employees.table.shift')}</span>
              </th>
              <th className="px-6 py-4 border-b border-border">
                <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('employees.table.grade')}</span>
              </th>
              <th 
                className="px-6 py-4 border-b border-border cursor-pointer hover:bg-secondary transition-colors group"
                onClick={() => handleSort('position')}
              >
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('common.position')}</span>
                  {sortConfig.key === 'position' ? (
                    sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3 text-blue-600" /> : <ChevronDown className="w-3 h-3 text-blue-600" />
                  ) : (
                    <ChevronDown className="w-3 h-3 text-foreground/40 opacity-0 group-hover:opacity-100 transition-opacity" />
                  )}
                </div>
              </th>
              <th 
                className="px-6 py-4 border-b border-border cursor-pointer hover:bg-secondary transition-colors group"
                onClick={() => handleSort('section')}
              >
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('common.section')}</span>
                  {sortConfig.key === 'section' ? (
                    sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3 text-blue-600" /> : <ChevronDown className="w-3 h-3 text-blue-600" />
                  ) : (
                    <ChevronDown className="w-3 h-3 text-foreground/40 opacity-0 group-hover:opacity-100 transition-opacity" />
                  )}
                </div>
              </th>
              <th 
                className="px-6 py-4 border-b border-border cursor-pointer hover:bg-secondary transition-colors group"
                onClick={() => handleSort('dept')}
              >
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('common.department')}</span>
                  {sortConfig.key === 'dept' ? (
                    sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3 text-blue-600" /> : <ChevronDown className="w-3 h-3 text-blue-600" />
                  ) : (
                    <ChevronDown className="w-3 h-3 text-foreground/40 opacity-0 group-hover:opacity-100 transition-opacity" />
                  )}
                </div>
              </th>
              <th className="px-6 py-4 border-b border-border">
                <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.empStatus')}</span>
              </th>
              <th className="px-6 py-4 border-b border-border">
                <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.contract')}</span>
              </th>
              <th className="px-6 py-4 border-b border-border">
                <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.joinDate')}</span>
              </th>
              <th className="px-6 py-4 border-b border-border">
                <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.contractEnd')}</span>
              </th>
              <th className="px-6 py-4 border-b border-border">
                <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.terminationDate')}</span>
              </th>
              <th className="px-6 py-4 border-b border-border">
                <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.terminationReason')}</span>
              </th>
              {!isCompact && (
                <>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.bpjsTk')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.bpjsKes')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.npwp')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.ptkp')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.maritalStatus')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.kkNumber')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.ktpNumber')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.birthDate')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.birthPlace')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.address')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.education')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.major')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.religion')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.phone')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider text-center block">{t('employees.table.children')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.fatherName')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.motherName')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.spouseName')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.emergencyContact')}</span>
                  </th>
                  <th className="px-6 py-4 border-b border-border">
                    <span className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider">{t('employees.table.notes')}</span>
                  </th>
                </>
              )}
              <th className="px-4 py-3.5 sticky right-0 z-30 bg-secondary border-b border-l border-border shadow-[-4px_0_10px_-6px_rgba(0,0,0,0.1)] text-center">
                <span className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('employees.table.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={39} className="text-center py-24">
                  <div className="flex flex-col items-center gap-4">
                    <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                    <p className="text-xs text-foreground/70 font-semibold uppercase tracking-wider">{t('employees.table.loadingData')}</p>
                  </div>
                </td>
              </tr>
            ) : filteredEmployees.length === 0 ? (
              <tr>
                <td colSpan={39} className="text-center py-24">
                  <p className="text-foreground/50 text-sm font-semibold uppercase tracking-wider">{t('employees.table.noData', 'Tidak ada data karyawan ditemukan')}</p>
                </td>
              </tr>
            ) : filteredEmployees.map((emp) => (
              <tr
                key={emp.dbId}
                onClick={() => {
                  if (isEditorial) openInspector(emp);
                }}
                className={`group transition-colors duration-200 ${
                  isEditorial ? 'cursor-pointer hover:bg-secondary/60' : 'hover:bg-blue-50/50'
                } ${isTerminated(emp) ? 'opacity-80 bg-slate-50/60 dark:bg-slate-900/40' : ''} ${
                  isEditorial && inspectedEmployee && inspectedEmployee.employeeCode && inspectedEmployee.employeeCode === (emp.employeeCode || emp.id)
                    ? 'editorial-row-selected'
                    : ''
                }`}
              >
                <td className="px-4 py-3 sticky left-0 z-10 w-[125px] min-w-[125px] bg-card group-hover:bg-secondary/80 transition-colors border-r border-border text-center text-xs font-mono font-semibold text-foreground">
                  {emp.id}
                </td>
                <td className="px-4 py-3 sticky left-[125px] z-10 min-w-[210px] bg-card group-hover:bg-secondary/80 transition-colors border-r border-border shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)]">
                  <div className="flex flex-col min-w-[180px]">
                    <span className="text-sm font-bold text-foreground truncate">{emp.name || t('common.unknown', 'Tidak Diketahui')}</span>
                    <span className="text-[10px] text-foreground/50 font-medium truncate">{emp.email || t('employees.table.noEmail', 'Tidak Ada Email')}</span>
                  </div>
                </td>
                <td className="px-4 py-3 border-r border-border text-center">
                  {emp.fingerPrintId ? (
                     <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 rounded-md border border-emerald-200">
                       <Fingerprint className="w-3 h-3" /> {emp.fingerPrintId}
                     </span>
                  ) : (
                     <span className="text-xs font-bold text-foreground/50 bg-secondary px-2 py-1 rounded-md">-</span>
                  )}
                </td>
                <td className="px-6 py-3 text-center">
                  <div className="w-10 h-10 rounded-full border-2 border-white shadow-sm overflow-hidden bg-border flex items-center justify-center mx-auto">
                    {(emp.profilePhoto || emp.facePhoto) ? (
                      <img src={getFileUrl(emp.profilePhoto || emp.facePhoto)} alt={emp.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xs font-bold text-foreground/50">
                        {emp.name ? emp.name.charAt(0).toUpperCase() : '?'}
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-6 py-3">
                  <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border transition-all ${
                    (emp.status || '').toUpperCase() === 'ACTIVE' ? 'bg-emerald-50 text-emerald-600 border-emerald-200' :
                    (emp.status || '').toUpperCase() === 'ON_LEAVE' || (emp.status || '').toUpperCase() === 'ON LEAVE' ? 'bg-amber-50 text-amber-600 border-amber-200' :
                    'bg-rose-50 text-rose-600 border-rose-200'
                  }`}>{(emp.status || '').toUpperCase() === 'ACTIVE' ? t('employees.table.statusActive') : (emp.status || '').toUpperCase() === 'ON_LEAVE' || (emp.status || '').toUpperCase() === 'ON LEAVE' ? t('employees.table.statusOnLeave') : isTerminated(emp) ? t('employees.table.statusTerminated') : emp.status || '-'}</span>
                </td>
                <td className="px-6 py-3">
                  <div className="flex items-center gap-3">
                    <div className="w-20 h-2 bg-secondary rounded-full overflow-hidden border border-border">
                      <div 
                        className={`h-full rounded-full transition-all ${ (emp.remainingLeave ?? 0) <= 3 ? 'bg-rose-500' : 'bg-blue-500' }`} 
                        style={{ width: `${Math.min(100, ((emp.remainingLeave ?? 0) / (emp.leaveQuota ?? 12)) * 100)}%` }}
                      ></div>
                    </div>
                    <span className={`text-[10px] font-bold ${ (emp.remainingLeave ?? 0) <= 3 ? 'text-rose-600' : 'text-foreground/80' }`}>
                      {emp.remainingLeave ?? 0}/{emp.leaveQuota ?? 12}
                    </span>
                  </div>
                </td>
                <td className="px-6 py-3">
                  <div className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-md border text-[10px] font-bold uppercase tracking-wider transition-all ${emp.faceIdDisplay === 'Enrolled' ? 'bg-indigo-50 text-indigo-600 border-indigo-200' : 'bg-secondary text-foreground/70 border-border'}`}>
                    {emp.faceIdDisplay === 'Enrolled' ? <ScanFace className="w-3 h-3"/> : <ScanFace className="w-3 h-3 opacity-50"/>}
                    {emp.faceIdDisplay === 'Enrolled' ? t('employees.table.registered') : emp.faceIdDisplay === 'Pending' ? t('employees.table.pending') : emp.faceIdDisplay || '-'}
                  </div>
                </td>
                <td className="px-6 py-3">
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-foreground/50" />
                    <span className="text-xs font-semibold text-foreground">{emp.shift?.name || 'Default'}</span>
                  </div>
                </td>
                <td className="px-6 py-3 text-xs text-foreground/80">{emp.grade || '-'}</td>
                <td className="px-6 py-3 text-xs text-foreground/80">{emp.position || '-'}</td>
                <td className="px-6 py-3 text-xs text-foreground/80">{emp.section || '-'}</td>
                <td className="px-6 py-3 text-xs text-foreground/80">{emp.dept || '-'}</td>
                <td className="px-6 py-3 text-xs text-foreground/80">{emp.employmentStatus || '-'}</td>
                <td className="px-6 py-3 text-xs text-foreground/80">{emp.contractDuration || '-'}</td>
                <td className="px-6 py-3 text-xs text-foreground/80">{emp.joinDate ? formatJakartaDate(emp.joinDate) : '-'}</td>
                <td className="px-6 py-3 text-xs text-foreground/80">{emp.contractEnd ? formatJakartaDate(emp.contractEnd) : '-'}</td>
                <td className="px-6 py-3 text-xs text-foreground/80">
                  {isTerminated(emp) && emp.terminationDate ? (
                    <span className="font-mono text-rose-600 font-semibold bg-rose-50 px-2 py-0.5 rounded">
                      {formatJakartaDate(emp.terminationDate)}
                    </span>
                  ) : '-'}
                </td>
                <td className="px-6 py-3 text-xs text-foreground/80">
                  {isTerminated(emp) && emp.terminationReason ? (
                    <span className="text-rose-600 font-semibold bg-rose-50 px-2 py-0.5 rounded truncate max-w-[150px] inline-block">
                      {emp.terminationReason}
                    </span>
                  ) : '-'}
                </td>
                {!isCompact && (
                  <>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.bpjsTk || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.bpjsKesehatan || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.npwp || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.ptkpStatus || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.maritalStatus || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.kkNumber || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.idNumber || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.birthDate ? formatJakartaDate(emp.birthDate) : '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.birthPlace || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80 max-w-xs truncate">{emp.address || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.education || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.major || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.religion || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.phone || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80 text-center">{emp.numberOfChildren?.toString() || '0'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.fatherName || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.motherName || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.spouseName || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/80">{emp.emergencyContact || '-'}</td>
                    <td className="px-6 py-3 text-xs text-foreground/70 italic">{emp.notes || '-'}</td>
                  </>
                )}
                <td
                  onClick={(e) => e.stopPropagation()}
                  className="px-3 py-3 sticky right-0 z-10 bg-card group-hover:bg-secondary/90 transition-colors border-l border-border text-center shadow-[-4px_0_10px_-6px_rgba(0,0,0,0.1)]"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    {isReadOnly ? (
                      <button
                        type="button"
                        onClick={() => handleViewAttendance(emp)}
                        className="px-2.5 py-1.5 bg-primary-soft hover:bg-primary text-primary-soft-text hover:text-primary-foreground rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all border border-primary-soft-border inline-flex items-center gap-1 cursor-pointer"
                        title={t('employees.table.viewAttendanceTooltip', 'Lihat Riwayat Absensi Karyawan Ini')}
                      >
                        <Calendar className="w-3 h-3" /> {t('employees.table.attendanceBtn', 'Absen')}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleEditEmployee(emp)}
                          className="px-2.5 py-1.5 bg-primary-soft hover:bg-primary text-primary-soft-text hover:text-primary-foreground rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all border border-primary-soft-border inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" /> {t('common.edit', 'Ubah')}
                        </button>
                        <ActionDropdown
                          variant="icon"
                          size="sm"
                          title={t('common.actions', 'Aksi')}
                          items={[
                            {
                              key: 'attendance',
                              label: t('employees.table.viewAttendanceTooltip', 'Lihat Riwayat Absensi'),
                              icon: Calendar,
                              onClick: () => handleViewAttendance(emp),
                            },
                            {
                              key: 'print',
                              label: t('employees.table.printIdTooltip', 'Cetak Kartu ID'),
                              icon: Printer,
                              onClick: () => {
                                setPrintIDCardEmp(emp);
                                setTimeout(() => {
                                  window.print();
                                  setTimeout(() => { setPrintIDCardEmp(null); }, 1000);
                                }, 500);
                              },
                            },
                            { divider: true },
                            {
                              key: 'delete',
                              label: t('employees.table.deleteTooltip', 'Hapus Karyawan'),
                              icon: Trash2,
                              danger: true,
                              disabled: deleteMutationPending,
                              onClick: () => handleDeleteEmployee(emp),
                            },
                          ]}
                        />
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 3. Pagination */}
      <div className="px-6 py-4 border-t border-border bg-secondary flex items-center justify-between">
        <p className="text-xs text-foreground/70 font-medium" dangerouslySetInnerHTML={{ __html: t('employees.table.showing', { count: totalEmployees, page, total: totalPages }) }} />
        <div className="flex gap-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage(p => Math.max(1, p - 1))}
            className="w-8 h-8 flex items-center justify-center rounded-lg border border-border bg-card text-foreground/50 hover:text-foreground hover:bg-secondary disabled:opacity-30 transition-all"
          >
            <ChevronRight className="w-4 h-4 rotate-180" />
          </button>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage(p => p + 1)}
            className="w-8 h-8 flex items-center justify-center rounded-lg border border-border bg-card text-foreground/50 hover:text-foreground hover:bg-secondary disabled:opacity-30 transition-all"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default EmployeeTable;
