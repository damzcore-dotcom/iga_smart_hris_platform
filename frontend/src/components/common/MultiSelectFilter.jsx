import { useState, useRef, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Search, Check, X, Lock } from 'lucide-react';

const MultiSelectFilter = ({
  label,
  options = [],
  selectedValues = [],
  onChange,
  placeholder,
  allLabel,
  disabled = false,
  locked = false,
  maxDisplayCount = 1,
  className = '',
  buttonClassName = ''
}) => {
  const { t } = useTranslation();
  const effectivePlaceholder = placeholder || t('common.searchPlaceholder', 'Cari...');
  const effectiveAllLabel = allLabel || t('common.all', 'Semua');
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  // Normalize options to [{ value, label, count }]
  const normalizedOptions = useMemo(() => {
    return options.map(opt => {
      if (typeof opt === 'string' || typeof opt === 'number') {
        return { value: String(opt), label: String(opt), count: null };
      }
      return {
        value: String(opt.value ?? opt.v ?? opt.id ?? opt.name ?? ''),
        label: String(opt.label ?? opt.l ?? opt.name ?? opt.value ?? ''),
        count: opt.count ?? null
      };
    });
  }, [options]);

  // Filter options by search term
  const filteredOptions = useMemo(() => {
    if (!searchTerm.trim()) return normalizedOptions;
    const term = searchTerm.toLowerCase();
    return normalizedOptions.filter(opt =>
      opt.label.toLowerCase().includes(term) || opt.value.toLowerCase().includes(term)
    );
  }, [normalizedOptions, searchTerm]);

  // Click outside to close
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('touchstart', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [isOpen]);

  // Focus search input when opened
  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      setTimeout(() => searchInputRef.current?.focus(), 50);
    } else {
      setSearchTerm('');
    }
  }, [isOpen]);

  // Escape to close
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const isSelected = (val) => selectedValues.includes(String(val));

  const toggleOption = (val) => {
    if (locked || disabled) return;
    const sVal = String(val);
    let next;
    if (isSelected(sVal)) {
      next = selectedValues.filter(v => String(v) !== sVal);
    } else {
      next = [...selectedValues, sVal];
    }
    onChange?.(next);
  };

  const selectAll = () => {
    if (locked || disabled) return;
    const allVals = normalizedOptions.map(o => o.value);
    onChange?.(allVals);
  };

  const clearAll = () => {
    if (locked || disabled) return;
    onChange?.([]);
  };

  // Button title and display text
  const selectedCount = selectedValues.length;
  let buttonText = `${effectiveAllLabel} ${label}`;
  if (selectedCount === 1) {
    const match = normalizedOptions.find(o => o.value === String(selectedValues[0]));
    buttonText = match ? match.label : selectedValues[0];
  } else if (selectedCount > 1) {
    buttonText = `${label} (${selectedCount})`;
  }

  return (
    <div ref={containerRef} className={`relative inline-block w-full ${className}`}>
      {/* Trigger Button */}
      <button
        type="button"
        disabled={disabled || locked}
        onClick={() => setIsOpen(!isOpen)}
        className={`w-full flex items-center justify-between gap-2 bg-card border ${
          selectedCount > 0 ? 'border-blue-500/60 ring-1 ring-blue-500/20' : 'border-border'
        } rounded-xl px-3.5 py-2.5 text-xs font-bold text-foreground hover:bg-secondary/70 focus:outline-none transition-all shadow-sm truncate ${
          locked ? 'cursor-not-allowed opacity-80 bg-secondary/50' : ''
        } ${buttonClassName}`}
        title={buttonText}
      >
        <div className="flex items-center gap-2 truncate">
          {locked && <Lock className="w-3.5 h-3.5 text-foreground/50 shrink-0" />}
          <span className="truncate uppercase tracking-wider text-[10px] font-bold">
            {buttonText}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {selectedCount > 0 && !locked && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                clearAll();
              }}
              className="p-0.5 rounded-full hover:bg-secondary text-foreground/40 hover:text-foreground"
              title={t('common.clearSelection', 'Hapus pilihan')}
            >
              <X className="w-3 h-3" />
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-foreground/50 transition-transform duration-200 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      {/* Dropdown Popover */}
      {isOpen && (
        <div className="absolute left-0 top-full mt-1.5 w-72 sm:w-80 max-w-[90vw] bg-card border border-border rounded-xl shadow-xl z-50 p-2.5 space-y-2 animate-in fade-in-50 zoom-in-95 duration-150">
          {/* Header & Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-foreground/40" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder={effectivePlaceholder}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-secondary/60 border border-border rounded-lg pl-8 pr-3 py-1.5 text-xs font-medium text-foreground placeholder:text-foreground/40 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground p-0.5"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Quick Actions */}
          <div className="flex items-center justify-between px-1 text-[10px] font-bold text-foreground/60 border-b border-border pb-1.5">
            <button
              type="button"
              onClick={selectAll}
              className="text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
            >
              {t('common.selectAllCount', { count: normalizedOptions.length, defaultValue: `Pilih semua (${normalizedOptions.length})` })}
            </button>
            <button
              type="button"
              onClick={clearAll}
              className="text-foreground/60 hover:text-foreground hover:underline cursor-pointer"
            >
              {t('common.clear', 'Kosongkan')}
            </button>
          </div>

          {/* Option List */}
          <div className="max-h-56 overflow-y-auto space-y-0.5 custom-scrollbar pr-1">
            {filteredOptions.length === 0 ? (
              <div className="py-6 text-center text-xs text-foreground/50">
                {t('common.noMatchingOptions', 'Tidak ada pilihan yang cocok')}
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const checked = isSelected(opt.value);
                return (
                  <label
                    key={opt.value}
                    onClick={() => toggleOption(opt.value)}
                    className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer select-none transition-colors ${
                      checked
                        ? 'bg-blue-50/70 text-blue-700 font-bold dark:bg-blue-950/40 dark:text-blue-300'
                        : 'text-foreground/80 hover:bg-secondary'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <div
                        className={`w-4 h-4 rounded flex items-center justify-center border transition-all ${
                          checked
                            ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                            : 'border-border bg-card'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <span className="truncate">{opt.label}</span>
                    </div>
                    {opt.count !== null && opt.count !== undefined && (
                      <span className="text-[10px] font-bold text-foreground/50 ml-2 bg-secondary/80 px-1.5 py-0.5 rounded">
                        {opt.count}
                      </span>
                    )}
                  </label>
                );
              })
            )}
          </div>

          {/* Footer status */}
          <div className="pt-1.5 border-t border-border flex items-center justify-between text-[10px] text-foreground/60 px-1">
            <span>{t('common.selectedOfTotal', { selected: selectedCount, total: normalizedOptions.length, defaultValue: `${selectedCount} dari ${normalizedOptions.length} dipilih` })}</span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-md font-bold text-[10px] transition-all"
            >
              {t('common.done', 'Selesai')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default MultiSelectFilter;
