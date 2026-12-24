import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { auditLogAPI } from '../../services/api';
import { 
  Shield, Search, Calendar, ChevronLeft, ChevronRight, Loader2, 
  LayoutDashboard, ArrowRight, Activity, Users, UserCircle, Clock,
  FileSpreadsheet, Edit2, Trash2, Upload, RefreshCw, LogIn, Filter
} from 'lucide-react';

const ACTION_ICONS = {
  CREATE: { icon: Upload, color: 'emerald', labelKey: 'auditLog.actions.create', label: 'Tambah Data' },
  UPDATE: { icon: Edit2, color: 'blue', labelKey: 'auditLog.actions.update', label: 'Ubah Data' },
  DELETE: { icon: Trash2, color: 'rose', labelKey: 'auditLog.actions.delete', label: 'Hapus Data' },
  IMPORT: { icon: FileSpreadsheet, color: 'violet', labelKey: 'auditLog.actions.import', label: 'Import Data' },
  EXPORT: { icon: FileSpreadsheet, color: 'indigo', labelKey: 'auditLog.actions.export', label: 'Export Data' },
  SYNC: { icon: RefreshCw, color: 'cyan', labelKey: 'auditLog.actions.sync', label: 'Sinkronisasi' },
  LOGIN: { icon: LogIn, color: 'slate', label: 'Login' },
  CORRECTION: { icon: Edit2, color: 'amber', labelKey: 'auditLog.actions.correction', label: 'Koreksi' },
};

