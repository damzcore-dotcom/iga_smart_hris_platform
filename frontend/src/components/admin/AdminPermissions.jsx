import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Save, Shield, Check, X as XIcon, ChevronDown, CheckCircle2, AlertCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { userAPI } from '../../services/api';

const AdminPermissions = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [selectedAdminId, setSelectedAdminId] = useState('');
  const [isLoadingPerms, setIsLoadingPerms] = useState(false);
  const [permissions, setPermissions] = useState({});
  const [toast, setToast] = useState(null);

  const showToast = (type, message) => setToast({ type, message });

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const { data: usersData, isLoading: usersLoading } = useQuery({
    queryKey: ['users'],
    queryFn: () => userAPI.getAll(),
  });

  const admins = usersData?.data?.filter(u => u.role === 'ADMIN' || u.role === 'ACCOUNTING' || u.role === 'DIREKTUR' || u.role === 'MANAGER') || [];

  const handleSelectAdmin = async (adminId) => {
    setSelectedAdminId(adminId);
    if (!adminId) {
      setPermissions({});
      return;
    }

    setIsLoadingPerms(true);
    try {
      const res = await userAPI.getPermissions(adminId);
      const permMap = {};
      const menus = [
        'dashboard', 'announcements', 'employees', 'contracts', 'training', 'shift-roster', 'leave-requests', 
        'profile-requests', 'kpi',
        'attendance', 'overtime-spl', 'daily-workers', 'manual-correction', 'corrections', 
        'payroll', 'payroll-settings', 'claims',
        'face-check', 'devices', 'fingerprint', 
        'users', 'backup', 'settings', 'audit-log',
        'settings-company-profile',
        'settings-geofencing',
        'settings-shift-rules',
        'settings-calendar',
        'settings-biometrics',
        'settings-cctv',
        'settings-slip',
        'settings-report',
        'settings-id-card'
      ];
      
      menus.forEach(m => {
        permMap[m] = { canRead: false, canCreate: false, canUpdate: false, canDelete: false };
      });

      if (res?.data && Array.isArray(res.data)) {
        res.data.forEach(p => {
          if (permMap[p.menuKey]) {
            permMap[p.menuKey] = {
              canRead: p.canRead,
              canCreate: p.canCreate,
              canUpdate: p.canUpdate,
              canDelete: p.canDelete
            };
          }
        });
      }
      setPermissions(permMap);
    } catch (error) {
      console.error('Failed to fetch permissions', error);
      showToast('error', error.message || t('settingsPage.permissions.alertFailed'));
    } finally {
      setIsLoadingPerms(false);
    }
  };

  const updatePermMutation = useMutation({
    mutationFn: ({ userId, permissions: perms }) => userAPI.updatePermissions(userId, perms),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      showToast('success', t('settingsPage.permissions.alertSuccess'));
    },
    onError: (err) => {
      showToast('error', err.message || t('settingsPage.permissions.alertFailed'));
    }
  });

  const handleToggle = (menuKey, action) => {
    setPermissions(prev => {
      const current = prev[menuKey] || { canRead: false, canCreate: false, canUpdate: false, canDelete: false };
      const nextVal = !current[action];
      if (action === 'canRead' && !nextVal) {
        return {
          ...prev,
          [menuKey]: { canRead: false, canCreate: false, canUpdate: false, canDelete: false }
        };
      }
      if (action !== 'canRead' && nextVal) {
        return {
          ...prev,
          [menuKey]: { ...current, canRead: true, [action]: true }
        };
      }
      return {
        ...prev,
        [menuKey]: { ...current, [action]: nextVal }
      };
    });
  };

  const handleSave = () => {
    if (!selectedAdminId) return;
    const permArray = Object.keys(permissions).map(menuKey => ({
      menuKey,
      ...permissions[menuKey]
    }));

    updatePermMutation.mutate({
      userId: parseInt(selectedAdminId, 10),
      permissions: permArray
    });
  };

  const getMenuLabel = (menuKey) => {
    if (menuKey.startsWith('settings-')) {
      const mapping = {
        'settings-company-profile': 'General',
        'settings-geofencing': 'Location',
        'settings-shift-rules': 'Shifts',
        'settings-calendar': 'Calendar',
        'settings-biometrics': 'Security',
        'settings-cctv': 'Cameras',
        'settings-slip': 'SlipBuilder',
        'settings-report': 'AttendanceBuilder',
        'settings-id-card': 'IDCardBuilder'
      };
      const tabId = mapping[menuKey];
      return tabId ? `↳ ${t('settingsPage.tabs.' + tabId)}` : menuKey;
    }

    const mapping = {
      'dashboard': 'navigation.dashboard',
      'announcements': 'navigation.announcements',
      'employees': 'navigation.employees',
      'contracts': 'navigation.contracts',
      'training': 'navigation.training',
      'shift-roster': 'navigation.shiftRoster',
      'leave-requests': 'navigation.leaveRequests',
      'profile-requests': 'navigation.profileRequests',
      'kpi': 'navigation.kpiEvaluation',
      'attendance': 'navigation.attendanceData',
      'overtime-spl': 'navigation.overtimeSpl',
      'daily-workers': 'navigation.dailyWorkers',
      'manual-correction': 'navigation.manualCorrection',
      'corrections': 'navigation.corrections',
      'payroll': 'navigation.payrollProcess',
      'payroll-settings': 'navigation.payrollSettings',
      'claims': 'navigation.claimApproval',
      'face-check': 'navigation.faceCheck',
      'devices': 'navigation.devices',
      'fingerprint': 'navigation.fingerprintData',
      'users': 'navigation.users',
      'backup': 'navigation.backup',
      'settings': 'navigation.settings',
      'audit-log': 'navigation.auditLog'
    };
    const transKey = mapping[menuKey];
    return transKey ? t(transKey) : menuKey;
  };

  if (usersLoading) {
    return <div className="p-8 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {toast && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-semibold ${
            toast.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{toast.message}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="p-1 rounded-lg hover:bg-black/5 cursor-pointer">
            <XIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="bg-card p-5 md:p-6 border border-border rounded-2xl shadow-2xs">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-6 pb-4 border-b border-border/70">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-foreground tracking-tight">{t('settingsPage.permissions.title')}</h3>
              <p className="text-[11px] text-foreground/65 font-medium mt-0.5">{t('settingsPage.permissions.subtitle')}</p>
            </div>
          </div>
          
          <div className="relative w-full xl:w-80">
            <select
              value={selectedAdminId}
              onChange={(e) => handleSelectAdmin(e.target.value)}
              className="w-full bg-secondary border border-border rounded-xl pl-4 pr-10 py-2.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all appearance-none cursor-pointer"
            >
              <option value="">{t('settingsPage.permissions.selectPlaceholder')}</option>
              {admins.map(admin => (
                <option key={admin.id} value={admin.id}>
                  {admin.name} [{admin.username}] ({admin.role})
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-foreground/50 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
          </div>
        </div>

        {selectedAdminId ? (
          <div className="space-y-5">
            {isLoadingPerms ? (
              <div className="flex flex-col items-center justify-center py-14 gap-3">
                <Loader2 className="w-7 h-7 animate-spin text-primary" />
                <p className="text-xs font-bold text-foreground/65 uppercase tracking-wider">{t('settingsPage.permissions.loadingPermissions')}</p>
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-border bg-card">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-secondary border-b border-border">
                        <th className="px-4 py-3 text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('settingsPage.permissions.thModule')}</th>
                        <th className="px-2 py-3 text-[10px] font-bold text-foreground/70 uppercase tracking-wider text-center w-20">{t('settingsPage.permissions.thRead')}</th>
                        <th className="px-2 py-3 text-[10px] font-bold text-foreground/70 uppercase tracking-wider text-center w-20">{t('settingsPage.permissions.thCreate')}</th>
                        <th className="px-2 py-3 text-[10px] font-bold text-foreground/70 uppercase tracking-wider text-center w-20">{t('settingsPage.permissions.thUpdate')}</th>
                        <th className="px-2 py-3 text-[10px] font-bold text-foreground/70 uppercase tracking-wider text-center w-20">{t('settingsPage.permissions.thDelete')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {Object.keys(permissions).map((menuKey) => {
                        const isSubSettings = menuKey.startsWith('settings-');
                        const displayLabel = getMenuLabel(menuKey);

                        return (
                          <tr key={menuKey} className="hover:bg-secondary/50 transition-colors group">
                            <td className={`px-4 py-2.5 tracking-tight group-hover:text-primary transition-colors ${
                              isSubSettings 
                                ? 'pl-9 text-foreground/65 font-medium text-xs' 
                                : 'font-bold text-foreground text-xs sm:text-sm'
                            }`}>
                              {displayLabel}
                            </td>
                            {['canRead', 'canCreate', 'canUpdate', 'canDelete'].map(action => (
                              <td key={action} className="px-2 py-2.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleToggle(menuKey, action)}
                                  className={`w-8 h-8 rounded-lg flex items-center justify-center mx-auto transition-all cursor-pointer ${
                                    permissions[menuKey][action] 
                                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800' 
                                      : 'bg-card text-foreground/35 hover:text-foreground/70 hover:bg-secondary border border-border'
                                  }`}
                                >
                                  {permissions[menuKey][action] ? <Check className="w-4 h-4" /> : <XIcon className="w-3.5 h-3.5" />}
                                </button>
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            
            <div className="flex justify-end pt-3 border-t border-border">
              <button
                type="button"
                onClick={handleSave}
                disabled={updatePermMutation.isPending}
                className="bg-primary hover:bg-primary-dark text-primary-foreground px-6 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 shadow-2xs disabled:opacity-50 transition-all active:scale-95 cursor-pointer"
              >
                {updatePermMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {t('settingsPage.permissions.btnSave')}
              </button>
            </div>
          </div>
        ) : (
          <div className="py-16 text-center border-2 border-dashed border-border rounded-2xl bg-secondary/50">
            <Shield className="w-10 h-10 text-foreground/40 mx-auto mb-3" />
            <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider">{t('settingsPage.permissions.emptyState')}</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminPermissions;
