import React from 'react';
import { useTranslation } from 'react-i18next';
import { STATUS_CATEGORY } from '../../../utils/statusUtils';
import { X } from 'lucide-react';

export const LEGEND_ITEMS = [
  { code: 'H', label: 'Hadir', category: STATUS_CATEGORY.HADIR, bg: 'bg-emerald-100 dark:bg-emerald-950/60', text: 'text-emerald-800 dark:text-emerald-300', border: 'border-emerald-300' },
  { code: 'T', label: 'Terlambat', category: STATUS_CATEGORY.TERLAMBAT, bg: 'bg-amber-100 dark:bg-amber-950/60', text: 'text-amber-800 dark:text-amber-300', border: 'border-amber-300' },
  { code: 'TM', label: 'Tdk Lengkap', category: STATUS_CATEGORY.TIDAK_LENGKAP, bg: 'bg-orange-100 dark:bg-orange-950/60', text: 'text-orange-800 dark:text-orange-300', border: 'border-orange-300' },
  { code: 'A', label: 'Alpa', category: STATUS_CATEGORY.ALPA, bg: 'bg-rose-100 dark:bg-rose-950/60', text: 'text-rose-800 dark:text-rose-300', border: 'border-rose-300' },
  { code: 'S', label: 'Sakit', category: STATUS_CATEGORY.SAKIT, bg: 'bg-sky-100 dark:bg-sky-950/60', text: 'text-sky-800 dark:text-sky-300', border: 'border-sky-300' },
  { code: 'I', label: 'Izin', category: STATUS_CATEGORY.IZIN, bg: 'bg-blue-100 dark:bg-blue-950/60', text: 'text-blue-800 dark:text-blue-300', border: 'border-blue-300' },
  { code: 'C', label: 'Cuti', category: STATUS_CATEGORY.CUTI, bg: 'bg-purple-100 dark:bg-purple-950/60', text: 'text-purple-800 dark:text-purple-300', border: 'border-purple-300' },
  { code: 'D', label: 'Dinas', category: STATUS_CATEGORY.DINAS, bg: 'bg-teal-100 dark:bg-teal-950/60', text: 'text-teal-800 dark:text-teal-300', border: 'border-teal-300' },
  { code: 'L', label: 'Libur', category: STATUS_CATEGORY.LIBUR, bg: 'bg-slate-100 dark:bg-slate-800', text: 'text-slate-700 dark:text-slate-300', border: 'border-slate-300' },
  { code: '-', label: 'Keluar/Join', category: STATUS_CATEGORY.SUDAH_KELUAR, bg: 'bg-background', text: 'text-muted-foreground', border: 'border-border' }
];

export default function StatusLegend({ activeCode, onSelectCode }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-card border border-border text-xs">
      <span className="text-[11px] font-bold text-foreground/70 uppercase tracking-wider mr-1">
        {t('attendancePage.legend', 'Legenda')}:
      </span>

      <div className="flex flex-wrap items-center gap-1.5">
        {LEGEND_ITEMS.map((item) => {
          const isSelected = activeCode === item.code;
          const label = t(`attendanceStatuses.${item.category}.shortLabel`, t(`attendanceStatuses.${item.category}.label`, item.label));

          return (
            <button
              key={item.code}
              type="button"
              onClick={() => onSelectCode(isSelected ? null : item.code)}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
                isSelected
                  ? `${item.bg} ${item.text} ring-2 ring-blue-500 shadow-xs scale-105`
                  : activeCode
                  ? 'opacity-40 hover:opacity-80 bg-background border-border text-foreground/70'
                  : `${item.bg} ${item.text} border-transparent hover:border-border`
              }`}
              title={t('attendancePage.highlightStatusHint', { code: item.code, label, defaultValue: `Klik untuk menyorot seluruh status [${item.code}] ${label}` })}
            >
              <span className="font-bold">[{item.code}]</span>
              <span className="text-[11px] font-medium">{label}</span>
            </button>
          );
        })}
      </div>

      {activeCode && (
        <button
          type="button"
          onClick={() => onSelectCode(null)}
          className="flex items-center gap-1 text-[11px] text-blue-600 hover:text-blue-700 font-bold ml-auto px-2 py-1 bg-blue-50 dark:bg-blue-950/40 rounded-lg hover:underline"
        >
          <X className="w-3 h-3" />
          <span>{t('attendancePage.resetHighlight', 'Reset Sorotan')}</span>
        </button>
      )}
    </div>
  );
}
