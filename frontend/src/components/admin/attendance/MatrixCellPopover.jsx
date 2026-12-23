import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Clock, Edit3, User, Calendar, MapPin, CheckCircle, AlertCircle } from 'lucide-react';
import { STATUS_CATEGORY, getStatusLabel, getStatusCode } from '../../../utils/statusUtils';

export default function MatrixCellPopover({
  isOpen,
  onClose,
  data,
  onCorrect
}) {
  const { t } = useTranslation();
  const popoverRef = useRef(null);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !data) return null;

  const { employee, dateInfo, cellData } = data;
  const statusCat = cellData?.statusCategory || STATUS_CATEGORY.ALPA;
  const statusLabel = t(`attendanceStatuses.${statusCat}.label`, getStatusLabel(statusCat));
  const statusCode = cellData?.code || getStatusCode(statusCat);

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-3 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div 
        ref={popoverRef}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-sm bg-card border border-border rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-secondary/50">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-blue-100 dark:bg-blue-900/40 text-blue-600 flex items-center justify-center font-bold text-xs">
              {statusCode}
            </div>
            <div>
              <h3 className="text-xs font-bold text-foreground truncate max-w-[200px]">
                {employee?.name}
              </h3>
              <p className="text-[10px] text-muted-foreground">
                NIK: {employee?.nik} · {employee?.department}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Body Content */}
        <div className="p-4 space-y-3 text-xs">
          {/* Date & Day */}
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <span className="text-muted-foreground flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-blue-500" /> {t('attendancePage.date', 'Tanggal')}:
            </span>
            <span className="font-semibold text-foreground">
              {dateInfo?.dayName}, {dateInfo?.dateStr}
            </span>
          </div>

          {/* Status Details */}
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">{t('attendancePage.status', 'Status')}:</span>
            <span className="font-bold text-foreground flex items-center gap-1">
              <span className="px-2 py-0.5 rounded text-[10px] bg-accent font-bold">
                [{statusCode}]
              </span>
              <span>{statusLabel}</span>
            </span>
          </div>

          {/* Lateness if applicable */}
          {cellData?.lateMinutes > 0 && (
            <div className="flex items-center justify-between text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 p-2 rounded-lg border border-amber-200 dark:border-amber-800">
              <span className="flex items-center gap-1 text-[11px] font-medium">
                <AlertCircle className="w-3.5 h-3.5" /> {t('attendancePage.latenessLabel', 'Keterlambatan')}:
              </span>
              <span className="font-bold text-xs">{cellData.lateMinutes} {t('common.minutes', 'menit')}</span>
            </div>
          )}

          {/* Check-In & Check-Out Times */}
          <div className="grid grid-cols-2 gap-2 bg-secondary/30 p-2.5 rounded-xl border border-border">
            <div>
              <span className="text-[10px] text-muted-foreground block">{t('attendancePage.checkIn', 'Jam Masuk')}</span>
              <span className="font-mono font-bold text-xs text-foreground">
                {cellData?.checkIn || '--:--'}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-muted-foreground block">{t('attendancePage.checkOut', 'Jam Pulang')}</span>
              <span className="font-mono font-bold text-xs text-foreground">
                {cellData?.checkOut || '--:--'}
              </span>
            </div>
          </div>

          {/* Shift info */}
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-foreground/60" /> {t('common.shift', 'Shift')}:
            </span>
            <span className="font-medium text-foreground">
              {cellData?.shiftName || 'Default'} ({cellData?.shiftTime || '08:00 - 17:00'})
            </span>
          </div>

          {/* Scan Source */}
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-foreground/60" /> {t('attendancePage.sourceLabel', 'Sumber')}:
            </span>
            <span className="font-medium text-foreground capitalize">
              {cellData?.source || 'Device'} {cellData?.mode ? `(${cellData.mode})` : ''}
            </span>
          </div>

          {/* Notes if any */}
          {cellData?.notes && (
            <div className="pt-2 border-t border-border">
              <span className="text-[10px] text-muted-foreground block mb-0.5">{t('common.notes', 'Catatan')}:</span>
              <p className="text-[11px] text-foreground bg-accent/50 p-2 rounded-lg italic">
                "{cellData.notes}"
              </p>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between p-3 border-t border-border bg-secondary/20">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground font-medium"
          >
            {t('common.close', 'Tutup')}
          </button>

          {onCorrect && (
            <button
              type="button"
              onClick={() => {
                onCorrect(employee, dateInfo, cellData);
                onClose();
              }}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{t('attendancePage.correctAttendance', 'Koreksi Absensi')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
