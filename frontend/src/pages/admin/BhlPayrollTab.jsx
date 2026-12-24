import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { bhlPayrollAPI } from '../../services/api';
import { getJakartaTodayString } from '../../utils/dateUtils';
import { Loader2, Lock, Trash2, Eye, Printer, RefreshCw, ArrowLeft, X } from 'lucide-react';
import ActionDropdown from '../../components/common/ActionDropdown';

const rp = (n) => 'Rp ' + (Math.round(n || 0)).toLocaleString('id-ID');

const BhlPayrollTab = () => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [month, setMonth] = useState(getJakartaTodayString().slice(0, 7));
  const [openId, setOpenId] = useState(null);
  const [slip, setSlip] = useState(null);

  const { data: listData, isLoading } = useQuery({ queryKey: ['bhl-payroll-list'], queryFn: () => bhlPayrollAPI.list() });
  const list = listData?.data || [];

  const { data: detailData, isLoading: detLoading } = useQuery({ queryKey: ['bhl-payroll', openId], queryFn: () => bhlPayrollAPI.getById(openId), enabled: !!openId });
  const detail = detailData?.data;

  const genM = useMutation({ mutationFn: () => bhlPayrollAPI.generate({ month }), onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['bhl-payroll-list'] }); alert(r.message); }, onError: (e) => alert(e.message) });
  const finM = useMutation({ mutationFn: (id) => bhlPayrollAPI.finalize(id), onSuccess: () => { qc.invalidateQueries({ queryKey: ['bhl-payroll-list'] }); qc.invalidateQueries({ queryKey: ['bhl-payroll', openId] }); }, onError: (e) => alert(e.message) });
  const delM = useMutation({ mutationFn: (id) => bhlPayrollAPI.remove(id), onSuccess: () => { qc.invalidateQueries({ queryKey: ['bhl-payroll-list'] }); setOpenId(null); }, onError: (e) => alert(e.message) });

  const showSlip = async (empId) => {
    try { const res = await bhlPayrollAPI.getSlip(detail.id, empId); if (res.success) setSlip(res.data); }
    catch (e) { alert(e.message); }
  };

  // ── Detail view ──
  if (openId) {
    const isFinal = detail?.status === 'FINALIZED';
    return (
      <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
        <div className="flex items-center justify-between mb-5">
          <button onClick={() => setOpenId(null)} className="flex items-center gap-2 text-sm font-semibold text-foreground/70 hover:text-foreground">
            <ArrowLeft className="w-4 h-4" /> {t('bhlPayroll.back')}
          </button>
          <div className="flex items-center gap-2">
            {detail && !isFinal && (
              <>
                <button
                  type="button"
                  onClick={() => { if (window.confirm(t('bhlPayroll.confirmFinalize'))) finM.mutate(detail.id); }}
                  className="bg-primary hover:bg-primary-dark text-primary-foreground px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 shadow-2xs cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" /> {t('bhlPayroll.lockBtn')}
                </button>
                <ActionDropdown
                  variant="icon"
                  title={t('common.actions', 'Aksi')}
                  items={[
                    {
                      key: 'delete',
                      label: t('bhlPayroll.deleteBtn'),
                      icon: Trash2,
                      danger: true,
                      onClick: () => { if (window.confirm(t('bhlPayroll.confirmDelete'))) delM.mutate(detail.id); },
                    },
                  ]}
                />
              </>
            )}
          </div>
        </div>

        {detLoading || !detail ? (
          <div className="flex justify-center py-12"><Loader2 className="w-7 h-7 animate-spin text-blue-600" /></div>
        ) : (
          <>
            <div className="flex items-center gap-3 mb-4">
              <h3 className="text-lg font-bold text-foreground">{t('bhlPayroll.detailTitle', { period: detail.periodName })}</h3>
              <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${isFinal ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                {isFinal ? t('bhlPayroll.statusFinalLocked') : t('bhlPayroll.statusDraft')}
              </span>
            </div>
            <div className="text-xs text-foreground/70 mb-4">
              {t('bhlPayroll.summary', { count: detail.totalEmployees, wage: rp(detail.totalWage) })}
              {isFinal && detail.finalizedBy && <> · {t('bhlPayroll.lockedBy', { name: detail.finalizedBy })}</>}
            </div>
            <div className="overflow-x-auto border border-border rounded-xl">
              <table className="w-full text-sm">
                <thead className="bg-secondary text-[10px] font-bold text-foreground/70 uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3 text-left">{t('bhlPayroll.detailColWorker')}</th>
                    <th className="px-4 py-3 text-center">{t('bhlPayroll.colScheme', 'Skema')}</th>
                    <th className="px-4 py-3 text-center">{t('bhlPayroll.colDaysOutput', 'Hari / Output')}</th>
                    <th className="px-4 py-3 text-right">{t('bhlPayroll.colRate', 'Tarif')}</th>
                    <th className="px-4 py-3 text-right">{t('bhlPayroll.detailColTotal')}</th>
                    <th className="px-4 py-3 text-center">{t('bhlPayroll.detailColSlip')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {detail.details.map(d => {
                    const isTarget = d.bhlType === 'TARGET';
                    return (
                      <tr key={d.id} className="hover:bg-secondary/50">
                        <td className="px-4 py-2.5">
                          <div className="font-bold text-foreground text-xs">{d.employeeName}</div>
                          <div className="text-[10px] text-foreground/50">{d.employeeCode} · {d.department}</div>
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {isTarget ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                              🎯 Target ({d.jobName || 'Borongan'})
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              ⏱️ Flat
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {isTarget ? (
                            <div>
                              <div className="font-bold text-xs text-foreground">{(d.totalActualUnits || 0).toLocaleString('id-ID')} Pcs</div>
                              <div className="text-[9px] text-foreground/50">
                                Saldo: {d.accumulatedUnitsBalance > 0 ? `+${d.accumulatedUnitsBalance}` : d.accumulatedUnitsBalance || 0} Pcs
                              </div>
                            </div>
                          ) : (
                            <div>
                              <div className="font-semibold text-xs text-foreground">{d.effectiveDays} {t('common.days', 'Hari')} ({d.totalHoursWorked || 0} {t('common.hours', 'Jam')})</div>
                              <div className="text-[9px] text-foreground/50">
                                Lembur: {d.overtimeHours || 0} Jam {d.overtimeWage > 0 ? `(+${rp(d.overtimeWage)})` : ''}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-xs">
                          {isTarget ? `Rp ${(d.ratePerUnit ?? 0).toLocaleString('id-ID')}/pcs` : rp(d.dailyRate)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold text-blue-700">{rp(d.totalWage)}</td>
                        <td className="px-4 py-2.5 text-center">
                          <button onClick={() => showSlip(d.employeeId)} className="p-1.5 rounded-lg text-foreground/50 hover:bg-blue-50 hover:text-blue-600" title={t('bhlPayroll.viewSlipTitle')}>
                            <Printer className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {slip && <SlipModal slip={slip} onClose={() => setSlip(null)} t={t} />}
      </div>
    );
  }

  // ── List view ──
  return (
    <div className="space-y-6">
      <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
        <h3 className="text-base font-bold text-foreground mb-1">{t('bhlPayroll.generatePanelTitle')}</h3>
        <p className="text-xs text-foreground/70 mb-4">{t('bhlPayroll.generatePanelDesc')}</p>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-foreground/70 mb-1">{t('bhlPayroll.monthLabel')}</label>
            <input type="month" value={month} onChange={e => setMonth(e.target.value)} className="border border-border rounded-xl px-4 py-2.5 text-sm" />
          </div>
          <button onClick={() => genM.mutate()} disabled={genM.isPending} className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-2 disabled:opacity-50">
            {genM.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} {t('bhlPayroll.generateBtn')}
          </button>
        </div>
      </div>

      <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
        <h3 className="text-base font-bold text-foreground mb-4">{t('bhlPayroll.historyTitle')}</h3>
        {isLoading ? (
          <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 animate-spin text-blue-600" /></div>
        ) : list.length === 0 ? (
          <p className="text-sm text-foreground/50 text-center py-8">{t('bhlPayroll.empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-secondary text-[10px] font-bold text-foreground/70 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 text-left">{t('bhlPayroll.colPeriod')}</th>
                  <th className="px-4 py-3 text-center">{t('bhlPayroll.colStatus')}</th>
                  <th className="px-4 py-3 text-center">{t('bhlPayroll.colWorkers')}</th>
                  <th className="px-4 py-3 text-right">{t('bhlPayroll.colTotalWage')}</th>
                  <th className="px-4 py-3 text-center">{t('bhlPayroll.colAction')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {list.map(p => (
                  <tr key={p.id} className="hover:bg-secondary/50">
                    <td className="px-4 py-3 font-bold text-foreground">{p.periodName}</td>
                    <td className="px-4 py-3 text-center">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${p.status === 'FINALIZED' ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                        {p.status === 'FINALIZED' ? t('bhlPayroll.statusFinal') : t('bhlPayroll.statusDraft')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">{p.totalEmployees}</td>
                    <td className="px-4 py-3 text-right font-bold text-blue-700">{rp(p.totalWage)}</td>
                    <td className="px-4 py-3 text-center">
                      <button onClick={() => setOpenId(p.id)} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-bold">
                        <Eye className="w-3.5 h-3.5" /> {t('bhlPayroll.viewBtn')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

const SlipModal = ({ slip, onClose, t }) => {
  const isTarget = slip.bhlType === 'TARGET';
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm print:hidden" onClick={onClose} />
      <div className="bg-card rounded-2xl w-full max-w-md relative z-10 shadow-2xl">
        <div className="flex items-center justify-between p-4 border-b border-border print:hidden">
          <h3 className="text-sm font-bold text-foreground">{t('bhlPayroll.slipTitle')}</h3>
          <div className="flex gap-2">
            <button onClick={() => window.print()} className="p-2 rounded-lg text-foreground/70 hover:bg-secondary"><Printer className="w-4 h-4" /></button>
            <button onClick={onClose} className="p-2 rounded-lg text-foreground/50 hover:bg-secondary"><X className="w-4 h-4" /></button>
          </div>
        </div>
        <div id="bhl-slip" className="p-6 text-sm">
          <div className="text-center mb-4">
            <p className="font-bold text-foreground">{t('bhlPayroll.slipHeader')}</p>
            <p className="text-xs text-foreground/70">{t('bhlPayroll.slipPeriod', { period: slip.bhlPayroll?.periodName })}</p>
          </div>
          <table className="w-full text-xs">
            <tbody>
              <tr><td className="py-1 text-foreground/70">{t('bhlPayroll.slipName')}</td><td className="py-1 text-right font-bold">{slip.employeeName}</td></tr>
              <tr><td className="py-1 text-foreground/70">{t('bhlPayroll.slipNikDept')}</td><td className="py-1 text-right">{slip.employeeCode} · {slip.department}</td></tr>
              <tr>
                <td className="py-1 text-foreground/70">{t('bhlPayroll.slipCategory', 'Kategori BHL')}</td>
                <td className="py-1 text-right font-bold">
                  {isTarget ? `Target (${slip.jobName || 'Buang Benang'})` : 'Harian Flat (Maintenance/WWTP)'}
                </td>
              </tr>
              {isTarget ? (
                <>
                  <tr><td className="py-1 text-foreground/70">{t('bhlPayroll.slipStdQuota', 'Target Standar Kuota')}</td><td className="py-1 text-right font-semibold">{(slip.totalTargetUnits || 0).toLocaleString('id-ID')} Pcs</td></tr>
                  <tr><td className="py-1 text-foreground/70">{t('bhlPayroll.slipActualDone', 'Realisasi Selesai')}</td><td className="py-1 text-right font-bold text-emerald-700">{(slip.totalActualUnits || 0).toLocaleString('id-ID')} Pcs</td></tr>
                  <tr>
                    <td className="py-1 text-foreground/70">Saldo Akumulasi (+/-)</td>
                    <td className={`py-1 text-right font-bold ${slip.accumulatedUnitsBalance >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {slip.accumulatedUnitsBalance > 0 ? `+${slip.accumulatedUnitsBalance}` : slip.accumulatedUnitsBalance || 0} Pcs
                    </td>
                  </tr>
                  <tr><td className="py-1 text-foreground/70">{t('bhlPayroll.slipUnitRate', 'Tarif Satuan')}</td><td className="py-1 text-right">Rp {(slip.ratePerUnit ?? 0).toLocaleString('id-ID')} / Pcs</td></tr>
                </>
              ) : (
                <>
                  <tr><td className="py-1 text-foreground/70">{t('bhlPayroll.slipPresent')}</td><td className="py-1 text-right">{slip.workingDays} Hari ({slip.totalHoursWorked || 0} Jam)</td></tr>
                  <tr><td className="py-1 text-foreground/70">{t('bhlPayroll.slipRegularHours', 'Jam Reguler')}</td><td className="py-1 text-right">{slip.regularHours || 0} Jam</td></tr>
                  <tr><td className="py-1 text-foreground/70">{t('bhlPayroll.slipOvertimeHours', 'Kelebihan Jam (Lembur)')}</td><td className="py-1 text-right font-bold text-amber-700">{slip.overtimeHours || 0} Jam</td></tr>
                  <tr><td className="py-1 text-foreground/70">{t('bhlPayroll.slipDailyRate', 'Tarif Pokok / Hari')}</td><td className="py-1 text-right">{rp(slip.dailyRate)} / Hari</td></tr>
                  <tr><td className="py-1 text-foreground/70">{t('bhlPayroll.slipHourlyRate', 'Tarif Per Jam')}</td><td className="py-1 text-right">{rp(slip.hourlyRate ?? Math.round((slip.dailyRate || 0) / 8))} / Jam</td></tr>
                  <tr><td className="py-1 text-foreground/70">{t('bhlPayroll.slipBaseWage', 'Upah Pokok Waktu Reguler')}</td><td className="py-1 text-right font-semibold">{rp(slip.baseHourlyWage ?? 0)}</td></tr>
                  {(slip.overtimeWage > 0 || slip.overtimeHours > 0) && (
                    <tr><td className="py-1 text-foreground/70">{t('bhlPayroll.slipOvertimeWage', 'Upah Tambahan Lembur')}</td><td className="py-1 text-right font-bold text-emerald-700">+{rp(slip.overtimeWage)}</td></tr>
                  )}
                </>
              )}
              <tr className="border-t border-border mt-2"><td className="pt-2 font-bold text-foreground">{t('bhlPayroll.slipTotal')}</td><td className="pt-2 text-right font-extrabold text-blue-700 text-base">{rp(slip.totalWage)}</td></tr>
            </tbody>
          </table>
          <p className="text-[10px] text-foreground/50 mt-4 text-center">{t('bhlPayroll.slipNote')}</p>
        </div>
      </div>
    </div>
  );
};

export default BhlPayrollTab;
