import React, { useState, useEffect } from 'react';
import { Settings2, Palette, Layout, QrCode, Image as ImageIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import PrintableIDCard from './PrintableIDCard';

const IDCardTemplateBuilder = ({ formData, handleInputChange, permissions = { canUpdate: true } }) => {
  const { t } = useTranslation();
  const canUpdate = permissions?.canUpdate !== false;
  const [config, setConfig] = useState({
    primaryColor: '#1e40af',
    orientation: 'vertical',
    backgroundStyle: 'gradient',
    designTemplate: 'classic',
    showQR: true,
    showLogo: true
  });

  // Load initial config from formData
  useEffect(() => {
    if (formData.idCardConfig) {
      try {
        setConfig(prev => ({ ...prev, ...JSON.parse(formData.idCardConfig) }));
      } catch (err) {
        console.error('Failed to parse idCardConfig', err);
      }
    }
  }, [formData.idCardConfig]);

  // Atomic patch updater so multi-field presets never lose earlier updates
  const updateConfigPatch = (patch) => {
    if (!canUpdate) return;
    setConfig(prev => {
      const next = { ...prev, ...patch };
      handleInputChange('idCardConfig', JSON.stringify(next));
      return next;
    });
  };

  const updateConfig = (key, value) => updateConfigPatch({ [key]: value });

  const demoEmployee = {
    employeeCode: 'EMP-001',
    id: 'EMP-001',
    name: 'JOHN DOE',
    position: 'SOFTWARE ENGINEER',
    dept: 'IT DEPARTMENT',
    facePhoto: ''
  };

  return (
    <div className="bg-card border border-border rounded-2xl p-5 md:p-6 shadow-2xs">
      <div className="flex items-center gap-3.5 mb-6 pb-4 border-b border-border/70">
        <div className="w-10 h-10 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center shrink-0">
          <Settings2 className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-foreground tracking-tight">{t('settingsPage.idCardBuilder.title')}</h2>
          <p className="text-xs text-foreground/65 font-medium">{t('settingsPage.idCardBuilder.subtitle')}</p>
        </div>
      </div>

      <div className="flex flex-col xl:flex-row gap-6">
        {/* Left: Configuration Panel */}
        <div className="w-full xl:w-1/2 space-y-5">
          <div className="bg-secondary p-4 md:p-5 rounded-2xl border border-border space-y-5">
            <h3 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
              <Palette className="w-4 h-4 text-primary" /> {t('settingsPage.idCardBuilder.presetsLabel')}
            </h3>
            
            <div className="space-y-5">
              {/* Quick Themes */}
              <div>
                <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider mb-2.5 block">{t('settingsPage.idCardBuilder.presetsLabel')}</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { name: 'Corporate', color: '#1e40af', style: 'gradient', bgClass: 'bg-blue-800' },
                    { name: 'Midnight', color: '#0f172a', style: 'solid', bgClass: 'bg-slate-900' },
                    { name: 'Ruby', color: '#9f1239', style: 'gradient', bgClass: 'bg-rose-800' },
                    { name: 'Emerald', color: '#065f46', style: 'gradient', bgClass: 'bg-emerald-800' }
                  ].map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      disabled={!canUpdate}
                      onClick={() => updateConfigPatch({ primaryColor: preset.color, backgroundStyle: preset.style })}
                      className={`flex flex-col items-center gap-1.5 p-2.5 rounded-xl border transition-all cursor-pointer disabled:opacity-60 ${
                        config.primaryColor === preset.color && config.backgroundStyle === preset.style
                          ? 'border-primary bg-primary-soft shadow-2xs' 
                          : 'border-border bg-card hover:border-primary/40'
                      }`}
                    >
                      <div className={`w-6 h-6 rounded-full ${preset.bgClass} shadow-inner`} />
                      <span className="text-[10px] font-bold text-foreground/80 uppercase">{preset.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="h-px w-full bg-border" />

              <div>
                <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider mb-2 block">{t('settingsPage.idCardBuilder.colorLabel')}</label>
                <div className="flex items-center gap-3">
                  <input 
                    type="color" 
                    disabled={!canUpdate}
                    value={config.primaryColor}
                    onChange={(e) => updateConfig('primaryColor', e.target.value)}
                    className="w-10 h-10 rounded-lg cursor-pointer border border-border p-0.5 bg-card disabled:opacity-60"
                  />
                  <input 
                    type="text" 
                    disabled={!canUpdate}
                    value={config.primaryColor}
                    onChange={(e) => updateConfig('primaryColor', e.target.value)}
                    className="flex-1 bg-card border border-border rounded-xl px-3.5 py-2 text-sm font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-60"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider mb-2 block">{t('settingsPage.idCardBuilder.orientationLabel')}</label>
                <div className="grid grid-cols-2 gap-2.5">
                  {['vertical', 'horizontal'].map((orient) => (
                    <button
                      key={orient}
                      type="button"
                      disabled={!canUpdate}
                      onClick={() => updateConfig('orientation', orient)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold tracking-wider uppercase border transition-all cursor-pointer disabled:opacity-60 ${
                        config.orientation === orient
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-card text-foreground/70 border-border hover:bg-secondary'
                      }`}
                    >
                      {orient === 'vertical'
                        ? t('settingsPage.idCardBuilder.orientationVertical')
                        : t('settingsPage.idCardBuilder.orientationHorizontal')}
                    </button>
                  ))}
                </div>
              </div>
              
              <div>
                <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider mb-2 block">{t('settingsPage.idCardBuilder.layoutDesignLabel')}</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'classic', label: t('settingsPage.idCardBuilder.layoutClassic') },
                    { id: 'modern', label: t('settingsPage.idCardBuilder.layoutModern') },
                    { id: 'minimalist', label: t('settingsPage.idCardBuilder.layoutMinimalist') },
                    { id: 'professional', label: t('settingsPage.idCardBuilder.layoutProfessional') },
                  ].map((item) => {
                    const active = (config.designTemplate || 'classic') === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={!canUpdate}
                        onClick={() => updateConfig('designTemplate', item.id)}
                        className={`py-2 px-2.5 rounded-xl text-[11px] font-bold tracking-wider uppercase border transition-all cursor-pointer disabled:opacity-60 ${
                          active
                            ? 'bg-primary text-primary-foreground border-primary shadow-2xs'
                            : 'bg-card text-foreground/70 border-border hover:bg-secondary'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                
                <div className="mt-2.5 p-3 bg-primary-soft/60 rounded-xl border border-primary-soft-border">
                  <p className="text-[11px] text-foreground/80 leading-relaxed font-medium">
                    {(!config.designTemplate || config.designTemplate === 'classic') && <><strong className="text-primary">{t('settingsPage.idCardBuilder.layoutClassic')}:</strong> {t('settingsPage.idCardBuilder.descClassic')}</>}
                    {config.designTemplate === 'modern' && <><strong className="text-primary">{t('settingsPage.idCardBuilder.layoutModern')}:</strong> {t('settingsPage.idCardBuilder.descModern')}</>}
                    {config.designTemplate === 'minimalist' && <><strong className="text-primary">{t('settingsPage.idCardBuilder.layoutMinimalist')}:</strong> {t('settingsPage.idCardBuilder.descMinimalist')}</>}
                    {config.designTemplate === 'professional' && <><strong className="text-primary">{t('settingsPage.idCardBuilder.layoutProfessional')}:</strong> {t('settingsPage.idCardBuilder.descProfessional')}</>}
                  </p>
                </div>
              </div>
              
              <div className="h-px w-full bg-border" />

              <div>
                <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider mb-2 block">{t('settingsPage.idCardBuilder.bgFillLabel')}</label>
                <div className="grid grid-cols-2 gap-2.5">
                  {['gradient', 'solid'].map((bgStyle) => (
                    <button
                      key={bgStyle}
                      type="button"
                      disabled={!canUpdate}
                      onClick={() => updateConfig('backgroundStyle', bgStyle)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold tracking-wider uppercase border transition-all cursor-pointer disabled:opacity-60 ${
                        config.backgroundStyle === bgStyle
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-card text-foreground/70 border-border hover:bg-secondary'
                      }`}
                    >
                      {bgStyle === 'gradient'
                        ? t('settingsPage.idCardBuilder.bgGradient')
                        : t('settingsPage.idCardBuilder.bgSolid')}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-secondary p-4 md:p-5 rounded-2xl border border-border space-y-4">
            <h3 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
              <Layout className="w-4 h-4 text-emerald-500" /> {t('settingsPage.idCardBuilder.elementsTitle')}
            </h3>
            
            <div className="space-y-3">
              {[
                { key: 'showQR', icon: QrCode, title: t('settingsPage.idCardBuilder.toggleQrCode'), desc: t('settingsPage.idCardBuilder.descQrCode') },
                { key: 'showLogo', icon: ImageIcon, title: t('settingsPage.idCardBuilder.toggleCompanyLogo'), desc: t('settingsPage.idCardBuilder.descCompanyLogo') },
              ].map((item) => {
                const Icon = item.icon;
                const enabled = Boolean(config[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={!canUpdate}
                    onClick={() => updateConfig(item.key, !enabled)}
                    className="w-full text-left flex items-center justify-between gap-3 p-3 bg-card border border-border rounded-xl cursor-pointer hover:border-primary/40 transition-colors disabled:opacity-60"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-foreground truncate">{item.title}</p>
                        <p className="text-[11px] text-foreground/65">{item.desc}</p>
                      </div>
                    </div>
                    <span
                      className={`relative inline-flex h-6 w-11 flex-shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ${
                        enabled ? 'bg-primary' : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-card shadow transition duration-200 ${
                          enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Live Preview */}
        <div className="w-full xl:w-1/2 bg-secondary/50 rounded-2xl p-6 flex flex-col items-center justify-center relative border-2 border-dashed border-border min-h-[440px] overflow-x-auto">
          <div className="absolute top-3.5 left-3.5 flex items-center gap-2 bg-card px-3 py-1 rounded-full shadow-2xs border border-border">
            <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-[10px] font-bold text-foreground/80 uppercase tracking-widest">{t('settingsPage.idCardBuilder.livePreview')}</span>
          </div>

          <div className="transform scale-[0.85] sm:scale-95 origin-center transition-all duration-300 drop-shadow-xl mt-6">
            <PrintableIDCard employee={demoEmployee} company={formData} config={config} isPreview={true} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default IDCardTemplateBuilder;
