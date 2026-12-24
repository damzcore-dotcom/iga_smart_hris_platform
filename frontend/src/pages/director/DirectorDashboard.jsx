import React, { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { 
  Users, Clock, CalendarCheck, FileCheck, 
  TrendingUp, TrendingDown, UserX, ChevronRight,
  Loader2, ShieldCheck, FileText, Shield, AlertCircle, Award
} from 'lucide-react';
import { 
  AreaChart, 
  Area, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer 
} from 'recharts';
import api from '../../services/api';

const StatCard = ({ title, value, sub, icon: Icon, color, trend, trendGood, trendWatch }) => (
  <div className="bg-card p-6 border border-border rounded-2xl group hover:shadow-md hover:border-blue-200 transition-all duration-300 relative overflow-hidden shadow-sm">
    <div className="flex items-start justify-between mb-4">
      <div className={`w-12 h-12 rounded-xl flex items-center justify-center border shadow-sm transition-all duration-300 ${color} group-hover:scale-105`}>
        <Icon className="w-6 h-6" />
      </div>
      {trend && (
        <span className={`text-[10px] font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1.5 border ${
          trend === 'up' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 
          trend === 'warn' ? 'bg-amber-50 text-amber-700 border-amber-200' : 
          'bg-rose-50 text-rose-700 border-rose-200'
        }`}>
          {trend === 'up' ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
          {trend === 'up' ? trendGood : trendWatch}
        </span>
      )}
    </div>
    <p className="text-xs font-semibold text-foreground/50 uppercase tracking-wider mb-1">{title}</p>
    <div className="flex items-baseline gap-2">
      <p className="text-3xl font-bold text-foreground">{value}</p>
      {sub && <p className="text-xs text-foreground/50">{sub}</p>}
    </div>
  </div>
);

const DirectorDashboard = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();

  const { data: statsData, isLoading } = useQuery({
    queryKey: ['director-stats'],
    queryFn: () => api.get('/direktur/stats').then(r => r.data),
    refetchInterval: 60000,
  });

  const { data: trendsData, isLoading: trendsLoading } = useQuery({
    queryKey: ['director-weekly-trends'],
    queryFn: () => api.get('/direktur/weekly-trends').then(r => r.data),
  });

  const { data: recentLateData, isLoading: recentLateLoading } = useQuery({
    queryKey: ['director-recent-late'],
    queryFn: () => api.get('/direktur/recent-late').then(r => r.data),
  });

  const stats = statsData?.data || {};
  const weeklyTrends = trendsData?.data || [];
  const recentLate = recentLateData?.data || [];

  const lateCount = stats.lateToday ?? 0;
  const presentRate = stats.totalEmployees ? Math.round(((stats.presentToday ?? 0) / stats.totalEmployees) * 100) : 0;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Compact Hero Header */}
      <div className="bg-card p-5 xl:p-6 border border-border rounded-2xl shadow-2xs relative overflow-hidden">
        <div className="absolute top-0 right-0 w-72 h-72 bg-primary/10 rounded-full blur-[90px] -translate-y-1/2 translate-x-1/4 pointer-events-none" />
        <div className="relative">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 bg-primary-soft text-primary-soft-text text-[11px] font-bold rounded-lg mb-2.5 border border-primary-soft-border">
            <span className="w-1.5 h-1.5 rounded-full bg-primary" />
            {t('directorDashboard.badgeActive')}
          </div>
          <h1 className="text-2xl xl:text-3xl font-bold text-foreground tracking-tight mb-1">
            {(() => { const parts = t('directorDashboard.title').split(/[,，]/); return parts.length > 1 ? <>{parts[0]}, <span className="text-primary">{parts[1].trim()}</span></> : t('directorDashboard.title'); })()}
          </h1>
          <p className="text-foreground/65 text-xs sm:text-sm max-w-2xl leading-relaxed">
            {t('directorDashboard.desc')}
          </p>
        </div>
      </div>

      {/* Stats */}
      {isLoading ? (
        <div className="flex justify-center py-14">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard 
            title={t('directorDashboard.activePersonnel')} 
            value={stats.totalEmployees ?? 0} 
            sub={t('directorDashboard.registered')} 
            icon={Users} 
            color="bg-primary-soft border-primary-soft-border text-primary"
            trend={(stats.totalEmployees ?? 0) > 0 ? 'up' : undefined}
            trendGood={t('common.trendGood', 'Baik')}
            trendWatch={t('common.trendWatch', 'Perhatian')}
          />
          <StatCard 
            title={t('directorDashboard.dailyPresence')} 
            value={stats.presentToday ?? 0} 
            sub={`${t('directorDashboard.of')} ${stats.totalEmployees ?? 0} (${presentRate}%)`}
            icon={CalendarCheck} 
            color="bg-emerald-50 border-emerald-100 text-emerald-600"
            trend={presentRate >= 80 ? 'up' : presentRate > 0 ? 'warn' : undefined}
            trendGood={t('common.trendGood', 'Baik')}
            trendWatch={t('common.trendWatch', 'Perhatian')}
          />
          <StatCard 
            title={t('directorDashboard.lateToday')} 
            value={lateCount} 
            sub={t('directorDashboard.records')}
            icon={Clock} 
            color="bg-amber-50 border-amber-100 text-amber-600"
            trend={lateCount === 0 ? 'up' : 'warn'}
            trendGood={t('common.trendGood', 'Baik')}
            trendWatch={t('common.trendWatch', 'Perhatian')}
          />
          <StatCard 
            title={t('directorDashboard.absentToday') || 'Mangkir Hari Ini'} 
            value={stats.absentToday ?? 0} 
            sub={t('directorDashboard.records')}
            icon={UserX} 
            color="bg-rose-50 border-rose-100 text-rose-600"
          />
        </div>
      )}

      {/* Compact Quick Actions Strip (including KPI Evaluation) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {[
          { to: '/director/attendance', icon: CalendarCheck, iconCls: 'bg-primary-soft text-primary border-primary-soft-border', title: t('directorDashboard.attendanceAnalytics'), desc: t('directorDashboard.attendanceDesc') },
          { to: '/director/employees', icon: Users, iconCls: 'bg-blue-50 text-blue-600 border-blue-100', title: t('navigation.employees'), desc: t('directorDashboard.employeeListDesc') || 'Pantau data karyawan lengkap' },
          { to: '/director/contracts', icon: FileText, iconCls: 'bg-emerald-50 text-emerald-600 border-emerald-100', title: t('directorDashboard.employeeContracts'), desc: t('directorDashboard.contractsDesc') },
          { to: '/director/kpi', icon: Award, iconCls: 'bg-amber-50 text-amber-600 border-amber-100', title: t('navigation.kpiEvaluation'), desc: t('kpi.subtitle', 'Evaluasi & rapor kinerja karyawan') },
        ].map((item) => (
          <button
            key={item.to}
            type="button"
            onClick={() => navigate(item.to)}
            className="bg-card p-4 border border-border rounded-2xl hover:border-primary/40 hover:shadow-sm transition-all text-left group cursor-pointer flex items-center gap-3.5"
          >
            <div className={`w-11 h-11 rounded-xl flex items-center justify-center border shrink-0 transition-transform group-hover:scale-105 ${item.iconCls}`}>
              <item.icon className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-foreground group-hover:text-primary transition-colors truncate">{item.title}</p>
              <p className="text-[11px] text-foreground/60 truncate mt-0.5">{item.desc}</p>
            </div>
            <ChevronRight className="w-4 h-4 text-foreground/40 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>
        ))}
      </div>

      {/* Analytics Widgets */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Main Chart */}
        <div className="bg-card p-6 xl:p-8 xl:col-span-2 border border-border shadow-sm relative overflow-hidden rounded-2xl group">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-6 relative z-10">
            <div>
              <h3 className="font-extrabold text-xl text-foreground tracking-tight">{t('dashboard.charts.analytics') || 'Attendance Analytics'}</h3>
              <p className="text-[11px] font-bold text-foreground/50 uppercase tracking-widest mt-1">{t('dashboard.charts.punctualityTrend') || '7-DAY BIOMETRIC PUNCTUALITY TREND'}</p>
            </div>
            <div className="flex gap-2">
              <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-foreground/80 bg-card shadow-sm px-3 py-1.5 rounded-lg border border-border">
                <div className="w-2 h-2 rounded-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.6)] animate-pulse"></div> {t('dashboard.charts.present') || 'PRESENT'}
              </span>
              <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-foreground/80 bg-card shadow-sm px-3 py-1.5 rounded-lg border border-border">
                <div className="w-2 h-2 rounded-full bg-slate-300"></div> {t('dashboard.charts.late') || 'LATE'}
              </span>
            </div>
          </div>
          
          <div className="h-[320px] w-full relative z-10">
            {trendsLoading ? (
              <div className="w-full h-full flex items-center justify-center">
                <Loader2 className="w-10 h-10 animate-spin text-blue-600" />
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={weeklyTrends} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorPresent" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorLate" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#94a3b8" stopOpacity={0.2}/>
                      <stop offset="95%" stopColor="#f8fafc" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="var(--sys-border)" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#94a3b8', fontSize: 11, fontWeight: 700}} dy={15} />
                  <YAxis axisLine={false} tickLine={false} tick={{fill: '#94a3b8', fontSize: 11, fontWeight: 700}} dx={-10} />
                  <Tooltip 
                    contentStyle={{backgroundColor: 'var(--sys-card)', color: 'var(--sys-text)', borderRadius: '16px', border: '1px solid var(--sys-border)', boxShadow: 'var(--sys-shadow-lg)', padding: '12px 20px'}}
                    labelStyle={{color: 'var(--sys-text)', fontWeight: '700'}}
                    itemStyle={{color: 'var(--sys-primary-soft-text)', fontSize: '13px', fontWeight: '800'}}
                  />
                  <Area type="monotone" dataKey="present" stroke="#2563eb" strokeWidth={4} fillOpacity={1} fill="url(#colorPresent)" activeDot={{ r: 6, strokeWidth: 0, fill: '#2563eb' }} animationDuration={1500} />
                  <Area type="monotone" dataKey="late" stroke="#94a3b8" strokeWidth={3} fillOpacity={1} fill="url(#colorLate)" activeDot={{ r: 5, strokeWidth: 0, fill: '#94a3b8' }} animationDuration={1500} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Recent Alerts & Live Capture Card */}
        <div className="bg-card p-6 xl:p-8 border border-border shadow-sm flex flex-col rounded-2xl">
          <div className="flex items-center justify-between mb-6 pb-2 border-b border-border">
            <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
              {t('dashboard.alerts.lateness') || 'LATENESS'}
            </h3>
            <div className="w-8 h-8 rounded-xl flex items-center justify-center bg-rose-50 text-rose-500 border border-rose-100">
              <AlertCircle className="w-4 h-4" />
            </div>
          </div>
          
          <div className="space-y-3 flex-1 overflow-y-auto max-h-[300px] pr-1">
            {recentLateLoading ? (
              <div className="flex justify-center py-12"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>
            ) : recentLate.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center space-y-4 py-10">
                <div className="w-16 h-16 rounded-full bg-secondary flex items-center justify-center">
                  <CalendarCheck className="w-6 h-6 text-foreground/40" />
                </div>
                <p className="text-foreground/50 font-bold text-xs tracking-wide">{t('dashboard.alerts.clearSkies') || 'Clear skies!'}<br/>{t('dashboard.alerts.noLates') || 'No late check-ins today'}</p>
              </div>
            ) : (
              recentLate.map((row, i) => (
                <div key={i} className="flex items-center gap-3 group p-2.5 rounded-xl hover:bg-secondary transition-all duration-300 border border-transparent hover:border-border">
                  <div className="w-10 h-10 rounded-xl bg-secondary overflow-hidden shrink-0 border border-border flex items-center justify-center font-bold text-xs text-foreground/70">
                    {row.avatar ? (
                      <img src={row.avatar} alt={row.name || 'user'} className="w-full h-full object-cover" />
                    ) : (
                      (row.name || '?').charAt(0).toUpperCase()
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">{row.name}</p>
                    <p className="text-[9px] font-bold text-foreground/50 uppercase tracking-widest mt-0.5">{row.dept}</p>
                  </div>
                  <div className="text-right flex flex-col items-end">
                    <div className="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 text-[9px] font-bold border border-rose-100 mb-0.5">
                      +{row.lateMinutes}m
                    </div>
                    <p className="text-[9px] font-bold text-foreground/50">{row.checkIn}</p>
                  </div>
                </div>
              ))
            )}
          </div>
          
          <button
            type="button"
            onClick={() => navigate('/director/attendance')}
            className="w-full mt-4 py-2.5 bg-secondary hover:bg-primary hover:text-primary-foreground border border-border text-foreground text-xs font-bold uppercase tracking-wider rounded-xl transition-all text-center cursor-pointer"
          >
            {t('directorDashboard.auditFullLogs', 'Lihat Semua Log')}
          </button>
        </div>
      </div>

      {/* Audit Log Footer Shortcut */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => navigate('/director/audit-log')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-card hover:bg-secondary border border-border text-xs font-semibold text-foreground/80 hover:text-primary transition-colors cursor-pointer"
        >
          <Shield className="w-4 h-4 text-amber-600" />
          <span>{t('directorDashboard.auditLogs')}</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Notice */}
      <div className="bg-blue-50 p-6 border border-blue-100 rounded-2xl flex gap-6 items-center">
        <div className="w-12 h-12 bg-blue-100 rounded-xl flex items-center justify-center shrink-0 border border-blue-200">
          <ShieldCheck className="w-6 h-6 text-blue-600" />
        </div>
        <div>
          <h4 className="text-sm font-bold text-foreground mb-1">{t('directorDashboard.readOnlyTitle')}</h4>
          <p className="text-sm text-foreground/80 leading-relaxed">
            {t('directorDashboard.readOnlyDesc')}
          </p>
        </div>
      </div>
    </div>
  );
};

export default DirectorDashboard;
