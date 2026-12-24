import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LanguageSelector } from '../common/LanguageSelector';
import { ThemeSwitcher } from '../common/ThemeSwitcher';
import { useTheme } from '../../contexts/ThemeContext';
import EditorialEmployeeInspector from './EditorialEmployeeInspector';
import { useEditorialInspector } from '../../contexts/EditorialInspectorContext';
import {
  LayoutDashboard,
  CalendarCheck,
  LogOut,
  Bell,
  Menu,
  X,
  ChevronsLeft,
  PanelLeftOpen,
  Search,
  Loader2,
  Users,
  Shield,
  Award,
  FileText,
  GraduationCap,
  UserMinus,
} from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { authAPI, dashboardAPI, employeeAPI } from '../../services/api';
import { AppLogo } from '../AppLogo';
import LicenseFooter from '../LicenseFooter';

const DirectorLayout = () => {
  const { t } = useTranslation();
  const { isEditorial } = useTheme();
  const { resetInspector } = useEditorialInspector();
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 1024 : false);
  const [isSidebarOpen, setSidebarOpen] = useState(typeof window !== 'undefined' ? window.innerWidth >= 1024 : true);
  const [isNotificationsOpen, setNotificationsOpen] = useState(false);
  const [isProfileOpen, setProfileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const location = useLocation();
  const navigate = useNavigate();
  const mainRef = useRef(null);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 1024;
      setIsMobile(mobile);
      setSidebarOpen(!mobile);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 250);
    return () => clearTimeout(id);
  }, [searchQuery]);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    setSearchOpen(false);
    setProfileOpen(false);
    setNotificationsOpen(false);
    resetInspector();
    if (isMobile) setSidebarOpen(false);
  }, [location.pathname, isMobile, resetInspector]);

  const menuItems = [
    { name: t('navigation.dashboard'), path: '/director', icon: LayoutDashboard },
    { name: t('navigation.attendanceData'), path: '/director/attendance', icon: CalendarCheck },
    { name: t('navigation.employees'), path: '/director/employees', icon: Users },
    { name: t('navigation.contracts'), path: '/director/contracts', icon: FileText },
    { name: t('navigation.training'), path: '/director/training', icon: GraduationCap },
    { name: t('navigation.kpiEvaluation'), path: '/director/kpi', icon: Award },
    { name: t('navigation.terminated'), path: '/director/terminated', icon: UserMinus },
    { name: t('navigation.auditLog'), path: '/director/audit-log', icon: Shield },
  ];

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
    queryKey: ['director-employee-search', debouncedSearch],
    queryFn: () => employeeAPI.getAll({ search: debouncedSearch, limit: 6, light: 'true' }),
    enabled: searchOpen && debouncedSearch.length >= 2,
    staleTime: 30000,
  });

  const notifications = notificationsData?.data || [];
  const unreadCount = notifications.length;
  const employeeResults = debouncedSearch.length >= 2 && empSearchData?.data ? empSearchData.data : [];
  const pageResults =
    debouncedSearch.length >= 1
      ? menuItems.filter((it) => (it.name || '').toLowerCase().includes(debouncedSearch.toLowerCase())).slice(0, 5)
      : [];
  const showSearchDropdown = searchOpen && debouncedSearch.length >= 1;

  const user = userData?.data || authAPI.getStoredUser() || { name: 'Direktur', role: 'DIREKTUR' };
  const userInitials = (user.name || user.username || 'D')
    .split(' ')
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleLogout = () => {
    authAPI.logout();
    navigate('/login');
  };

  const goToEmployeeAttendance = (emp) => {
    setSearchOpen(false);
    setSearchQuery('');
    navigate('/director/attendance', { state: { search: emp.employeeCode } });
  };

  return (
    <div
      className={`flex h-screen print:h-auto relative overflow-hidden print:overflow-visible font-sans ${
        isEditorial ? 'editorial-canvas' : 'bg-secondary'
      } print:bg-card`}
    >
      {/* Mobile Backdrop */}
      {isMobile && isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/35 backdrop-blur-xs z-40 lg:hidden animate-in fade-in duration-200"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`
          fixed inset-y-0 left-0 z-50 transition-all duration-300 flex flex-col border-r border-border print:hidden
          lg:relative lg:translate-x-0 lg:shadow-none shrink-0
          ${isEditorial ? 'editorial-sidebar shadow-xl' : 'bg-card shadow-lg'}
          ${
            isSidebarOpen
              ? isEditorial
                ? 'translate-x-0 w-[236px]'
                : 'translate-x-0 w-60'
              : isEditorial
                ? '-translate-x-full w-0 lg:w-0 lg:overflow-hidden lg:border-r-0'
                : '-translate-x-full w-0 lg:w-18 lg:translate-x-0'
          }
        `}
      >
        {/* Brand */}
        <div className={`${isEditorial ? 'h-14 px-4 justify-between' : 'h-14 px-3 justify-between'} flex items-center border-b border-border shrink-0`}>
          {isEditorial ? (
            <>
              <Link to="/director" className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-primary text-primary-foreground font-black text-xs flex items-center justify-center shrink-0">
                  IGA
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-foreground truncate">Smart HRIS</div>
                  <div className="text-[10px] text-foreground/50 font-medium truncate">{t('portalLayout.directorMode')}</div>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                title={t('navigation.collapseMenu', 'Lipat panel menu')}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-foreground/50 hover:text-foreground hover:bg-card cursor-pointer shrink-0"
              >
                {isMobile ? <X className="w-4 h-4" /> : <ChevronsLeft className="w-4 h-4" />}
              </button>
            </>
          ) : isSidebarOpen ? (
            <>
              <Link to="/director" className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-primary text-primary-foreground font-black text-xs flex items-center justify-center shrink-0 shadow-xs">
                  IGA
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-foreground truncate">Smart HRIS</div>
                  <div className="text-[10px] text-primary font-bold uppercase tracking-wider truncate">
                    {t('portalLayout.directorMode')}
                  </div>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                title={t('navigation.collapseMenu', 'Lipat panel menu')}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-foreground/50 hover:text-foreground hover:bg-secondary cursor-pointer shrink-0"
              >
                {isMobile ? <X className="w-4 h-4" /> : <ChevronsLeft className="w-4 h-4" />}
              </button>
            </>
          ) : (
            <Link to="/director" title="Smart HRIS" className="mx-auto w-9 h-9 bg-primary rounded-xl flex items-center justify-center shadow-sm">
              <span className="text-primary-foreground font-black text-xs">IGA</span>
            </Link>
          )}
        </div>

        {/* Nav */}
        <nav className={`flex-1 px-2.5 overflow-y-auto custom-scrollbar ${isEditorial ? 'py-3 space-y-0.5' : 'py-3 space-y-1'}`}>
          {(isEditorial || isSidebarOpen) && (
            <div className="px-2.5 pb-1 text-[9.5px] font-bold uppercase tracking-widest text-foreground/45 truncate">
              {t('portalLayout.executiveAnalytics')}
            </div>
          )}
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                title={!isSidebarOpen ? item.name : undefined}
                className={`flex items-center gap-2.5 transition-all duration-200 group relative ${
                  isEditorial
                    ? `px-2.5 py-2 rounded-lg text-[12.5px] ${
                        isActive
                          ? 'editorial-nav-active font-semibold'
                          : 'text-foreground/75 hover:text-foreground hover:bg-card/80 font-medium'
                      }`
                    : `${isSidebarOpen ? 'px-3 py-2.5' : 'px-0 py-2.5 justify-center'} rounded-xl text-[13px] ${
                        isActive
                          ? 'bg-primary-soft text-primary-soft-text font-semibold border border-primary-soft-border'
                          : 'text-foreground/75 hover:text-foreground hover:bg-secondary border border-transparent'
                      }`
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 transition-all ${
                    isEditorial
                      ? isActive
                        ? 'text-primary-foreground'
                        : 'text-foreground/50'
                      : isActive
                        ? 'text-primary'
                        : 'text-foreground/55 group-hover:text-foreground'
                  }`}
                />
                {(isSidebarOpen || (isMobile && isSidebarOpen)) && (
                  <span className="truncate">{item.name}</span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Compact Sidebar Footer */}
        <div className="p-3 border-t border-border flex items-center justify-between gap-2 shrink-0">
          {isSidebarOpen ? (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-primary-soft text-primary-soft-text border border-primary-soft-border font-bold text-xs flex items-center justify-center shrink-0">
                  {userInitials}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground truncate">{user.name || user.username}</p>
                  <p className="text-[10px] font-semibold text-primary uppercase tracking-wider truncate">
                    {t(`users.roles.${user.role}`, user.role)}
                  </p>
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
            </>
          ) : (
            <button
              type="button"
              onClick={handleLogout}
              title={t('common.logout')}
              className="mx-auto w-9 h-9 rounded-lg flex items-center justify-center text-foreground/55 hover:text-rose-600 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0 print:overflow-visible">
        {/* Top Navbar (aligned h-14 with AdminLayout) */}
        <header className="h-14 bg-card border-b border-border flex items-center justify-between px-4 lg:px-5 z-20 shrink-0 print:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            {(isMobile || !isSidebarOpen) && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title={t('navigation.expandMenu', 'Buka panel menu')}
                className="w-9 h-9 flex items-center justify-center hover:bg-secondary rounded-xl transition-all text-foreground/70 hover:text-foreground cursor-pointer shrink-0"
              >
                {isMobile ? <Menu className="w-5 h-5" /> : <PanelLeftOpen className="w-4 h-4" />}
              </button>
            )}
            <h2 className="text-sm font-bold text-foreground tracking-tight truncate pr-2 lg:border-r lg:border-border">
              {menuItems.find((m) => m.path === location.pathname)?.name || t('portalLayout.executiveAnalytics')}
            </h2>

            {/* Quick Search */}
            <div className="relative hidden md:block">
              <div className="relative group">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-foreground/50 group-focus-within:text-primary transition-colors z-10" />
                <input
                  type="text"
                  placeholder={t('common.search')}
                  className="bg-secondary/70 border border-border rounded-xl pl-9 pr-3.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary w-52 lg:w-60 focus:w-72 transition-all text-foreground placeholder:text-foreground/45"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setSearchOpen(false);
                    if (e.key === 'Enter' && employeeResults[0]) goToEmployeeAttendance(employeeResults[0]);
                  }}
                />
              </div>

              {showSearchDropdown && (
                <div className="absolute left-0 mt-2 w-88 bg-card border border-border rounded-2xl shadow-xl z-50 overflow-hidden py-1">
                  {pageResults.length > 0 && (
                    <div className="px-2 pt-1">
                      <p className="px-2 py-1 text-[10px] font-bold text-foreground/50 uppercase tracking-widest">
                        {t('navigation.menu', 'Halaman')}
                      </p>
                      {pageResults.map((pg) => {
                        const Ic = pg.icon;
                        return (
                          <button
                            key={pg.path}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setSearchOpen(false);
                              setSearchQuery('');
                              navigate(pg.path);
                            }}
                            className="w-full flex items-center gap-2.5 px-2 py-2 rounded-lg hover:bg-primary-soft text-left cursor-pointer"
                          >
                            <Ic className="w-4 h-4 text-primary shrink-0" />
                            <span className="text-xs font-semibold text-foreground truncate">{pg.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className={`px-2 pt-1 ${pageResults.length > 0 ? 'border-t border-border mt-1' : ''}`}>
                    <p className="px-2 py-1 text-[10px] font-bold text-foreground/50 uppercase tracking-widest flex items-center gap-1.5">
                      {t('navigation.employees')}
                      {empSearching && <Loader2 className="w-3 h-3 animate-spin" />}
                    </p>
                    {debouncedSearch.length < 2 ? (
                      <p className="px-2 py-2 text-xs text-foreground/50">{t('common.searchHint')}</p>
                    ) : employeeResults.length === 0 && !empSearching ? (
                      <p className="px-2 py-2 text-xs text-foreground/50">{t('common.noSearchResults')}</p>
                    ) : (
                      employeeResults.map((emp) => (
                        <button
                          key={emp.dbId}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            goToEmployeeAttendance(emp);
                          }}
                          className="w-full flex items-center gap-2.5 px-2 py-2 rounded-lg hover:bg-primary-soft text-left cursor-pointer"
                        >
                          <span className="w-7 h-7 rounded-full bg-secondary text-foreground/75 flex items-center justify-center text-xs font-bold shrink-0">
                            {emp.name?.charAt(0) || '?'}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-semibold text-foreground truncate">{emp.name}</span>
                            <span className="block text-[10px] text-foreground/50 truncate">
                              {emp.employeeCode} · {emp.dept}
                            </span>
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5">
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
                  <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 bg-rose-500 rounded-full border-2 border-card" />
                )}
              </button>

              {isNotificationsOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setNotificationsOpen(false)} />
                  <div className="absolute right-0 mt-2 w-80 bg-card border border-border rounded-2xl shadow-xl z-50 overflow-hidden">
                    <div className="px-4 py-3 border-b border-border bg-secondary flex items-center justify-between">
                      <span className="text-xs font-bold text-foreground">{t('common.notifications')}</span>
                      {unreadCount > 0 && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary text-primary-foreground">
                          {unreadCount}
                        </span>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto p-2 space-y-1">
                      {notifications.length === 0 ? (
                        <div className="py-8 text-center text-xs text-foreground/50">{t('common.noNotifications')}</div>
                      ) : (
                        notifications.slice(0, 12).map((n, idx) => (
                          <div
                            key={n.id || idx}
                            onClick={() => {
                              setNotificationsOpen(false);
                              navigate('/director/attendance');
                            }}
                            className="p-3 rounded-xl hover:bg-secondary cursor-pointer transition-colors"
                          >
                            <p className="text-xs font-semibold text-foreground">{n.title}</p>
                            {n.desc && <p className="text-[11px] text-foreground/65 mt-0.5 leading-relaxed">{n.desc}</p>}
                            {n.time && <p className="text-[10px] text-foreground/45 mt-1">{n.time}</p>}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <ThemeSwitcher compact />
            <LanguageSelector />

            <div className="hidden sm:block h-6 w-px bg-border" />

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(!isProfileOpen);
                  setNotificationsOpen(false);
                }}
                className="flex items-center gap-2 px-1.5 py-1 hover:bg-secondary rounded-xl transition-all cursor-pointer"
              >
                <div className="text-right hidden sm:block">
                  <p className="text-xs font-bold text-foreground leading-tight max-w-[120px] truncate">
                    {user.name || user.username}
                  </p>
                  <p className="text-[10px] text-primary font-bold uppercase tracking-wide">
                    {t('portalLayout.directorMode')}
                  </p>
                </div>
                <div className="w-8.5 h-8.5 rounded-xl bg-primary-soft border border-primary-soft-border text-primary-soft-text font-extrabold text-xs flex items-center justify-center shrink-0">
                  {userInitials}
                </div>
              </button>

              {isProfileOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setProfileOpen(false)} />
                  <div className="absolute right-0 mt-2 w-52 bg-card border border-border rounded-2xl shadow-xl z-50 overflow-hidden">
                    <div className="px-4 py-3 border-b border-border bg-secondary/60">
                      <p className="text-xs font-bold text-foreground truncate">{user.name || user.username}</p>
                      <p className="text-[10px] font-bold text-primary uppercase tracking-wider">
                        {t(`users.roles.${user.role}`, user.role)}
                      </p>
                    </div>
                    <div className="p-1.5">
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

        {/* Page Container */}
        <div className="flex-1 flex overflow-hidden min-w-0 print:overflow-visible">
          <main
            ref={mainRef}
            className={`main-panel flex-1 overflow-y-auto px-4 lg:px-6 py-4 print:p-0 print:overflow-visible ${
              isEditorial ? 'editorial-canvas' : ''
            }`}
          >
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-300 pb-6 print:pb-0 print:animate-none">
              <Outlet />
            </div>
          </main>
          {isEditorial && <EditorialEmployeeInspector basePath="/director" isReadOnly />}
        </div>
        <div className="print:hidden">
          <LicenseFooter />
        </div>
      </div>
    </div>
  );
};

export default DirectorLayout;
