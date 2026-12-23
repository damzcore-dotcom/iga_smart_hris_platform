import React from 'react';
import { useTranslation } from 'react-i18next';
import { getStatusLabel, getStatusColor, normalizeStatusCategory } from '../../utils/statusUtils';

const PrintableAttendanceReport = ({ detail, logs, company, config }) => {
  const { t, i18n } = useTranslation();
  if (!detail || !config) return null;


  const getThemeColors = () => {
    switch (config.themeStyle) {
      case 'classic': return 'border-slate-800 text-foreground';
      case 'thermal': return 'border-slate-400 font-mono text-foreground';
      default: return 'border-blue-600 text-foreground';
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleDateString(i18n.language === 'en' ? 'en-US' : i18n.language === 'ko' ? 'ko-KR' : i18n.language === 'zh' ? 'zh-CN' : 'id-ID', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
  };

  const formatTime = (dateStr) => {
    if (!dateStr || dateStr === '-' || dateStr === '--:--' || dateStr === '-- : --') return '-';
    const str = String(dateStr).trim();
    if (/^\d{1,2}:\d{2}(:\d{2})?(\s?(AM|PM))?$/i.test(str)) {
      return str.length >= 5 ? str.slice(0, 5) : str;
    }
    const d = new Date(str);
    if (isNaN(d.getTime())) return str;
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' });
  };

  return (
    <div className={`print-slip-container w-full bg-card text-black p-8 ${getThemeColors()} print:p-0 print:m-0`}>
      {/* Watermark */}
      {config.watermarkText && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.03] overflow-hidden print:opacity-[0.05]">
          <span className="text-8xl font-black transform -rotate-45 text-foreground whitespace-nowrap">
            {config.watermarkText}
          </span>
        </div>
      )}

      {/* Header */}
      <div className={`flex items-center ${config.themeStyle === 'modern' ? 'justify-between' : 'justify-center flex-col text-center'} border-b-2 pb-6 ${config.themeStyle === 'modern' ? 'border-blue-600' : 'border-border'}`}>
        {config.showCompanyLogo && (
          <div className="flex items-center gap-3 mb-2 md:mb-0">
            {company?.appLogo ? (
              <img src={company.appLogo} alt="Logo" className="w-12 h-12 object-contain" />
            ) : (
              <div className="w-12 h-12 bg-slate-200 rounded-lg flex items-center justify-center text-slate-400 font-bold text-xs">LOGO</div>
            )}
            {config.themeStyle === 'modern' && (
              <div>
                <h1 className="font-bold text-lg leading-tight">{company?.companyName || 'Nama Perusahaan'}</h1>
                <p className="text-xs text-foreground/70">{company?.companyAddress || 'Alamat Perusahaan'}</p>
              </div>
            )}
          </div>
        )}
        <div className={config.themeStyle !== 'modern' ? 'mt-4' : 'text-right'}>
          <h2 className={`font-black tracking-tight ${config.themeStyle === 'thermal' ? 'text-xl uppercase' : 'text-2xl text-blue-800'}`}>{t('printReport.title', 'LAPORAN ABSENSI')}</h2>
          <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider">{t('printReport.period', 'Periode')}: {detail.payroll?.periodName || 'N/A'}</p>
        </div>
      </div>

      {/* Employee Info */}
      <div className="mt-6 grid grid-cols-2 gap-4 text-sm">
        <div>
          <p className="text-foreground/70 text-xs">{t('printReport.employeeName', 'Nama Karyawan')}</p>
          <p className="font-bold">{detail.employeeName}</p>
          <p className="text-xs text-foreground/70 mt-1">NIK: {detail.employeeCode}</p>
        </div>
        <div>
          <p className="text-foreground/70 text-xs">{t('printReport.deptPosition', 'Departemen / Posisi')}</p>
          <p className="font-bold">{detail.department}</p>
          <p className="text-xs text-foreground/70 mt-1">{detail.employmentType}</p>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="mt-6 border border-border rounded-lg p-4 grid grid-cols-4 md:grid-cols-5 gap-4 text-center text-xs">
        <div>
          <p className="text-foreground/70 font-medium">{t('printReport.workingDays', 'Hari Kerja')}</p>
          <p className="font-bold text-foreground text-sm">{detail.workingDays || 0}</p>
        </div>
        <div>
          <p className="text-emerald-600 font-medium">{t('attendanceStatuses.HADIR.label', 'Hadir')}</p>
          <p className="font-bold text-emerald-700 text-sm">{detail.daysPresent || 0}</p>
        </div>
        <div>
          <p className="text-red-500 font-medium">{t('printReport.absentUnexcused', 'Absen/Mangkir')}</p>
          <p className="font-bold text-red-600 text-sm">{detail.daysAbsent || 0}</p>
        </div>
        <div>
          <p className="text-amber-500 font-medium">{t('printReport.lateCount', 'Telat (Kali)')}</p>
          <p className="font-bold text-amber-600 text-sm">{detail.daysLate || 0}</p>
        </div>
        <div>
          <p className="text-amber-600 font-medium">{t('printReport.totalLateMin', 'Total Menit Telat')}</p>
          <p className="font-bold text-amber-700 text-sm">{detail.totalLateMinutes || 0} {t('common.minShort', 'Mnt')}</p>
        </div>
      </div>


      {/* Daily Logs Table */}
      {config.showDailyLogs && logs && logs.length > 0 && (
        <div className="mt-8">
          <h4 className="font-bold text-xs uppercase tracking-wider border-b border-border pb-2 mb-4">{t('printReport.dailyBreakdown', 'Rincian Absensi Harian')}</h4>
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-secondary border-y border-border">
                <th className="py-2 px-2">{t('common.date', 'Tanggal')}</th>
                <th className="py-2 px-2">{t('printReport.checkIn', 'Masuk')}</th>
                <th className="py-2 px-2">{t('printReport.checkOut', 'Keluar')}</th>
                <th className="py-2 px-2">{t('common.status', 'Status')}</th>
                <th className="py-2 px-2 text-right">{t('printReport.lateMin', 'Telat (Mnt)')}</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log, idx) => (
                <tr key={idx} className="border-b border-slate-100">
                  <td className="py-2 px-2">{(log.rawDate || log.date) ? formatDate(log.rawDate || log.date) : (log.day ? `${log.weekday}, ${log.day}` : '-')}</td>
                  <td className="py-2 px-2">{log.checkIn ? formatTime(log.checkIn) : (log.in || '-')}</td>
                  <td className="py-2 px-2">{log.checkOut ? formatTime(log.checkOut) : (log.out || '-')}</td>
                  <td className="py-2 px-2 font-semibold">
                    <span className={getStatusColor(log.status).split(' ')[1]}>
                      {t(`attendanceStatuses.${normalizeStatusCategory(log)}.label`, getStatusLabel(log.status))}
                    </span>
                  </td>
                  <td className="py-2 px-2 text-right text-amber-600 font-bold">{log.lateMinutes > 0 ? log.lateMinutes : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer Note */}
      {config.footerNote && (
        <div className="mt-12 text-center text-[10px] text-foreground/70 border-t border-dashed border-border pt-4 px-8">
          {config.footerNote}
        </div>
      )}
    </div>
  );
};

export default PrintableAttendanceReport;
