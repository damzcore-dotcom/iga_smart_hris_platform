import React, { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Sun, Moon, Palette, Check, Sparkles, Columns3, LayoutGrid } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';

export const ThemeSwitcher = ({ dropUp = false, compact = false }) => {
  const { t } = useTranslation();
  const { theme, setTheme, isDark, toggleDarkMode, themes, currentTheme, layoutMode, setLayoutMode } = useTheme();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const lightThemes = themes.filter((th) => th.mode === 'light');
  const darkThemes = themes.filter((th) => th.mode === 'dark');

  const renderSwatchItem = (th) => {
    const active = theme === th.id;
    const isGold = th.id === 'royal-gold' || th.id === 'gold-dark';
    return (
      <button
        key={th.id}
        type="button"
        onClick={() => {
          setTheme(th.id);
          setIsOpen(false);
        }}
        className={`w-full flex items-center gap-2.5 p-2 rounded-xl text-left transition-all cursor-pointer border ${
          active
            ? 'bg-primary-soft border-primary-soft-border shadow-2xs'
            : 'border-transparent hover:bg-secondary'
        }`}
      >
        {/* Mini UI Preview Swatch */}
        <div
          className="w-10 h-7 rounded-lg overflow-hidden border border-black/10 dark:border-white/15 flex shrink-0 shadow-2xs"
          style={{ backgroundColor: th.swatches.bg }}
        >
          <div className="w-2.5 h-full flex flex-col items-center pt-1 gap-0.5" style={{ backgroundColor: th.swatches.rail }}>
            <span className="w-1.5 h-1.5 rounded-[2px]" style={{ backgroundColor: th.swatches.primary }} />
            <span className="w-1 h-1 rounded-full bg-white/30" />
          </div>
          <div className="flex-1 p-1 flex flex-col justify-between">
            <div className="h-1.5 w-4 rounded-full" style={{ backgroundColor: th.swatches.primary }} />
            <div className="h-2.5 w-full rounded-[3px] border border-black/5" style={{ backgroundColor: th.swatches.card }} />
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={`text-xs font-bold truncate ${active ? 'text-primary-soft-text' : 'text-foreground'}`}>
              {t(th.nameKey, th.defaultName)}
            </span>
            {isGold && (
              <Sparkles className="w-3 h-3 text-amber-500 shrink-0" />
            )}
          </div>
          <div className="flex items-center gap-1 mt-0.5">
            <span className="w-2.5 h-2.5 rounded-full border border-black/10" style={{ backgroundColor: th.swatches.primary }} />
            <span className="w-2.5 h-2.5 rounded-full border border-black/10" style={{ backgroundColor: th.swatches.accent }} />
            <span className="w-2.5 h-2.5 rounded-full border border-black/10" style={{ backgroundColor: th.swatches.bg }} />
          </div>
        </div>

        {active && (
          <span className="w-5 h-5 rounded-full bg-primary text-white flex items-center justify-center shrink-0">
            <Check className="w-3 h-3" />
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="relative z-50 font-sans" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        title={t('themes.switchTheme', 'Ganti Tema Tampilan')}
        className="flex items-center gap-2 px-2.5 py-2 rounded-xl transition-all duration-200 border bg-card border-border text-foreground hover:bg-secondary shadow-xs cursor-pointer active:scale-95"
      >
        <span
          className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20 flex items-center justify-center shrink-0"
          style={{ backgroundColor: currentTheme.swatches.primary }}
        >
          {isDark ? <Moon className="w-2.5 h-2.5 text-white" /> : <Sun className="w-2.5 h-2.5 text-white" />}
        </span>
        {!compact && (
          <span className="hidden xl:inline text-xs font-semibold tracking-wide max-w-[120px] truncate">
            {t(currentTheme.nameKey, currentTheme.defaultName)}
          </span>
        )}
        <Palette className="w-3.5 h-3.5 text-foreground/50" />
      </button>

      {isOpen && (
        <div
          className={`absolute right-0 w-72 rounded-2xl shadow-xl border bg-card border-border text-foreground overflow-hidden animate-in fade-in zoom-in-95 duration-150 ${
            dropUp ? 'bottom-full mb-2 origin-bottom-right' : 'mt-2 origin-top-right'
          }`}
        >
          {/* Header + 1-Click Light/Dark Mode Toggle */}
          <div className="p-3 border-b border-border bg-secondary/70 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-foreground/70 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-primary" />
                {t('themes.title', 'Tema Tampilan')}
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary-soft text-primary-soft-text border border-primary-soft-border">
                {themes.length} {t('themes.presets', 'Tema')}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-card border border-border">
              <button
                type="button"
                onClick={() => setLayoutMode('editorial')}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  layoutMode === 'editorial' ? 'bg-primary text-white shadow-xs' : 'text-foreground/70 hover:text-foreground'
                }`}
              >
                <Columns3 className="w-3.5 h-3.5" /> {t('layout.editorial', 'Editorial')}
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('classic')}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  layoutMode === 'classic' ? 'bg-primary text-white shadow-xs' : 'text-foreground/70 hover:text-foreground'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" /> {t('layout.classic', 'Klasik')}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-card border border-border">
              <button
                type="button"
                onClick={() => { if (isDark) toggleDarkMode(); }}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  !isDark ? 'bg-primary text-white shadow-xs' : 'text-foreground/70 hover:text-foreground'
                }`}
              >
                <Sun className="w-3.5 h-3.5" /> {t('themes.lightMode', 'Terang')}
              </button>
              <button
                type="button"
                onClick={() => { if (!isDark) toggleDarkMode(); }}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  isDark ? 'bg-primary text-white shadow-xs' : 'text-foreground/70 hover:text-foreground'
                }`}
              >
                <Moon className="w-3.5 h-3.5" /> {t('themes.darkMode', 'Gelap')}
              </button>
            </div>
          </div>

          <div className="max-h-[360px] overflow-y-auto p-2 space-y-3">
            <div>
              <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-foreground/45">
                {t('themes.lightGroup', 'Tema Terang')} ({lightThemes.length})
              </p>
              <div className="space-y-0.5">
                {lightThemes.map(renderSwatchItem)}
              </div>
            </div>

            <div className="pt-2 border-t border-border">
              <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-foreground/45">
                {t('themes.darkGroup', 'Tema Gelap')} ({darkThemes.length})
              </p>
              <div className="space-y-0.5">
                {darkThemes.map(renderSwatchItem)}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
