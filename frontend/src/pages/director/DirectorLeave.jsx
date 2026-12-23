import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { 
  Search, Download, Loader2, ChevronLeft, ChevronRight,
  Filter, CheckCircle2, XCircle, Clock, AlertCircle, FileText, Calendar,
  ArrowUpDown, ArrowUp, ArrowDown
} from 'lucide-react';
import { direkturAPI } from '../../services/api';
import * as XLSX from 'xlsx';
import { writeFileWithDemo } from '../../utils/xlsxExport';
import { useTranslation } from 'react-i18next';
import { getJakartaTodayString } from '../../utils/dateUtils';

const STATUS_CONFIG = {
  PENDING:  { label: 'Pending',  color: 'bg-amber-50 text-amber-700 border-amber-200',    icon: Clock },
  APPROVED: { label: 'Approved', color: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: CheckCircle2 },
  REJECTED: { label: 'Rejected', color: 'bg-rose-50 text-rose-700 border-rose-200',       icon: XCircle },
};

const LEAVE_TYPE_MAP = {
  'Cuti': 'Leave',
  'Sakit': 'Sick Leave',
  'Izin': 'Permit',
  'CUTI': 'Leave',
  'SAKIT': 'Sick Leave',
  'IZIN': 'Permit',
};

const DirectorLeave = () => {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [dept, setDept] = useState('');
  const [page, setPage] = useState(1);
  const [sortConfig, setSortConfig] = useState({ key: 'createdAt', order: 'desc' });

  const { data, isLoading } = useQuery({
    queryKey: ['director-leave', { status, search, dept, page, sortBy: sortConfig.key, order: sortConfig.order }],
    queryFn: () => direkturAPI.getLeave({ status, search, dept, page, limit: 20, sortBy: sortConfig.key, order: sortConfig.order }),
  });

  const { data: deptData } = useQuery({
    queryKey: ['director-depts'],
    queryFn: () => direkturAPI.getDepartments(),
  });

  const records = data?.data || [];
  const total = data?.total || 0;
  const totalPages = data?.totalPages || 1;
  const departments = deptData?.data || [];

  const handleSort = (key) => {
    const newOrder = sortConfig.key === key && sortConfig.order === 'asc' ? 'desc' : 'asc';
    setSortConfig({ key, order: newOrder });
    setPage(1);
  };

  const SortIcon = ({ column }) => {
    if (sortConfig.key !== column) return <ArrowUpDown className="w-3 h-3 text-foreground/40" />;
    return sortConfig.order === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-500" /> : <ArrowDown className="w-3 h-3 text-blue-500" />;
  };

  const handleExport = () => {
    const lang = i18n.language || 'id';
    const isIndo = lang.startsWith('id');
    const isKo = lang.startsWith('ko');
    const isZh = lang.startsWith('zh');

    const headers = {
      nik: 'NIK',
      name: isIndo ? 'Nama' : isKo ? '이름' : isZh ? '姓名' : 'Name',
      dept: isIndo ? 'Departemen' : isKo ? '부서' : isZh ? '部门' : 'Department',
      type: isIndo ? 'Tipe Pengajuan' : isKo ? '유형' : isZh ? '申请类型' : 'Leave Type',
      startDate: isIndo ? 'Tanggal Mulai' : isKo ? '시작일' : isZh ? '开始日期' : 'Start Date',
      endDate: isIndo ? 'Tanggal Selesai' : isKo ? '종료일' : isZh ? '结束日期' : 'End Date',
      duration: isIndo ? 'Durasi' : isKo ? '기간' : isZh ? '时长' : 'Duration',
      reason: isIndo ? 'Alasan' : isKo ? '사유' : isZh ? '原因' : 'Reason',
      status: 'Status'
    };

    const rows = records.map(r => {
      let typeLabel = r.type;
      if (['Cuti', 'CUTI'].includes(r.type)) {
        typeLabel = isIndo ? 'Cuti' : isKo ? '휴가' : isZh ? '请假' : 'Leave';
      } else if (['Sakit', 'SAKIT'].includes(r.type)) {
        typeLabel = isIndo ? 'Sakit' : isKo ? '병가' : isZh ? '病假' : 'Sick Leave';
      } else if (['Izin', 'IZIN'].includes(r.type)) {
        typeLabel = isIndo ? 'Izin' : isKo ? '공가/사가' : isZh ? '事假' : 'Permit';
      }

      let statusLabel = r.status;
      if (r.status === 'APPROVED') {
        statusLabel = isIndo ? 'Disetujui' : isKo ? '승인됨' : isZh ? '已批准' : 'Approved';
      } else if (r.status === 'REJECTED') {
        statusLabel = isIndo ? 'Ditolak' : isKo ? '반려됨' : isZh ? '已拒绝' : 'Rejected';
      } else if (r.status === 'PENDING') {
        statusLabel = isIndo ? 'Menunggu' : isKo ? '대기중' : isZh ? '等待中' : 'Pending';
      }

      const durDays = (Math.ceil((new Date(r.endDate) - new Date(r.startDate)) / (1000*60*60*24)) + 1);
      const durLabel = isIndo ? `${durDays} hari` : isKo ? `${durDays}일` : isZh ? `${durDays}天` : `${durDays} days`;

      const localeStr = isIndo ? 'id-ID' : isKo ? 'ko-KR' : isZh ? 'zh-CN' : 'en-US';

      return {
        [headers.nik]: r.nik,
        [headers.name]: r.name,
        [headers.dept]: r.dept,
        [headers.type]: typeLabel,
        [headers.startDate]: new Date(r.startDate).toLocaleDateString(localeStr),
        [headers.endDate]: new Date(r.endDate).toLocaleDateString(localeStr),
        [headers.duration]: durLabel,
        [headers.reason]: r.reason,
        [headers.status]: statusLabel
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, isIndo ? 'Laporan Cuti' : isKo ? '휴가 신청 내역' : isZh ? '请假报告' : 'Leave Reports');
    
    const filePrefix = isIndo ? 'Laporan_Pengajuan_Cuti' : isKo ? '휴가_신청_리뷰' : isZh ? '请假审查报告' : 'Leave_Review_Report';
    writeFileWithDemo(wb, `${filePrefix}_${getJakartaTodayString()}.xlsx`);
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-5 duration-500">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight">{t('directorLeave.title', 'Tinjauan Cuti & Izin')}</h1>
          <p className="text-sm text-foreground/70 mt-1">{t('directorLeave.subtitle', 'Audit pengajuan cuti & izin perusahaan')}</p>
        </div>
        <button 
          onClick={handleExport}
          disabled={!records.length}
          className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl text-sm font-semibold shadow-sm disabled:opacity-30 transition-all active:scale-95"
        >
          <Download className="w-4 h-4" /> {t('directorLeave.exportRecords', 'Ekspor Data')}
        </button>
      </div>

      {/* Filter */}
      <div className="bg-card p-6 border border-border rounded-2xl shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="space-y-2">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('common.search', 'Cari')}</label>
            <div className="relative group">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-foreground/50 group-focus-within:text-blue-500 transition-colors" />
              <input 
                type="text" 
                placeholder={t('directorLeave.searchPlaceholder', 'Nama atau NIK...')} 
                value={search}
                onChange={e => { setSearch(e.target.value); setPage(1); }}
                className="w-full bg-secondary border border-border rounded-xl pl-10 pr-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 placeholder:text-foreground/50"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('common.status', 'Status')}</label>
            <select 
              value={status} 
              onChange={e => { setStatus(e.target.value); setPage(1); }}
              className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 appearance-none cursor-pointer"
            >
              <option value="">{t('common.allStatus', 'Semua Status')}</option>
              <option value="PENDING">{t('leave.status.PENDING', 'Menunggu')}</option>
              <option value="APPROVED">{t('leave.status.APPROVED', 'Disetujui')}</option>
              <option value="REJECTED">{t('leave.status.REJECTED', 'Ditolak')}</option>
            </select>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1">{t('common.department', 'Departemen')}</label>
            <select 
              value={dept} 
              onChange={e => { setDept(e.target.value); setPage(1); }}
              className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-300 appearance-none cursor-pointer"
            >
              <option value="">{t('common.allDepartments', 'Semua Departemen')}</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-secondary">
          <p className="text-xs font-semibold text-foreground/70">
            {t('directorLeave.showingRecords', { total, defaultValue: `Menampilkan ${total} data` })}
          </p>
        </div>
        
        <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-400px)]">
          <table className="w-full text-left border-separate border-spacing-0">
            <thead className="sticky top-0 z-10">
              <tr className="bg-secondary border-b border-border">
                <th className="px-6 py-4">
                  <button onClick={() => handleSort('name')} className="flex items-center gap-2 group/btn">
                    <span className="text-xs font-semibold text-foreground/70 uppercase tracking-wider group-hover/btn:text-blue-600 transition-colors">{t('directorLeave.colPersonnel', 'Karyawan')}</span>
                    <SortIcon column="name" />
                  </button>
                </th>
                <th className="px-4 py-4">
                  <button onClick={() => handleSort('type')} className="flex items-center gap-2 group/btn">
                    <span className="text-xs font-semibold text-foreground/70 uppercase tracking-wider group-hover/btn:text-blue-600 transition-colors">{t('directorLeave.colType', 'Jenis')}</span>
                    <SortIcon column="type" />
                  </button>
                </th>
                <th className="px-4 py-4">
                  <button onClick={() => handleSort('startDate')} className="flex items-center gap-2 group/btn">
                    <span className="text-xs font-semibold text-foreground/70 uppercase tracking-wider group-hover/btn:text-blue-600 transition-colors">{t('directorLeave.colDateRange', 'Rentang Tanggal')}</span>
                    <SortIcon column="startDate" />
                  </button>
                </th>
                <th className="px-4 py-4 text-center">
                  <span className="text-xs font-semibold text-foreground/70 uppercase tracking-wider">{t('directorLeave.colDuration', 'Durasi')}</span>
                </th>
                <th className="px-4 py-4">
                  <span className="text-xs font-semibold text-foreground/70 uppercase tracking-wider">{t('directorLeave.colReason', 'Alasan')}</span>
                </th>
                <th className="px-6 py-4 text-center">
                  <button onClick={() => handleSort('status')} className="flex items-center gap-2 mx-auto group/btn">
                    <span className="text-xs font-semibold text-foreground/70 uppercase tracking-wider group-hover/btn:text-blue-600 transition-colors">{t('common.status', 'Status')}</span>
                    <SortIcon column="status" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                <tr>
                  <td colSpan="6" className="text-center py-20">
                    <div className="flex flex-col items-center gap-4">
                      <Loader2 className="w-10 h-10 animate-spin text-blue-600" />
                      <p className="text-sm text-foreground/50">{t('common.loading', 'Memuat...')}</p>
                    </div>
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan="6" className="text-center py-20">
                    <div className="flex flex-col items-center gap-4">
                      <div className="w-16 h-16 rounded-2xl bg-secondary border border-border flex items-center justify-center">
                        <FileText className="w-8 h-8 text-foreground/40" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-foreground/70">{t('directorLeave.noRecords', 'Tidak ada data ditemukan')}</p>
                        <p className="text-xs text-foreground/50 mt-1">{t('directorLeave.tryAdjustFilters', 'Coba sesuaikan filter pencarian Anda')}</p>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : records.map((r) => {
                const cfg = STATUS_CONFIG[r.status] || { label: r.status, color: 'bg-secondary text-foreground/80 border-border' };
                return (
                  <tr key={r.id} className="group hover:bg-blue-50/50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-4 min-w-[200px]">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center font-bold text-xs group-hover:scale-105 transition-transform">
                          {(r.name || 'E').charAt(0)}
                        </div>
                        <div>
                          <p className="font-semibold text-foreground text-sm group-hover:text-blue-600 transition-colors">{r.name}</p>
                          <p className="text-xs text-foreground/50 mt-0.5">{r.dept}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                       <span className="px-3 py-1 rounded-lg bg-secondary text-foreground/80 text-xs font-semibold border border-border">
                        {['Cuti', 'CUTI'].includes(r.type) ? t('employee.leavePage.typeLeave', 'Cuti') : ['Sakit', 'SAKIT'].includes(r.type) ? t('employee.leavePage.typeSick', 'Sakit') : ['Izin', 'IZIN'].includes(r.type) ? t('employee.leavePage.typePermit', 'Izin') : r.type}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-2 text-sm text-foreground">
                        <Calendar className="w-4 h-4 text-foreground/50" />
                        {new Date(r.startDate).toLocaleDateString(i18n.language === 'en' ? 'en-US' : i18n.language === 'ko' ? 'ko-KR' : i18n.language === 'zh' ? 'zh-CN' : 'id-ID', { day: '2-digit', month: 'short' })}
                        <span className="text-foreground/40">→</span>
                        {new Date(r.endDate).toLocaleDateString(i18n.language === 'en' ? 'en-US' : i18n.language === 'ko' ? 'ko-KR' : i18n.language === 'zh' ? 'zh-CN' : 'id-ID', { day: '2-digit', month: 'short' })}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <span className="text-sm font-semibold text-foreground bg-secondary px-3 py-1 rounded-lg border border-border">{Math.ceil((new Date(r.endDate) - new Date(r.startDate)) / (1000*60*60*24)) + 1}d</span>
                    </td>
                    <td className="px-4 py-4">
                      <p className="text-xs text-foreground/70 max-w-[180px] truncate italic">"{r.reason}"</p>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${cfg.color}`}>
                        {t(`leave.status.${r.status}`, cfg.label)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {!isLoading && records.length > 0 && (
          <div className="px-6 py-4 border-t border-border bg-secondary flex items-center justify-between">
            <p className="text-xs text-foreground/70 font-medium">
              {t('common.pageOf', { page, totalPages, defaultValue: `Halaman ${page} dari ${totalPages}` })}
            </p>
            <div className="flex gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage(p => p - 1)}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-border bg-card text-foreground/50 hover:bg-secondary disabled:opacity-20 transition-all">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(p => p + 1)}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-border bg-card text-foreground/50 hover:bg-secondary disabled:opacity-20 transition-all">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default DirectorLeave;
