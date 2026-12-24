import React, { useState, useEffect } from 'react';
import { FileText, Save, Layout, Palette, CheckCircle2, Sliders, Type, Hash } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const AttendanceTemplateBuilder = ({ formData, handleInputChange, permissions = { canUpdate: true } }) => {
  const { t } = useTranslation();
  const canUpdate = permissions?.canUpdate !== false;
  const [showFullPreview, setShowFullPreview] = useState(false);
  const [config, setConfig] = useState({
    themeStyle: 'modern',
    showCompanyLogo: true,
    showLatePenalty: true,
    showDailyLogs: true,
    watermarkText: 'CONFIDENTIAL',
    footerNote: 'Dokumen ini otomatis di-generate oleh sistem.',
  });

  useEffect(() => {
    if (formData.attendanceReportConfig) {
      try {
        setConfig(JSON.parse(formData.attendanceReportConfig));
      } catch (err) {
        console.error('Failed to parse attendanceReportConfig', err);
      }
    }
  }, [formData.attendanceReportConfig]);

  const updateConfig = (key, value) => {
    if (!canUpdate) return;
    const newConfig = { ...config, [key]: value };
    setConfig(newConfig);
    handleInputChange('attendanceReportConfig', JSON.stringify(newConfig));
  };

  const getThemeColors = () => {
    switch (config.themeStyle) {
      case 'classic': return 'border-slate-800 text-foreground';
      case 'thermal': return 'border-slate-400 font-mono text-foreground bg-yellow-50/30';
      default: return 'border-emerald-600 text-foreground';
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-col 2xl:flex-row gap-5">
        
        {/* LEFT PANEL: CONTROLS */}
        <div className="w-full 2xl:w-[40%] space-y-5">
          <div className="bg-card p-5 md:p-6 border border-border shadow-2xs rounded-2xl">
            <div className="flex items-center gap-3.5 mb-5 border-b border-border/70 pb-4">
              <div className="w-10 h-10 bg-primary-soft border border-primary-soft-border text-primary rounded-xl flex items-center justify-center shrink-0">
                <Sliders className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">{t('settingsPage.attendanceBuilder.title')}</h3>
                <p className="text-[11px] text-foreground/65 font-medium mt-0.5">{t('settingsPage.attendanceBuilder.subtitle')}</p>
              </div>
            </div>

            <div className="space-y-5">
              {/* Theme Dropdown */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-0.5 flex items-center gap-2">
                  <Palette className="w-3 h-3" /> {t('settingsPage.slipBuilder.layoutTheme')}
                </label>
                <select
                  disabled={!canUpdate}
                  value={config.themeStyle}
                  onChange={(e) => updateConfig('themeStyle', e.target.value)}
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-60"
                >
                  <option value="modern">{t('settingsPage.slipBuilder.themeModern')}</option>
                  <option value="classic">{t('settingsPage.slipBuilder.themeClassic')}</option>
                  <option value="thermal">{t('settingsPage.slipBuilder.themeThermal')}</option>
                </select>
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[
                  { key: 'showCompanyLogo', label: t('settingsPage.slipBuilder.toggleCompanyLogo'), desc: t('settingsPage.slipBuilder.descCompanyLogo') },
                  { key: 'showLatePenalty', label: t('settingsPage.attendanceBuilder.toggleLatePenalty'), desc: t('settingsPage.attendanceBuilder.descLatePenalty') },
                  { key: 'showDailyLogs', label: t('settingsPage.attendanceBuilder.toggleDailyLogs'), desc: t('settingsPage.attendanceBuilder.descDailyLogs') },
                ].map(toggle => (
                  <label key={toggle.key} className={`flex items-start gap-3 p-3.5 border border-border rounded-xl transition-colors ${canUpdate ? 'cursor-pointer hover:bg-secondary' : 'opacity-60'}`}>
                    <div className="mt-0.5">
                      <input 
                        type="checkbox" 
                        disabled={!canUpdate}
                        checked={config[toggle.key]} 
                        onChange={(e) => updateConfig(toggle.key, e.target.checked)}
                        className="w-4 h-4 text-primary rounded border-border focus:ring-primary"
                      />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-foreground">{toggle.label}</div>
                      <div className="text-[10px] text-foreground/65">{toggle.desc}</div>
                    </div>
                  </label>
                ))}
              </div>

              {/* Texts */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-0.5 flex items-center gap-2">
                  <Type className="w-3 h-3" /> {t('settingsPage.slipBuilder.watermarkLabel')}
                </label>
                <input 
                  type="text" 
                  disabled={!canUpdate}
                  value={config.watermarkText} 
                  onChange={(e) => updateConfig('watermarkText', e.target.value)}
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-60"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-0.5 flex items-center gap-2">
                  <Hash className="w-3 h-3" /> {t('settingsPage.slipBuilder.footerLabel')}
                </label>
                <textarea 
                  disabled={!canUpdate}
                  value={config.footerNote} 
                  onChange={(e) => updateConfig('footerNote', e.target.value)}
                  rows="3"
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-sm font-medium text-foreground disabled:opacity-60"
                />
              </div>

            </div>
          </div>
        </div>

        {/* RIGHT PANEL: LIVE PREVIEW */}
        <div className="w-full 2xl:w-[60%]">
          <div className="sticky top-4 space-y-3">
            <div className="flex justify-between items-center px-1">
              <h3 className="text-xs font-bold text-foreground/70 uppercase tracking-widest flex items-center gap-2">
                <Layout className="w-4 h-4" /> {t('settingsPage.slipBuilder.livePreview')}
              </h3>
              <div className="flex items-center gap-2.5">
                <button 
                  type="button"
                  onClick={() => setShowFullPreview(true)}
                  className="text-[10px] font-bold text-primary bg-primary-soft hover:bg-primary hover:text-primary-foreground px-3 py-1.5 rounded-lg border border-primary-soft-border flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <FileText className="w-3 h-3" /> {t('settingsPage.slipBuilder.btnFullSize')}
                </button>
                <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> {t('settingsPage.slipBuilder.autoSync')}
                </div>
              </div>
            </div>

            {/* Dummy Paper Preview - Scrollable without left-edge clipping */}
            <div className="w-full overflow-x-auto pb-4 rounded-xl custom-scrollbar">
              <div className={`mx-auto w-full max-w-[650px] min-w-[500px] h-fit bg-card shadow-lg rounded-xl overflow-hidden border border-border min-h-[480px] relative p-7 ${getThemeColors()}`}>
              
              {/* Watermark */}
              {config.watermarkText && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.03] overflow-hidden">
                  <span className="text-6xl font-black transform -rotate-45 text-foreground select-none text-center leading-tight whitespace-pre-wrap px-6">
                    {config.watermarkText}
                  </span>
                </div>
              )}

              {/* Header */}
              <div className={`flex items-center ${config.themeStyle === 'modern' ? 'justify-between' : 'justify-center flex-col text-center'} border-b-2 pb-6 ${config.themeStyle === 'modern' ? 'border-emerald-600' : 'border-border'}`}>
                {config.showCompanyLogo && (
                  <div className="flex items-center gap-3 mb-2 md:mb-0">
                    {formData.appLogo ? (
                      <img src={formData.appLogo} alt="Logo" className="w-12 h-12 object-contain" />
                    ) : (
                      <div className="w-12 h-12 bg-slate-200 rounded-lg flex items-center justify-center text-slate-400 font-bold text-xs">{t('settingsPage.idCardBuilder.logoLabel')}</div>
                    )}
                    {config.themeStyle === 'modern' && (
                      <div>
                        <h1 className="font-bold text-lg leading-tight">{formData.companyName || t('settingsPage.general.companyName')}</h1>
                        <p className="text-xs text-foreground/70">{formData.companyAddress || t('settingsPage.general.companyAddress')}</p>
                      </div>
                    )}
                  </div>
                )}
                <div className={config.themeStyle !== 'modern' ? 'mt-4' : 'text-right'}>
                  <h2 className={`font-black tracking-tight ${config.themeStyle === 'thermal' ? 'text-xl uppercase' : 'text-2xl text-emerald-800 dark:text-emerald-400'}`}>{t('settingsPage.attendanceBuilder.previewTitle')}</h2>
                  <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider">{t('settingsPage.attendanceBuilder.previewPeriod')}</p>
                </div>
              </div>

              {/* Employee Info */}
              <div className="mt-6 grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-foreground/70 text-xs">{t('settingsPage.attendanceBuilder.previewEmpName')}</p>
                  <p className="font-bold">Adam Z.</p>
                  <p className="text-xs text-foreground/70 mt-1">NIK: EMP-001</p>
                </div>
                <div>
                  <p className="text-foreground/70 text-xs">{t('settingsPage.attendanceBuilder.previewDeptPos')}</p>
                  <p className="font-bold">Engineering</p>
                  <p className="text-xs text-foreground/70 mt-1">{t('settingsPage.attendanceBuilder.previewStatus')}</p>
                </div>
              </div>

              {/* Summary Stats */}
              <div className="mt-6 border border-border rounded-lg p-4 grid grid-cols-4 md:grid-cols-5 gap-4 text-center text-xs">
                <div>
                  <p className="text-foreground/70 font-medium">{t('settingsPage.attendanceBuilder.previewWorkingDays')}</p>
                  <p className="font-bold text-foreground text-sm">22</p>
                </div>
                <div>
                  <p className="text-emerald-600 font-medium">{t('settingsPage.attendanceBuilder.previewPresent')}</p>
                  <p className="font-bold text-emerald-700 text-sm">20</p>
                </div>
                <div>
                  <p className="text-red-500 font-medium">{t('settingsPage.attendanceBuilder.previewAbsent')}</p>
                  <p className="font-bold text-red-600 text-sm">2</p>
                </div>
                <div>
                  <p className="text-amber-500 font-medium">{t('settingsPage.attendanceBuilder.previewLateCount')}</p>
                  <p className="font-bold text-amber-600 text-sm">1</p>
                </div>
                <div>
                  <p className="text-amber-600 font-medium">{t('settingsPage.attendanceBuilder.previewLateMins')}</p>
                  <p className="font-bold text-amber-700 text-sm">15 {t('settingsPage.penaltySettings.simResultUnit')}</p>
                </div>
              </div>

              {/* Penalty Calculation Box */}
              {config.showLatePenalty && (
                <div className="mt-4 bg-red-50 border border-red-100 rounded-lg p-4 flex justify-between items-center text-sm">
                  <div>
                    <span className="font-bold text-red-700 uppercase tracking-wider text-xs">{t('settingsPage.attendanceBuilder.previewPenaltyBoxTitle')}</span>
                    <p className="text-[10px] text-red-500 mt-0.5">{t('settingsPage.attendanceBuilder.previewPenaltyBoxDesc')}</p>
                  </div>
                  <div className="text-right">
                    <span className="text-xl font-black text-red-600">-Rp 50.000</span>
                  </div>
                </div>
              )}

              {/* Daily Logs Table */}
              {config.showDailyLogs && (
                <div className="mt-8">
                  <h4 className="font-bold text-xs uppercase tracking-wider border-b border-border pb-2 mb-4">{t('settingsPage.attendanceBuilder.previewDetailsTitle')}</h4>
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-secondary border-y border-border">
                        <th className="py-2 px-2">{t('settingsPage.attendanceBuilder.thDate')}</th>
                        <th className="py-2 px-2">{t('settingsPage.attendanceBuilder.thIn')}</th>
                        <th className="py-2 px-2">{t('settingsPage.attendanceBuilder.thOut')}</th>
                        <th className="py-2 px-2">{t('settingsPage.attendanceBuilder.thStatus')}</th>
                        <th className="py-2 px-2 text-right">{t('settingsPage.attendanceBuilder.thLate')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-b border-slate-100">
                        <td className="py-2 px-2">{t('settingsPage.attendanceBuilder.previewDateSen')}</td>
                        <td className="py-2 px-2">08:00</td>
                        <td className="py-2 px-2">17:00</td>
                        <td className="py-2 px-2 font-semibold text-emerald-600">{t('settingsPage.attendanceBuilder.previewStatusPresent')}</td>
                        <td className="py-2 px-2 text-right text-amber-600 font-bold">-</td>
                      </tr>
                      <tr className="border-b border-slate-100">
                        <td className="py-2 px-2">{t('settingsPage.attendanceBuilder.previewDateSel')}</td>
                        <td className="py-2 px-2">08:15</td>
                        <td className="py-2 px-2">17:00</td>
                        <td className="py-2 px-2 font-semibold text-amber-600">{t('settingsPage.attendanceBuilder.previewStatusLate')}</td>
                        <td className="py-2 px-2 text-right text-amber-600 font-bold">15</td>
                      </tr>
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
          </div>
        </div>
      </div>
    </div>
      
      {/* Full Preview Modal */}
      {showFullPreview && (
        <div className="fixed inset-0 z-[999] flex flex-col justify-end lg:justify-center lg:items-center bg-slate-900/40 backdrop-blur-sm p-4 animate-in fade-in duration-300">
          <div className="w-full max-w-3xl bg-card rounded-2xl shadow-2xl flex flex-col overflow-hidden max-h-[90vh] animate-in slide-in-from-bottom-10 lg:zoom-in-95 duration-300">
            <div className="px-6 py-4 border-b border-border flex justify-between items-center bg-secondary/50">
              <h3 className="font-bold text-foreground flex items-center gap-2">
                <Layout className="w-5 h-5 text-primary" /> {t('settingsPage.slipBuilder.btnFullSize')}
              </h3>
              <button 
                type="button"
                onClick={() => setShowFullPreview(false)}
                className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-border text-foreground/70 transition-colors cursor-pointer"
              >
                &times;
              </button>
            </div>
            <div className="flex-1 p-4 md:p-8 overflow-auto custom-scrollbar bg-secondary/50">
              <div className={`mx-auto w-[700px] h-fit bg-card shadow-sm rounded-lg overflow-hidden border border-border min-h-[600px] relative p-10 ${getThemeColors()}`}>
                
                {/* Watermark */}
                {config.watermarkText && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.03] overflow-hidden">
                    <span className="text-6xl md:text-8xl font-black transform -rotate-45 text-foreground select-none text-center leading-tight whitespace-pre-wrap px-10">
                      {config.watermarkText}
                    </span>
                  </div>
                )}

                {/* Header */}
                <div className={`flex items-center ${config.themeStyle === 'modern' ? 'justify-between' : 'justify-center flex-col text-center'} border-b-2 pb-6 ${config.themeStyle === 'modern' ? 'border-emerald-600' : 'border-border'}`}>
                  {config.showCompanyLogo && (
                    <div className="flex items-center gap-4 mb-2 md:mb-0">
                      {formData.appLogo ? (
                        <img src={formData.appLogo} alt="Logo" className="w-16 h-16 object-contain" />
                      ) : (
                        <div className="w-16 h-16 bg-slate-200 rounded-xl flex items-center justify-center text-slate-400 font-bold text-sm">{t('settingsPage.idCardBuilder.logoLabel')}</div>
                      )}
                      {config.themeStyle === 'modern' && (
                        <div>
                          <h1 className="font-black text-2xl leading-tight">{formData.companyName || t('settingsPage.general.companyName')}</h1>
                          <p className="text-sm text-foreground/70 font-medium">{formData.companyAddress || t('settingsPage.general.companyAddress')}</p>
                        </div>
                      )}
                    </div>
                  )}
                  <div className={config.themeStyle !== 'modern' ? 'mt-6' : 'text-right'}>
                    <h2 className={`font-black tracking-tight ${config.themeStyle === 'thermal' ? 'text-2xl uppercase' : 'text-3xl text-emerald-800'}`}>{t('settingsPage.attendanceBuilder.previewTitle')}</h2>
                    <p className="text-sm font-bold text-foreground/70 uppercase tracking-wider mt-1">{t('settingsPage.attendanceBuilder.previewPeriod')}</p>
                  </div>
                </div>

                {/* Employee Info */}
                <div className="mt-8 grid grid-cols-2 gap-6 text-base">
                  <div>
                    <p className="text-foreground/70 text-sm">{t('settingsPage.attendanceBuilder.previewEmpName')}</p>
                    <p className="font-bold text-lg">Adam Z.</p>
                    <p className="text-xs text-foreground/70 mt-1">NIK: EMP-001</p>
                  </div>
                  <div>
                    <p className="text-foreground/70 text-sm">{t('settingsPage.attendanceBuilder.previewDeptPos')}</p>
                    <p className="font-bold text-lg">Engineering</p>
                    <p className="text-xs text-foreground/70 mt-1">{t('settingsPage.attendanceBuilder.previewStatus')}</p>
                  </div>
                </div>

                {/* Summary Stats */}
                <div className="mt-8 border border-border rounded-xl p-5 grid grid-cols-4 md:grid-cols-5 gap-4 text-center text-sm">
                  <div>
                    <p className="text-foreground/70 font-medium mb-1">{t('settingsPage.attendanceBuilder.previewWorkingDays')}</p>
                    <p className="font-bold text-foreground text-lg">22</p>
                  </div>
                  <div>
                    <p className="text-emerald-600 font-medium mb-1">{t('settingsPage.attendanceBuilder.previewPresent')}</p>
                    <p className="font-bold text-emerald-700 text-lg">20</p>
                  </div>
                  <div>
                    <p className="text-red-500 font-medium mb-1">{t('settingsPage.attendanceBuilder.previewAbsent')}</p>
                    <p className="font-bold text-red-600 text-lg">2</p>
                  </div>
                  <div>
                    <p className="text-amber-500 font-medium mb-1">{t('settingsPage.attendanceBuilder.previewLateCount')}</p>
                    <p className="font-bold text-amber-600 text-lg">1</p>
                  </div>
                  <div>
                    <p className="text-amber-600 font-medium mb-1">{t('settingsPage.attendanceBuilder.previewLateMins')}</p>
                    <p className="font-bold text-amber-700 text-lg">15 {t('settingsPage.penaltySettings.simResultUnit')}</p>
                  </div>
                </div>

                {/* Penalty Calculation Box */}
                {config.showLatePenalty && (
                  <div className="mt-6 bg-red-50 border border-red-100 rounded-xl p-5 flex justify-between items-center">
                    <div>
                      <span className="font-bold text-red-700 uppercase tracking-wider text-sm">{t('settingsPage.attendanceBuilder.previewPenaltyBoxTitle')}</span>
                      <p className="text-xs text-red-500 mt-1">{t('settingsPage.attendanceBuilder.previewPenaltyBoxDesc')}</p>
                    </div>
                    <div className="text-right">
                      <span className="text-2xl font-black text-red-600">-Rp 50.000</span>
                    </div>
                  </div>
                )}

                {/* Daily Logs Table */}
                {config.showDailyLogs && (
                  <div className="mt-10">
                    <h4 className="font-bold text-sm uppercase tracking-wider border-b-2 border-border pb-3 mb-6">{t('settingsPage.attendanceBuilder.previewDetailsTitle')}</h4>
                    <table className="w-full text-sm text-left border-collapse">
                      <thead>
                        <tr className="bg-secondary border-y border-border">
                          <th className="py-3 px-4 font-semibold text-foreground/80">{t('settingsPage.attendanceBuilder.thDate')}</th>
                          <th className="py-3 px-4 font-semibold text-foreground/80">{t('settingsPage.attendanceBuilder.thIn')}</th>
                          <th className="py-3 px-4 font-semibold text-foreground/80">{t('settingsPage.attendanceBuilder.thOut')}</th>
                          <th className="py-3 px-4 font-semibold text-foreground/80">{t('settingsPage.attendanceBuilder.thStatus')}</th>
                          <th className="py-3 px-4 font-semibold text-foreground/80 text-right">{t('settingsPage.attendanceBuilder.thLate')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-b border-slate-100">
                          <td className="py-3 px-4">{t('settingsPage.attendanceBuilder.previewDateSen')}</td>
                          <td className="py-3 px-4">08:00</td>
                          <td className="py-3 px-4">17:00</td>
                          <td className="py-3 px-4 font-bold text-emerald-600">{t('settingsPage.attendanceBuilder.previewStatusPresent')}</td>
                          <td className="py-3 px-4 text-right text-amber-600 font-bold">-</td>
                        </tr>
                        <tr className="border-b border-slate-100 bg-amber-50/30">
                          <td className="py-3 px-4">{t('settingsPage.attendanceBuilder.previewDateSel')}</td>
                          <td className="py-3 px-4 text-amber-700">08:15</td>
                          <td className="py-3 px-4">17:00</td>
                          <td className="py-3 px-4 font-bold text-amber-600">{t('settingsPage.attendanceBuilder.previewStatusLate')}</td>
                          <td className="py-3 px-4 text-right text-amber-600 font-bold">15</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Footer Note */}
                {config.footerNote && (
                  <div className="mt-16 text-center text-xs text-foreground/70 font-medium border-t border-dashed border-border pt-6 px-10">
                    {config.footerNote}
                  </div>
                )}

              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default AttendanceTemplateBuilder;
