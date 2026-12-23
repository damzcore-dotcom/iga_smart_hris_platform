import { X, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const FilterChips = ({ chips = [], onResetAll, className = '' }) => {
  const { t } = useTranslation();
  if (!chips || chips.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center gap-2 pt-2 pb-1 ${className}`}>
      <span className="text-[10px] font-bold text-foreground/50 uppercase tracking-wider mr-1">
        {t('common.activeFilters', 'Filter aktif')}:
      </span>
      {chips.map((chip) => (
        <span
          key={chip.id || chip.label}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200/80 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-900 shadow-xs animate-in fade-in duration-200"
        >
          <span>{chip.label}</span>
          <button
            type="button"
            onClick={() => chip.onRemove?.()}
            className="hover:bg-blue-200/70 dark:hover:bg-blue-900 rounded-full p-0.5 transition-colors"
            title={t('common.removeFilter', { label: chip.label, defaultValue: `Hapus filter ${chip.label}` })}
          >
            <X className="w-3 h-3 stroke-[2.5]" />
          </button>
        </span>
      ))}
      {onResetAll && (
        <button
          type="button"
          onClick={onResetAll}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold text-foreground/60 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-all border border-border hover:border-red-200 cursor-pointer"
          title={t('common.resetAllFiltersTitle', 'Reset semua filter ke default')}
        >
          <RotateCcw className="w-3 h-3" />
          <span>{t('common.resetAll', 'Reset semua')}</span>
        </button>
      )}
    </div>
  );
};

export default FilterChips;
