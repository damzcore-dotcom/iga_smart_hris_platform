import { useState, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { 
  MapPin, 
  Clock, 
  ShieldCheck, 
  Building2, 
  Save, 
  Plus, 
  Trash2, 
  Target,
  Bell,
  Globe,
  Loader2,
  X,
  Shield,
  CalendarCheck,
  CheckCircle2,
  AlertCircle,
  FileText,
  CreditCard,
  Edit,
  Palette,
  Check,
  Search,
  RotateCcw,
  Camera as CameraIcon
} from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { settingsAPI, authAPI, employeeAPI, userAPI } from '../../services/api';
import LocationMapModal from '../../components/modals/LocationMapModal';
import AdminPermissions from '../../components/admin/AdminPermissions';
import SlipTemplateBuilder from '../../components/admin/SlipTemplateBuilder';
import AttendanceTemplateBuilder from '../../components/admin/AttendanceTemplateBuilder';
import IDCardTemplateBuilder from '../../components/admin/IDCardTemplateBuilder';
import CompanyCalendarSettings from '../../components/admin/CompanyCalendarSettings';
import SettingsCameras from '../../components/admin/SettingsCameras';
import PenaltySettings from '../../components/admin/PenaltySettings';
import StickyActionBar from '../../components/common/StickyActionBar';
import { useTheme } from '../../contexts/ThemeContext';

const parseWorkingDays = (raw) => {
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw || '[1,2,3,4,5]');
    return Array.isArray(parsed) ? parsed : [1, 2, 3, 4, 5];
  } catch {
    return [1, 2, 3, 4, 5];
  }
};

