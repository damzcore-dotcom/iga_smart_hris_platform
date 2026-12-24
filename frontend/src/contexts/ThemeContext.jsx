import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';

export const THEMES = [
  // ─── LIGHT THEMES ─────────────────────────────────────────
  {
    id: 'editorial-forest',
    mode: 'light',
    nameKey: 'themes.editorialForest.name',
    descKey: 'themes.editorialForest.desc',
    defaultName: 'Editorial Forest',
    defaultDesc: 'Kanvas kertas putih bersih & batu hangat (warm stone) berpadu hijau hutan elegan — tema khas Layout Editorial.',
    swatches: { bg: '#F8F7F4', card: '#FFFFFF', rail: '#1B4332', primary: '#1B4332', accent: '#2D6A4F' },
  },
  {
    id: 'warm',
    mode: 'light',
    nameKey: 'themes.warm.name',
    descKey: 'themes.warm.desc',
    defaultName: 'IGA Terracotta',
    defaultDesc: 'Identitas khas IGA dengan aksen terracotta hangat dan kanvas ivory lembut.',
    swatches: { bg: '#F7F4EE', card: '#FFFFFF', rail: '#1E2025', primary: '#C0532B', accent: '#E07A4F' },
  },
  {
    id: 'royal-gold',
    mode: 'light',
    nameKey: 'themes.royalGold.name',
    descKey: 'themes.royalGold.desc',
    defaultName: 'Royal Gold Energetic',
    defaultDesc: 'Kombinasi emas elegan dan aksen amber-coral energik untuk tampilan dinamis dan prestisius.',
    swatches: { bg: '#FFFBF2', card: '#FFFFFF', rail: '#1C1917', primary: '#D97706', accent: '#F59E0B' },
  },
  {
    id: 'clean',
    mode: 'light',
    nameKey: 'themes.clean.name',
    descKey: 'themes.clean.desc',
    defaultName: 'Crisp Slate',
    defaultDesc: 'Tampilan korporat modern serba rapi dengan biru kobalt dan kontras data tinggi.',
    swatches: { bg: '#F8FAFC', card: '#FFFFFF', rail: '#0F172A', primary: '#2563EB', accent: '#3B82F6' },
  },
  {
    id: 'ocean',
    mode: 'light',
    nameKey: 'themes.ocean.name',
    descKey: 'themes.ocean.desc',
    defaultName: 'Emerald Factory',
    defaultDesc: 'Nuansa hijau-teal segar yang menenangkan mata untuk operasional HR sepanjang hari.',
    swatches: { bg: '#F2FBF9', card: '#FFFFFF', rail: '#112A2B', primary: '#0D9488', accent: '#14B8A6' },
  },
  {
    id: 'meridian-light',
    mode: 'light',
    nameKey: 'themes.meridianLight.name',
    descKey: 'themes.meridianLight.desc',
    defaultName: 'Meridian Indigo',
    defaultDesc: 'Kanvas putih melayang dengan aksen royal indigo untuk gaya workspace eksekutif.',
    swatches: { bg: '#E9EEF4', card: '#FFFFFF', rail: '#1E1B4B', primary: '#4F46E5', accent: '#6366F1' },
  },

  // ─── DARK THEMES ──────────────────────────────────────────
  {
    id: 'gold-dark',
    mode: 'dark',
    nameKey: 'themes.goldDark.name',
    descKey: 'themes.goldDark.desc',
    defaultName: 'Luxury Gold Dark',
    defaultDesc: 'Mode gelap onyx-charcoal berpadu kilau emas energik yang tegas dan bebas silau.',
    swatches: { bg: '#0F0E0B', card: '#1B1812', rail: '#0A0907', primary: '#F59E0B', accent: '#FBBF24' },
  },
  {
    id: 'ember-dark',
    mode: 'dark',
    nameKey: 'themes.emberDark.name',
    descKey: 'themes.emberDark.desc',
    defaultName: 'IGA Ember Dark',
    defaultDesc: 'Versi gelap resmi IGA Terracotta dengan latar charcoal espresso yang hangat.',
    swatches: { bg: '#141210', card: '#1F1B18', rail: '#0C0A09', primary: '#E06D43', accent: '#F28B66' },
  },
  {
    id: 'midnight',
    mode: 'dark',
    nameKey: 'themes.midnight.name',
    descKey: 'themes.midnight.desc',
    defaultName: 'Midnight Slate',
    defaultDesc: 'Mode gelap biru-navy dengan aksen indigo bercahaya untuk monitoring HR & IT.',
    swatches: { bg: '#0B1120', card: '#131C31', rail: '#070B14', primary: '#6366F1', accent: '#818CF8' },
  },
  {
    id: 'meridian-dark',
    mode: 'dark',
    nameKey: 'themes.meridianDark.name',
    descKey: 'themes.meridianDark.desc',
    defaultName: 'Obsidian Carbon',
    defaultDesc: 'Mode gelap karbon netral berkontras tinggi — ideal untuk ruang CCTV dan shift malam.',
    swatches: { bg: '#0D0E11', card: '#1C1F26', rail: '#08090B', primary: '#3B82F6', accent: '#60A5FA' },
  },
  {
    id: 'forest-canopy',
    mode: 'dark',
    nameKey: 'themes.forestCanopy.name',
    descKey: 'themes.forestCanopy.desc',
    defaultName: 'Forest Canopy',
    defaultDesc: 'Mode gelap botanikal matte bernuansa pinus malam dan sage-emerald kalem yang sangat ramah mata.',
    swatches: { bg: '#131A17', card: '#1C2622', rail: '#0D1310', primary: '#2F7D63', accent: '#62B89B' },
  },
  {
    id: 'espresso-mocha',
    mode: 'dark',
    nameKey: 'themes.espressoMocha.name',
    descKey: 'themes.espressoMocha.desc',
    defaultName: 'Espresso Mocha',
    defaultDesc: 'Mode gelap hangat bernuansa kopi sangrai dan karamel latte minim cahaya biru untuk kerja malam nyaman.',
    swatches: { bg: '#181412', card: '#231D1A', rail: '#110E0C', primary: '#94603D', accent: '#C99773' },
  },
];

