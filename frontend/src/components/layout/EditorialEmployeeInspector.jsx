import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import {
  X,
  Fingerprint,
  ScanFace,
  Clock,
  Calendar,
  ExternalLink,
  Pencil,
  Loader2,
  Building2,
  Briefcase,
} from 'lucide-react';
import { useEditorialInspector } from '../../contexts/EditorialInspectorContext';
import { attendanceAPI, employeeAPI } from '../../services/api';
import StatusBadge from '../common/StatusBadge';
import { hasValidScanTime } from '../../utils/statusUtils';

const formatClock = (val) => {
  if (!hasValidScanTime(val)) return '—';
  const s = String(val).trim();
  if (s.includes('T')) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Jakarta',
      });
    }
  }
  return /^\d{2}:\d{2}/.test(s) ? s.slice(0, 5) : s;
};

const formatDayShort = (dateStr, lang) => {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '-';
  const loc = lang?.startsWith('en') ? 'en-US' : lang?.startsWith('ko') ? 'ko-KR' : lang?.startsWith('zh') ? 'zh-CN' : 'id-ID';
  return d.toLocaleDateString(loc, { weekday: 'short', timeZone: 'Asia/Jakarta' }).slice(0, 3);
};

const EditorialEmployeeInspector = ({ basePath = '/admin', isReadOnly = false }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { inspectedEmployee, closeInspector } = useEditorialInspector();

  // Only show Employee Inspector on the Employees menu (never on Attendance or other pages)
  const isEmployeesRoute = location.pathname.replace(/\/+$/, '').endsWith('/employees');
  const searchKey = inspectedEmployee?.employeeCode || inspectedEmployee?.name || '';

  const { data: empDetailRes } = useQuery({
    queryKey: ['editorial-inspector-emp', searchKey],
    queryFn: () => employeeAPI.getAll({ search: searchKey, limit: 1, light: 'true' }),
    enabled: isEmployeesRoute && Boolean(searchKey),
    staleTime: 60000,
  });

  const { data: recentAttRes, isLoading: loadingAtt } = useQuery({
    queryKey: ['editorial-inspector-att', searchKey],
    queryFn: () => attendanceAPI.getAll({ period: 'Last 7 Days', search: searchKey, limit: 7, includeAbsent: 'true' }),
    enabled: isEmployeesRoute && Boolean(searchKey),
    staleTime: 30000,
  });

  if (!isEmployeesRoute || !inspectedEmployee) return null;

  const liveEmp = empDetailRes?.data?.[0] || null;
  const name = liveEmp?.name || inspectedEmployee.name;
  const employeeCode = liveEmp?.employeeCode || inspectedEmployee.employeeCode;
  const dept = liveEmp?.dept || inspectedEmployee.dept || '-';
  const position = liveEmp?.position || inspectedEmployee.position || '-';
  const empStatus = (liveEmp?.status || inspectedEmployee.status || 'ACTIVE').toUpperCase();
  const fingerPrintId = liveEmp?.fingerPrintId ?? inspectedEmployee.fingerPrintId;
  const faceStatus = liveEmp?.faceStatus || inspectedEmployee.faceStatus || 'PENDING';
  const leaveQuota = Number(liveEmp?.leaveQuota ?? inspectedEmployee.leaveQuota ?? 12);
  const usedLeave = Number(liveEmp?.usedLeave ?? inspectedEmployee.usedLeave ?? 0);
  const remainingLeave = Math.max(0, leaveQuota - usedLeave);
  const leavePct = leaveQuota > 0 ? Math.min(100, Math.round((remainingLeave / leaveQuota) * 100)) : 0;

  const recentRows = (recentAttRes?.data || [])
    .filter((r) => !employeeCode || String(r.employeeCode || r.employee?.employeeCode || '').trim() === String(employeeCode).trim())
    .slice(0, 6)
    .reverse();

  const initials = (name || 'K')
    .split(' ')
    .filter(Boolean)
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleEditProfile = () => {
    navigate(`${basePath}/employees`, { state: { editEmployeeCode: employeeCode } });
  };

  const handleViewFullLog = () => {
    navigate(`${basePath}/attendance`, { state: { search: employeeCode } });
  };

  return (
    <>
      {/* Backdrop on < xl screens where inspector acts as a sleek slide-over */}
      <div
        className="fixed inset-0 bg-black/25 backdrop-blur-[1px] z-40 xl:hidden"
        onClick={closeInspector}
      />

      <aside className="fixed inset-y-0 right-0 z-50 w-80 xl:static xl:z-auto shrink-0 border-l border-border editorial-inspector flex flex-col print:hidden shadow-xl xl:shadow-none animate-in slide-in-from-right-4 duration-200">
        {/* Inspector Header */}
        <div className="h-13 px-5 border-b border-border flex items-center justify-between shrink-0">
          <span className="text-[11px] font-bold uppercase tracking-widest text-foreground/55">
            {t('inspector.title', 'Inspektor Karyawan')}
          </span>
          <button
            type="button"
            onClick={closeInspector}
            title={t('common.close', 'Tutup')}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-foreground/50 hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Inspector Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Identity Card */}
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-full bg-primary text-primary-foreground font-bold text-sm flex items-center justify-center shrink-0">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold text-foreground leading-snug truncate">{name}</h3>
              <p className="text-xs font-mono text-foreground/60 mt-0.5">NIK {employeeCode || '-'}</p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px] text-foreground/65">
                <span className="inline-flex items-center gap-1">
                  <Building2 className="w-3 h-3 opacity-60" /> {dept}
                </span>
                {position && position !== '-' && (
                  <span className="inline-flex items-center gap-1">
                    <Briefcase className="w-3 h-3 opacity-60" /> {position}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Biometric & Status Pills */}
          <div className="flex flex-wrap gap-1.5">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              empStatus === 'ACTIVE'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                : 'bg-secondary text-foreground/70 border-border'
            }`}>
              <span className={`w-1.5 h-1.5 rounded-full ${empStatus === 'ACTIVE' ? 'bg-emerald-500' : 'bg-slate-400'}`} />
              {empStatus === 'ACTIVE' ? t('common.active', 'Aktif') : empStatus}
            </span>

            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-card border border-border text-foreground/80">
              <Fingerprint className="w-3 h-3 text-primary" />
              {fingerPrintId ? `PIN #${fingerPrintId}` : t('inspector.noPin', 'Belum PIN')}
            </span>

            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-card border border-border text-foreground/80">
              <ScanFace className="w-3 h-3 text-primary" />
              {faceStatus === 'ENROLLED' ? t('inspector.faceEnrolled', 'Wajah Aktif') : t('inspector.facePending', 'Wajah Tertunda')}
            </span>
          </div>

          {/* Selected Attendance Snapshot (when opened from Attendance table) */}
          {inspectedEmployee.attendanceDate && (
            <div className="bg-card border border-border rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-foreground/60 inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-primary" />
                  {new Date(inspectedEmployee.attendanceDate).toLocaleDateString(
                    i18n.language?.startsWith('en') ? 'en-US' : 'id-ID',
                    { day: '2-digit', month: 'short', year: 'numeric' }
                  )}
                </span>
                {inspectedEmployee.attendanceStatus && (
                  <StatusBadge
                    row={{
                      status: inspectedEmployee.attendanceStatus,
                      checkIn: inspectedEmployee.checkIn,
                      checkOut: inspectedEmployee.checkOut,
                    }}
                    size="sm"
                  />
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-border text-xs">
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-foreground/50 font-semibold block">
                    {t('attendancePage.colCheckIn', 'Jam Masuk')}
                  </span>
                  <span className="font-mono font-bold text-foreground text-sm">
                    {formatClock(inspectedEmployee.checkIn)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-foreground/50 font-semibold block">
                    {t('attendancePage.colCheckOut', 'Jam Keluar')}
                  </span>
                  <span className="font-mono font-bold text-foreground text-sm">
                    {formatClock(inspectedEmployee.checkOut)}
                  </span>
                </div>
              </div>
              {inspectedEmployee.mode && (
                <div className="flex items-center justify-between text-[11px] text-foreground/60 pt-1 border-t border-border">
                  <span>{t('inspector.verification', 'Metode')}</span>
                  <span className="font-semibold text-foreground">{inspectedEmployee.mode}</span>
                </div>
              )}
            </div>
          )}

          {/* 7-Day Attendance Strip */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-primary" />
                {t('inspector.weeklyAttendance', 'Kehadiran 7 Hari Terakhir')}
              </span>
              {loadingAtt && <Loader2 className="w-3.5 h-3.5 animate-spin text-foreground/45" />}
            </div>

            {recentRows.length > 0 ? (
              <div className="grid grid-cols-6 gap-1.5">
                {recentRows.map((row, idx) => {
                  const hasIn = hasValidScanTime(row.checkIn);
                  const cat = row.statusCategory || row.status || '';
                  const isGood = cat === 'HADIR' || cat === 'PRESENT';
                  const isLateOrInc = cat === 'TERLAMBAT' || cat === 'LATE' || cat === 'TIDAK_LENGKAP' || cat === 'MANGKIR';
                  return (
                    <div
                      key={row.id || idx}
                      title={`${row.date}: ${formatClock(row.checkIn)} - ${formatClock(row.checkOut)}`}
                      className="flex flex-col items-center gap-1"
                    >
                      <span className="text-[10px] font-medium text-foreground/55">
                        {formatDayShort(row.rawDate || row.date, i18n.language)}
                      </span>
                      <div
                        className={`w-full py-2.5 rounded-lg text-[10px] font-mono font-bold text-center border ${
                          isGood
                            ? 'bg-primary text-primary-foreground border-primary'
                            : isLateOrInc
                              ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                              : 'bg-card text-foreground/40 border-border'
                        }`}
                      >
                        {hasIn ? formatClock(row.checkIn) : '—'}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              !loadingAtt && (
                <div className="text-xs text-foreground/50 bg-card border border-border rounded-xl p-3 text-center">
                  {t('inspector.noRecentLogs', 'Belum ada log 7 hari terakhir')}
                </div>
              )
            )}
          </div>

          {/* Leave Balance Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-foreground">{t('inspector.leaveBalance', 'Sisa Kuota Cuti')}</span>
              <span className="font-mono font-semibold text-foreground/75">
                {remainingLeave}/{leaveQuota} {t('common.daysLower', 'hari')}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-secondary border border-border overflow-hidden">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{ width: `${leavePct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-border bg-card flex items-center gap-2 shrink-0">
          {!isReadOnly && (
            <button
              type="button"
              onClick={handleEditProfile}
              className="flex-1 py-2 px-3 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              {t('inspector.editProfile', 'Edit Profil')}
            </button>
          )}
          <button
            type="button"
            onClick={handleViewFullLog}
            className="flex-1 py-2 px-3 rounded-lg bg-primary hover:bg-primary-dark text-primary-foreground text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {t('inspector.fullLog', 'Riwayat Absen')}
          </button>
        </div>
      </aside>
    </>
  );
};

export default EditorialEmployeeInspector;