const Settings = () => {
  const { theme, setTheme, themes: availableThemes = [] } = useTheme();
  const { t } = useTranslation();
  const weekdayNamesObj = t('settingsPage.calendar.weekdayNames', { returnObjects: true });
  const weekdayNames = Array.isArray(weekdayNamesObj) ? weekdayNamesObj : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const queryClient = useQueryClient();
  const location = useLocation();
  const [activeTab, setActiveTab] = useState(location.state?.tab || 'General');
  const [menuSearch, setMenuSearch] = useState('');
  const [formData, setFormData] = useState({});
  const [dirtyKeys, setDirtyKeys] = useState([]);
  const [toast, setToast] = useState(null);

  const [isLocationModalOpen, setLocationModalOpen] = useState(false);
  const [isShiftModalOpen, setShiftModalOpen] = useState(false);
  const [editingLocation, setEditingLocation] = useState(null);
  const [selectedMapLocation, setSelectedMapLocation] = useState(null);
  const [isMapModalOpen, setMapModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState(null);
  const [locationForm, setLocationForm] = useState({ name: '', address: '', lat: '', lng: '', radius: 100 });
  const [shiftForm, setShiftForm] = useState({ name: '', startTime: '08:00', endTime: '17:00', breakStart: '12:00', breakEnd: '13:00', gracePeriod: 15, saturdayType: 'HALF_DAY', saturdayEndTime: '13:00' });
  const [isAssignModalOpen, setAssignModalOpen] = useState(false);
  const [assigningShift, setAssigningShift] = useState(null);
  const [selectedDepts, setSelectedDepts] = useState([]);

  const showToast = (type, message) => {
    setToast({ type, message });
  };

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const { data: settingsData, isLoading: settingsLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: () => settingsAPI.getAll(),
  });

  const { data: locationsData } = useQuery({
    queryKey: ['locations'],
    queryFn: () => settingsAPI.getLocations(),
  });

  const { data: shiftsData } = useQuery({
    queryKey: ['shifts'],
    queryFn: () => settingsAPI.getShifts(),
  });

  const { data: deptsData } = useQuery({
    queryKey: ['departmentOptions'],
    queryFn: () => userAPI.getDepartmentOptions(),
  });
  const departmentsList = deptsData?.data || [];

  const assignShiftMutation = useMutation({
    mutationFn: (data) => employeeAPI.batchUpdateShift(data),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      setAssignModalOpen(false);
      showToast('success', res.message || t('settingsPage.shifts.alerts.assignSuccess', 'Shift berhasil diterapkan ke departemen terpilih.'));
    },
    onError: (err) => {
      showToast('error', err.message || t('settingsPage.shifts.alerts.assignFailed', 'Gagal menerapkan shift ke departemen.'));
    }
  });

  const handleOpenAssignDept = (shift) => {
    setAssigningShift(shift);
    const currentDeptNames = Array.from(new Set(
      shift.employees
        ?.map(e => e.department?.name)
        .filter(Boolean)
    ));
    const currentDeptIds = departmentsList
      .filter(d => currentDeptNames.includes(d.name))
      .map(d => d.id);
    setSelectedDepts(currentDeptIds);
    setAssignModalOpen(true);
  };

  const handleAssignSubmit = (e) => {
    e.preventDefault();
    if (!assigningShift) return;
    assignShiftMutation.mutate({
      shiftId: assigningShift.id,
      departmentIds: selectedDepts,
    });
  };

  useEffect(() => {
    if (settingsData?.data) {
      setFormData(settingsData.data);
      setDirtyKeys([]);
    }
  }, [settingsData]);

  const saveMutation = useMutation({
    mutationFn: (data) => settingsAPI.update(data),
    onSuccess: () => {
      setDirtyKeys([]);
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      queryClient.invalidateQueries({ queryKey: ['publicSettings'] });
      queryClient.invalidateQueries({ queryKey: ['licenseInfo'] });
      queryClient.invalidateQueries({ queryKey: ['payrollConfig'] });
      showToast('success', t('settingsPage.saveSuccess', 'Pengaturan berhasil disimpan.'));
    },
    onError: (err) => {
      showToast('error', err.message || t('settingsPage.saveFailed', 'Gagal menyimpan pengaturan.'));
    }
  });

  const deleteLocationMutation = useMutation({
    mutationFn: (id) => settingsAPI.deleteLocation(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['locations'] });
      showToast('success', t('settingsPage.location.alerts.deleted', 'Lokasi berhasil dihapus.'));
    },
    onError: (err) => {
      showToast('error', err.message || t('settingsPage.location.alerts.deleteFailed', 'Gagal menghapus lokasi.'));
    }
  });

  const createLocationMutation = useMutation({
    mutationFn: (data) => settingsAPI.createLocation(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['locations'] });
      setLocationModalOpen(false);
      showToast('success', t('settingsPage.location.alerts.created', 'Lokasi berhasil ditambahkan.'));
    },
    onError: (err) => {
      showToast('error', err.message || t('settingsPage.location.alerts.saveFailed', 'Gagal menyimpan lokasi.'));
    }
  });

  const updateLocationMutation = useMutation({
    mutationFn: ({ id, data }) => settingsAPI.updateLocation(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['locations'] });
      setLocationModalOpen(false);
      showToast('success', t('settingsPage.location.alerts.updated', 'Lokasi berhasil diperbarui.'));
    },
    onError: (err) => {
      showToast('error', err.message || t('settingsPage.location.alerts.saveFailed', 'Gagal memperbarui lokasi.'));
    }
  });

  const handleSave = () => {
    if (dirtyKeys.length === 0) {
      showToast('info', t('settingsPage.noChanges', 'Belum ada perubahan untuk disimpan.'));
      return;
    }
    const payload = {};
    dirtyKeys.forEach((k) => {
      payload[k] = formData[k];
    });
    saveMutation.mutate(payload);
  };

  const handleDiscard = () => {
    setFormData(settingsData?.data || {});
    setDirtyKeys([]);
  };

  const handleInputChange = (key, value) => {
    setFormData(prev => ({ ...prev, [key]: value }));
    const baseline = settingsData?.data?.[key];
    setDirtyKeys(prev => {
      const isDifferent = String(value ?? '') !== String(baseline ?? '');
      if (isDifferent) {
        return prev.includes(key) ? prev : [...prev, key];
      }
      return prev.filter(k => k !== key);
    });
  };

  const handleOpenAddModal = () => {
    setEditingLocation(null);
    setLocationForm({ name: '', address: '', lat: '', lng: '', radius: 100 });
    setLocationModalOpen(true);
  };

  const handleOpenEditModal = (loc) => {
    setEditingLocation(loc);
    setLocationForm({ 
      name: loc.name, 
      address: loc.address || '', 
      lat: loc.lat, 
      lng: loc.lng, 
      radius: loc.radius 
    });
    setLocationModalOpen(true);
  };

  const handleOpenMap = (loc) => {
    setSelectedMapLocation(loc);
    setMapModalOpen(true);
  };

  const handleLocationSubmit = (e) => {
    e.preventDefault();
    if (editingLocation) {
      updateLocationMutation.mutate({ id: editingLocation.id, data: locationForm });
    } else {
      createLocationMutation.mutate(locationForm);
    }
  };

  const createShiftMutation = useMutation({
    mutationFn: (data) => settingsAPI.createShift(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      setShiftModalOpen(false);
      showToast('success', t('settingsPage.shifts.alerts.created', 'Shift berhasil dibuat.'));
    },
    onError: (err) => {
      showToast('error', err.message || t('settingsPage.shifts.alerts.saveFailed', 'Gagal menyimpan shift.'));
    }
  });

  const updateShiftMutation = useMutation({
    mutationFn: ({ id, data }) => settingsAPI.updateShift(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      setShiftModalOpen(false);
      showToast('success', t('settingsPage.shifts.alerts.updated', 'Shift berhasil diperbarui.'));
    },
    onError: (err) => {
      showToast('error', err.message || t('settingsPage.shifts.alerts.saveFailed', 'Gagal memperbarui shift.'));
    }
  });

  const deleteShiftMutation = useMutation({
    mutationFn: (id) => settingsAPI.deleteShift(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      showToast('success', t('settingsPage.shifts.alerts.deleted', 'Shift berhasil dihapus.'));
    },
    onError: (err) => {
      showToast('error', err.message || t('settingsPage.shifts.alerts.deleteFailed', 'Gagal menghapus shift.'));
    },
  });

  const handleShiftSubmit = (e) => {
    e.preventDefault();
    if (editingShift) {
      updateShiftMutation.mutate({ id: editingShift.id, data: shiftForm });
    } else {
      createShiftMutation.mutate(shiftForm);
    }
  };

  const handleOpenNewShift = () => {
    setEditingShift(null);
    setShiftForm({ name: '', startTime: '08:00', endTime: '17:00', breakStart: '12:00', breakEnd: '13:00', gracePeriod: 15, saturdayType: 'HALF_DAY', saturdayEndTime: '13:00' });
    setShiftModalOpen(true);
  };

  const handleOpenEditShift = (shift) => {
    setEditingShift(shift);
    setShiftForm({
      name: shift.name,
      startTime: shift.startTime,
      endTime: shift.endTime,
      breakStart: shift.breakStart || '12:00',
      breakEnd: shift.breakEnd || '13:00',
      gracePeriod: shift.gracePeriod,
      saturdayType: shift.saturdayType || 'HALF_DAY',
      saturdayEndTime: shift.saturdayEndTime || '13:00'
    });
    setShiftModalOpen(true);
  };

  const user = authAPI.getStoredUser();

  const hasTabPermission = (tabId) => {
    if (user?.role === 'SUPER_ADMIN' || user?.permissions === 'ALL') {
      return { canRead: true, canCreate: true, canUpdate: true, canDelete: true };
    }
    if (!user?.permissions || !Array.isArray(user.permissions)) {
      return { canRead: false, canCreate: false, canUpdate: false, canDelete: false };
    }

    const mapping = {
      'General': 'settings-company-profile',
      'Appearance': 'settings-company-profile',
      'Location': 'settings-geofencing',
      'Shifts': 'settings-shift-rules',
      'Calendar': 'settings-calendar',
      'Security': 'settings-biometrics',
      'Cameras': 'settings-cctv',
      'PenaltySettings': 'settings-shift-rules',
      'SlipBuilder': 'settings-slip',
      'AttendanceBuilder': 'settings-report',
      'IDCardBuilder': 'settings-id-card',
      'Permissions': 'settings-permissions',
      'License': 'settings-license'
    };

    const key = mapping[tabId];
    if (!key) return { canRead: false, canCreate: false, canUpdate: false, canDelete: false };

    const perm = user.permissions.find(p => p.menuKey === key);
    return {
      canRead: perm?.canRead || false,
      canCreate: perm?.canCreate || false,
      canUpdate: perm?.canUpdate || false,
      canDelete: perm?.canDelete || false
    };
  };

  const tabs = useMemo(() => {
    const base = [
      { id: 'General', icon: Building2, group: 'general', usesGlobalSave: true, keys: ['appLogo', 'companyName', 'companyWebsite', 'companyEmail', 'companyPhone', 'companyAddress'] },
      { id: 'Appearance', icon: Palette, group: 'general', usesGlobalSave: false, keys: [] },
      { id: 'Location', icon: MapPin, group: 'attendance', usesGlobalSave: true, keys: ['strictGeofencing', 'geofenceOnCheckOut', 'maxGpsAccuracy', 'gpsAccuracyTolerance'] },
      { id: 'Shifts', icon: Clock, group: 'attendance', usesGlobalSave: true, keys: ['workingDays', 'payrollCutoffDate', 'gracePeriod', 'timezoneOffset', 'checkinEarlyMinutes', 'checkoutGuardMinutes', 'overtimeMode', 'autoCalculateOvertime', 'overtimeMinMinutes', 'overtimeRoundingMinutes', 'overtimeRoundingMode', 'overtimeMaxPerDay', 'overtimeMaxPerMonth', 'overtimeDeductBreak', 'holidayOvertimeEnabled', 'holidayOvertimeCalcMode', 'holidayOvertimeStartTime', 'holidayOvertimeMaxHours', 'otNotification'] },
      { id: 'PenaltySettings', icon: AlertCircle, group: 'attendance', usesGlobalSave: true, keys: ['lateRoundingEnabled', 'lateRoundingInterval', 'penaltyRule1Enabled', 'penaltyRule1Status', 'penaltyRule1Minutes', 'penaltyRule2Enabled', 'penaltyRule2AddPenalty', 'penaltyRule2ExtraMinutes', 'penaltyRule3Enabled', 'penaltyRule3Status', 'penaltyRule3Minutes'] },
      { id: 'Calendar', icon: CalendarCheck, group: 'attendance', usesGlobalSave: false, keys: [] },
      { id: 'Security', icon: ShieldCheck, group: 'biometrics', usesGlobalSave: true, keys: ['faceMatchThreshold', 'livenessDetection', 'autoEnrollment'] },
      { id: 'Cameras', icon: CameraIcon, group: 'biometrics', usesGlobalSave: false, keys: [] },
      { id: 'SlipBuilder', icon: FileText, group: 'templates', usesGlobalSave: true, keys: ['slipConfig'] },
      { id: 'AttendanceBuilder', icon: CalendarCheck, group: 'templates', usesGlobalSave: true, keys: ['attendanceReportConfig'] },
      { id: 'IDCardBuilder', icon: CreditCard, group: 'templates', usesGlobalSave: true, keys: ['idCardConfig'] },
    ];
    if (user?.role === 'SUPER_ADMIN') {
      base.push({ id: 'Permissions', icon: Shield, group: 'system', usesGlobalSave: false, keys: [] });
      base.push({ id: 'License', icon: ShieldCheck, group: 'system', usesGlobalSave: true, keys: ['licenseKey'] });
    }
    return base;
  }, [user?.role]);

  const tabSections = [
    { id: 'general', title: t('settingsPage.sections.general', 'Umum & Tampilan') },
    { id: 'attendance', title: t('settingsPage.sections.attendance', 'Absensi & Jadwal') },
    { id: 'biometrics', title: t('settingsPage.sections.biometrics', 'Biometrik & Kamera') },
    { id: 'templates', title: t('settingsPage.sections.templates', 'Template Dokumen') },
    { id: 'system', title: t('settingsPage.sections.system', 'Akses & Lisensi') },
  ];

  // Filter tabs by canRead permission
  const visibleTabs = tabs.filter(tab => {
    if (tab.id === 'Permissions' || tab.id === 'License') {
      return user?.role === 'SUPER_ADMIN';
    }
    return hasTabPermission(tab.id).canRead;
  });

  const filteredTabs = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    if (!q) return visibleTabs;
    return visibleTabs.filter(tab => {
      const label = t('settingsPage.tabs.' + tab.id).toLowerCase();
      return label.includes(q) || tab.id.toLowerCase().includes(q);
    });
  }, [visibleTabs, menuSearch, t]);

  // Watch for state changes to change the tab
  useEffect(() => {
    if (location.state?.tab) {
      setActiveTab(location.state.tab);
    }
  }, [location.state]);

  // Enforce read permission on activeTab, fallback to first allowed tab
  useEffect(() => {
    if (visibleTabs.length > 0) {
      const isAllowed = visibleTabs.some(tab => tab.id === activeTab);
      if (!isAllowed) {
        setActiveTab(visibleTabs[0].id);
      }
    }
  }, [visibleTabs, activeTab]);

  if (settingsLoading) {
    return (
      <div className="h-96 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const locations = locationsData?.data || [];
  const shifts = shiftsData?.data || [];
  const activeTabMeta = visibleTabs.find((tab) => tab.id === activeTab);
  const showGlobalSave = activeTabMeta ? activeTabMeta.usesGlobalSave !== false : true;
  const hasUnsavedChanges = dirtyKeys.length > 0;
  const canUpdateActiveTab = hasTabPermission(activeTab).canUpdate;
  const workingDaysList = parseWorkingDays(formData.workingDays);

  const toggleCls = "w-11 h-6 bg-slate-300 dark:bg-slate-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-card after:border-border after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary";
  const inputCls = "w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all placeholder:text-foreground/45";
  const labelCls = "text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-0.5 block";

  return (
    <div className="space-y-5 pb-10 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/80">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-foreground/60">
            <span className="text-[10px] font-bold uppercase tracking-widest">{t('settingsPage.categoryAdmin')}</span>
            <span className="w-1 h-1 rounded-full bg-border" />
            <span className="text-[10px] font-bold text-primary uppercase tracking-widest">{t('settingsPage.categoryTitle')}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl lg:text-2xl font-bold text-foreground tracking-tight">
              {t('settingsPage.title')}
            </h1>
            <span className="px-2.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              {t('settingsPage.tagSecure')}
            </span>
          </div>
        </div>

        {showGlobalSave && (
          <div className="flex items-center gap-2 shrink-0">
            {hasUnsavedChanges && (
              <button
                type="button"
                onClick={handleDiscard}
                disabled={saveMutation.isPending}
                className="px-3.5 py-2.5 rounded-xl text-xs font-bold text-foreground/75 hover:text-foreground bg-card hover:bg-secondary border border-border inline-flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t('common.cancel', 'Batal')}
              </button>
            )}
            <button 
              type="button"
              onClick={handleSave}
              disabled={saveMutation.isPending || !canUpdateActiveTab || !hasUnsavedChanges}
              className="bg-primary hover:bg-primary-dark text-primary-foreground px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 disabled:opacity-45 transition-all shadow-2xs active:scale-95 cursor-pointer"
            >
              {saveMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {saveMutation.isPending ? t('settingsPage.saving') : t('settingsPage.btnSave')}
              {hasUnsavedChanges && (
                <span className="px-1.5 py-0.5 rounded-md bg-white/20 text-[10px] font-black leading-none">
                  {dirtyKeys.length}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Inline Toast Feedback */}
      {toast && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-semibold animate-in fade-in slide-in-from-top-2 duration-200 ${
            toast.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : toast.type === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-primary-soft border-primary-soft-border text-primary-soft-text'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="p-1 rounded-lg hover:bg-black/5 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Mobile/Tablet Quick Selector (< lg) */}
      <div className="lg:hidden bg-card border border-border rounded-2xl p-3 shadow-2xs">
        <label className="text-[10px] font-bold text-foreground/60 uppercase tracking-wider block mb-1.5">
          {t('settingsPage.selectMenuMobile', 'Pilih Menu Pengaturan')}
        </label>
        <select
          value={activeTab}
          onChange={(e) => setActiveTab(e.target.value)}
          className="w-full bg-secondary border border-border rounded-xl px-3.5 py-2.5 text-xs font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
        >
          {tabSections.map((section) => {
            const sectionTabs = visibleTabs.filter((tab) => tab.group === section.id);
            if (sectionTabs.length === 0) return null;
            return (
              <optgroup key={section.id} label={section.title}>
                {sectionTabs.map((tab) => (
                  <option key={tab.id} value={tab.id}>
                    {t('settingsPage.tabs.' + tab.id)}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
      </div>

      <div className="flex flex-col lg:flex-row gap-5 items-start">
        {/* Desktop Grouped Sidebar Navigation (lg+) */}
        <aside className="hidden lg:block w-60 shrink-0 sticky top-4">
          <div className="bg-card p-2.5 border border-border rounded-2xl shadow-2xs space-y-2.5">
            {/* Quick Sub-menu Filter */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-foreground/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={menuSearch}
                onChange={(e) => setMenuSearch(e.target.value)}
                placeholder={t('settingsPage.searchMenuPlaceholder', 'Cari menu...')}
                className="w-full bg-secondary border border-border/80 rounded-xl pl-8 pr-7 py-2 text-xs font-medium text-foreground placeholder:text-foreground/45 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
              />
              {menuSearch && (
                <button
                  type="button"
                  onClick={() => setMenuSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-foreground/45 hover:text-foreground cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="space-y-2.5 max-h-[calc(100vh-14rem)] overflow-y-auto pr-0.5">
              {tabSections.map((section) => {
                const sectionTabs = filteredTabs.filter((tab) => tab.group === section.id);
                if (sectionTabs.length === 0) return null;
                return (
                  <div key={section.id} className="space-y-0.5">
                    <div className="px-2.5 pt-1 pb-0.5 text-[9.5px] font-bold uppercase tracking-widest text-foreground/45">
                      {section.title}
                    </div>
                    {sectionTabs.map((tab) => {
                      const Icon = tab.icon;
                      const isActive = activeTab === tab.id;
                      const tabHasDirty = tab.keys?.some(k => dirtyKeys.includes(k));
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveTab(tab.id)}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-left transition-all cursor-pointer ${
                            isActive
                              ? 'bg-primary-soft text-primary-soft-text border border-primary-soft-border'
                              : 'text-foreground/75 hover:text-foreground hover:bg-secondary border border-transparent'
                          }`}
                        >
                          <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-primary' : 'text-foreground/50'}`} />
                          <span className="truncate">{t('settingsPage.tabs.' + tab.id)}</span>
                          {tabHasDirty ? (
                            <span
                              title={t('settingsPage.unsavedDot', 'Ada perubahan belum disimpan')}
                              className="ml-auto w-2 h-2 rounded-full bg-amber-500 shrink-0"
                            />
                          ) : isActive ? (
                            <span className="ml-auto w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
              {filteredTabs.length === 0 && (
                <p className="text-center py-4 text-[11px] text-foreground/50 font-medium">
                  {t('settingsPage.noMenuFound', 'Menu tidak ditemukan')}
                </p>
              )}
            </div>
          </div>
          
          <div className="mt-3 px-3.5 py-3 bg-primary-soft/50 border border-primary-soft-border rounded-2xl">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Shield className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="text-[9.5px] font-bold text-primary-soft-text uppercase tracking-widest">{t('settingsPage.sidebar.checkTitle')}</span>
              </div>
              <p className="text-[11px] text-foreground/70 font-medium leading-relaxed">
                {t('settingsPage.sidebar.checkDesc')}
              </p>
            </div>
          </div>
        </aside>

        {/* Main Content Panel */}
        <div className="flex-1 min-w-0 w-full">
          {activeTab === 'SlipBuilder' && (
            <SlipTemplateBuilder
              formData={formData}
              handleInputChange={handleInputChange}
              permissions={hasTabPermission('SlipBuilder')}
            />
          )}

          {activeTab === 'AttendanceBuilder' && (
            <AttendanceTemplateBuilder
              formData={formData}
              handleInputChange={handleInputChange}
              permissions={hasTabPermission('AttendanceBuilder')}
            />
          )}

          {activeTab === 'IDCardBuilder' && (
            <IDCardTemplateBuilder
              formData={formData}
              handleInputChange={handleInputChange}
              permissions={hasTabPermission('IDCardBuilder')}
            />
          )}

          {activeTab === 'Cameras' && (
            <SettingsCameras permissions={hasTabPermission('Cameras')} />
          )}

          {activeTab === 'Appearance' && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="bg-card p-5 md:p-6 border border-border rounded-2xl shadow-2xs">
                <div className="flex items-center gap-3.5 mb-6 pb-4 border-b border-border/70">
                  <div className="w-10 h-10 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary shrink-0">
                    <Palette className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-foreground tracking-tight">{t('settingsPage.appearance.title', 'Tampilan Antarmuka')}</h3>
                      <span className="px-2 py-0.5 rounded-md bg-secondary text-foreground/60 text-[10px] font-bold uppercase tracking-wider">
                        {t('settingsPage.autoAppliedTag', 'Langsung Diterapkan')}
                      </span>
                    </div>
                    <p className="text-[11px] text-foreground/65 font-medium mt-0.5">{t('settingsPage.appearance.subtitle', 'Pengaturan Tema Sistem')}</p>
                  </div>
                </div>

                <div className="space-y-6">
                  {[
                    { mode: 'light', label: t('themes.lightGroup', 'Tema Terang') },
                    { mode: 'dark', label: t('themes.darkGroup', 'Tema Gelap') }
                  ].map(group => {
                    const items = availableThemes.filter(th => th.mode === group.mode);
                    return (
                      <div key={group.mode}>
                        <h4 className="text-[11px] font-bold text-foreground/60 uppercase tracking-widest mb-3">
                          {group.label} ({items.length})
                        </h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                          {items.map(th => {
                            const isActive = theme === th.id;
                            return (
                              <button
                                key={th.id}
                                type="button"
                                onClick={() => setTheme(th.id)}
                                className={`text-left p-4 rounded-2xl border-2 transition-all duration-200 relative overflow-hidden flex items-start gap-3.5 cursor-pointer ${
                                  isActive
                                    ? 'border-primary bg-primary-soft/60 shadow-2xs'
                                    : 'border-border hover:border-primary/50 bg-card'
                                }`}
                              >
                                <div
                                  className="w-10 h-10 rounded-xl flex-shrink-0 flex items-center justify-center border border-black/10 shadow-2xs overflow-hidden relative"
                                  style={{ background: th.swatches?.bg }}
                                >
                                  <div className="absolute left-0 top-0 bottom-0 w-2.5" style={{ background: th.swatches?.rail }} />
                                  <div className="w-3.5 h-3.5 rounded-full ml-1.5 shadow-2xs" style={{ background: th.swatches?.primary }} />
                                </div>
                                <div className="flex-1 min-w-0 pr-5">
                                  <h5 className={`font-bold text-sm truncate ${isActive ? 'text-primary' : 'text-foreground'}`}>
                                    {t(th.nameKey, th.defaultName)}
                                  </h5>
                                  <p className="text-xs text-foreground/65 mt-0.5 line-clamp-2">
                                    {t(th.descKey, th.defaultDesc)}
                                  </p>
                                </div>
                                {isActive && <Check className="w-4 h-4 text-primary absolute top-3.5 right-3.5" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'General' && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="bg-card p-5 md:p-6 border border-border rounded-2xl shadow-2xs">
                <div className="flex items-center gap-3.5 mb-6 pb-4 border-b border-border/70">
                  <div className="w-10 h-10 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary shrink-0">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-foreground tracking-tight">{t('settingsPage.general.title')}</h3>
                    <p className="text-[11px] text-foreground/65 font-medium mt-0.5">{t('settingsPage.general.subtitle')}</p>
                  </div>
                </div>

                <div className="mb-6 p-4 md:p-5 bg-secondary border border-border rounded-2xl flex flex-col sm:flex-row gap-5 items-center">
                  <div className="h-20 w-auto min-w-[5.5rem] max-w-[14rem] rounded-xl border border-border bg-card flex items-center justify-center overflow-hidden shrink-0 shadow-2xs relative group px-3">
                    {formData.appLogo ? (
                      <img src={formData.appLogo} alt="App Logo" className="max-h-full max-w-full object-contain p-1.5" />
                    ) : (
                      <Building2 className="w-7 h-7 text-foreground/40" />
                    )}
                    {formData.appLogo && canUpdateActiveTab && (
                      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <button 
                          type="button"
                          onClick={() => handleInputChange('appLogo', '')}
                          className="w-8 h-8 rounded-full bg-card/20 hover:bg-rose-500 text-white flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
                          title={t('settingsPage.general.removeLogo')}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="space-y-1.5 flex-1 w-full text-center sm:text-left">
                    <label className={labelCls}>{t('settingsPage.general.logoLabel')}</label>
                    <div className="flex flex-wrap items-center gap-3 mt-1 justify-center sm:justify-start">
                      <input 
                        type="file" 
                        id="logo-upload"
                        disabled={!canUpdateActiveTab}
                        accept="image/png, image/jpeg, image/svg+xml"
                        onChange={(e) => {
                          const file = e.target.files[0];
                          if (file) {
                            if (file.size > 2 * 1024 * 1024) {
                              showToast('error', t('settingsPage.general.alerts.logoSize'));
                              return;
                            }
                            const reader = new FileReader();
                            reader.onloadend = () => handleInputChange('appLogo', reader.result);
                            reader.readAsDataURL(file);
                          }
                        }}
                        className="hidden"
                      />
                      <label 
                        htmlFor="logo-upload"
                        className={`py-2 px-3.5 rounded-xl text-xs font-bold uppercase tracking-wider bg-primary-soft text-primary-soft-text border border-primary-soft-border hover:bg-primary hover:text-primary-foreground transition-colors inline-block ${canUpdateActiveTab ? 'cursor-pointer' : 'opacity-50 pointer-events-none'}`}
                      >
                        {t('settingsPage.general.chooseFileBtn')}
                      </label>
                      <span className="text-xs text-foreground/70 font-semibold">
                        {formData.appLogo ? t('settingsPage.general.fileSelected') : t('settingsPage.general.noFileChosen')}
                      </span>
                    </div>
                    <p className="text-[11px] text-foreground/55">{t('settingsPage.general.logoHelp')}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <label className={labelCls}>{t('settingsPage.general.companyName')}</label>
                    <input 
                      type="text" 
                      disabled={!canUpdateActiveTab}
                      value={formData.companyName || ''} 
                      onChange={(e) => handleInputChange('companyName', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className={labelCls}>{t('settingsPage.general.companyWebsite')}</label>
                    <input 
                      type="url" 
                      disabled={!canUpdateActiveTab}
                      value={formData.companyWebsite || ''} 
                      onChange={(e) => handleInputChange('companyWebsite', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className={labelCls}>{t('settingsPage.general.companyEmail')}</label>
                    <input 
                      type="email" 
                      disabled={!canUpdateActiveTab}
                      value={formData.companyEmail || ''} 
                      onChange={(e) => handleInputChange('companyEmail', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className={labelCls}>{t('settingsPage.general.companyPhone')}</label>
                    <input 
                      type="tel" 
                      disabled={!canUpdateActiveTab}
                      value={formData.companyPhone || ''} 
                      onChange={(e) => handleInputChange('companyPhone', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                </div>

                <div className="mt-5 space-y-1.5">
                  <label className={labelCls}>{t('settingsPage.general.companyAddress')}</label>
                  <textarea 
                    disabled={!canUpdateActiveTab}
                    className={`${inputCls} min-h-[96px] resize-none`}
                    value={formData.companyAddress || ''}
                    onChange={(e) => handleInputChange('companyAddress', e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'Location' && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="bg-card p-5 md:p-6 border border-border shadow-2xs rounded-2xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5 pb-4 border-b border-border/70">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary shrink-0">
                      <MapPin className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-foreground tracking-tight">{t('settingsPage.location.title')}</h3>
                      <p className="text-[11px] text-foreground/65 font-medium mt-0.5">{t('settingsPage.location.subtitle')}</p>
                    </div>
                  </div>
                  {hasTabPermission('Location').canCreate && (
                    <button 
                      type="button"
                      onClick={handleOpenAddModal}
                      className="bg-primary hover:bg-primary-dark text-primary-foreground px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-all shadow-2xs cursor-pointer shrink-0"
                    >
                      <Plus className="w-4 h-4" /> {t('settingsPage.location.newBtn')}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3.5">
                  {locations.length === 0 ? (
                    <div className="py-12 text-center border-2 border-dashed border-border rounded-2xl bg-secondary/50">
                      <MapPin className="w-9 h-9 text-foreground/40 mx-auto mb-2.5" />
                      <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider">{t('settingsPage.location.empty')}</p>
                    </div>
                  ) : (
                    locations.map((loc) => (
                      <div key={loc.id} className="group bg-card border border-border rounded-2xl p-4 md:p-5 hover:border-primary/40 hover:shadow-sm transition-all">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                          <div className="flex items-start gap-3.5 min-w-0">
                            <div className="w-11 h-11 bg-secondary rounded-xl flex items-center justify-center text-foreground/55 group-hover:text-primary group-hover:bg-primary-soft border border-border group-hover:border-primary-soft-border transition-all shrink-0">
                              <Target className="w-5 h-5" />
                            </div>
                            <div className="space-y-1 min-w-0">
                              <h4 className="text-base font-bold text-foreground tracking-tight group-hover:text-primary transition-colors uppercase truncate">{loc.name}</h4>
                              {loc.address && (
                                <p className="text-xs text-foreground/70 font-medium leading-relaxed line-clamp-2">{loc.address}</p>
                              )}
                              <div className="flex flex-wrap gap-2 pt-1.5">
                                <div className="flex items-center gap-1.5 bg-secondary px-2.5 py-1 rounded-lg border border-border">
                                  <Globe className="w-3.5 h-3.5 text-foreground/50" />
                                  <span className="text-[11px] font-semibold text-foreground/80 font-mono">{loc.lat}, {loc.lng}</span>
                                </div>
                                <div className="flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-lg border border-emerald-200/70 dark:border-emerald-800">
                                  <Target className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">{loc.radius}m {t('settingsPage.locationModal.radius')}</span>
                                </div>
                              </div>
                            </div>
                          </div>
                          
                          <div className="flex items-center gap-2 shrink-0">
                            <button 
                              type="button"
                              onClick={() => handleOpenMap(loc)}
                              className="px-3.5 py-2 bg-card hover:bg-primary-soft text-foreground/80 hover:text-primary rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all border border-border hover:border-primary-soft-border flex items-center gap-1.5 cursor-pointer"
                            >
                              <Globe className="w-3.5 h-3.5" /> {t('settingsPage.location.testMap')}
                            </button>
                            {hasTabPermission('Location').canUpdate && (
                              <button 
                                type="button"
                                onClick={() => handleOpenEditModal(loc)}
                                className="w-9 h-9 flex items-center justify-center bg-card hover:bg-primary-soft text-foreground/60 hover:text-primary rounded-xl transition-all border border-border hover:border-primary-soft-border cursor-pointer"
                                title={t('settingsPage.locationModal.editTitle')}
                              >
                                <Edit className="w-4 h-4" />
                              </button>
                            )}
                            {hasTabPermission('Location').canDelete && (
                              <button 
                                type="button"
                                onClick={() => { if (window.confirm(t('settingsPage.location.alerts.deleteConfirm'))) deleteLocationMutation.mutate(loc.id); }}
                                className="w-9 h-9 flex items-center justify-center bg-card hover:bg-rose-50 text-foreground/55 hover:text-rose-600 rounded-xl transition-all border border-border hover:border-rose-200 cursor-pointer"
                                title={t('settingsPage.location.alerts.deleteConfirm')}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bg-card p-5 md:p-6 border border-border shadow-2xs rounded-2xl">
                <div className="flex items-center gap-3.5 mb-5 pb-3.5 border-b border-border/70">
                  <div className="w-9 h-9 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-foreground tracking-tight">{t('settingsPage.location.protocols')}</h3>
                    <p className="text-[11px] text-foreground/60 font-medium">{t('settingsPage.location.protocolsHint', 'Perubahan pada protokol GPS disimpan melalui tombol Simpan Perubahan.')}</p>
                  </div>
                </div>
                
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-4 p-4 bg-secondary border border-border rounded-xl hover:border-primary/40 transition-all">
                    <div className="space-y-0.5">
                      <p className="text-sm font-bold text-foreground tracking-tight">{t('settingsPage.location.strictTitle')}</p>
                      <p className="text-[11px] text-foreground/65 font-medium">{t('settingsPage.location.strictDesc')}</p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input 
                        type="checkbox" 
                        className="sr-only peer" 
                        disabled={!canUpdateActiveTab}
                        checked={formData.strictGeofencing === 'true'} 
                        onChange={(e) => handleInputChange('strictGeofencing', String(e.target.checked))}
                      />
                      <div className={toggleCls}></div>
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-4 p-4 bg-secondary border border-border rounded-xl hover:border-primary/40 transition-all">
                    <div className="space-y-0.5">
                      <p className="text-sm font-bold text-foreground tracking-tight">{t('settingsPage.geofence.requireCheckoutTitle', 'Wajib Geofencing saat Check-Out')}</p>
                      <p className="text-[11px] text-foreground/65 font-medium">{t('settingsPage.geofence.requireCheckoutDesc', 'Karyawan wajib berada di dalam radius pabrik juga saat absen pulang')}</p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input 
                        type="checkbox" 
                        className="sr-only peer" 
                        disabled={!canUpdateActiveTab}
                        checked={formData.geofenceOnCheckOut !== 'false'} 
                        onChange={(e) => handleInputChange('geofenceOnCheckOut', String(e.target.checked))}
                      />
                      <div className={toggleCls}></div>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div className="p-4 bg-secondary border border-border rounded-xl space-y-1.5">
                      <label className={labelCls}>{t('settingsPage.geofence.maxGpsAccuracyTitle', 'Batas Maksimal Akurasi GPS (meter)')}</label>
                      <input
                        type="number"
                        min="20"
                        max="500"
                        disabled={!canUpdateActiveTab}
                        value={formData.maxGpsAccuracy ?? 100}
                        onChange={(e) => handleInputChange('maxGpsAccuracy', e.target.value)}
                        className="w-full bg-card border border-border rounded-xl px-4 py-2.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                      />
                      <p className="text-[11px] text-foreground/55">{t('settingsPage.geofence.maxGpsAccuracyDesc', 'Tolak sinyal GPS jika error akurasi lebih besar dari batas ini (default: 100m).')}</p>
                    </div>

                    <div className="p-4 bg-secondary border border-border rounded-xl space-y-1.5">
                      <label className={labelCls}>{t('settingsPage.location.gpsTolerance', 'Toleransi Akurasi GPS Indoor (meter)')}</label>
                      <input
                        type="number"
                        min="0"
                        max="150"
                        disabled={!canUpdateActiveTab}
                        value={formData.gpsAccuracyTolerance ?? 50}
                        onChange={(e) => handleInputChange('gpsAccuracyTolerance', e.target.value)}
                        className="w-full bg-card border border-border rounded-xl px-4 py-2.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                      />
                      <p className="text-[11px] text-foreground/55">{t('settingsPage.location.gpsToleranceDesc', 'Radius efektif = Radius + min(Akurasi × 60%, nilai ini). Disinkronkan di HP & server.')}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'Calendar' && (
            <div className="animate-in fade-in duration-300">
              <CompanyCalendarSettings permissions={hasTabPermission('Calendar')} />
            </div>
          )}

          {activeTab === 'PenaltySettings' && (
            <div className="bg-card p-5 md:p-6 border border-border shadow-2xs rounded-2xl animate-in fade-in duration-300">
              <PenaltySettings formData={formData} handleInputChange={handleInputChange} permissions={hasTabPermission('Shifts')} />
            </div>
          )}
          
          {activeTab === 'Shifts' && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="bg-card p-5 md:p-6 border border-border shadow-2xs rounded-2xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5 pb-4 border-b border-border/70">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary shrink-0">
                      <Clock className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-foreground tracking-tight">{t('settingsPage.shifts.title')}</h3>
                      <p className="text-[11px] text-foreground/65 font-medium mt-0.5">{t('settingsPage.shifts.subtitle')}</p>
                    </div>
                  </div>
                  {hasTabPermission('Shifts').canCreate && (
                    <button 
                      type="button"
                      onClick={handleOpenNewShift}
                      className="bg-primary hover:bg-primary-dark text-primary-foreground px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-all shadow-2xs cursor-pointer shrink-0"
                    >
                      <Plus className="w-4 h-4" /> {t('settingsPage.shifts.newBtn')}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {shifts.map(shift => {
                    const departments = Array.from(new Set(
                      shift.employees
                        ?.map(e => e.department?.name)
                        .filter(Boolean)
                    ));
                    return (
                      <div key={shift.id} className="group bg-card border border-border rounded-2xl p-4 md:p-5 hover:border-primary/40 hover:shadow-sm transition-all">
                        <div className="flex justify-between items-start gap-2 mb-3.5">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 bg-secondary rounded-xl flex items-center justify-center text-foreground/55 group-hover:text-primary group-hover:bg-primary-soft border border-border group-hover:border-primary-soft-border transition-all shrink-0">
                              <Clock className="w-5 h-5" />
                            </div>
                            <h4 className="text-sm font-bold text-foreground tracking-tight group-hover:text-primary transition-colors uppercase truncate">{shift.name}</h4>
                          </div>
                          <div className="flex gap-1.5 shrink-0">
                            {hasTabPermission('Shifts').canUpdate && (
                              <>
                                <button 
                                  type="button"
                                  onClick={() => handleOpenEditShift(shift)}
                                  title={t('settingsPage.shiftModal.editTitle')}
                                  className="w-8 h-8 flex items-center justify-center bg-card hover:bg-primary-soft text-foreground/55 hover:text-primary rounded-lg transition-all border border-border hover:border-primary-soft-border cursor-pointer"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                                <button 
                                  type="button"
                                  onClick={() => handleOpenAssignDept(shift)}
                                  title={t('settingsPage.shifts.applyToDept', 'Terapkan ke Departemen')}
                                  className="w-8 h-8 flex items-center justify-center bg-card hover:bg-primary-soft text-foreground/55 hover:text-primary rounded-lg transition-all border border-border hover:border-primary-soft-border cursor-pointer"
                                >
                                  <Building2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            {hasTabPermission('Shifts').canDelete && (
                              <button
                                type="button"
                                onClick={() => {
                                  const empCount = shift._count?.employees || 0;
                                  const confirmMsg = empCount > 0
                                    ? t('settingsPage.shifts.alerts.deleteConfirmWithEmployees', { count: empCount })
                                    : t('settingsPage.shifts.alerts.deleteConfirm');
                                  if (window.confirm(confirmMsg)) deleteShiftMutation.mutate(shift.id);
                                }}
                                className="w-8 h-8 flex items-center justify-center bg-card hover:bg-rose-50 text-foreground/55 hover:text-rose-600 rounded-lg transition-all border border-border hover:border-rose-200 cursor-pointer"
                                title={t('settingsPage.shifts.alerts.deleteConfirm')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between px-3 py-2 bg-secondary rounded-lg border border-border/80">
                            <span className="text-[10px] font-bold text-foreground/65 uppercase tracking-wider">{t('settingsPage.shifts.span')}</span>
                            <span className="text-xs font-bold text-foreground font-mono">{shift.startTime} — {shift.endTime}</span>
                          </div>
                          <div className="flex items-center justify-between px-3 py-2 bg-secondary rounded-lg border border-border/80">
                            <span className="text-[10px] font-bold text-foreground/65 uppercase tracking-wider">{t('settingsPage.shifts.grace')}</span>
                            <span className="text-xs font-bold text-amber-600 dark:text-amber-400">{shift.gracePeriod}m</span>
                          </div>
                          <div className="flex items-center justify-between px-3 py-2 bg-secondary rounded-lg border border-border/80">
                            <span className="text-[10px] font-bold text-foreground/65 uppercase tracking-wider">{t('settingsPage.shifts.saturday')}</span>
                            <span className="text-xs font-bold text-primary uppercase">
                              {
                                shift.saturdayType === 'OFF' ? t('settingsPage.shifts.saturdayTypes.OFF') :
                                shift.saturdayType === 'FULL_DAY' ? t('settingsPage.shifts.saturdayTypes.FULL_DAY') :
                                `${t('settingsPage.shifts.saturdayTypes.HALF_DAY')} (${shift.saturdayEndTime || '13:00'})`
                              }
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5 pt-1.5 items-center">
                            <div className="px-2.5 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold uppercase tracking-wider rounded-md border border-emerald-200/70 dark:border-emerald-800">
                              {shift._count?.employees || 0} {t('settingsPage.license.personnel')}
                            </div>
                            {departments.slice(0, 4).map(dept => (
                              <span key={dept} className="px-2 py-0.5 bg-primary-soft text-primary-soft-text text-[10px] font-bold uppercase tracking-wider rounded-md border border-primary-soft-border">
                                {dept}
                              </span>
                            ))}
                            {departments.length > 4 && (
                              <span className="px-2 py-0.5 bg-secondary text-foreground/70 text-[10px] font-bold rounded-md border border-border">
                                +{departments.length - 4}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {shifts.length === 0 && (
                    <div className="col-span-1 md:col-span-2 py-12 text-center border-2 border-dashed border-border rounded-2xl bg-secondary/50">
                      <Clock className="w-9 h-9 text-foreground/40 mx-auto mb-2.5" />
                      <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider">{t('settingsPage.shifts.empty')}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Working Days Matrix */}
              <div className="bg-card p-5 md:p-6 border border-border shadow-2xs rounded-2xl">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-9 h-9 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary shrink-0">
                    <CalendarCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-foreground tracking-tight">{t('settingsPage.shifts.matrix')}</h3>
                    <p className="text-[11px] text-foreground/65">{t('settingsPage.shifts.satMovedToShift', 'Aturan hari Sabtu (Setengah Hari / Penuh / Libur) diatur per-shift pada kartu Shift di atas.')}</p>
                  </div>
                </div>
                
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-2.5">
                  {[
                    { id: 0, label: weekdayNames[0]?.toUpperCase() || 'SUN' },
                    { id: 1, label: weekdayNames[1]?.toUpperCase() || 'MON' },
                    { id: 2, label: weekdayNames[2]?.toUpperCase() || 'TUE' },
                    { id: 3, label: weekdayNames[3]?.toUpperCase() || 'WED' },
                    { id: 4, label: weekdayNames[4]?.toUpperCase() || 'THU' },
                    { id: 5, label: weekdayNames[5]?.toUpperCase() || 'FRI' },
                    { id: 6, label: weekdayNames[6]?.toUpperCase() || 'SAT' },
                  ].map((day) => {
                    const isSelected = workingDaysList.includes(day.id);
                    const isSaturday = day.id === 6;
                    return (
                      <button
                        key={day.id}
                        type="button"
                        disabled={isSaturday || !canUpdateActiveTab}
                        title={isSaturday ? t('settingsPage.shifts.satManagedInShift', 'Diatur di Shift (Setengah Hari / Penuh / Libur)') : undefined}
                        onClick={() => {
                          if (isSaturday) return;
                          const newDays = isSelected
                            ? workingDaysList.filter(d => d !== day.id)
                            : [...workingDaysList, day.id].sort();
                          handleInputChange('workingDays', JSON.stringify(newDays));
                        }}
                        className={`h-16 rounded-xl flex flex-col items-center justify-center gap-1.5 border transition-all ${
                          isSaturday
                            ? 'bg-secondary border-dashed border-border text-foreground/45 cursor-not-allowed'
                            : isSelected
                              ? 'bg-primary border-primary text-primary-foreground shadow-2xs cursor-pointer'
                              : 'bg-card border-border text-foreground/70 hover:border-primary/50 hover:text-foreground cursor-pointer'
                        }`}
                      >
                        <span className="text-[11px] font-bold uppercase tracking-wider">{day.label}</span>
                        {isSaturday ? (
                          <span className="text-[8px] font-bold uppercase tracking-tight text-primary leading-none text-center px-1">{t('settingsPage.shifts.viaShift', 'via Shift')}</span>
                        ) : isSelected ? (
                          <div className="w-1.5 h-1.5 bg-primary-foreground rounded-full" />
                        ) : (
                          <div className="w-1.5 h-1.5 bg-border rounded-full" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compliance, Attendance Window & Overtime Rules */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                <div className="space-y-5">
                  <div className="bg-card p-5 md:p-6 border border-border shadow-2xs rounded-2xl">
                    <h3 className="text-xs font-bold text-foreground uppercase tracking-widest mb-4 border-l-4 border-primary pl-3">{t('settingsPage.shifts.compliance')}</h3>
                    <div className="space-y-4">
                      <div className="space-y-1.5">
                        <label className={labelCls}>{t('settingsPage.shifts.cutoff')}</label>
                        <input 
                          type="number" 
                          min="0"
                          max="31"
                          disabled={!canUpdateActiveTab}
                          placeholder={t('settingsPage.payrollCutoffPlaceholder', 'Misal: 25 (0 untuk Akhir Bulan)')}
                          value={formData.payrollCutoffDate ?? '0'} 
                          onChange={(e) => handleInputChange('payrollCutoffDate', e.target.value)}
                          className={inputCls}
                        />
                        <p className="text-[11px] text-foreground/55">{t('settingsPage.shifts.cutoffHelp')}</p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className={labelCls}>{t('settingsPage.shifts.graceMin')}</label>
                          <input 
                            type="number" 
                            min="0"
                            disabled={!canUpdateActiveTab}
                            value={formData.gracePeriod ?? 15} 
                            onChange={(e) => handleInputChange('gracePeriod', e.target.value)}
                            className={inputCls}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className={labelCls}>{t('settingsPage.shifts.timezone')}</label>
                          <input 
                            type="number" 
                            disabled={!canUpdateActiveTab}
                            value={formData.timezoneOffset ?? 420} 
                            onChange={(e) => handleInputChange('timezoneOffset', e.target.value)}
                            className={inputCls}
                          />
                        </div>
                      </div>
                      <p className="text-[11px] text-foreground/55">{t('settingsPage.shifts.timezoneHelp')}</p>
                    </div>
                  </div>

                  <div className="bg-card p-5 md:p-6 border border-border shadow-2xs rounded-2xl">
                    <h3 className="text-xs font-bold text-foreground uppercase tracking-widest mb-4 border-l-4 border-primary pl-3">{t('settingsPage.shifts.attWindow', 'Aturan Presensi (Jendela & Guard)')}</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className={labelCls}>{t('settingsPage.shifts.checkinEarly', 'Buka check-in sebelum jam masuk (menit)')}</label>
                        <input
                          type="number"
                          min="0"
                          disabled={!canUpdateActiveTab}
                          value={formData.checkinEarlyMinutes ?? 120}
                          onChange={(e) => handleInputChange('checkinEarlyMinutes', e.target.value)}
                          className={inputCls}
                        />
                        <p className="text-[11px] text-foreground/55">{t('settingsPage.shifts.checkinEarlyHelp', 'Check-in tetap tersedia sampai jam pulang shift (mendukung izin datang telat).')}</p>
                      </div>
                      <div className="space-y-1.5">
                        <label className={labelCls}>{t('settingsPage.shifts.checkoutGuard', 'Jeda minimal sebelum check-out (menit)')}</label>
                        <input
                          type="number"
                          min="0"
                          disabled={!canUpdateActiveTab}
                          value={formData.checkoutGuardMinutes ?? 30}
                          onChange={(e) => handleInputChange('checkoutGuardMinutes', e.target.value)}
                          className={inputCls}
                        />
                        <p className="text-[11px] text-foreground/55">{t('settingsPage.shifts.checkoutGuardHelp', 'Mencegah salah-pencet ganda; pulang sebelum jam pulang ditandai EARLY_DEPARTURE.')}</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="bg-card p-5 md:p-6 border border-border shadow-2xs rounded-2xl">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-widest mb-4 border-l-4 border-amber-500 pl-3">{t('settingsPage.shifts.otIntel')}</h3>

                  {(() => {
                    const otMode = formData.overtimeMode || (formData.autoCalculateOvertime === 'false' ? 'MANUAL' : 'AUTO');
                    const setOtMode = (mode) => {
                      handleInputChange('overtimeMode', mode);
                      handleInputChange('autoCalculateOvertime', mode === 'MANUAL' ? 'false' : 'true');
                    };
                    const holidayOn = formData.holidayOvertimeEnabled !== 'false';
                    const holidayMode = formData.holidayOvertimeCalcMode || 'FULL_WORKED';
                    return (
                      <>
                        {/* Pemilih Mode Lembur */}
                        <div className="mb-4">
                          <label className={labelCls}>{t('settingsPage.shifts.otModeTitle', 'Mode Perhitungan Lembur')}</label>
                          <div className="grid grid-cols-2 gap-3 mt-1.5">
                            <button type="button" disabled={!canUpdateActiveTab} onClick={() => setOtMode('AUTO')}
                              className={`flex flex-col items-start gap-1 p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer ${otMode === 'AUTO' ? 'border-primary bg-primary-soft' : 'border-border bg-secondary hover:border-primary/40'}`}>
                              <span className="text-xs font-bold text-foreground">{t('settingsPage.shifts.otModeAuto', 'Otomatis')}</span>
                              <span className="text-[10px] text-foreground/70 font-medium leading-tight">{t('settingsPage.shifts.otModeAutoDesc', 'Sistem menghitung lembur saat absen pulang')}</span>
                            </button>
                            <button type="button" disabled={!canUpdateActiveTab} onClick={() => setOtMode('MANUAL')}
                              className={`flex flex-col items-start gap-1 p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer ${otMode === 'MANUAL' ? 'border-primary bg-primary-soft' : 'border-border bg-secondary hover:border-primary/40'}`}>
                              <span className="text-xs font-bold text-foreground">{t('settingsPage.shifts.otModeManual', 'Manual (SPL)')}</span>
                              <span className="text-[10px] text-foreground/70 font-medium leading-tight">{t('settingsPage.shifts.otModeManualDesc', 'Lembur hanya dari input Manajemen Lembur')}</span>
                            </button>
                          </div>
                        </div>

                        {otMode === 'MANUAL' ? (
                          <div className="flex items-start gap-3 p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800 rounded-xl">
                            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                            <p className="text-xs text-amber-800 dark:text-amber-200 font-semibold leading-relaxed">{t('settingsPage.shifts.otManualNote', 'Mode Manual aktif: sistem tidak menghitung lembur otomatis saat absen pulang. Input jam lembur melalui menu Manajemen Lembur (SPL).')}</p>
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mb-4">
                              <div className="space-y-1.5">
                                <label className={labelCls}>{t('settingsPage.shifts.otMinMinutes', 'Ambang Minimal (menit)')}</label>
                                <input type="number" min="0" disabled={!canUpdateActiveTab} value={formData.overtimeMinMinutes ?? 30} onChange={(e) => handleInputChange('overtimeMinMinutes', e.target.value)} className={inputCls} />
                              </div>
                              <div className="space-y-1.5">
                                <label className={labelCls}>{t('settingsPage.shifts.otRounding', 'Pembulatan (menit)')}</label>
                                <input type="number" min="0" disabled={!canUpdateActiveTab} value={formData.overtimeRoundingMinutes ?? 30} onChange={(e) => handleInputChange('overtimeRoundingMinutes', e.target.value)} className={inputCls} />
                              </div>
                              <div className="space-y-1.5">
                                <label className={labelCls}>{t('settingsPage.shifts.otRoundingMode', 'Arah Pembulatan')}</label>
                                <select disabled={!canUpdateActiveTab} value={formData.overtimeRoundingMode || 'DOWN'} onChange={(e) => handleInputChange('overtimeRoundingMode', e.target.value)} className={inputCls}>
                                  <option value="DOWN">{t('settingsPage.shifts.otRoundDown', 'Ke bawah')}</option>
                                  <option value="NEAREST">{t('settingsPage.shifts.otRoundNearest', 'Terdekat')}</option>
                                  <option value="UP">{t('settingsPage.shifts.otRoundUp', 'Ke atas')}</option>
                                </select>
                              </div>
                              <div className="space-y-1.5">
                                <label className={labelCls}>{t('settingsPage.shifts.otMaxDay')}</label>
                                <input type="number" min="0" disabled={!canUpdateActiveTab} value={formData.overtimeMaxPerDay ?? 4} onChange={(e) => handleInputChange('overtimeMaxPerDay', e.target.value)} className={inputCls} />
                              </div>
                              <div className="space-y-1.5 sm:col-span-2">
                                <label className={labelCls}>{t('settingsPage.shifts.otMaxMonth')}</label>
                                <input type="number" min="0" disabled={!canUpdateActiveTab} value={formData.overtimeMaxPerMonth ?? 40} onChange={(e) => handleInputChange('overtimeMaxPerMonth', e.target.value)} className={inputCls} />
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-3 p-3.5 bg-secondary border border-border rounded-xl mb-3.5">
                              <div className="space-y-0.5">
                                <p className="text-xs font-bold text-foreground">{t('settingsPage.shifts.otDeductBreak', 'Potong Jam Istirahat')}</p>
                                <p className="text-[11px] text-foreground/65">{t('settingsPage.shifts.otDeductBreakDesc', 'Kurangi durasi istirahat dari jam lembur')}</p>
                              </div>
                              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                                <input type="checkbox" className="sr-only peer" disabled={!canUpdateActiveTab} checked={formData.overtimeDeductBreak === 'true'} onChange={(e) => handleInputChange('overtimeDeductBreak', String(e.target.checked))} />
                                <div className={toggleCls}></div>
                              </label>
                            </div>

                            {/* Sub-kartu Lembur Hari Libur */}
                            <div className="p-4 bg-secondary border border-border rounded-xl">
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                  <div className="w-9 h-9 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-800 rounded-xl flex items-center justify-center text-rose-500 shrink-0"><CalendarCheck className="w-4 h-4" /></div>
                                  <div className="space-y-0.5">
                                    <p className="text-xs font-bold text-foreground">{t('settingsPage.shifts.holidayOt', 'Lembur Hari Libur')}</p>
                                    <p className="text-[11px] text-foreground/65">{t('settingsPage.shifts.holidayOtDesc', 'Hitung lembur otomatis saat masuk di hari libur')}</p>
                                  </div>
                                </div>
                                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                                  <input type="checkbox" className="sr-only peer" disabled={!canUpdateActiveTab} checked={holidayOn} onChange={(e) => handleInputChange('holidayOvertimeEnabled', String(e.target.checked))} />
                                  <div className={toggleCls}></div>
                                </label>
                              </div>

                              {holidayOn && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mt-4 pt-3.5 border-t border-border">
                                  <div className="space-y-1.5">
                                    <label className={labelCls}>{t('settingsPage.shifts.holidayOtMode', 'Cara Hitung')}</label>
                                    <select disabled={!canUpdateActiveTab} value={holidayMode} onChange={(e) => handleInputChange('holidayOvertimeCalcMode', e.target.value)} className="w-full bg-card border border-border rounded-xl px-3.5 py-2 text-xs font-semibold text-foreground focus:outline-none focus:border-primary">
                                      <option value="FULL_WORKED">{t('settingsPage.shifts.holidayOtFull', 'Seluruh durasi kerja')}</option>
                                      <option value="AFTER_TIME">{t('settingsPage.shifts.holidayOtAfter', 'Setelah jam tertentu')}</option>
                                    </select>
                                  </div>
                                  {holidayMode === 'AFTER_TIME' && (
                                    <div className="space-y-1.5">
                                      <label className={labelCls}>{t('settingsPage.shifts.holidayOtStart', 'Jam Mulai')}</label>
                                      <input type="time" disabled={!canUpdateActiveTab} value={formData.holidayOvertimeStartTime || '08:00'} onChange={(e) => handleInputChange('holidayOvertimeStartTime', e.target.value)} className="w-full bg-card border border-border rounded-xl px-3.5 py-2 text-xs font-semibold text-foreground focus:outline-none focus:border-primary" />
                                    </div>
                                  )}
                                  <div className="space-y-1.5">
                                    <label className={labelCls}>{t('settingsPage.shifts.holidayOtMax', 'Maks. Jam Libur')}</label>
                                    <input type="number" min="0" disabled={!canUpdateActiveTab} value={formData.holidayOvertimeMaxHours ?? 12} onChange={(e) => handleInputChange('holidayOvertimeMaxHours', e.target.value)} className="w-full bg-card border border-border rounded-xl px-3.5 py-2 text-xs font-semibold text-foreground focus:outline-none focus:border-primary" />
                                  </div>
                                </div>
                              )}
                            </div>
                          </>
                        )}

                        <div className="flex items-center justify-between gap-3 p-4 bg-secondary border border-border rounded-xl mt-3.5">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800 rounded-xl flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                              <Bell className="w-4 h-4" />
                            </div>
                            <div className="space-y-0.5">
                              <p className="text-xs font-bold text-foreground">{t('settingsPage.shifts.otNotify')}</p>
                              <p className="text-[11px] text-foreground/65">{t('settingsPage.shifts.otNotifyDesc')}</p>
                            </div>
                          </div>
                          <label className="relative inline-flex items-center cursor-pointer shrink-0">
                            <input type="checkbox" className="sr-only peer" disabled={!canUpdateActiveTab} checked={formData.otNotification === 'true'} onChange={(e) => handleInputChange('otNotification', String(e.target.checked))} />
                            <div className={toggleCls}></div>
                          </label>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'Security' && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="bg-card p-5 md:p-6 border border-border shadow-2xs rounded-2xl">
                <div className="flex items-center gap-3.5 mb-6 pb-4 border-b border-border/70">
                  <div className="w-10 h-10 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-foreground tracking-tight">{t('settingsPage.security.title')}</h3>
                    <p className="text-[11px] text-foreground/65 font-medium mt-0.5">{t('settingsPage.security.subtitle')}</p>
                  </div>
                </div>

                <div className="space-y-6">
                  <div className="space-y-3">
                    <div className="flex justify-between items-end px-1">
                      <div className="space-y-0.5">
                        <label className={labelCls}>{t('settingsPage.security.match')}</label>
                        <p className="text-[11px] text-foreground/55 font-medium">{t('settingsPage.security.matchDesc')}</p>
                      </div>
                      <span className="text-xl font-bold text-primary tabular-nums">{formData.faceMatchThreshold ?? 85}%</span>
                    </div>
                    <div className="relative h-8 flex items-center">
                      <div className="absolute inset-0 bg-secondary rounded-full border border-border" />
                      <input 
                        type="range" 
                        min="50" 
                        max="100" 
                        disabled={!canUpdateActiveTab}
                        value={formData.faceMatchThreshold ?? 85}
                        onChange={(e) => handleInputChange('faceMatchThreshold', e.target.value)}
                        className="relative z-10 w-full h-1 bg-transparent appearance-none cursor-pointer accent-primary px-3"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="flex items-center justify-between gap-4 p-4 bg-secondary border border-border rounded-xl hover:border-primary/40 transition-all">
                      <div className="space-y-0.5">
                        <p className="text-sm font-bold text-foreground tracking-tight">{t('settingsPage.face.activeLivenessTitle', 'Deteksi Liveness Aktif (Kedip 1x)')}</p>
                        <p className="text-[11px] text-foreground/65 font-medium">{t('settingsPage.face.activeLivenessDesc', 'Wajibkan kedipan mata saat absen wajah untuk mencegah titip absen pakai foto')}</p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input 
                          type="checkbox" 
                          className="sr-only peer" 
                          disabled={!canUpdateActiveTab}
                          checked={formData.livenessDetection !== 'false'}
                          onChange={(e) => handleInputChange('livenessDetection', String(e.target.checked))}
                        />
                        <div className={toggleCls}></div>
                      </label>
                    </div>

                    <div className="flex items-center justify-between gap-4 p-4 bg-secondary border border-border rounded-xl hover:border-primary/40 transition-all">
                      <div className="space-y-0.5">
                        <p className="text-sm font-bold text-foreground tracking-tight">{t('settingsPage.security.autoEnroll')}</p>
                        <p className="text-[11px] text-foreground/65 font-medium">{t('settingsPage.security.autoEnrollDesc')}</p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input 
                          type="checkbox" 
                          className="sr-only peer" 
                          disabled={!canUpdateActiveTab}
                          checked={formData.autoEnrollment === 'true'}
                          onChange={(e) => handleInputChange('autoEnrollment', String(e.target.checked))}
                        />
                        <div className={toggleCls}></div>
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800 p-5 rounded-2xl flex flex-col sm:flex-row gap-4 items-center">
                <div className="w-12 h-12 bg-emerald-100 dark:bg-emerald-900/50 rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div className="space-y-1 text-center sm:text-left">
                  <h4 className="text-sm font-bold text-emerald-900 dark:text-emerald-200 tracking-tight">{t('settingsPage.security.encryption')}</h4>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300/90 font-medium leading-relaxed">
                    {t('settingsPage.security.encryptionDesc').split('ISO/IEC 27001')[0]}
                    <span className="font-bold">ISO/IEC 27001</span>
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'Permissions' && (
            <AdminPermissions />
          )}

          {activeTab === 'License' && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="bg-card p-5 md:p-6 border border-border rounded-2xl shadow-2xs">
                <div className="flex items-center gap-3.5 mb-6 pb-4 border-b border-border/70">
                  <div className="w-10 h-10 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-foreground tracking-tight">{t('settingsPage.license.title')}</h3>
                    <p className="text-[11px] text-foreground/65 font-medium mt-0.5">{t('settingsPage.license.subtitle')}</p>
                  </div>
                </div>

                <div className="space-y-4">
                  <label className={labelCls}>{t('settingsPage.license.key')}</label>
                  <textarea 
                    className="w-full bg-secondary border border-border rounded-xl px-4 py-3.5 text-sm font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all placeholder:text-foreground/45 min-h-[110px] resize-none"
                    value={formData.licenseKey || ''}
                    onChange={(e) => handleInputChange('licenseKey', e.target.value)}
                    placeholder={t('settingsPage.license.placeholder')}
                  />
                  
                  {(() => {
                    if (!formData.licenseKey) return null;
                    try {
                      const parts = formData.licenseKey.split('.');
                      if (parts.length !== 2) throw new Error();
                      const payload = JSON.parse(atob(parts[0]));
                      const isExpired = new Date() > new Date(payload.expiry);
                      return (
                        <div className={`p-5 rounded-2xl border ${isExpired ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800' : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'}`}>
                          <div className="flex items-center gap-2.5 mb-3.5">
                            {isExpired ? <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400" /> : <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
                            <h4 className={`text-sm font-bold ${isExpired ? 'text-rose-900 dark:text-rose-200' : 'text-emerald-900 dark:text-emerald-200'}`}>
                              {isExpired ? t('settingsPage.license.expired') : t('settingsPage.license.valid')}
                            </h4>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div>
                              <p className="text-[10px] uppercase font-bold text-foreground/65 mb-0.5">{t('settingsPage.license.to')}</p>
                              <p className="text-sm font-semibold text-foreground">{payload.client}</p>
                            </div>
                            <div>
                              <p className="text-[10px] uppercase font-bold text-foreground/65 mb-0.5">{t('settingsPage.license.expiry')}</p>
                              <p className={`text-sm font-semibold ${isExpired ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'}`}>{payload.expiry}</p>
                            </div>
                            <div>
                              <p className="text-[10px] uppercase font-bold text-foreground/65 mb-0.5">{t('settingsPage.license.limit')}</p>
                              <p className="text-sm font-semibold text-foreground">{payload.limit} {t('settingsPage.license.personnel')}</p>
                            </div>
                          </div>
                        </div>
                      );
                    } catch {
                      return (
                        <div className="p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl text-amber-800 dark:text-amber-200 text-xs font-semibold flex items-center gap-2.5">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          {t('settingsPage.license.invalid')}
                        </div>
                      );
                    }
                  })()}
                  
                  <p className="text-xs text-foreground/65">
                    {t('settingsPage.license.help')}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Sticky Save Bar whenever any global setting has unsaved changes */}
      {hasUnsavedChanges && (
        <StickyActionBar>
          <div className="flex items-center gap-2.5 text-xs font-semibold text-foreground">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
            <span>
              {t('settingsPage.unsavedBanner', {
                count: dirtyKeys.length,
                defaultValue: `${dirtyKeys.length} perubahan pengaturan belum disimpan`
              })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDiscard}
              disabled={saveMutation.isPending}
              className="px-3.5 py-2 rounded-xl text-xs font-bold text-foreground/75 hover:text-foreground bg-secondary hover:bg-border/60 border border-border inline-flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t('common.cancel', 'Batal')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saveMutation.isPending}
              className="bg-primary hover:bg-primary-dark text-primary-foreground px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 disabled:opacity-50 transition-all shadow-2xs cursor-pointer"
            >
              {saveMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              {saveMutation.isPending ? t('settingsPage.saving') : t('settingsPage.btnSave')}
            </button>
          </div>
        </StickyActionBar>
      )}

      {/* Location Modal */}
      {isLocationModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setLocationModalOpen(false)}></div>
          <div className="bg-card shadow-2xl w-full max-w-lg relative z-10 overflow-hidden animate-in zoom-in-95 duration-200 rounded-2xl border border-border">
            <div className="px-6 py-4 border-b border-border flex justify-between items-center bg-secondary">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground tracking-tight">
                    {editingLocation ? t('settingsPage.locationModal.editTitle') : t('settingsPage.locationModal.addTitle')}
                  </h3>
                  <p className="text-[10px] text-foreground/65 font-bold uppercase tracking-wider">{t('settingsPage.locationModal.subtitle')}</p>
                </div>
              </div>
              <button type="button" onClick={() => setLocationModalOpen(false)} className="w-8 h-8 flex items-center justify-center hover:bg-border rounded-lg transition-colors text-foreground/70 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            
            <form onSubmit={handleLocationSubmit} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className={labelCls}>{t('settingsPage.locationModal.name')}</label>
                <input 
                  type="text" 
                  required
                  value={locationForm.name}
                  onChange={(e) => setLocationForm({...locationForm, name: e.target.value})}
                  className={inputCls}
                  placeholder={t('settingsPage.locationModal.namePlaceholder')}
                />
              </div>
              
              <div className="space-y-1.5">
                <label className={labelCls}>{t('settingsPage.locationModal.address')}</label>
                <input 
                  type="text" 
                  value={locationForm.address}
                  onChange={(e) => setLocationForm({...locationForm, address: e.target.value})}
                  className={inputCls}
                  placeholder={t('settingsPage.locationModal.addressPlaceholder')}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className={labelCls}>{t('settingsPage.locationModal.lat')}</label>
                  <input 
                    type="number" 
                    step="any"
                    required
                    value={locationForm.lat}
                    onChange={(e) => setLocationForm({...locationForm, lat: e.target.value})}
                    className={inputCls}
                    placeholder="-6.XXXX"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className={labelCls}>{t('settingsPage.locationModal.lng')}</label>
                  <input 
                    type="number" 
                    step="any"
                    required
                    value={locationForm.lng}
                    onChange={(e) => setLocationForm({...locationForm, lng: e.target.value})}
                    className={inputCls}
                    placeholder="106.XXXX"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex justify-between items-end px-1">
                  <label className={labelCls}>{t('settingsPage.locationModal.radius')}</label>
                  <span className="text-base font-bold text-primary tabular-nums">{locationForm.radius}m</span>
                </div>
                <div className="relative h-7 flex items-center">
                  <div className="absolute inset-0 bg-secondary rounded-full border border-border" />
                  <input 
                    type="range" 
                    min="50" 
                    max="1000" 
                    step="50"
                    value={locationForm.radius}
                    onChange={(e) => setLocationForm({...locationForm, radius: parseInt(e.target.value, 10)})}
                    className="relative z-10 w-full h-1 bg-transparent appearance-none cursor-pointer accent-primary px-3"
                  />
                </div>
              </div>
              
              <div className="flex gap-3 pt-3 border-t border-border">
                <button 
                  type="button"
                  onClick={() => setLocationModalOpen(false)}
                  className="flex-1 py-2.5 text-xs font-bold text-foreground/70 uppercase tracking-wider hover:text-foreground hover:bg-secondary rounded-xl transition-all cursor-pointer"
                >
                  {t('settingsPage.locationModal.cancel')}
                </button>
                <button 
                  type="submit"
                  disabled={createLocationMutation.isPending || updateLocationMutation.isPending}
                  className="flex-[2] bg-primary hover:bg-primary-dark text-primary-foreground py-2.5 rounded-xl text-xs font-bold tracking-wider uppercase flex items-center justify-center gap-2 disabled:opacity-50 transition-all shadow-2xs cursor-pointer"
                >
                  {createLocationMutation.isPending || updateLocationMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {t('settingsPage.locationModal.submit')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Shift Modal */}
      {isShiftModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setShiftModalOpen(false)}></div>
          <div className="bg-card shadow-2xl w-full max-w-lg relative z-10 overflow-hidden animate-in zoom-in-95 duration-200 rounded-2xl border border-border max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-border flex justify-between items-center bg-secondary shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground tracking-tight">
                    {editingShift ? t('settingsPage.shiftModal.editTitle') : t('settingsPage.shiftModal.addTitle')}
                  </h3>
                  <p className="text-[10px] text-foreground/65 font-bold uppercase tracking-wider">{t('settingsPage.shiftModal.subtitle')}</p>
                </div>
              </div>
              <button type="button" onClick={() => setShiftModalOpen(false)} className="w-8 h-8 flex items-center justify-center hover:bg-border rounded-lg transition-colors text-foreground/70 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            
            <form onSubmit={handleShiftSubmit} className="p-6 space-y-4 overflow-y-auto">
              <div className="space-y-1.5">
                <label className={labelCls}>{t('settingsPage.shiftModal.name')}</label>
                <input 
                  type="text" 
                  required
                  value={shiftForm.name}
                  onChange={(e) => setShiftForm({...shiftForm, name: e.target.value})}
                  className={inputCls}
                  placeholder={t('settingsPage.shiftModal.namePlaceholder')}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className={labelCls}>{t('settingsPage.shiftModal.start')}</label>
                  <input 
                    type="time" 
                    required
                    value={shiftForm.startTime}
                    onChange={(e) => setShiftForm({...shiftForm, startTime: e.target.value})}
                    className={inputCls}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className={labelCls}>{t('settingsPage.shiftModal.end')}</label>
                  <input 
                    type="time" 
                    required
                    value={shiftForm.endTime}
                    onChange={(e) => setShiftForm({...shiftForm, endTime: e.target.value})}
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className={labelCls}>{t('settingsPage.shiftModal.breakStart')}</label>
                  <input 
                    type="time" 
                    value={shiftForm.breakStart}
                    onChange={(e) => setShiftForm({...shiftForm, breakStart: e.target.value})}
                    className={inputCls}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className={labelCls}>{t('settingsPage.shiftModal.breakEnd')}</label>
                  <input 
                    type="time" 
                    value={shiftForm.breakEnd}
                    onChange={(e) => setShiftForm({...shiftForm, breakEnd: e.target.value})}
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className={labelCls}>{t('settingsPage.shiftModal.grace')}</label>
                <input
                  type="number"
                  min="0"
                  value={shiftForm.gracePeriod}
                  onChange={(e) => setShiftForm({...shiftForm, gracePeriod: e.target.value === '' ? '' : parseInt(e.target.value, 10) || 0})}
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className={labelCls}>{t('settingsPage.shiftModal.saturday')}</label>
                  <select 
                    value={shiftForm.saturdayType || 'HALF_DAY'}
                    onChange={(e) => setShiftForm({...shiftForm, saturdayType: e.target.value})}
                    className={inputCls}
                  >
                    <option value="HALF_DAY">{t('settingsPage.shiftModal.saturdayOptions.HALF_DAY')}</option>
                    <option value="FULL_DAY">{t('settingsPage.shiftModal.saturdayOptions.FULL_DAY')}</option>
                    <option value="OFF">{t('settingsPage.shiftModal.saturdayOptions.OFF')}</option>
                  </select>
                </div>
                {(shiftForm.saturdayType || 'HALF_DAY') === 'HALF_DAY' && (
                  <div className="space-y-1.5">
                    <label className={labelCls}>{t('settingsPage.shiftModal.saturdayEnd')}</label>
                    <input 
                      type="time" 
                      required={(shiftForm.saturdayType || 'HALF_DAY') === 'HALF_DAY'}
                      value={shiftForm.saturdayEndTime || '13:00'}
                      onChange={(e) => setShiftForm({...shiftForm, saturdayEndTime: e.target.value})}
                      className={inputCls}
                    />
                  </div>
                )}
              </div>
              
              <div className="flex gap-3 pt-3 border-t border-border">
                <button 
                  type="button"
                  onClick={() => setShiftModalOpen(false)}
                  className="flex-1 py-2.5 text-xs font-bold text-foreground/70 uppercase tracking-wider hover:text-foreground hover:bg-secondary rounded-xl transition-all cursor-pointer"
                >
                  {t('settingsPage.shiftModal.cancel')}
                </button>
                <button 
                  type="submit"
                  disabled={createShiftMutation.isPending || updateShiftMutation.isPending}
                  className="flex-[2] bg-primary hover:bg-primary-dark text-primary-foreground py-2.5 rounded-xl text-xs font-bold tracking-wider uppercase flex items-center justify-center gap-2 disabled:opacity-50 transition-all shadow-2xs cursor-pointer"
                >
                  {createShiftMutation.isPending || updateShiftMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {t('settingsPage.shiftModal.submit')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Shift to Departments Modal */}
      {isAssignModalOpen && assigningShift && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setAssignModalOpen(false)}></div>
          <div className="bg-card shadow-2xl w-full max-w-lg relative z-10 overflow-hidden animate-in zoom-in-95 duration-200 rounded-2xl border border-border">
            <div className="px-6 py-4 border-b border-border flex justify-between items-center bg-secondary">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground tracking-tight">
                    {t('settingsPage.shifts.applyModalTitle', 'Terapkan Shift ke Departemen')}
                  </h3>
                  <p className="text-[10px] text-foreground/65 font-bold uppercase tracking-wider">{assigningShift.name}</p>
                </div>
              </div>
              <button type="button" onClick={() => setAssignModalOpen(false)} className="w-8 h-8 flex items-center justify-center hover:bg-border rounded-lg transition-colors text-foreground/70 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            
            <form onSubmit={handleAssignSubmit} className="p-6 space-y-5">
              <div className="p-4 bg-primary-soft border border-primary-soft-border rounded-xl flex items-start gap-3">
                <Clock className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
                <div>
                  <h4 className="text-xs font-bold text-primary-soft-text uppercase tracking-wide">{t('settingsPage.shifts.workHoursDetail', 'Detail Jam Kerja Shift')}</h4>
                  <p className="text-xs font-semibold text-foreground/85 mt-0.5">
                    {assigningShift.startTime} — {assigningShift.endTime} | {t('settingsPage.shifts.grace')}: {assigningShift.gracePeriod}m
                  </p>
                  <p className="text-[11px] font-medium text-foreground/65 mt-0.5">
                    {t('settingsPage.shifts.applyNote', '*Karyawan di departemen terpilih akan diubah shift-nya menjadi shift ini.')}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex justify-between items-center">
                  <label className={labelCls}>{t('settingsPage.shifts.selectDeptSection', 'Pilih Departemen / Bagian')}</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedDepts(departmentsList.map(d => d.id))}
                      className="text-[10px] font-bold text-primary uppercase hover:underline cursor-pointer"
                    >
                      {t('common.selectAll', 'Pilih Semua')}
                    </button>
                    <span className="text-[10px] text-foreground/30 font-bold">•</span>
                    <button
                      type="button"
                      onClick={() => setSelectedDepts([])}
                      className="text-[10px] font-bold text-rose-600 uppercase hover:underline cursor-pointer"
                    >
                      {t('common.clear', 'Hapus Semua')}
                    </button>
                  </div>
                </div>
                
                <div className="max-h-56 overflow-y-auto border border-border rounded-xl p-3 bg-secondary/50 space-y-2 custom-scrollbar">
                  {departmentsList.map(dept => {
                    const isChecked = selectedDepts.includes(dept.id);
                    return (
                      <label 
                        key={dept.id} 
                        className={`flex items-center gap-3 p-2.5 rounded-xl border transition-all cursor-pointer ${
                          isChecked 
                            ? 'bg-primary-soft border-primary-soft-border' 
                            : 'bg-card border-border hover:border-foreground/25'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedDepts([...selectedDepts, dept.id]);
                            } else {
                              setSelectedDepts(selectedDepts.filter(id => id !== dept.id));
                            }
                          }}
                          className="w-4 h-4 rounded text-primary focus:ring-primary border-border"
                        />
                        <span className="text-xs font-bold text-foreground uppercase tracking-wide">
                          {dept.name}
                        </span>
                      </label>
                    );
                  })}
                  {departmentsList.length === 0 && (
                    <p className="text-xs text-foreground/50 text-center py-4">{t('settingsPage.shifts.noDepts', 'Tidak ada data departemen.')}</p>
                  )}
                </div>
              </div>

              <div className="flex gap-3 pt-3 border-t border-border">
                <button 
                  type="button"
                  onClick={() => setAssignModalOpen(false)}
                  className="flex-1 py-2.5 text-xs font-bold text-foreground/70 uppercase tracking-wider hover:text-foreground hover:bg-secondary rounded-xl transition-all cursor-pointer"
                >
                  {t('common.cancel', 'Batal')}
                </button>
                <button 
                  type="submit"
                  disabled={assignShiftMutation.isPending}
                  className="flex-[2] bg-primary hover:bg-primary-dark text-primary-foreground py-2.5 rounded-xl text-xs font-bold tracking-wider uppercase flex items-center justify-center gap-2 disabled:opacity-50 transition-all shadow-2xs cursor-pointer"
                >
                  {assignShiftMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {t('common.saveChanges', 'Simpan Perubahan')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      
      {/* Map Modal */}
      {isMapModalOpen && (
        <LocationMapModal 
          isOpen={isMapModalOpen} 
          onClose={() => setMapModalOpen(false)} 
          location={selectedMapLocation} 
        />
      )}
    </div>
  );
};

export default Settings;
