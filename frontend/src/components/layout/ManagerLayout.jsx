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
  UserCircle,
  Building2,
  Users,
  Shield,
  FileText,
  GraduationCap,
  UserMinus,
  CheckCircle2,
  Columns3,
  LayoutGrid
} from 'lucide-react';
import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { authAPI, dashboardAPI } from '../../services/api';
import { AppLogo } from '../AppLogo';
import LicenseFooter from '../LicenseFooter';
import AiAssistantChat from '../chat/AiAssistantChat';

const ManagerLayout = () => {
  const { t } = useTranslation();
  const { isEditorial, toggleLayoutMode } = useTheme();
  const { closeInspector } = useEditorialInspector();
  const [isSidebarOpen, setSidebarOpen] = useState(window.innerWidth > 1024);
  const [isNotificationsOpen, setNotificationsOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 1024);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth <= 1024;
      setIsMobile(mobile);
      if (!mobile) setSidebarOpen(true);
      else setSidebarOpen(false);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    closeInspector();
    if (isMobile) setSidebarOpen(false);
  }, [location.pathname, isMobile, closeInspector]);

  const menuItems = [
    { name: t('navigation.dashboard'), path: '/manager', icon: LayoutDashboard },
    { name: t('navigation.employees'), path: '/manager/employees', icon: Users },
    { name: t('navigation.attendanceData'), path: '/manager/attendance', icon: CalendarCheck },
    { name: t('navigation.contracts'), path: '/manager/contracts', icon: FileText },
    { name: t('navigation.training'), path: '/manager/training', icon: GraduationCap },
    { name: t('navigation.terminated'), path: '/manager/terminated', icon: UserMinus },
    { name: t('navigation.auditLog'), path: '/manager/audit-log', icon: Shield },
    { name: t('navigation.kpiEvaluation'), path: '/manager/kpi', icon: Shield },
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

  const notifications = notificationsData?.data || [];
  const unreadCount = notifications.length;

  const user = userData?.data || authAPI.getStoredUser() || { name: 'Manager', role: 'MANAGER' };

  const handleLogout = () => {
    authAPI.logout();
    navigate('/login');
  };

  return (
    <div className={`flex h-screen print:h-auto relative overflow-hidden print:overflow-visible font-sans ${isEditorial ? 'editorial-canvas' : 'bg-secondary'} print:bg-card`}>

      {/* Mobile Backdrop */}
      {isMobile && isSidebarOpen && (
        <div 
          className="fixed inset-0 bg-black/25 backdrop-blur-xs z-40 animate-in fade-in duration-300"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside 
        className={`
          fixed inset-y-0 left-0 z-50 transition-all duration-300 flex flex-col border-r border-border print:hidden
          lg:relative lg:translate-x-0 lg:shadow-none
          ${isEditorial ? 'editorial-sidebar shadow-xl' : 'bg-card shadow-lg'}
          ${isSidebarOpen ? (isEditorial ? 'translate-x-0 w-[236px]' : 'translate-x-0 w-72') : (isEditorial ? '-translate-x-full w-0 lg:w-0 lg:overflow-hidden lg:border-r-0' : '-translate-x-full w-0 lg:w-20 lg:translate-x-0')}
        `}
      >
        {/* Brand */}
        <div className={`${isEditorial ? 'h-13 px-4 justify-between' : 'p-6 justify-center min-h-[88px]'} flex items-center border-b border-border shrink-0`}>
          {isEditorial ? (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-primary text-primary-foreground font-black text-xs flex items-center justify-center shrink-0">IGA</div>
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-foreground truncate">Smart HRIS</div>
                  <div className="text-[10px] text-foreground/50 font-medium truncate">{t('portalLayout.managerHub')}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-foreground/50 hover:text-foreground hover:bg-card cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </>
          ) : isSidebarOpen ? (
            <div className="flex flex-col items-center animate-in fade-in slide-in-from-left-2 duration-700 w-full px-4 pt-1 group relative">
              <div className="w-full max-w-[180px] flex justify-center transition-transform duration-500 group-hover:scale-105">
                <AppLogo className="w-full h-auto object-contain drop-shadow-sm text-foreground" />
              </div>
              <span className="text-xs font-black text-primary tracking-wider uppercase text-center mt-1 drop-shadow-sm">Smart HRIS Platform</span>
            </div>
          ) : (
            <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center shrink-0 shadow-md">
              <span className="text-primary-foreground font-black text-lg">I</span>
            </div>
          )}
        </div>

        {/* Nav */}
        <nav className={`flex-1 px-3 overflow-y-auto ${isEditorial ? 'py-3 space-y-0.5' : 'space-y-1 mt-4'}`}>
          {isEditorial && (
            <div className="px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-foreground/45">
              {t('portalLayout.managerHub')}
            </div>
          )}
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path;
            
            return (
              <Link
                key={item.name}
                to={item.path}
                className={`flex items-center gap-3 transition-all duration-200 group relative ${
                  isEditorial
                    ? `px-2.5 py-2 rounded-lg text-[12.5px] ${isActive ? 'editorial-nav-active font-semibold' : 'text-foreground/75 hover:text-foreground hover:bg-card/80 font-medium'}`
                    : `px-4 py-3.5 rounded-xl ${isActive ? 'bg-primary-soft text-primary-soft-text font-semibold' : 'text-foreground/70 hover:text-foreground hover:bg-secondary'}`
                }`}
              >
                {!isEditorial && isActive && (
                   <div className="absolute left-0 w-1 h-6 bg-primary rounded-r-full" />
                )}
                <Icon className={`${isEditorial ? 'w-4 h-4' : 'w-5 h-5'} shrink-0 transition-all duration-200 ${
                  isEditorial
                    ? (isActive ? 'text-primary-foreground' : 'text-foreground/50')
                    : (isActive ? 'text-primary' : 'group-hover:scale-105 group-hover:text-foreground')
                }`} />
                {(isSidebarOpen || (isMobile && isSidebarOpen)) && (
                  <span className={`${isEditorial ? 'text-[12.5px] truncate' : 'text-sm'} ${!isSidebarOpen && 'lg:hidden'}`}>{item.name}</span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* User Profile Area */}
        <div className="p-4 mt-auto">
          <div className="rounded-xl border border-border p-4 bg-secondary transition-all duration-500">
            {isSidebarOpen && (
              <div className="flex items-center gap-3 mb-4 animate-in fade-in duration-500">
                <div className="w-10 h-10 rounded-xl bg-primary-soft border border-primary/20 flex items-center justify-center text-primary font-black text-sm shrink-0">
                  {(user.name || user.username || 'M').charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">{user.name || user.username}</p>
                  <p className="text-[10px] font-bold text-primary uppercase tracking-wider">{t(`users.roles.${user.role}`, user.role)}</p>
                </div>
              </div>
            )}
            <button
              onClick={handleLogout}
              className={`w-full flex items-center gap-3 rounded-lg text-foreground/60 hover:text-rose-500 hover:bg-rose-500/10 transition-all duration-200 text-sm font-medium cursor-pointer ${isSidebarOpen ? 'px-3 py-2.5' : 'px-0 py-2 justify-center'}`}
            >
              <LogOut className="w-5 h-5 shrink-0" />
              {isSidebarOpen && <span>{t('common.logout')}</span>}
            </button>
          </div>
        </div>

      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0 print:overflow-visible">
        {/* Top Navbar */}
        <header className="h-16 bg-card border-b border-border flex items-center justify-between px-4 md:px-6 z-20 shrink-0 shadow-sm print:hidden">
          <div className="flex items-center gap-4">
            <button 
              onClick={() => setSidebarOpen(!isSidebarOpen)}
              className="w-10 h-10 flex items-center justify-center hover:bg-secondary rounded-xl transition-all text-foreground/60 cursor-pointer"
            >
              {isSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <h2 className="text-lg font-bold text-foreground tracking-tight truncate">
              {menuItems.find(m => m.path === location.pathname)?.name || t('portalLayout.managerHub')}
            </h2>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
             <div className="relative">
              <button 
                type="button"
                onClick={() => setNotificationsOpen(!isNotificationsOpen)}
                className={`w-10 h-10 flex items-center justify-center rounded-xl transition-all relative cursor-pointer ${isNotificationsOpen ? 'bg-primary-soft text-primary' : 'hover:bg-secondary text-foreground/60'}`}
                title={t('portalLayout.notificationsTitle')}
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute top-2 right-2 w-2.5 h-2.5 bg-rose-500 rounded-full border-2 border-card shadow-sm animate-pulse"></span>
                )}
              </button>

              {isNotificationsOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setNotificationsOpen(false)} />
                  <div className="absolute right-0 mt-2 w-80 bg-card border border-border rounded-2xl shadow-xl z-40 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                    <div className="px-4 py-3 bg-secondary/70 border-b border-border flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-foreground">{t('portalLayout.notificationsTitle')}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary-soft text-primary-soft-text">{unreadCount}</span>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-border">
                      {notifications.length === 0 ? (
                        <div className="py-8 px-4 text-center text-foreground/55 space-y-2">
                          <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-500/70" />
                          <p className="text-xs font-semibold">{t('portalLayout.noNotifications')}</p>
                        </div>
                      ) : (
                        notifications.slice(0, 12).map((n, idx) => (
                          <div
                            key={n.id || idx}
                            onClick={() => {
                              setNotificationsOpen(false);
                              if (n.path) navigate(n.path);
                            }}
                            className="px-4 py-3 hover:bg-secondary/60 transition-colors cursor-pointer"
                          >
                            <p className="text-xs font-bold text-foreground">{n.title || n.type || t('portalLayout.notificationsTitle')}</p>
                            {n.message && <p className="text-[11px] text-foreground/65 mt-0.5 line-clamp-2">{n.message}</p>}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Layout Toggle, Theme & Language */}
            <button
              type="button"
              onClick={toggleLayoutMode}
              title={isEditorial ? t('layout.switchToClassic', 'Beralih ke Layout Klasik') : t('layout.switchToEditorial', 'Beralih ke Layout Editorial')}
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border bg-card hover:bg-secondary text-foreground/80 hover:text-foreground text-xs font-semibold transition-all cursor-pointer"
            >
              {isEditorial ? <Columns3 className="w-3.5 h-3.5 text-primary" /> : <LayoutGrid className="w-3.5 h-3.5 text-primary" />}
              <span className="hidden xl:inline">{isEditorial ? t('layout.editorial', 'Editorial') : t('layout.classic', 'Klasik')}</span>
            </button>
            <ThemeSwitcher compact />
            <LanguageSelector />

            <div className="hidden sm:block h-7 w-px bg-border"></div>

            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-primary-soft border border-primary/20 rounded-lg">
               <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
               <span className="text-[10px] font-bold text-primary-soft-text uppercase tracking-wider">{t(`users.roles.${user.role}`, user.role)}</span>
            </div>
          </div>
        </header>

        {/* Page Container */}
        <div className="flex-1 flex overflow-hidden min-w-0 print:overflow-visible">
          <main className={`main-panel flex-1 overflow-y-auto p-4 md:p-6 print:p-0 print:overflow-visible ${isEditorial ? 'editorial-canvas' : ''}`}>
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 pb-6 print:pb-0 print:animate-none">
              <Outlet />
            </div>
          </main>
          {isEditorial && <EditorialEmployeeInspector basePath="/manager" isReadOnly />}
        </div>
        <div className="print:hidden">
          <LicenseFooter />
        </div>
        <AiAssistantChat />
  
      </div>
    </div>
  );
};

export default ManagerLayout;