export const VALID_THEME_IDS = new Set(THEMES.map((t) => t.id));
export const DARK_THEME_IDS = new Set(THEMES.filter((t) => t.mode === 'dark').map((t) => t.id));
export const VALID_LAYOUT_MODES = new Set(['editorial', 'classic']);

const ThemeContext = createContext();

const applyThemeToDom = (themeId) => {
  const safeId = VALID_THEME_IDS.has(themeId) ? themeId : 'editorial-forest';
  const isDark = DARK_THEME_IDS.has(safeId);
  const root = document.documentElement;
  root.setAttribute('data-theme', safeId);
  root.setAttribute('data-mode', isDark ? 'dark' : 'light');
  root.classList.toggle('dark', isDark);
};

const applyLayoutToDom = (layoutMode) => {
  const safeLayout = VALID_LAYOUT_MODES.has(layoutMode) ? layoutMode : 'editorial';
  document.documentElement.setAttribute('data-layout', safeLayout);
};

export const ThemeProvider = ({ children }) => {
  const [theme, setThemeState] = useState(() => {
    // One-time migration when upgrading to Editorial Minimalist Split-View so users
    // immediately experience the signature Warm Stone + Editorial Forest palette
    // (they remain free to switch back to any of the 12 themes anytime).
    const migrated = localStorage.getItem('hris_editorial_v1');
    if (!migrated) {
      localStorage.setItem('hris_editorial_v1', '1');
      localStorage.setItem('hris_theme', 'editorial-forest');
      localStorage.setItem('hris_layout', 'editorial');
      return 'editorial-forest';
    }
    const saved = localStorage.getItem('hris_theme') || 'editorial-forest';
    return VALID_THEME_IDS.has(saved) ? saved : 'editorial-forest';
  });

  const [layoutMode, setLayoutModeState] = useState(() => {
    const saved = localStorage.getItem('hris_layout') || 'editorial';
    return VALID_LAYOUT_MODES.has(saved) ? saved : 'editorial';
  });

  const setTheme = (newTheme) => {
    const safeTheme = VALID_THEME_IDS.has(newTheme) ? newTheme : 'editorial-forest';
    setThemeState(safeTheme);
    localStorage.setItem('hris_theme', safeTheme);
    if (DARK_THEME_IDS.has(safeTheme)) {
      localStorage.setItem('hris_last_dark_theme', safeTheme);
    } else {
      localStorage.setItem('hris_last_light_theme', safeTheme);
    }
    applyThemeToDom(safeTheme);
  };

  const setLayoutMode = (newLayout) => {
    const safeLayout = VALID_LAYOUT_MODES.has(newLayout) ? newLayout : 'editorial';
    setLayoutModeState(safeLayout);
    localStorage.setItem('hris_layout', safeLayout);
    applyLayoutToDom(safeLayout);
  };

  const toggleLayoutMode = () => {
    setLayoutMode(layoutMode === 'editorial' ? 'classic' : 'editorial');
  };

  const isDark = DARK_THEME_IDS.has(theme);
  const isEditorial = layoutMode === 'editorial';

  const toggleDarkMode = () => {
    if (isDark) {
      const lastLight = localStorage.getItem('hris_last_light_theme') || 'editorial-forest';
      setTheme(VALID_THEME_IDS.has(lastLight) && !DARK_THEME_IDS.has(lastLight) ? lastLight : 'editorial-forest');
    } else {
      const lastDark = localStorage.getItem('hris_last_dark_theme') || (theme === 'editorial-forest' ? 'forest-canopy' : (theme === 'royal-gold' ? 'gold-dark' : 'ember-dark'));
      setTheme(VALID_THEME_IDS.has(lastDark) && DARK_THEME_IDS.has(lastDark) ? lastDark : 'forest-canopy');
    }
  };

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    applyLayoutToDom(layoutMode);
  }, [layoutMode]);

  const currentTheme = useMemo(
    () => THEMES.find((t) => t.id === theme) || THEMES[0],
    [theme]
  );

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        isDark,
        toggleDarkMode,
        themes: THEMES,
        currentTheme,
        layoutMode,
        setLayoutMode,
        toggleLayoutMode,
        isEditorial,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
