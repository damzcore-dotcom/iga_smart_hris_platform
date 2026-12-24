import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LanguageSelector } from '../common/LanguageSelector';
import { ThemeSwitcher } from '../common/ThemeSwitcher';
import { useTheme } from '../../contexts/ThemeContext';
import {
  LayoutDashboard,
  Users,
  CalendarCheck,
  CalendarClock,
  CalendarOff,
  Settings,
  LogOut,
  Bell,
  Search,
  Menu,
  X,
  Loader2,
  UserCircle,
  UserCheck,
  Megaphone,
  ScanFace,
  Database,
  Fingerprint,
  Shield,
  Banknote,
  Receipt,
  HardHat,
  Clock,
  Video,
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  PanelLeftOpen,
  FileText,
  FileCheck2,
  GraduationCap,
  UserMinus,
  SlidersHorizontal,
  ClipboardCheck,
  Award,
  Cpu,
} from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { authAPI, dashboardAPI, employeeAPI } from '../../services/api';
import LicenseFooter from '../LicenseFooter';
import EditorialEmployeeInspector from './EditorialEmployeeInspector';
import { useEditorialInspector } from '../../contexts/EditorialInspectorContext';

const AdminLayout = () => {
  const { t } = useTranslation();
  const { isEditorial } = useTheme();
  const { resetInspector } = useEditorialInspector();
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 1024 : false);
  const [isSidebarOpen, setSidebarOpen] = useState(typeof window !== 'undefined' ? window.innerWidth >= 1024 : true);
  const [isNotificationsOpen, setNotificationsOpen] = useState(false);
  const [isProfileOpen, setProfileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const location = useLocation();
  const navigate = useNavigate();

  // Handle responsive mobile drawer breakpoint (<1024px)
  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 1024;
      setIsMobile(mobile);
      setSidebarOpen(!mobile);
      if (!mobile) setMobileSearchOpen(false);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Debounce the search box so we don't query the API on every keystroke
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 250);
    return () => clearTimeout(id);
  }, [searchQuery]);

  // Scroll content to top on route change & auto-close mobile drawer / search dropdown
  const mainRef = useRef(null);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    setSearchOpen(false);
    setMobileSearchOpen(false);
    setProfileOpen(false);
    resetInspector();
    if (isMobile) setSidebarOpen(false);
  }, [location.pathname, isMobile, resetInspector]);

  // Collapsible infrequent groups in Editorial sidebar (Devices & System collapsed by default unless active)
  const [collapsedGroups, setCollapsedGroups] = useState({
    devicesBiometric: true,
    system: true,
  });

  const toggleGroupCollapse = (groupId) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  // Active module index for Dual-Rail Icon Dock (syncs automatically with current route)
  const [selectedGroupIdx, setSelectedGroupIdx] = useState(null);
  const isGroupActive = (group) => group.items.some((it) => location.pathname === it.path);

  useEffect(() => {
    setSelectedGroupIdx(null);
  }, [location.pathname]);

  const menuGroups = [
    {
      id: 'main',
      title: t('navigation.groups.main'),
      icon: LayoutDashboard,
      items: [
        { name: t('navigation.dashboard'), path: '/admin', icon: LayoutDashboard, key: 'dashboard' },
        { name: t('navigation.announcements'), path: '/admin/announcements', icon: Megaphone, key: 'announcements' },
      ],
    },
    {
      id: 'attendance',
      title: t('navigation.groups.attendance'),
      icon: CalendarCheck,
      items: [
        { name: t('navigation.attendanceData'), path: '/admin/attendance', icon: CalendarCheck, key: 'attendance' },
        { name: t('navigation.shiftRoster'), path: '/admin/shift-roster', icon: CalendarClock, key: 'shift-roster' },
        { name: t('navigation.dailyWorkers'), path: '/admin/daily-workers', icon: HardHat, key: 'daily-workers' },
        { name: t('navigation.overtimeSpl'), path: '/admin/overtime-spl', icon: Clock, key: 'overtime-spl' },
        { name: t('navigation.manualCorrection'), path: '/admin/manual-correction', icon: SlidersHorizontal, key: 'manual-correction' },
      ],
    },
    {
      id: 'approvals',
      title: t('navigation.groups.approvals', 'Pengajuan & Approval'),
      icon: ClipboardCheck,
      items: [
        { name: t('navigation.leaveRequests'), path: '/admin/leave-requests', icon: CalendarOff, key: 'leave-requests' },
        { name: t('navigation.corrections'), path: '/admin/corrections', icon: FileCheck2, key: 'corrections' },
        { name: t('navigation.profileRequests'), path: '/admin/profile-requests', icon: UserCheck, key: 'profile-requests', fallbackKey: 'employees' },
        { name: t('navigation.claimApproval'), path: '/admin/claims', icon: Receipt, key: 'claims', fallbackKey: 'payroll' },
      ],
    },
    {
      id: 'workforce',
      title: t('navigation.groups.workforce'),
      icon: Users,
      items: [
        { name: t('navigation.employees'), path: '/admin/employees', icon: Users, key: 'employees' },
        { name: t('navigation.contracts'), path: '/admin/contracts', icon: FileText, key: 'contracts' },
        { name: t('navigation.training'), path: '/admin/training', icon: GraduationCap, key: 'training' },
        { name: t('navigation.kpiEvaluation'), path: '/admin/kpi', icon: Award, key: 'kpi', fallbackKey: 'employees' },
        { name: t('navigation.terminated'), path: '/admin/terminated', icon: UserMinus, key: 'employees' },
      ],
    },
    {
      id: 'payroll',
      title: t('navigation.groups.payroll'),
      icon: Banknote,
      items: [
        { name: t('navigation.payrollProcess'), path: '/admin/payroll', icon: Banknote, key: 'payroll' },
        { name: t('navigation.payrollSettings'), path: '/admin/payroll-settings', icon: SlidersHorizontal, key: 'payroll-settings' },
      ],
    },
    {
      id: 'devicesBiometric',
      title: t('navigation.groups.devicesBiometric', 'Perangkat & Biometrik'),
      icon: Fingerprint,
      collapsible: true,
      items: [
        { name: t('navigation.devices'), path: '/admin/devices', icon: Cpu, key: 'devices' },
        { name: t('navigation.fingerprintData'), path: '/admin/fingerprint', icon: Fingerprint, key: 'fingerprint' },
        { name: t('navigation.faceCheck'), path: '/admin/face-check', icon: ScanFace, key: 'face-check', sectionLabel: t('navigation.sections.visionCctv', 'KAMERA & WAJAH') },
        { name: t('navigation.faceEnrollment'), path: '/admin/face-enrollment', icon: Camera, key: 'face-check' },
        { name: t('navigation.cameras'), path: '/admin/cameras', icon: Video, key: 'face-check' },
        { name: t('navigation.unknownAlerts'), path: '/admin/unknown-alerts', icon: AlertTriangle, key: 'face-check' },
      ],
    },
    {
      id: 'system',
      title: t('navigation.groups.system'),
      icon: Settings,
      collapsible: true,
      items: [
        { name: t('navigation.users'), path: '/admin/users', icon: UserCircle, key: 'users' },
        { name: t('navigation.backup'), path: '/admin/backup', icon: Database, key: 'backup' },
        { name: t('navigation.settings'), path: '/admin/settings', icon: Settings, key: 'settings' },
        { name: t('navigation.auditLog'), path: '/admin/audit-log', icon: Shield, key: 'audit-log', superAdminOnly: true },
      ],
    },
  ];

  // Auto-expand collapsible group if user navigates into it
  useEffect(() => {
    const active = menuGroups.find((g) => g.collapsible && g.items.some((it) => location.pathname === it.path));
    if (active) {
      setCollapsedGroups((prev) => (prev[active.id] ? { ...prev, [active.id]: false } : prev));
    }
  }, [location.pathname]);

  const { data: userData } = useQuery({
    queryKey: ['me'],
    queryFn: () => authAPI.getMe(),
  });

  const { data: notificationsData } = useQuery({
    queryKey: ['admin-notifications'],
    queryFn: () => dashboardAPI.getAdminNotifications(),
    refetchInterval: 60000,
  });

  const { data: empSearchData, isFetching: empSearching } = useQuery({
    queryKey: ['global-employee-search', debouncedSearch],
    queryFn: () => employeeAPI.getAll({ search: debouncedSearch, limit: 6, light: 'true' }),
    enabled: (searchOpen || mobileSearchOpen) && debouncedSearch.length >= 2,
    staleTime: 30000,
  });
  const employeeResults = debouncedSearch.length >= 2 && empSearchData?.data ? empSearchData.data : [];

  const notifications = notificationsData?.data || [];
  const unreadCount = notifications.length;

  const user = userData?.data || authAPI.getStoredUser() || { name: 'Admin', role: 'ADMIN' };

  // Filter groups respecting both primary key and App.jsx fallbackKey
  const visibleGroups = menuGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (item.superAdminOnly) return user.role === 'SUPER_ADMIN';
        if (user.role === 'SUPER_ADMIN' || user.permissions === 'ALL') return true;
        if (!user.permissions || !Array.isArray(user.permissions)) return false;

        if (item.key === 'settings') {
          const hasMaster = user.permissions.some((p) => p.menuKey === 'settings' && p.canRead);
          const hasSub = user.permissions.some((p) => p.menuKey.startsWith('settings-') && p.canRead);
          return hasMaster || hasSub;
        }

        const perm = user.permissions.find((p) => p.menuKey === item.key);
        if (perm?.canRead) return true;
        if (item.fallbackKey) {
          const fb = user.permissions.find((p) => p.menuKey === item.fallbackKey);
          return !!fb?.canRead;
        }
        return false;
      }),
    }))
    .filter((group) => group.items.length > 0);

  const pageResults =
    debouncedSearch.length >= 1
      ? visibleGroups
          .flatMap((g) =>
            g.items
              .filter((it) => (it.name || '').toLowerCase().includes(debouncedSearch.toLowerCase()))
              .map((it) => ({ name: it.name, path: it.path, icon: it.icon, group: g.title }))
          )
          .slice(0, 6)
      : [];

  const hasResults = employeeResults.length > 0 || pageResults.length > 0;
  const showSearchDropdown = (searchOpen || mobileSearchOpen) && debouncedSearch.length >= 1;

  const closeSearch = () => {
    setSearchOpen(false);
    setMobileSearchOpen(false);
    setSearchQuery('');
  };
  const goToEmployee = (emp) => {
    closeSearch();
    navigate('/admin/employees', { state: { editEmployeeCode: emp.employeeCode, cameFrom: location.pathname } });
  };
  const goToPage = (pg) => {
    closeSearch();
    navigate(pg.path, pg.tab ? { state: { tab: pg.tab } } : undefined);
  };
  const handleSearchKeyDown = (e) => {
    if (e.key === 'Escape') {
      setSearchOpen(false);
      setMobileSearchOpen(false);
      e.currentTarget.blur();
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (employeeResults[0]) goToEmployee(employeeResults[0]);
      else if (pageResults[0]) goToPage(pageResults[0]);
    }
  };

  const handleLogout = () => {
    authAPI.logout();
    navigate('/login');
  };

  const routeGroupIdx = Math.max(0, visibleGroups.findIndex((g) => isGroupActive(g)));
  const activeGroupIdx = selectedGroupIdx !== null && visibleGroups[selectedGroupIdx] ? selectedGroupIdx : routeGroupIdx;
  const activeGroup = visibleGroups[activeGroupIdx] || visibleGroups[0];

  const userInitials = (user.name || 'A')
    .split(' ')
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  // Active page title for Editorial Header
  const activePageTitle = (() => {
    for (const g of visibleGroups) {
      for (const it of g.items) {
        if (location.pathname === it.path) return it.name;
      }
    }
    return t('navigation.dashboard');
  })();

  const renderSearchResults = () => (
    <div className="max-h-[400px] overflow-y-auto py-1">
      {pageResults.length > 0 && (
        <div className="px-2 pt-1">
          <p className="px-2 py-1 text-[10px] font-bold text-foreground/50 uppercase tracking-widest">
            {t('navigation.menu', 'Halaman')}
          </p>
          {pageResults.map((pg, i) => {
            const Ic = pg.icon || LayoutDashboard;
            return (
              <button
                key={`pg-${i}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  goToPage(pg);
                }}
                className="w-full flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-primary-soft text-left transition-colors cursor-pointer"
              >
                <span className="w-8 h-8 rounded-lg bg-primary-soft text-primary flex items-center justify-center shrink-0">
                  <Ic className="w-4 h-4" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium text-foreground truncate">{pg.name}</span>
                  <span className="block text-[10px] text-foreground/50 truncate">{pg.group}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className={`px-2 pt-1 ${pageResults.length > 0 ? 'border-t border-border mt-1' : ''}`}>
        <p className="px-2 py-1 text-[10px] font-bold text-foreground/50 uppercase tracking-widest flex items-center gap-2">
          {t('navigation.employees')}
          {empSearching && <Loader2 className="w-3 h-3 animate-spin text-foreground/50" />}
        </p>
        {debouncedSearch.length < 2 ? (
          <p className="px-2 py-2 text-xs text-foreground/50">{t('common.searchHint')}</p>
        ) : employeeResults.length === 0 ? (
          !empSearching && <p className="px-2 py-2 text-xs text-foreground/50">{t('common.noSearchResults')}</p>
        ) : (
          employeeResults.map((emp) => (
            <button
              key={emp.dbId}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                goToEmployee(emp);
              }}
              className="w-full flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-primary-soft text-left transition-colors cursor-pointer"
            >
              <span className="w-8 h-8 rounded-full bg-secondary text-foreground/75 flex items-center justify-center shrink-0 text-xs font-bold uppercase">
                {emp.name?.charAt(0) || '?'}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium text-foreground truncate">{emp.name}</span>
                <span className="block text-[10px] text-foreground/50 truncate">
                  {emp.employeeCode} · {emp.dept}
                </span>
              </span>
            </button>
          ))
        )}
      </div>

      {!hasResults && debouncedSearch.length >= 2 && !empSearching && (
        <div className="px-4 py-6 text-center text-xs text-foreground/50">
          {t('common.noSearchResultsFor', { query: debouncedSearch })}
        </div>
      )}
    </div>
  );

  return (
    <div
      className={`flex h-screen print:h-auto relative overflow-hidden print:overflow-visible font-sans ${
        isEditorial ? 'editorial-canvas' : 'bg-secondary'
      } print:bg-card ${isSidebarOpen ? 'sidebar-open' : 'sidebar-collapsed'}`}
    >
      {/* Mobile Drawer Backdrop */}
      {isMobile && isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-xs z-40 lg:hidden animate-in fade-in duration-200"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {isEditorial ? (
        /* ═══ EDITORIAL SINGLE WARM-STONE SIDEBAR ═══ */
        <aside
          className={`editorial-sidebar border-r border-border flex flex-col shrink-0 print:hidden transition-all duration-300 ${
            isMobile
              ? `fixed inset-y-0 left-0 z-50 w-[240px] shadow-2xl ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}`
              : `relative z-30 ${isSidebarOpen ? 'w-[236px] opacity-100' : 'w-0 opacity-0 overflow-hidden border-r-0'}`
          }`}
        >
          {/* Brand Row */}
          <div className="h-14 px-4 flex items-center justify-between border-b border-border shrink-0">
            <Link to="/admin" className="flex items-center gap-2.5 min-w-0 group">
              <div className="w-8 h-8 rounded-lg bg-primary text-primary-foreground font-black text-xs tracking-wider flex items-center justify-center shrink-0 transition-transform group-hover:scale-105">
                IGA
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-foreground leading-tight truncate">Smart HRIS</div>
                <div className="text-[10px] text-foreground/50 font-medium truncate">Editorial Workspace</div>
              </div>
            </Link>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              title={t('navigation.collapseMenu', 'Lipat panel menu')}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-foreground/50 hover:text-foreground hover:bg-card transition-colors shrink-0 cursor-pointer"
            >
              {isMobile ? <X className="w-4 h-4" /> : <ChevronsLeft className="w-4 h-4" />}
            </button>
          </div>

          {/* All Menu Groups in Clean Editorial Hierarchy */}
          <nav className="flex-1 px-2.5 py-2.5 space-y-2.5 overflow-y-auto custom-scrollbar">
            {visibleGroups.map((group) => {
              const isCollapsed = group.collapsible && collapsedGroups[group.id];
              const groupHasActive = isGroupActive(group);
              return (
                <div key={group.id} className="space-y-0.5">
                  {group.collapsible ? (
                    <button
                      type="button"
                      onClick={() => toggleGroupCollapse(group.id)}
                      className="w-full flex items-center justify-between px-2.5 py-1 rounded-md text-[9.5px] font-bold uppercase tracking-widest text-foreground/45 hover:text-foreground/75 hover:bg-card/60 transition-colors cursor-pointer"
                    >
                      <span className="truncate flex items-center gap-1.5">
                        {group.title}
                        {groupHasActive && isCollapsed && (
                          <span className="w-1.5 h-1.5 rounded-full bg-primary inline-block" />
                        )}
                      </span>
                      {isCollapsed ? (
                        <ChevronRight className="w-3 h-3 opacity-60 shrink-0" />
                      ) : (
                        <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
                      )}
                    </button>
                  ) : (
                    <div className="px-2.5 pt-1 pb-0.5 text-[9.5px] font-bold uppercase tracking-widest text-foreground/45 truncate">
                      {group.title}
                    </div>
                  )}

                  {!isCollapsed &&
                    group.items.map((item) => {
                      const Icon = item.icon;
                      const isCurrentItem = location.pathname === item.path;
                      return (
                        <div key={item.path + item.name} className="space-y-0.5">
                          {item.sectionLabel && (
                            <div className="pt-2 pb-0.5 px-2.5">
                              <span className="text-[9px] font-bold text-foreground/35 uppercase tracking-widest">
                                {item.sectionLabel}
                              </span>
                            </div>
                          )}
                          <Link
                            to={item.path}
                            className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[12.5px] transition-all ${
                              isCurrentItem
                                ? 'editorial-nav-active font-semibold'
                                : 'text-foreground/75 hover:text-foreground hover:bg-card/80 font-medium'
                            }`}
                          >
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                isCurrentItem ? 'text-primary-foreground' : 'text-foreground/50'
                              }`}
                            />
                            <span className="truncate">{item.name}</span>
                          </Link>
                        </div>
                      );
                    })}
                </div>
              );
            })}
          </nav>

          {/* Editorial Sidebar Footer: User & Logout */}
          <div className="p-3 border-t border-border flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-primary-soft text-primary-soft-text border border-primary-soft-border font-bold text-xs flex items-center justify-center shrink-0">
                {userInitials}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-foreground truncate">{user.name}</div>
                <div className="text-[10px] font-semibold text-foreground/55 uppercase tracking-wider truncate">
                  {user.role}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title={t('common.logout')}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-foreground/50 hover:text-rose-600 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </aside>
      ) : (
        /* ═══ CLASSIC DUAL-RAIL SIDEBAR ═══ */
        <aside
          className={`flex shrink-0 print:hidden shadow-sm transition-transform duration-300 ${
            isMobile
              ? `fixed inset-y-0 left-0 z-50 ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}`
              : 'relative z-30'
          }`}
        >
          {/* Rail 1: Slim Icon Dock (56px) */}
          <div className="w-14 rail-dock flex flex-col items-center py-3 shrink-0 select-none border-r border-white/5">
            {/* Brand Mark */}
            <Link
              to="/admin"
              title="IGA — Smart HRIS"
              className="w-9 h-9 rounded-xl rail-dock-active font-black text-xs tracking-wider flex items-center justify-center shadow-md transition-transform active:scale-95 mb-4"
            >
              IGA
            </Link>

            {/* Module Icons */}
            <div className="flex-1 flex flex-col items-center gap-2 w-full px-2 overflow-y-auto no-scrollbar">
              {visibleGroups.map((group, idx) => {
                const GroupIcon = group.icon || LayoutDashboard;
                const isCurrent = idx === activeGroupIdx;
                const hasActiveRoute = isGroupActive(group);
                return (
                  <button
                    key={group.id || idx}
                    type="button"
                    title={group.title}
                    onClick={() => {
                      if (isCurrent && isSidebarOpen && !isMobile) {
                        setSidebarOpen(false);
                      } else {
                        setSelectedGroupIdx(idx);
                        setSidebarOpen(true);
                      }
                    }}
                    className={`relative w-11 h-11 rounded-xl flex items-center justify-center transition-all duration-200 cursor-pointer group ${
                      isCurrent
                        ? 'rail-dock-active shadow-md'
                        : hasActiveRoute
                          ? 'bg-white/12 text-white'
                          : 'text-white/55 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <GroupIcon className="w-5 h-5" />
                    {hasActiveRoute && !isCurrent && (
                      <span className="absolute -left-2 top-2.5 bottom-2.5 w-1 rounded-r-full bg-primary" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Bottom User Initials & Logout */}
            <div className="mt-auto pt-3 border-t border-white/10 flex flex-col items-center gap-2.5 w-full px-2">
              <div
                title={`${user.name} (${user.role})`}
                className="w-9 h-9 rounded-xl border border-white/20 bg-white/10 text-white font-bold text-xs flex items-center justify-center"
              >
                {userInitials}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title={t('common.logout')}
                className="w-10 h-10 rounded-xl flex items-center justify-center text-white/55 hover:text-rose-400 hover:bg-rose-500/15 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Rail 2: Secondary Sub-Menu Panel */}
          <div
            className={`${
              isSidebarOpen ? 'w-48 opacity-100 border-r border-border' : 'w-0 opacity-0 overflow-hidden border-r-0'
            } subrail-panel transition-all duration-300 flex flex-col`}
          >
            {activeGroup && (
              <>
                <div className="h-14 px-4 flex items-center justify-between border-b border-border shrink-0">
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-foreground truncate">{activeGroup.title}</h2>
                    <p className="text-[10px] font-medium text-foreground/50 truncate">IGA</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(false)}
                    title={t('navigation.collapseMenu', 'Lipat panel menu')}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-foreground/50 hover:text-foreground hover:bg-secondary transition-colors shrink-0 cursor-pointer"
                  >
                    {isMobile ? <X className="w-4 h-4" /> : <ChevronsLeft className="w-4 h-4" />}
                  </button>
                </div>

                <nav className="flex-1 px-2.5 py-3 space-y-1 overflow-y-auto custom-scrollbar">
                  {activeGroup.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <div key={item.path + item.name} className="space-y-0.5">
                        {item.sectionLabel && (
                          <div className="pt-3 pb-1 px-2.5">
                            <span className="text-[10px] font-bold text-foreground/40 uppercase tracking-widest">
                              {item.sectionLabel}
                            </span>
                          </div>
                        )}
                        <Link
                          to={item.path}
                          className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] transition-all ${
                            location.pathname === item.path
                              ? 'bg-primary-soft text-primary-soft-text font-semibold border border-primary-soft-border shadow-2xs'
                              : 'text-foreground/75 hover:text-foreground hover:bg-secondary border border-transparent'
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              location.pathname === item.path ? 'text-primary' : 'text-foreground/50'
                            }`}
                          />
                          <span className="truncate">{item.name}</span>
                        </Link>
                      </div>
                    );
                  })}
                </nav>

                <div className="px-3 py-2.5 border-t border-border bg-secondary/40 text-[10px] text-foreground/50 flex items-center justify-between">
                  <span className="font-semibold truncate">Smart HRIS Pro</span>
                  <span className="px-1.5 py-0.5 rounded bg-card border border-border font-bold text-foreground/70">
                    v2.0
                  </span>
                </div>
              </>
            )}
          </div>
        </aside>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0 print:overflow-visible">
        {/* Top Navbar (unified h-14, de-duplicated right actions) */}
        <header className="h-14 bg-card border-b border-border flex items-center justify-between px-4 lg:px-5 z-20 shrink-0 print:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            {(isMobile || !isSidebarOpen) && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title={t('navigation.expandMenu', 'Buka panel menu')}
                className="w-9 h-9 flex items-center justify-center hover:bg-secondary rounded-xl text-foreground/70 hover:text-foreground transition-all cursor-pointer shrink-0"
              >
                {isMobile ? <Menu className="w-5 h-5" /> : <PanelLeftOpen className="w-4 h-4" />}
              </button>
            )}
            {isEditorial && (
              <div className="hidden lg:flex items-center gap-2 pr-2.5 mr-0.5 border-r border-border min-w-0">
                <span className="text-sm font-bold text-foreground tracking-tight truncate">{activePageTitle}</span>
              </div>
            )}

            {/* Desktop Global Search */}
            <div className="relative hidden md:block">
              <div className="relative group">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-foreground/50 group-focus-within:text-primary transition-colors z-10" />
                <input
                  type="text"
                  placeholder={t('common.search')}
                  className="bg-secondary/70 border border-border rounded-xl pl-9 pr-3.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary w-56 lg:w-64 focus:w-72 lg:focus:w-80 transition-all text-foreground placeholder:text-foreground/45"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
                  onKeyDown={handleSearchKeyDown}
                />
              </div>

              {showSearchDropdown && !mobileSearchOpen && (
                <div className="absolute left-0 mt-2 w-96 bg-card border border-border rounded-2xl shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150 origin-top-left">
                  {renderSearchResults()}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5">
            {/* Mobile Search Trigger */}
            <button
              type="button"
              onClick={() => setMobileSearchOpen((v) => !v)}
              title={t('common.search')}
              className={`md:hidden w-9 h-9 flex items-center justify-center rounded-xl transition-all cursor-pointer ${
                mobileSearchOpen ? 'bg-primary-soft text-primary' : 'hover:bg-secondary text-foreground/65'
              }`}
            >
              <Search className="w-4.5 h-4.5" />
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen(!isNotificationsOpen);
                  setProfileOpen(false);
                }}
                title={t('common.notifications')}
                className={`w-9 h-9 flex items-center justify-center rounded-xl transition-all relative cursor-pointer ${
                  isNotificationsOpen ? 'bg-primary-soft text-primary' : 'hover:bg-secondary text-foreground/60'
                }`}
              >
                <Bell className="w-4.5 h-4.5" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 bg-rose-500 rounded-full border-2 border-card shadow-sm" />
                )}
              </button>

              {isNotificationsOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setNotificationsOpen(false)} />
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-card border border-border z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-200 origin-top-right rounded-2xl shadow-xl">
                    <div className="p-4 border-b border-border flex justify-between items-center bg-secondary">
                      <div className="flex flex-col">
                        <span className="font-bold text-foreground text-sm">{t('common.notifications')}</span>
                        <span className="text-xs text-foreground/60 mt-0.5">{t('common.realtimeAlerts')}</span>
                      </div>
                      {unreadCount > 0 && (
                        <span className="text-xs bg-primary text-primary-foreground px-2.5 py-1 rounded-lg font-semibold">
                          {unreadCount} {t('common.new')}
                        </span>
                      )}
                    </div>
                    <div className="max-h-96 overflow-y-auto p-2 space-y-1">
                      {notifications.length > 0 ? (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            className="relative p-3.5 hover:bg-secondary rounded-xl transition-all cursor-pointer group"
                          >
                            {n.type === 'warning' && (
                              <div className="absolute left-0 top-3.5 bottom-3.5 w-1 bg-amber-500 rounded-r-full" />
                            )}
                            <p className="text-sm font-semibold text-foreground mb-1 group-hover:text-primary transition-colors">
                              {n.title}
                            </p>
                            <p className="text-xs text-foreground/70 leading-relaxed mb-1.5">{n.desc}</p>
                            <p className="text-[10px] text-foreground/50 font-medium">{n.time}</p>
                          </div>
                        ))
                      ) : (
                        <div className="py-10 text-center flex flex-col items-center gap-2.5">
                          <Bell className="w-7 h-7 text-foreground/35" />
                          <span className="text-xs text-foreground/50 font-medium">{t('common.noNotifications')}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Unified Theme + Layout Mode + Light/Dark Switcher */}
            <ThemeSwitcher />

            {/* Language Selector */}
            <LanguageSelector />

            <div className="h-6 w-px bg-border hidden sm:block" />

            {/* User Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(!isProfileOpen);
                  setNotificationsOpen(false);
                }}
                className="flex items-center gap-2 group cursor-pointer px-1.5 py-1 hover:bg-secondary rounded-xl transition-all"
              >
                <div className="text-right hidden sm:block">
                  <p className="text-xs font-bold text-foreground leading-tight max-w-[120px] truncate">{user.name}</p>
                  <p className="text-[10px] text-primary font-bold uppercase tracking-wide">{user.role}</p>
                </div>
                <div className="w-8.5 h-8.5 rounded-xl border border-border bg-primary-soft text-primary-soft-text font-extrabold text-xs flex items-center justify-center shadow-2xs group-hover:border-primary/40 transition-all">
                  {userInitials}
                </div>
              </button>

              {isProfileOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setProfileOpen(false)} />
                  <div className="absolute right-0 mt-2 w-56 bg-card border border-border rounded-2xl shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150 origin-top-right">
                    <div className="px-4 py-3 border-b border-border bg-secondary/60">
                      <p className="text-xs font-bold text-foreground truncate">{user.name}</p>
                      <p className="text-[10px] font-bold text-primary uppercase tracking-wider">{user.role}</p>
                    </div>
                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          navigate('/admin/settings', { state: { tab: 'Appearance' } });
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-foreground/80 hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
                      >
                        <Settings className="w-4 h-4 text-primary" />
                        {t('navigation.settings')}
                      </button>
                      <div className="my-1 border-t border-border" />
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        {t('common.logout')}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Mobile Global Search Drawer */}
        {mobileSearchOpen && (
          <div className="md:hidden bg-card border-b border-border px-4 py-2.5 z-20 relative print:hidden">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-foreground/50" />
              <input
                type="text"
                autoFocus
                placeholder={t('common.search')}
                className="w-full bg-secondary/70 border border-border rounded-xl pl-9 pr-9 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-foreground"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
              />
              <button
                type="button"
                onClick={closeSearch}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-foreground/50 hover:text-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {showSearchDropdown && (
              <div className="mt-2 bg-card border border-border rounded-2xl shadow-xl overflow-hidden">
                {renderSearchResults()}
              </div>
            )}
          </div>
        )}

        {/* Page Container (+ 3rd Column Editorial Employee Inspector when active) */}
        <div className="flex-1 flex overflow-hidden min-w-0 print:overflow-visible">
          <main
            ref={mainRef}
            className={`main-panel flex-1 overflow-y-auto px-4 lg:px-6 py-4 print:p-0 print:overflow-visible ${
              isEditorial ? 'editorial-canvas' : ''
            }`}
          >
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-300 print:animate-none">
              <Outlet />
            </div>
          </main>
          {isEditorial && <EditorialEmployeeInspector basePath="/admin" />}
        </div>
        <div className="print:hidden">
          <LicenseFooter />
        </div>
      </div>
    </div>
  );
};

export default AdminLayout;
