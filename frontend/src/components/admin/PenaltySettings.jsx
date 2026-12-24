import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { 
  AlertCircle, 
  HelpCircle, 
  Calculator, 
  Clock, 
  Scale, 
  CheckCircle,
  ToggleLeft,
  ToggleRight
} from 'lucide-react';

const PenaltySettings = ({ formData, handleInputChange, permissions }) => {
  const { t } = useTranslation();
  const canUpdate = permissions?.canUpdate || false;

  // Local state for Simulator
  const [simIn, setSimIn] = useState('08:45');
  const [simOut, setSimOut] = useState('17:00');
  const [simShiftStart, setSimShiftStart] = useState('08:00');
  const [simShiftEnd, setSimShiftEnd] = useState('17:00');
  const [simGrace, setSimGrace] = useState(15);

  // Settings values with safe defaults
  const rule1Enabled = formData.penaltyRule1Enabled !== 'false';
  const rule1Status = formData.penaltyRule1Status || 'MANGKIR';
  const rule1MinutesRaw = formData.penaltyRule1Minutes ?? '30';
  const rule1Minutes = Math.max(0, parseInt(rule1MinutesRaw, 10) || 0);

  const rule2AddPenalty = formData.penaltyRule2AddPenalty === 'true';
  const rule2ExtraMinutesRaw = formData.penaltyRule2ExtraMinutes ?? '0';
  const rule2ExtraMinutes = Math.max(0, parseInt(rule2ExtraMinutesRaw, 10) || 0);

  const rule3Enabled = formData.penaltyRule3Enabled !== 'false';
  const rule3Status = formData.penaltyRule3Status || 'MANGKIR';
  const rule3MinutesRaw = formData.penaltyRule3Minutes ?? '30';
  const rule3Minutes = Math.max(0, parseInt(rule3MinutesRaw, 10) || 0);

  const lateRoundingEnabled = formData.lateRoundingEnabled !== 'false';
  const lateRoundingIntervalRaw = formData.lateRoundingInterval ?? '30';
  const lateRoundingInterval = Math.max(1, parseInt(lateRoundingIntervalRaw, 10) || 1);

  // Simulator logic aligned with backend/src/utils/lateCalculator.js (evaluateAttendance + resolveStatus)
  const runSimulation = () => {
    let lateMinutes = 0;
    let baseStatus = 'PRESENT';

    if (simIn && simShiftStart) {
      const [sh, sm] = simShiftStart.split(':').map(Number);
      const [ih, im] = simIn.split(':').map(Number);
      const shiftMins = sh * 60 + sm;
      const inMins = ih * 60 + im;
      const graceDeadline = shiftMins + (Number(simGrace) || 0);

      if (inMins > graceDeadline) {
        baseStatus = 'LATE';
        const rawDiff = inMins - shiftMins;
        if (lateRoundingEnabled) {
          lateMinutes = Math.ceil(rawDiff / lateRoundingInterval) * lateRoundingInterval;
        } else {
          lateMinutes = rawDiff;
        }
      }
    }

    let isEarly = false;
    if (simOut && simShiftEnd) {
      const [eh, em] = simShiftEnd.split(':').map(Number);
      const [oh, om] = simOut.split(':').map(Number);
      isEarly = (oh * 60 + om) < (eh * 60 + em);
    }

    let finalStatus = 'ABSENT';
    let penaltyMinutes = 0;
    let notes = '';

    if (!simIn && !simOut) {
      finalStatus = 'ABSENT';
      notes = t('settingsPage.penaltySettings.simNotesNoData');
    } else if (!simIn) {
      // Rule 1: Tidak ada finger masuk, ada finger pulang
      if (rule1Enabled) {
        finalStatus = rule1Status;
        penaltyMinutes = rule1Minutes;
        notes = t('settingsPage.penaltySettings.simNotesRule1Active', {
          status: rule1Status === 'MANGKIR' ? t('settingsPage.penaltySettings.rule1OptionMangkir') : t('settingsPage.penaltySettings.rule1OptionAbsent'),
          minutes: rule1Minutes
        });
      } else {
        finalStatus = 'PRESENT';
        notes = t('settingsPage.penaltySettings.simNotesRule1Inactive');
      }
    } else if (simIn && !simOut) {
      // Rule 3: Ada finger masuk (tepat waktu atau telat) tetapi tidak ada finger pulang (aligned with lateCalculator.js)
      const extra = baseStatus === 'LATE' && rule2AddPenalty ? rule2ExtraMinutes : 0;
      if (rule3Enabled) {
        finalStatus = rule3Status;
        penaltyMinutes = baseStatus === 'LATE' ? (lateMinutes + extra) : rule3Minutes;
        notes = t('settingsPage.penaltySettings.simNotesRule3Active', {
          status: rule3Status === 'MANGKIR' ? t('settingsPage.penaltySettings.rule1OptionMangkir') : t('settingsPage.penaltySettings.rule1OptionAbsent'),
          minutes: penaltyMinutes
        });
      } else {
        finalStatus = baseStatus;
        penaltyMinutes = lateMinutes + extra;
        notes = t('settingsPage.penaltySettings.simNotesRule3Inactive');
      }
    } else if (baseStatus === 'LATE') {
      // Rule 2: Masuk terlambat & ada check-out
      finalStatus = isEarly ? 'EARLY_DEPARTURE' : 'LATE';
      const extra = rule2AddPenalty ? rule2ExtraMinutes : 0;
      penaltyMinutes = lateMinutes + extra;
      const earlySuffix = isEarly ? t('settingsPage.penaltySettings.simNotesRule2EarlySuffix') : '';
      const extraPenalty = rule2AddPenalty 
        ? t('settingsPage.penaltySettings.simNotesRule2ExtraPenalty', { minutes: rule2ExtraMinutes }) 
        : t('settingsPage.penaltySettings.simNotesRule2NoExtraPenalty');

      notes = t('settingsPage.penaltySettings.simNotesRule2Active', {
        lateMinutes,
        earlySuffix,
        extraPenalty
      });
    } else {
      finalStatus = isEarly ? 'EARLY_DEPARTURE' : 'PRESENT';
      notes = isEarly 
        ? t('settingsPage.penaltySettings.simNotesEarlyDeparture') 
        : t('settingsPage.penaltySettings.simNotesNormal');
    }

    return { finalStatus, lateMinutes, penaltyMinutes, notes };
  };

  const simResult = runSimulation();
  const fieldCls = "w-full bg-card border border-border px-3.5 py-2.5 rounded-xl text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-60";

  return (
    <div className="space-y-6">
      {/* Tab Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border/70 pb-4 gap-3">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
            <Scale className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-foreground tracking-tight">{t('settingsPage.penaltySettings.title')}</h3>
            <p className="text-xs text-foreground/65 font-medium mt-0.5">{t('settingsPage.penaltySettings.subtitle')}</p>
          </div>
        </div>
      </div>

      {/* Grid Settings */}
      <div className="grid grid-cols-1 2xl:grid-cols-3 gap-6">
        <div className="2xl:col-span-2 space-y-4">
          
          {/* Lateness Rounding Card */}
          <div className="bg-secondary/60 p-4 md:p-5 rounded-2xl border border-border space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Clock className="w-5 h-5 text-primary shrink-0" />
                <div>
                  <h4 className="text-sm font-bold text-foreground">{t('settingsPage.penaltySettings.roundingTitle')}</h4>
                  <p className="text-[11px] text-foreground/65 mt-0.5">{t('settingsPage.penaltySettings.roundingDesc')}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={!canUpdate}
                onClick={() => handleInputChange('lateRoundingEnabled', String(!lateRoundingEnabled))}
                className="text-primary hover:opacity-80 transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                {lateRoundingEnabled ? (
                  <ToggleRight className="w-10 h-10" />
                ) : (
                  <ToggleLeft className="w-10 h-10 text-foreground/45" />
                )}
              </button>
            </div>

            {lateRoundingEnabled && (
              <div className="pt-1 grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-foreground/75 uppercase tracking-wider">{t('settingsPage.penaltySettings.roundingInterval')}</label>
                  <input
                    type="number"
                    min="1"
                    disabled={!canUpdate}
                    value={lateRoundingIntervalRaw}
                    onChange={(e) => {
                      const val = e.target.value;
                      handleInputChange('lateRoundingInterval', val === '' ? '' : String(Math.max(1, parseInt(val, 10) || 1)));
                    }}
                    className={fieldCls}
                    placeholder="30"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Rule 1 Card */}
          <div className="bg-secondary/60 p-4 md:p-5 rounded-2xl border border-border space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                <div>
                  <h4 className="text-sm font-bold text-foreground">{t('settingsPage.penaltySettings.rule1Title')}</h4>
                  <p className="text-[11px] text-foreground/65 mt-0.5">{t('settingsPage.penaltySettings.rule1Desc')}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={!canUpdate}
                onClick={() => handleInputChange('penaltyRule1Enabled', String(!rule1Enabled))}
                className="text-rose-600 dark:text-rose-400 hover:opacity-80 transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                {rule1Enabled ? (
                  <ToggleRight className="w-10 h-10" />
                ) : (
                  <ToggleLeft className="w-10 h-10 text-foreground/45" />
                )}
              </button>
            </div>

            {rule1Enabled && (
              <div className="pt-1 grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-foreground/75 uppercase tracking-wider">{t('settingsPage.penaltySettings.rule1Status')}</label>
                  <select
                    disabled={!canUpdate}
                    value={rule1Status}
                    onChange={(e) => handleInputChange('penaltyRule1Status', e.target.value)}
                    className={fieldCls}
                  >
                    <option value="MANGKIR">{t('settingsPage.penaltySettings.rule1OptionMangkir')}</option>
                    <option value="ABSENT">{t('settingsPage.penaltySettings.rule1OptionAbsent')}</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-foreground/75 uppercase tracking-wider">{t('settingsPage.penaltySettings.rule1Minutes')}</label>
                  <input
                    type="number"
                    min="0"
                    disabled={!canUpdate}
                    value={rule1MinutesRaw}
                    onChange={(e) => handleInputChange('penaltyRule1Minutes', e.target.value)}
                    className={fieldCls}
                    placeholder="30"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Rule 2 Card */}
          <div className="bg-secondary/60 p-4 md:p-5 rounded-2xl border border-border space-y-3.5">
            <div className="flex items-center gap-3">
              <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div>
                <h4 className="text-sm font-bold text-foreground">{t('settingsPage.penaltySettings.rule2Title')}</h4>
                <p className="text-[11px] text-foreground/65 mt-0.5">{t('settingsPage.penaltySettings.rule2Desc')}</p>
              </div>
            </div>
            
            <div className="flex items-start gap-2.5 p-3 bg-primary-soft border border-primary-soft-border rounded-xl">
              <HelpCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
              <p className="text-[11px] text-primary-soft-text leading-relaxed font-medium">
                {t('settingsPage.penaltySettings.rule2Info')}
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="space-y-0.5">
                <label className="text-xs font-bold text-foreground">{t('settingsPage.penaltySettings.rule2AddPenalty')}</label>
                <p className="text-[11px] text-foreground/65 font-medium">{t('settingsPage.penaltySettings.rule2AddPenaltyDesc')}</p>
              </div>
              <button
                type="button"
                disabled={!canUpdate}
                onClick={() => handleInputChange('penaltyRule2AddPenalty', String(!rule2AddPenalty))}
                className="text-primary hover:opacity-80 transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                {rule2AddPenalty ? (
                  <ToggleRight className="w-10 h-10" />
                ) : (
                  <ToggleLeft className="w-10 h-10 text-foreground/45" />
                )}
              </button>
            </div>

            {rule2AddPenalty && (
              <div className="pt-1 grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-foreground/75 uppercase tracking-wider">{t('settingsPage.penaltySettings.rule2ExtraMinutes')}</label>
                  <input
                    type="number"
                    min="0"
                    disabled={!canUpdate}
                    value={rule2ExtraMinutesRaw}
                    onChange={(e) => handleInputChange('penaltyRule2ExtraMinutes', e.target.value)}
                    className={fieldCls}
                    placeholder="0"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Rule 3 Card */}
          <div className="bg-secondary/60 p-4 md:p-5 rounded-2xl border border-border space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-orange-600 dark:text-orange-400 shrink-0" />
                <div>
                  <h4 className="text-sm font-bold text-foreground">{t('settingsPage.penaltySettings.rule3Title')}</h4>
                  <p className="text-[11px] text-foreground/65 mt-0.5">{t('settingsPage.penaltySettings.rule3Desc')}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={!canUpdate}
                onClick={() => handleInputChange('penaltyRule3Enabled', String(!rule3Enabled))}
                className="text-orange-600 dark:text-orange-400 hover:opacity-80 transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                {rule3Enabled ? (
                  <ToggleRight className="w-10 h-10" />
                ) : (
                  <ToggleLeft className="w-10 h-10 text-foreground/45" />
                )}
              </button>
            </div>

            {rule3Enabled && (
              <div className="pt-1 grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-foreground/75 uppercase tracking-wider">{t('settingsPage.penaltySettings.rule1Status')}</label>
                  <select
                    disabled={!canUpdate}
                    value={rule3Status}
                    onChange={(e) => handleInputChange('penaltyRule3Status', e.target.value)}
                    className={fieldCls}
                  >
                    <option value="MANGKIR">{t('settingsPage.penaltySettings.rule1OptionMangkir')}</option>
                    <option value="ABSENT">{t('settingsPage.penaltySettings.rule1OptionAbsent')}</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-foreground/75 uppercase tracking-wider">{t('settingsPage.penaltySettings.rule1Minutes')}</label>
                  <input
                    type="number"
                    min="0"
                    disabled={!canUpdate}
                    value={rule3MinutesRaw}
                    onChange={(e) => handleInputChange('penaltyRule3Minutes', e.target.value)}
                    className={fieldCls}
                    placeholder="30"
                  />
                </div>
              </div>
            )}
          </div>

        </div>

        {/* Simulator Column */}
        <div>
          <div className="bg-secondary/70 text-foreground p-5 rounded-2xl border border-primary-soft-border shadow-2xs space-y-5 sticky top-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-primary-soft border border-primary-soft-border flex items-center justify-center text-primary shrink-0">
                <Calculator className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold tracking-tight text-foreground">{t('settingsPage.penaltySettings.simTitle')}</h4>
                <p className="text-[10px] text-primary font-bold uppercase tracking-wider">{t('settingsPage.penaltySettings.simSub')}</p>
              </div>
            </div>

            <div className="space-y-3.5 pt-3 border-t border-border">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('settingsPage.penaltySettings.simShiftStart')}</label>
                  <input
                    type="time"
                    value={simShiftStart}
                    onChange={(e) => setSimShiftStart(e.target.value)}
                    className={fieldCls}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('settingsPage.penaltySettings.simShiftEnd')}</label>
                  <input
                    type="time"
                    value={simShiftEnd}
                    onChange={(e) => setSimShiftEnd(e.target.value)}
                    className={fieldCls}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('settingsPage.penaltySettings.simGrace')}</label>
                <input
                  type="number"
                  min="0"
                  value={simGrace}
                  onChange={(e) => setSimGrace(e.target.value)}
                  className={fieldCls}
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('settingsPage.penaltySettings.simIn')}</label>
                  <input
                    type="time"
                    value={simIn}
                    onChange={(e) => setSimIn(e.target.value)}
                    className={fieldCls}
                  />
                  {simIn && (
                    <button type="button" onClick={() => setSimIn('')} className="text-[10px] text-rose-500 font-bold hover:underline block mt-0.5 cursor-pointer">{t('settingsPage.penaltySettings.simClear')}</button>
                  )}
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">{t('settingsPage.penaltySettings.simOut')}</label>
                  <input
                    type="time"
                    value={simOut}
                    onChange={(e) => setSimOut(e.target.value)}
                    className={fieldCls}
                  />
                  {simOut && (
                    <button type="button" onClick={() => setSimOut('')} className="text-[10px] text-rose-500 font-bold hover:underline block mt-0.5 cursor-pointer">{t('settingsPage.penaltySettings.simClear')}</button>
                  )}
                </div>
              </div>
            </div>

            {/* Results Block */}
            <div className="bg-card border border-border p-4 rounded-xl space-y-3.5">
              <div className="flex justify-between items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-foreground/65">{t('settingsPage.penaltySettings.simResultStatus')}</span>
                <span className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase tracking-wider ${
                  simResult.finalStatus === 'PRESENT' ? 'bg-emerald-500 text-white' :
                  simResult.finalStatus === 'LATE' ? 'bg-amber-500 text-white' :
                  simResult.finalStatus === 'EARLY_DEPARTURE' ? 'bg-primary text-primary-foreground' :
                  'bg-rose-500 text-white'
                }`}>
                  {simResult.finalStatus === 'PRESENT' ? t('attendancePage.kpiPresent') :
                   simResult.finalStatus === 'LATE' ? t('attendancePage.kpiLate') :
                   simResult.finalStatus === 'EARLY_DEPARTURE' ? t('attendancePage.kpiEarlyDeparture') :
                   simResult.finalStatus === 'MANGKIR' ? t('attendancePage.kpiMangkir') : t('attendancePage.kpiAbsent')}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-border pt-3">
                <div>
                  <p className="text-[9.5px] font-bold text-foreground/65 uppercase tracking-wider">{t('settingsPage.penaltySettings.simResultLate')}</p>
                  <p className="text-lg font-black text-foreground mt-0.5">{simResult.lateMinutes} <span className="text-xs font-bold text-foreground/50">{t('settingsPage.penaltySettings.simResultUnit')}</span></p>
                </div>
                <div>
                  <p className="text-[9.5px] font-bold text-foreground/65 uppercase tracking-wider">{t('settingsPage.penaltySettings.simResultPenalty')}</p>
                  <p className="text-lg font-black text-rose-500 mt-0.5">{simResult.penaltyMinutes} <span className="text-xs font-bold text-foreground/50">{t('settingsPage.penaltySettings.simResultUnit')}</span></p>
                </div>
              </div>

              <div className="border-t border-border pt-3 text-[11px] text-foreground/75 leading-relaxed font-medium">
                {simResult.notes}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PenaltySettings;