const AuditLog = () => {
  const { t } = useTranslation();
  const user = JSON.parse(sessionStorage.getItem('user') || '{}');
  const [filters, setFilters] = useState({
    page: 1,
    action: '',
    entity: '',
    username: '',
    startDate: '',
    endDate: '',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['audit-logs', filters],
    queryFn: () => auditLogAPI.getAll(filters),
  });

  const { data: statsData } = useQuery({
    queryKey: ['audit-stats'],
    queryFn: () => auditLogAPI.getStats(),
  });

  const logs = data?.data || [];
  const stats = statsData?.data || {};

  const formatDate = (iso) => {
    const d = new Date(iso);
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  };
  const formatTime = (iso) => {
    const d = new Date(iso);
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  const parseDetails = (details) => {
    if (!details) return null;
    try { return typeof details === 'string' ? JSON.parse(details) : details; } catch { return details; }
  };

  return (
    <div className="space-y-8 pb-12 animate-in fade-in duration-500">
      {/* Header */}
      <div className="px-1 space-y-3">
        <div className="flex items-center gap-3 text-foreground/70">
          <div className="w-6 h-6 rounded-md bg-card border border-border flex items-center justify-center">
            <Shield className="w-3 h-3 text-foreground/50" />
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wider">
            {user.role === 'SUPER_ADMIN' ? 'Super Admin Access' : `${user.role || 'User'} Access`}
          </span>
          <div className="w-1 h-1 rounded-full bg-slate-300" />
          <span className="text-[10px] font-bold text-rose-600 uppercase tracking-wider">{t('auditLog.restrictedZone', 'Zona Terbatas')}</span>
        </div>
        
        <div className="flex flex-row items-center justify-between w-full gap-4">
          <h1 className="text-2xl xl:text-3xl font-bold text-foreground tracking-tight flex items-center gap-3 whitespace-nowrap">
            <span>{t('auditLog.title')}</span>
            <div className="px-3 py-1 rounded-lg bg-rose-50 border border-rose-100 text-rose-600 text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />
              Audit Trail
            </div>
          </h1>
        </div>
      </div>

      {/* Stats Cards (static class map to prevent Tailwind JIT purging) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: t('auditLog.stats.totalLogs'), value: stats.totalLogs || 0, box: 'bg-blue-50 border-blue-100', text: 'text-blue-600', icon: Activity, desc: t('auditLog.stats.allActivities') },
          { label: t('auditLog.stats.todayLogs'), value: stats.todayLogs || 0, box: 'bg-emerald-50 border-emerald-100', text: 'text-emerald-600', icon: Calendar, desc: t('auditLog.stats.todayDesc') },
          { label: t('auditLog.stats.weekLogs'), value: stats.weekLogs || 0, box: 'bg-amber-50 border-amber-100', text: 'text-amber-600', icon: Clock, desc: t('auditLog.stats.weekDesc') },
          { label: t('auditLog.stats.activeAdmins'), value: stats.uniqueAdmins || 0, box: 'bg-violet-50 border-violet-100', text: 'text-violet-600', icon: Users, desc: t('auditLog.stats.uniqueUsers') },
        ].map((item) => (
          <div key={item.label} className="bg-card p-5 rounded-2xl border border-border shadow-2xs flex flex-col gap-3 hover:border-primary/40 transition-all group">
            <div className="flex justify-between items-start">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${item.box}`}>
                <item.icon className={`w-5 h-5 ${item.text}`} />
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold text-foreground/65 uppercase tracking-wider mb-0.5">{item.label}</p>
                <p className="text-2xl font-bold text-foreground leading-none">{item.value}</p>
              </div>
            </div>
            <div className="pt-2.5 border-t border-border">
              <p className="text-[10px] font-semibold text-foreground/55">{item.desc}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-card border border-border rounded-2xl shadow-sm p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end">
          <div className="space-y-2">
            <label className="text-[9px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('auditLog.username', 'Nama Pengguna')}</label>
            <div className="relative group">
              <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-foreground/50 group-focus-within:text-blue-500 transition-colors" />
              <input 
                type="text" 
                placeholder={t('auditLog.filters.searchPlaceholder')}
                value={filters.username}
                onChange={(e) => setFilters(prev => ({ ...prev, username: e.target.value, page: 1 }))}
                className="w-full bg-secondary border border-border rounded-xl pl-11 pr-4 py-3 text-xs font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all placeholder:text-foreground/50 shadow-sm"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[9px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('auditLog.filters.actionLabel')}</label>
            <div className="relative">
              <select 
                value={filters.action}
                onChange={(e) => setFilters(prev => ({ ...prev, action: e.target.value, page: 1 }))}
                className="w-full bg-secondary border border-border rounded-xl pl-4 pr-10 py-3 text-[10px] font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer appearance-none uppercase tracking-wider shadow-sm"
              >
                <option value="">{t('auditLog.filters.allActions')}</option>
                <option value="CREATE">{t('auditLog.actions.create')}</option>
                <option value="UPDATE">{t('auditLog.actions.update')}</option>
                <option value="DELETE">{t('auditLog.actions.delete')}</option>
                <option value="IMPORT">{t('auditLog.actions.import')}</option>
                <option value="CORRECTION">{t('auditLog.actions.correction')}</option>
                <option value="SYNC">{t('auditLog.actions.sync')}</option>
                <option value="LOGIN">{t('auditLog.actions.login')}</option>
              </select>
              <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
                <Filter className="w-3.5 h-3.5 text-foreground/50" />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[9px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('auditLog.filters.entityLabel')}</label>
            <div className="relative">
              <select 
                value={filters.entity}
                onChange={(e) => setFilters(prev => ({ ...prev, entity: e.target.value, page: 1 }))}
                className="w-full bg-secondary border border-border rounded-xl pl-4 pr-10 py-3 text-[10px] font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer appearance-none uppercase tracking-wider shadow-sm"
              >
                <option value="">{t('auditLog.filters.allEntities')}</option>
                <option value="Employee">{t('auditLog.entities.employee')}</option>
                <option value="Attendance">{t('auditLog.entities.attendance')}</option>
                <option value="User">{t('auditLog.entities.user')}</option>
                <option value="Leave">{t('auditLog.entities.leave')}</option>
                <option value="Settings">{t('auditLog.entities.settings')}</option>
              </select>
              <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
                <Filter className="w-3.5 h-3.5 text-foreground/50" />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[9px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('auditLog.filters.startDate')}</label>
            <input 
              type="date" 
              value={filters.startDate}
              onChange={(e) => setFilters(prev => ({ ...prev, startDate: e.target.value, page: 1 }))}
              className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-xs font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 appearance-none shadow-sm"
            />
          </div>

          <div className="space-y-2">
            <label className="text-[9px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('auditLog.filters.endDate')}</label>
            <input 
              type="date" 
              value={filters.endDate}
              onChange={(e) => setFilters(prev => ({ ...prev, endDate: e.target.value, page: 1 }))}
              className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-xs font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 appearance-none shadow-sm"
            />
          </div>

          <div>
            <button
              onClick={() => setFilters({ page: 1, action: '', entity: '', username: '', startDate: '', endDate: '' })}
              className="w-full bg-secondary hover:bg-border text-foreground/80 px-4 py-3 rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all shadow-sm flex items-center justify-center gap-2 active:scale-95"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t('auditLog.filters.reset')}
            </button>
          </div>
        </div>
      </div>

      {/* Data Grid */}
      <div className="bg-card border border-border shadow-sm overflow-hidden rounded-2xl">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-secondary/50">
          <div className="flex items-center gap-3">
            <div className="w-2 h-2 rounded-full bg-rose-600 animate-pulse shadow-[0_0_5px_rgba(225,29,72,0.5)]" />
            <p className="text-[10px] font-bold text-foreground/70 uppercase tracking-widest">
              Audit Trail <span className="text-foreground/40 mx-2">|</span> 
              {t('auditLog.table.totalEntries', { count: data?.total || 0 })}
            </p>
          </div>
        </div>
        
        <div className="relative overflow-auto min-h-[400px] hide-scrollbar custom-scrollbar">
          <table className="w-full text-left whitespace-nowrap">
            <thead className="sticky top-0 z-30 bg-secondary border-b border-border shadow-sm">
              <tr className="text-foreground/70 text-[10px] font-bold uppercase tracking-wider">
                <th className="px-6 py-4">{t('auditLog.table.time')}</th>
                <th className="px-4 py-4">{t('auditLog.table.admin')}</th>
                <th className="px-4 py-4">{t('auditLog.table.role')}</th>
                <th className="px-4 py-4">{t('auditLog.table.action')}</th>
                <th className="px-4 py-4">{t('auditLog.table.entity')}</th>
                <th className="px-4 py-4">{t('auditLog.table.detail')}</th>
                <th className="px-4 py-4">{t('auditLog.table.ipAddress')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                <tr>
                  <td colSpan="7" className="text-center py-24">
                    <div className="flex flex-col items-center gap-4">
                      <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                      <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-widest animate-pulse">{t('auditLog.table.loading')}</p>
                    </div>
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan="7" className="text-center py-24">
                    <div className="flex flex-col items-center gap-4 opacity-70">
                      <div className="w-16 h-16 rounded-2xl bg-secondary flex items-center justify-center border border-border">
                        <Shield className="w-8 h-8 text-foreground/50" />
                      </div>
                      <p className="text-[10px] font-bold text-foreground/70 uppercase tracking-widest">{t('auditLog.table.empty')}</p>
                      <p className="text-[9px] text-foreground/50 uppercase font-medium">{t('auditLog.table.emptyDesc')}</p>
                    </div>
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const actionInfo = ACTION_ICONS[log.action] || { icon: Activity, color: 'slate', label: log.action };
                  const ActionIcon = actionInfo.icon;
                  const details = parseDetails(log.details);

                  return (
                    <tr key={log.id} className="group transition-all duration-300 hover:bg-blue-50/50">
                      <td className="px-6 py-4">
                        <div className="flex flex-col">
                          <span className="text-[10px] font-bold text-foreground tracking-widest">{formatDate(log.createdAt)}</span>
                          <span className="text-[9px] text-foreground/70 font-semibold tracking-wider mt-0.5">{formatTime(log.createdAt)}</span>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg border border-border shadow-sm overflow-hidden">
                            <img src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${log.username}`} alt="" className="w-full h-full object-cover" />
                          </div>
                          <span className="text-xs font-bold text-foreground uppercase tracking-tight">{log.username}</span>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-[9px] font-bold uppercase tracking-wider border ${
                          log.role === 'SUPER_ADMIN' ? 'bg-rose-50 text-rose-600 border-rose-200' :
                          log.role === 'ADMIN' ? 'bg-blue-50 text-blue-600 border-blue-200' :
                          'bg-secondary text-foreground/70 border-border'
                        }`}>
                          {log.role}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        {(() => {
                          const cMap = {
                            emerald: { box: 'bg-emerald-50 border-emerald-100', text: 'text-emerald-600' },
                            blue: { box: 'bg-blue-50 border-blue-100', text: 'text-blue-600' },
                            amber: { box: 'bg-amber-50 border-amber-100', text: 'text-amber-600' },
                            rose: { box: 'bg-rose-50 border-rose-100', text: 'text-rose-600' },
                            red: { box: 'bg-rose-50 border-rose-100', text: 'text-rose-600' },
                            violet: { box: 'bg-violet-50 border-violet-100', text: 'text-violet-600' },
                            indigo: { box: 'bg-indigo-50 border-indigo-100', text: 'text-indigo-600' },
                          };
                          const tone = cMap[actionInfo.color] || { box: 'bg-secondary border-border', text: 'text-foreground/75' };
                          return (
                            <div className="flex items-center gap-2">
                              <div className={`w-7 h-7 rounded-lg flex items-center justify-center border ${tone.box}`}>
                                <ActionIcon className={`w-3.5 h-3.5 ${tone.text}`} />
                              </div>
                              <span className={`text-[10px] font-bold uppercase tracking-wider ${tone.text}`}>
                                {t(`auditLog.actions.${log.action.toLowerCase()}`, { defaultValue: actionInfo.label })}
                              </span>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-4">
                        <span className="px-2.5 py-1 rounded-md bg-secondary text-foreground/80 text-[10px] font-bold border border-border uppercase tracking-widest">
                          {t(`auditLog.entities.${log.entity.toLowerCase()}`, { defaultValue: log.entity })}
                        </span>
                        {log.entityId && (
                          <span className="ml-1.5 text-[9px] text-foreground/50 font-semibold">#{log.entityId}</span>
                        )}
                      </td>
                      <td className="px-4 py-4 max-w-[300px]">
                        {details ? (
                          typeof details === 'object' ? (
                            <div className="flex flex-col gap-0.5">
                              {Object.entries(details).slice(0, 3).map(([key, val]) => (
                                <span key={key} className="text-[9px] text-foreground/70 font-medium truncate">
                                  <span className="text-foreground/50 uppercase">{key}:</span> <span className="text-foreground font-semibold">{Array.isArray(val) ? val.join(', ') : String(val)}</span>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[10px] text-foreground/80 font-medium truncate block max-w-[250px]">{String(details)}</span>
                          )
                        ) : (
                          <span className="text-foreground/50">—</span>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <span className="text-[10px] font-mono text-foreground/70">{log.ipAddress || '—'}</span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {!isLoading && logs.length > 0 && (
          <div className="px-6 py-4 border-t border-border bg-secondary/50 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-widest">
                {t('auditLog.table.page')} <span className="text-foreground mx-1">{filters.page}</span> / <span className="text-foreground/80 ml-1">{data?.totalPages || 1}</span>
              </p>
              <div className="w-1 h-1 rounded-full bg-slate-300" />
              <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-widest">
                {t('auditLog.table.totalEntries', { count: data?.total || 0 })}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                disabled={filters.page <= 1}
                onClick={() => setFilters(prev => ({ ...prev, page: prev.page - 1 }))}
                className="w-8 h-8 flex items-center justify-center rounded-lg bg-card border border-border hover:bg-secondary transition-all disabled:opacity-50 active:scale-95 text-foreground/80"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                disabled={filters.page >= (data?.totalPages || 1)}
                onClick={() => setFilters(prev => ({ ...prev, page: prev.page + 1 }))}
                className="w-8 h-8 flex items-center justify-center rounded-lg bg-card border border-border hover:bg-secondary transition-all disabled:opacity-50 active:scale-95 text-foreground/80"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AuditLog;
